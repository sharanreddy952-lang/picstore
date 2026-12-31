import pytest
from fastapi.testclient import TestClient

from backend import ratelimit
from backend.config import get_settings
from backend.db import connect
from backend.main import app

ORIGIN = "http://localhost:5173"
ITEM = {"cartId": "product-forever-rose-message", "id": "forever-rose-message",
        "name": "fake", "price": 1, "quantity": 1, "image": "", "type": "Gift"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("AUTH_PUBLIC_URL", ORIGIN)
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("OPEN_AI_KEY", "")
    get_settings.cache_clear()
    ratelimit._hits.clear()
    with TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as c:
        yield c


def resolve(client):
    response = client.post("/api/cart/resolve")
    assert response.status_code == 200
    return response.json()


def test_guest_cart_crud_and_ownership(client):
    initial = client.post("/api/cart/resolve")
    assert "HttpOnly" in initial.headers["set-cookie"]
    cart = initial.json()
    headers = {"X-Cart-ID": cart["id"]}
    created = client.post("/api/cart/items", json=ITEM, headers=headers)
    assert created.status_code == 200
    assert created.json()["items"][0]["price"] == 899
    assert client.get("/api/cart", headers={"X-Cart-ID": "wrong"}).status_code == 409
    item_path = "/api/cart/items/product-forever-rose-message"
    version = created.json()["version"]
    updated = client.put(item_path, json={"quantity": 3}, headers={**headers, "X-Cart-Version": str(version)})
    assert updated.json()["items"][0]["quantity"] == 3
    assert client.put(item_path, json={"quantity": 4}, headers={**headers, "X-Cart-Version": str(version)}).status_code == 409
    version = updated.json()["version"]
    assert client.put(item_path, json={"quantity": 26}, headers={**headers, "X-Cart-Version": str(version)}).status_code == 422
    deleted = client.delete(item_path, headers={**headers, "X-Cart-Version": str(version)})
    assert deleted.json()["items"] == []
    assert client.delete(item_path, headers={**headers, "X-Cart-Version": str(deleted.json()["version"])}).status_code == 404
    version = client.get("/api/cart", headers=headers).json()["version"]
    assert client.delete("/api/cart", headers={**headers, "X-Cart-Version": str(version - 1)}).status_code == 409
    assert client.delete("/api/cart", headers={**headers, "X-Cart-Version": str(version)}).status_code == 200
    assert client.get("/api/cart", headers=headers).status_code == 409


def test_cross_origin_and_photo_bytes_are_rejected(client):
    headers = {"X-Cart-ID": resolve(client)["id"]}
    assert client.post("/api/cart/items", json=ITEM, headers={**headers, "origin": "https://evil.example"}).status_code == 403
    assert client.post("/api/cart/items", json={**ITEM, "image": "data:image/jpeg;base64,abc"}, headers=headers).status_code == 422


def test_guest_cart_merges_into_account_and_other_guests_cannot_read(client):
    guest = resolve(client)
    guest_token = client.cookies.get("wraply_cart")
    assert client.post("/api/cart/items", json=ITEM, headers={"X-Cart-ID": guest["id"]}).status_code == 200
    assert client.post("/api/auth/signup", json={"email": "cart@example.com", "password": "secure-password",
                                                "full_name": "Cart User"}).status_code == 200
    account = resolve(client)
    assert account["id"] == guest["id"]
    assert len(account["items"]) == 1
    client.post("/api/auth/signout", json={})
    new_guest = resolve(client)
    assert new_guest["id"] != account["id"]
    assert client.post("/api/cart/items", json=ITEM, headers={"X-Cart-ID": new_guest["id"]}).status_code == 200
    assert client.get("/api/cart", headers={"X-Cart-ID": account["id"]}).status_code == 409
    assert client.post("/api/auth/signin", json={"email": "cart@example.com", "password": "secure-password"}).status_code == 200
    merged = resolve(client)
    assert merged["id"] == account["id"]
    assert merged["merged_from"] == new_guest["id"]
    assert merged["items"][0]["quantity"] == 2
    with connect() as conn:
        assert conn.execute("SELECT id FROM carts WHERE id=?", (new_guest["id"],)).fetchone() is None
    assert guest_token not in str(merged)


def test_import_is_atomic_idempotent_and_preserves_guest_merge(client):
    cart = resolve(client)
    headers = {"X-Cart-ID": cart["id"]}
    data = {"import_id": "00000000-0000-4000-8000-000000000001", "items": [ITEM]}
    assert client.post("/api/cart/import", json=data, headers=headers).json()["items"][0]["quantity"] == 1
    assert client.post("/api/cart/import", json=data, headers=headers).json()["items"][0]["quantity"] == 1
    assert client.post("/api/auth/signup", json={"email": "cart@example.com", "password": "secure-password",
                                                "full_name": "Cart User"}).status_code == 200
    assert resolve(client)["id"] == cart["id"]
    assert client.post("/api/cart/import", json=data, headers=headers).json()["items"][0]["quantity"] == 1


def test_oversized_guest_merge_does_not_destroy_either_cart(client):
    account = resolve(client)
    assert client.post("/api/auth/signup", json={"email": "cart@example.com", "password": "secure-password",
                                                "full_name": "Cart User"}).status_code == 200
    resolve(client)
    assert client.post("/api/cart/items", json={**ITEM, "quantity": 20}, headers={"X-Cart-ID": account["id"]}).status_code == 200
    client.post("/api/auth/signout", json={})
    guest = resolve(client)
    assert client.post("/api/cart/items", json={**ITEM, "quantity": 10}, headers={"X-Cart-ID": guest["id"]}).status_code == 200
    assert client.post("/api/auth/signin", json={"email": "cart@example.com", "password": "secure-password"}).status_code == 200
    assert client.post("/api/cart/resolve").status_code == 409
    with connect() as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM carts").fetchone()["n"] == 2
        assert conn.execute("SELECT COUNT(*) AS n FROM cart_items").fetchone()["n"] == 2
