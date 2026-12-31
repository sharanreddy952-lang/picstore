"""Customer accounts, sessions and OpenID Connect sign-in."""
from __future__ import annotations

import hashlib
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone

import httpx
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from authlib.integrations.base_client import OAuthError
from authlib.integrations.starlette_client import OAuth
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from .config import get_settings
from .db import connect, now_iso, tx
from .ratelimit import check, client_ip

router = APIRouter(prefix="/api/auth", tags=["authentication"])
log = logging.getLogger("wraply.auth")
hasher = PasswordHasher()
DUMMY_HASH = hasher.hash(secrets.token_urlsafe(32))
COOKIE = "wraply_session"
SESSION_SECONDS = 7 * 24 * 60 * 60
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
PROVIDERS = {
    "google": "https://accounts.google.com/.well-known/openid-configuration",
    "microsoft": "https://login.microsoftonline.com/consumers/v2.0/.well-known/openid-configuration",
}


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=8, max_length=128)


class Signup(Credentials):
    full_name: str = Field(min_length=1, max_length=100)


def normalized_email(value: str) -> str:
    email = value.strip().lower()
    if not EMAIL.fullmatch(email):
        raise HTTPException(422, "Enter a valid email address.")
    return email


def check_origin(request: Request) -> None:
    if request.headers.get("origin") != get_settings().auth_public_url:
        raise HTTPException(403, "Invalid request origin.")


def limited(request: Request, action: str) -> None:
    check(f"auth:{action}:{client_ip(request)}", 10, 600)


def session_hash(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def start_session(response: Response, user_id: str) -> None:
    token = secrets.token_urlsafe(32)
    expires = (datetime.now(timezone.utc) + timedelta(seconds=SESSION_SECONDS)).replace(microsecond=0).isoformat()
    with tx() as conn:
        conn.execute("DELETE FROM auth_sessions WHERE expires_at <= ?", (now_iso(),))
        conn.execute("INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES (?,?,?)",
                     (session_hash(token), user_id, expires))
    response.set_cookie(COOKIE, token, max_age=SESSION_SECONDS, httponly=True,
                        secure=get_settings().env == "production", samesite="lax", path="/")


def user_view(row) -> dict:
    return {"id": row["id"], "email": row["email"], "full_name": row["full_name"]}


@router.post("/signup")
def signup(body: Signup, request: Request, response: Response):
    check_origin(request)
    limited(request, "signup")
    email = normalized_email(body.email)
    name = body.full_name.strip()
    if not name:
        raise HTTPException(422, "Enter your name.")
    password_hash = hasher.hash(body.password)
    user_id = secrets.token_urlsafe(24)
    with tx() as conn:
        if conn.execute("SELECT id FROM auth_users WHERE email=? AND password_hash IS NOT NULL", (email,)).fetchone():
            raise HTTPException(409, "An email/password account already exists. Please sign in.")
        conn.execute("INSERT INTO auth_users(id,email,full_name,password_hash,created_at) VALUES (?,?,?,?,?)",
                     (user_id, email, name, password_hash, now_iso()))
    start_session(response, user_id)
    return {"id": user_id, "email": email, "full_name": name}


@router.post("/signin")
def signin(body: Credentials, request: Request, response: Response):
    check_origin(request)
    limited(request, "signin")
    email = normalized_email(body.email)
    with connect() as conn:
        row = conn.execute("SELECT id,email,full_name,password_hash FROM auth_users "
                           "WHERE email=? AND password_hash IS NOT NULL", (email,)).fetchone()
    try:
        verified = hasher.verify(row["password_hash"] if row else DUMMY_HASH, body.password)
    except (VerificationError, InvalidHashError):
        raise HTTPException(401, "Incorrect email or password.") from None
    if not row or not verified:
        raise HTTPException(401, "Incorrect email or password.")
    start_session(response, row["id"])
    return user_view(row)


@router.get("/me")
def me(request: Request):
    token = request.cookies.get(COOKIE, "")
    if not token or not token.isascii():
        return {"user": None}
    with connect() as conn:
        row = conn.execute(
            "SELECT u.id,u.email,u.full_name FROM auth_users u JOIN auth_sessions s ON s.user_id=u.id "
            "WHERE s.token_hash=? AND s.expires_at>?", (session_hash(token), now_iso())
        ).fetchone()
    return {"user": user_view(row) if row else None}


@router.post("/signout")
def signout(request: Request, response: Response):
    check_origin(request)
    token = request.cookies.get(COOKIE, "")
    if token and token.isascii():
        with tx() as conn:
            conn.execute("DELETE FROM auth_sessions WHERE token_hash=?", (session_hash(token),))
    response.delete_cookie(COOKIE, path="/", secure=get_settings().env == "production", httponly=True, samesite="lax")
    return {"ok": True}


def oauth_client(provider: str):
    settings = get_settings()
    if provider not in PROVIDERS:
        raise HTTPException(404, "Unknown sign-in provider.")
    client_id = getattr(settings, f"{provider}_client_id")
    secret = getattr(settings, f"{provider}_client_secret")
    if not client_id or not secret or len(settings.auth_secret) < 32:
        raise HTTPException(503, f"{provider.title()} sign-in is not configured.")
    oauth = OAuth()
    return oauth.register(
        name=provider, client_id=client_id, client_secret=secret,
        server_metadata_url=PROVIDERS[provider],
        client_kwargs={"scope": "openid email profile", "code_challenge_method": "S256"},
    )


@router.get("/{provider}/start")
async def oauth_start(provider: str, request: Request):
    limited(request, "oauth")
    try:
        client = oauth_client(provider)
    except HTTPException as exc:
        if exc.status_code == 503:
            return RedirectResponse("/signin?error=not-configured", status_code=303)
        raise
    callback = f"{get_settings().auth_public_url}/api/auth/{provider}/callback"
    return await client.authorize_redirect(request, callback)


@router.get("/{provider}/callback")
async def oauth_callback(provider: str, request: Request):
    client = oauth_client(provider)
    try:
        token = await client.authorize_access_token(request)
        claims = token.get("userinfo")
        if not token.get("id_token") or not claims or not claims.get("sub"):
            raise ValueError("Missing verified OpenID identity")
        if provider == "google" and claims.get("email_verified") is not True:
            raise ValueError("Google email is not verified")
        email = normalized_email(claims.get("email") or claims.get("preferred_username") or "")
        subject = claims["sub"]
        name = (claims.get("name") or email).strip()[:100] or email
        with tx() as conn:
            row = conn.execute("SELECT user_id FROM auth_identities WHERE provider=? AND subject=?",
                               (provider, subject)).fetchone()
            if row:
                user_id = row["user_id"]
            else:
                user_id = secrets.token_urlsafe(24)
                conn.execute("INSERT INTO auth_users(id,email,full_name,password_hash,created_at) VALUES (?,?,?,?,?)",
                             (user_id, email, name, None, now_iso()))
                conn.execute("INSERT INTO auth_identities(provider,subject,user_id) VALUES (?,?,?)",
                             (provider, subject, user_id))
        response = RedirectResponse("/profile", status_code=303)
        start_session(response, user_id)
        return response
    except (OAuthError, httpx.HTTPError, ValueError, HTTPException):
        log.warning("OAuth sign-in failed for %s", provider, exc_info=True)
        return RedirectResponse("/signin?error=provider", status_code=303)
