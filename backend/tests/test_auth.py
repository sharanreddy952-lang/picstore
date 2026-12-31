from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import pytest
from authlib.integrations.starlette_client.apps import StarletteOAuth2App
from fastapi.testclient import TestClient

from backend import ratelimit, routes_auth
from backend.config import get_settings
from backend.db import connect
from backend.main import app

ORIGIN = "http://localhost:5173"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("AUTH_PUBLIC_URL", ORIGIN)
    monkeypatch.setenv("AUTH_SECRET", "test-secret-" * 4)
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("OPEN_AI_KEY", "")
    get_settings.cache_clear()
    ratelimit._hits.clear()
    with TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as test_client:
        yield test_client


def test_signup_signin_signout_and_session_expiry(client):
    payload = {"email": " Person@Example.com ", "password": "long-password", "full_name": "A Person"}
    response = client.post("/api/auth/signup", json=payload)
    assert response.status_code == 200
    assert response.json()["email"] == "person@example.com"
    assert "HttpOnly" in response.headers["set-cookie"]
    assert client.get("/api/auth/me").json()["user"]["full_name"] == "A Person"
    with connect() as conn:
        row = conn.execute("SELECT password_hash FROM auth_users").fetchone()
        assert row["password_hash"] != payload["password"]
        conn.execute("UPDATE auth_sessions SET expires_at=?", (
            (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat(),
        ))
    assert client.get("/api/auth/me").json() == {"user": None}
    assert client.post("/api/auth/signin", json={"email": payload["email"], "password": "incorrect"}).status_code == 401
    assert client.post("/api/auth/signin", json=payload).status_code == 200
    cookie = client.cookies.get(routes_auth.COOKIE)
    assert client.post("/api/auth/signout", json={}).status_code == 200
    assert client.get("/api/auth/me", cookies={routes_auth.COOKIE: cookie}).json() == {"user": None}


def test_duplicate_signup_and_cross_origin_requests(client):
    payload = {"email": "a@example.com", "password": "long-password", "full_name": "A"}
    assert client.post("/api/auth/signup", json=payload, headers={"origin": "https://evil.example"}).status_code == 403
    assert client.post("/api/auth/signup", json=payload).status_code == 200
    assert client.post("/api/auth/signup", json=payload).status_code == 409
    assert client.post("/api/auth/signout", json={}, headers={"origin": "https://evil.example"}).status_code == 403
    assert client.get("/api/auth/me").json()["user"] is not None


def test_provider_identity_is_not_linked_by_email(client, monkeypatch):
    payload = {"email": "a@example.com", "password": "long-password", "full_name": "Local"}
    local_id = client.post("/api/auth/signup", json=payload).json()["id"]

    class Provider:
        async def authorize_access_token(self, request):
            return {"id_token": "validated-by-provider-client",
                    "userinfo": {"sub": "provider-subject", "email": "a@example.com", "name": "Social",
                                 "email_verified": True}}

    monkeypatch.setattr(routes_auth, "oauth_client", lambda provider: Provider())
    response = client.get("/api/auth/google/callback", follow_redirects=False)
    assert response.status_code == 303
    social = client.get("/api/auth/me").json()["user"]
    assert social["id"] != local_id
    assert client.get("/api/auth/google/callback", follow_redirects=False).status_code == 303
    assert client.get("/api/auth/me").json()["user"]["id"] == social["id"]


def test_unverified_google_identity_is_rejected(client, monkeypatch):
    class Provider:
        async def authorize_access_token(self, request):
            return {"id_token": "validated-by-provider-client",
                    "userinfo": {"sub": "provider-subject", "email": "a@example.com", "email_verified": False}}

    monkeypatch.setattr(routes_auth, "oauth_client", lambda provider: Provider())
    response = client.get("/api/auth/google/callback", follow_redirects=False)
    assert response.headers["location"] == "/signin?error=provider"
    assert client.get("/api/auth/me").json() == {"user": None}


def test_unconfigured_provider_and_guest_catalog(client):
    assert client.get("/api/auth/google/start", follow_redirects=False).headers["location"] == "/signin?error=not-configured"
    assert client.get("/api/auth/me").json() == {"user": None}
    assert client.get("/api/products").status_code == 200


def test_oauth_uses_pkce_and_rejects_bad_state(client, monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "client-id")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "client-secret")
    get_settings.cache_clear()

    async def metadata(self):
        return {"authorization_endpoint": "https://accounts.google.com/authorize"}

    monkeypatch.setattr(StarletteOAuth2App, "load_server_metadata", metadata)
    start = client.get("/api/auth/google/start", follow_redirects=False)
    params = parse_qs(urlparse(start.headers["location"]).query)
    assert params["code_challenge_method"] == ["S256"]
    assert params["state"] and params["nonce"]
    response = client.get("/api/auth/google/callback?code=example&state=wrong", follow_redirects=False)
    assert response.headers["location"] == "/signin?error=provider"
    assert client.get("/api/auth/me").json() == {"user": None}
