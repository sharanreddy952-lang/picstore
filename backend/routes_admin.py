"""Staff API for signed-in administrators and token-based integrations."""
from __future__ import annotations

import asyncio
import hmac
import secrets

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field
from argon2.exceptions import InvalidHashError, VerificationError

from . import orders
from .config import get_settings
from .db import connect, now_iso, tx
from .ratelimit import check, client_ip
from .routes_auth import COOKIE, check_origin, hasher, normalized_email, session_hash
from .storage import get_storage

router = APIRouter(prefix="/api/admin")


def require_admin(request: Request, x_admin_token: str = Header("")) -> None:
    token = get_settings().admin_token
    if x_admin_token:
        if token and hmac.compare_digest(token, x_admin_token):
            return
        check(f"admin-fail:{client_ip(request)}", limit=10, window_s=600)
        raise HTTPException(status_code=401, detail="Unauthorized")
    require_admin_session(request)


def require_admin_session(request: Request) -> str:
    token = request.cookies.get(COOKIE, "")
    if token and token.isascii():
        with connect() as conn:
            row = conn.execute(
                "SELECT s.user_id FROM auth_sessions s JOIN admin_users a ON a.user_id=s.user_id "
                "WHERE s.token_hash=? AND s.expires_at>?", (session_hash(token), now_iso())
            ).fetchone()
        if row:
            if request.method not in ("GET", "HEAD", "OPTIONS"):
                check_origin(request)
            return row["user_id"]
    raise HTTPException(status_code=401, detail="Administrator sign-in required.")


class NewAdmin(BaseModel):
    full_name: str = Field(min_length=1, max_length=100)
    email: str = Field(max_length=254)
    password: str = Field(min_length=12, max_length=128)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)


@router.get("/users")
def list_admin_users(user_id: str = Depends(require_admin_session)):
    with connect() as conn:
        rows = conn.execute(
            "SELECT u.id,u.email,u.full_name,u.created_at FROM auth_users u "
            "JOIN admin_users a ON a.user_id=u.id ORDER BY u.created_at, u.id"
        ).fetchall()
    return {"users": [dict(row) for row in rows]}


@router.post("/users", status_code=201)
def create_admin_user(body: NewAdmin, request: Request, user_id: str = Depends(require_admin_session)):
    check(f"admin-create:{client_ip(request)}", limit=10, window_s=600)
    email = normalized_email(body.email)
    name = body.full_name.strip()
    if not name:
        raise HTTPException(422, "Enter a name.")
    password_hash = hasher.hash(body.password)
    new_id = secrets.token_urlsafe(24)
    created_at = now_iso()
    with tx() as conn:
        if conn.execute("SELECT id FROM auth_users WHERE email=?", (email,)).fetchone():
            raise HTTPException(409, "An account with this email already exists. No access was granted.")
        conn.execute("INSERT INTO auth_users(id,email,full_name,password_hash,created_at) VALUES (?,?,?,?,?)",
                     (new_id, email, name, password_hash, created_at))
        conn.execute("INSERT INTO admin_users(user_id) VALUES (?)", (new_id,))
    return {"id": new_id, "email": email, "full_name": name, "created_at": created_at}


@router.post("/password")
def change_admin_password(body: PasswordChange, request: Request, user_id: str = Depends(require_admin_session)):
    check(f"admin-password:{client_ip(request)}", limit=10, window_s=600)
    with connect() as conn:
        row = conn.execute("SELECT password_hash FROM auth_users WHERE id=?", (user_id,)).fetchone()
    if not row or not row["password_hash"]:
        raise HTTPException(400, "This account does not use a password.")
    try:
        hasher.verify(row["password_hash"], body.current_password)
    except (VerificationError, InvalidHashError):
        raise HTTPException(401, "Current password is incorrect.") from None
    if body.current_password == body.new_password:
        raise HTTPException(422, "Choose a different password.")
    new_hash = hasher.hash(body.new_password)
    current_token_hash = session_hash(request.cookies[COOKIE])
    with tx() as conn:
        updated = conn.execute("UPDATE auth_users SET password_hash=? WHERE id=? AND password_hash=?",
                               (new_hash, user_id, row["password_hash"]))
        if updated.rowcount != 1:
            raise HTTPException(409, "Password changed elsewhere. Please try again.")
        conn.execute("DELETE FROM auth_sessions WHERE user_id=? AND token_hash<>?", (user_id, current_token_hash))
    return {"ok": True}


@router.get("/orders", dependencies=[Depends(require_admin)])
def list_orders(status: str | None = None, limit: int = 50, offset: int = 0):
    return {"orders": orders.admin_list_orders(status, limit, offset)}


@router.get("/orders/{order_id}", dependencies=[Depends(require_admin)])
def order_detail(order_id: str):
    detail = orders.admin_order_detail(order_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Order not found")
    return detail


@router.post("/orders/{order_id}/status", dependencies=[Depends(require_admin)])
def update_status(order_id: str, body: orders.AdminStatusUpdate):
    try:
        result = orders.admin_update(order_id, body)
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e
    if result is None:
        raise HTTPException(status_code=404, detail="Order not found")
    return result


@router.get("/uploads/{upload_id}", dependencies=[Depends(require_admin)])
async def download_upload(upload_id: str):
    meta = orders.get_upload(upload_id)
    if meta is None:
        raise HTTPException(status_code=404, detail="Upload not found")
    data = await asyncio.to_thread(get_storage().get, meta["storage_key"])
    return Response(
        content=data,
        media_type=meta["content_type"],
        headers={
            "Content-Disposition": f'attachment; filename="{meta["filename"]}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.get("/handoffs", dependencies=[Depends(require_admin)])
def list_handoffs(resolved: bool = False):
    return {"handoffs": orders.admin_handoffs(resolved)}


@router.post("/handoffs/{handoff_id}/resolve", dependencies=[Depends(require_admin)])
def resolve_handoff(handoff_id: int):
    if not orders.admin_resolve_handoff(handoff_id):
        raise HTTPException(status_code=404, detail="Handoff not found")
    return {"resolved": True}
