import pytest
from fastapi.testclient import TestClient

from backend import ratelimit
from backend.config import get_settings
from backend.db import connect
from backend.main import app

ORIGIN = "http://localhost:5173"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("AUTH_PUBLIC_URL", ORIGIN)
    monkeypatch.setenv("AUTH_SECRET", "test-secret-" * 4)
    monkeypatch.setenv("ADMIN_TOKEN", "integration-token")
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("OPEN_AI_KEY", "")
    get_settings.cache_clear()
    ratelimit._hits.clear()
    with TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as test_client:
        yield test_client


def signup(client, email="owner@example.com"):
    return client.post("/api/auth/signup", json={
        "full_name": "Owner", "email": email, "password": "owner-password",
    }).json()["id"]


def bootstrap(user_id):
    with connect() as conn:
        conn.execute("INSERT INTO admin_users(user_id) VALUES (?)", (user_id,))


def test_admin_creation_requires_admin_and_blocks_cross_origin(client):
    payload = {"full_name": "Admin Two", "email": "new@example.com", "password": "long-admin-password"}
    assert client.post("/api/admin/users", json=payload).status_code == 401
    owner_id = signup(client)
    assert client.get("/api/admin/users").status_code == 401
    assert client.get("/api/admin/orders").status_code == 401
    bootstrap(owner_id)
    assert client.get("/api/admin/orders").status_code == 200
    assert client.post("/api/admin/users", json=payload, headers={"origin": "https://evil.example"}).status_code == 403
    assert client.post("/api/admin/users", json={**payload, "password": "short"}).status_code == 422
    response = client.post("/api/admin/users", json=payload)
    assert response.status_code == 201
    new_user = response.json()
    assert "password" not in new_user and "password_hash" not in new_user
    assert len(client.get("/api/admin/users").json()["users"]) == 2
    assert client.post("/api/admin/users", json=payload).status_code == 409
    with connect() as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM admin_users").fetchone()["n"] == 2
        row = conn.execute("SELECT password_hash FROM auth_users WHERE id=?", (new_user["id"],)).fetchone()
        assert row["password_hash"] != payload["password"]
    client.post("/api/auth/signout", json={})
    assert client.post("/api/auth/signin", json={"email": payload["email"], "password": payload["password"]}).status_code == 200
    assert client.get("/api/admin/orders").status_code == 200


def test_duplicate_customer_email_is_not_granted_admin(client):
    owner_id = signup(client)
    bootstrap(owner_id)
    client.post("/api/auth/signout", json={})
    customer_id = signup(client, "customer@example.com")
    client.post("/api/auth/signout", json={})
    client.post("/api/auth/signin", json={"email": "owner@example.com", "password": "owner-password"})
    assert client.post("/api/admin/users", json={
        "full_name": "Customer", "email": "customer@example.com", "password": "long-admin-password",
    }).status_code == 409
    with connect() as conn:
        assert conn.execute("SELECT user_id FROM admin_users WHERE user_id=?", (customer_id,)).fetchone() is None


def test_revoking_admin_access_takes_effect_immediately(client):
    owner_id = signup(client)
    bootstrap(owner_id)
    assert client.get("/api/admin/orders").status_code == 200
    with connect() as conn:
        conn.execute("DELETE FROM admin_users WHERE user_id=?", (owner_id,))
    assert client.get("/api/admin/orders").status_code == 401
    assert client.get("/api/admin/users").status_code == 401


def test_token_integration_retained_but_cannot_manage_admins(client):
    headers = {"X-Admin-Token": "integration-token"}
    assert client.get("/api/admin/orders", headers=headers).status_code == 200
    assert client.get("/api/admin/orders", headers={"X-Admin-Token": "wrong"}).status_code == 401
    assert client.get("/api/admin/users", headers=headers).status_code == 401


def test_password_change_invalidates_other_sessions(client):
    owner_id = signup(client)
    bootstrap(owner_id)
    original_cookie = client.cookies.get("wraply_session")
    assert client.post("/api/auth/signin", json={"email": "owner@example.com", "password": "owner-password"}).status_code == 200
    assert client.post("/api/admin/password", json={
        "current_password": "wrong-password", "new_password": "new-secure-password",
    }).status_code == 401
    assert client.post("/api/admin/password", json={
        "current_password": "owner-password", "new_password": "new-secure-password",
    }, headers={"origin": "https://evil.example"}).status_code == 403
    assert client.post("/api/admin/password", json={
        "current_password": "owner-password", "new_password": "new-secure-password",
    }).status_code == 200
    assert client.get("/api/admin/orders").status_code == 200
    client.cookies.set("wraply_session", original_cookie, domain="localhost.local", path="/")
    assert client.get("/api/admin/orders").status_code == 401
    assert client.post("/api/auth/signin", json={"email": "owner@example.com", "password": "owner-password"}).status_code == 401
    assert client.post("/api/auth/signin", json={"email": "owner@example.com", "password": "new-secure-password"}).status_code == 200
