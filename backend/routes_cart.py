"""Database-backed guest and customer carts."""
from __future__ import annotations

import json
import secrets
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator

from . import catalog
from .db import Connection, now_iso, tx
from .design_previews import TemplateId
from .ratelimit import check, client_ip
from .routes_auth import COOKIE, check_origin, session_hash

router = APIRouter(prefix="/api/cart", tags=["cart"])
GUEST_COOKIE = "wraply_cart"
MAX_ITEMS = 50


class CartItem(BaseModel):
    cartId: str = Field(min_length=1, max_length=160)
    id: str = Field(min_length=1, max_length=100)
    name: str = Field(default="", max_length=200)
    image: str = Field(default="", max_length=2048)
    price: int = Field(default=0, ge=0)
    quantity: int = Field(ge=1, le=25)
    type: str = Field(default="", max_length=120)
    details: str = Field(default="", max_length=500)
    uploads: list[str] = Field(default=[], max_length=6)
    design_id: TemplateId | None = None

    @field_validator("image")
    @classmethod
    def public_image_only(cls, value: str) -> str:
        if value and not value.startswith(("https://", "http://")):
            raise ValueError("Photo previews must stay in the browser.")
        return value

    @field_validator("uploads")
    @classmethod
    def valid_uploads(cls, value: list[str]) -> list[str]:
        if any(not item or len(item) > 160 for item in value):
            raise ValueError("Invalid upload reference.")
        return value


class Quantity(BaseModel):
    quantity: int = Field(ge=1, le=25)


class ImportCart(BaseModel):
    import_id: UUID
    items: list[CartItem] = Field(max_length=MAX_ITEMS)


def user_id(conn: Connection, request: Request) -> str | None:
    token = request.cookies.get(COOKIE, "")
    if not token or not token.isascii():
        return None
    row = conn.execute("SELECT user_id FROM auth_sessions WHERE token_hash=? AND expires_at>?",
                       (session_hash(token), now_iso())).fetchone()
    return row["user_id"] if row else None


def get_cart(conn: Connection, request: Request):
    user = user_id(conn, request)
    if user:
        return conn.execute("SELECT id FROM carts WHERE user_id=?", (user,)).fetchone()
    token = request.cookies.get(GUEST_COOKIE, "")
    if not token or not token.isascii():
        return None
    return conn.execute("SELECT id FROM carts WHERE guest_token_hash=?", (session_hash(token),)).fetchone()


def require_cart(conn: Connection, request: Request, expected: str) -> str:
    row = get_cart(conn, request)
    if not row or not expected or row["id"] != expected:
        raise HTTPException(409, "Your cart session changed. Refresh your cart and try again.")
    return row["id"]


def items(conn: Connection, cart_id: str) -> list[dict]:
    return [json.loads(row["item_json"]) for row in
            conn.execute("SELECT item_json FROM cart_items WHERE cart_id=? ORDER BY item_id", (cart_id,)).fetchall()]


def cart_view(conn: Connection, cart_id: str) -> dict:
    row = conn.execute("SELECT version FROM carts WHERE id=?", (cart_id,)).fetchone()
    return {"id": cart_id, "version": row["version"], "items": items(conn, cart_id)}


def add_item(conn: Connection, cart_id: str, item: CartItem) -> None:
    data = item.model_dump()
    trusted = catalog.resolve_item(item.cartId, item.id)
    if item.cartId.startswith("design-") and item.design_id != item.id:
        raise HTTPException(400, "The selected design does not match the cart item.")
    data["name"], data["price"] = trusted["name"], trusted["price"]
    row = conn.execute("SELECT item_json FROM cart_items WHERE cart_id=? AND item_id=?",
                       (cart_id, item.cartId)).fetchone()
    if row:
        data["quantity"] += json.loads(row["item_json"])["quantity"]
        if data["quantity"] > 25:
            raise HTTPException(409, "A cart item cannot have more than 25 pieces.")
        conn.execute("UPDATE cart_items SET item_json=? WHERE cart_id=? AND item_id=?",
                     (json.dumps(data), cart_id, item.cartId))
    else:
        count = conn.execute("SELECT COUNT(*) AS n FROM cart_items WHERE cart_id=?", (cart_id,)).fetchone()["n"]
        if count >= MAX_ITEMS:
            raise HTTPException(409, "A cart cannot contain more than 50 items.")
        conn.execute("INSERT INTO cart_items(cart_id,item_id,item_json) VALUES (?,?,?)",
                     (cart_id, item.cartId, json.dumps(data)))
    conn.execute("UPDATE carts SET updated_at=?,version=version+1 WHERE id=?", (now_iso(), cart_id))


@router.post("/resolve")
def resolve(request: Request, response: Response):
    check_origin(request)
    check(f"cart-resolve:{client_ip(request)}", 120, 600)
    guest_token = request.cookies.get(GUEST_COOKIE, "")
    new_token = None
    merged_from = None
    with tx() as conn:
        user = user_id(conn, request)
        guest = (conn.execute("SELECT id FROM carts WHERE guest_token_hash=?",
                              (session_hash(guest_token),)).fetchone()
                 if guest_token and guest_token.isascii() else None)
        account = conn.execute("SELECT id FROM carts WHERE user_id=?", (user,)).fetchone() if user else None
        if user and guest and not account:
            conn.execute("UPDATE carts SET user_id=?,guest_token_hash=NULL,updated_at=? WHERE id=?",
                         (user, now_iso(), guest["id"]))
            cart_id = guest["id"]
        elif user and account and guest:
            cart_id, merged_from = account["id"], guest["id"]
            for entry in items(conn, merged_from):
                add_item(conn, cart_id, CartItem(**entry))
            conn.execute("UPDATE cart_imports SET cart_id=? WHERE cart_id=?", (cart_id, merged_from))
            conn.execute("DELETE FROM carts WHERE id=?", (merged_from,))
        elif account or guest:
            cart_id = (account or guest)["id"]
        else:
            cart_id = secrets.token_urlsafe(24)
            new_token = secrets.token_urlsafe(32) if not user else None
            conn.execute("INSERT INTO carts(id,user_id,guest_token_hash,created_at,updated_at) VALUES (?,?,?,?,?)",
                         (cart_id, user, session_hash(new_token) if new_token else None, now_iso(), now_iso()))
        result = cart_view(conn, cart_id)
    if user and guest:
        response.delete_cookie(GUEST_COOKIE, path="/api/cart", httponly=True, samesite="lax",
                               secure=request.url.scheme == "https")
    elif new_token:
        from .config import get_settings
        response.set_cookie(GUEST_COOKIE, new_token, max_age=365 * 24 * 3600, httponly=True,
                            samesite="lax", secure=get_settings().env == "production", path="/api/cart")
    return {**result, "merged_from": merged_from}


@router.get("")
def read_cart(request: Request, x_cart_id: str = Header("")):
    with tx() as conn:
        cart_id = require_cart(conn, request, x_cart_id)
        return cart_view(conn, cart_id)


@router.post("/items")
def create_item(body: CartItem, request: Request, x_cart_id: str = Header("")):
    check_origin(request)
    with tx() as conn:
        cart_id = require_cart(conn, request, x_cart_id)
        add_item(conn, cart_id, body)
        return cart_view(conn, cart_id)


@router.put("/items/{item_id}")
def update_item(item_id: str, body: Quantity, request: Request, x_cart_id: str = Header(""),
                x_cart_version: int = Header(...)):
    check_origin(request)
    with tx() as conn:
        cart_id = require_cart(conn, request, x_cart_id)
        if cart_view(conn, cart_id)["version"] != x_cart_version:
            raise HTTPException(409, "Your cart changed on another device. Refresh it and try again.")
        row = conn.execute("SELECT item_json FROM cart_items WHERE cart_id=? AND item_id=?", (cart_id, item_id)).fetchone()
        if not row:
            raise HTTPException(404, "Cart item not found.")
        data = json.loads(row["item_json"])
        data["quantity"] = body.quantity
        conn.execute("UPDATE cart_items SET item_json=? WHERE cart_id=? AND item_id=?",
                     (json.dumps(data), cart_id, item_id))
        conn.execute("UPDATE carts SET updated_at=?,version=version+1 WHERE id=?", (now_iso(), cart_id))
        return cart_view(conn, cart_id)


@router.delete("/items/{item_id}")
def delete_item(item_id: str, request: Request, x_cart_id: str = Header(""),
                x_cart_version: int = Header(...)):
    check_origin(request)
    with tx() as conn:
        cart_id = require_cart(conn, request, x_cart_id)
        if cart_view(conn, cart_id)["version"] != x_cart_version:
            raise HTTPException(409, "Your cart changed on another device. Refresh it and try again.")
        result = conn.execute("DELETE FROM cart_items WHERE cart_id=? AND item_id=?", (cart_id, item_id))
        if not result.rowcount:
            raise HTTPException(404, "Cart item not found.")
        conn.execute("UPDATE carts SET updated_at=?,version=version+1 WHERE id=?", (now_iso(), cart_id))
        return cart_view(conn, cart_id)


@router.delete("")
def delete_cart(request: Request, response: Response, x_cart_id: str = Header(""),
                x_cart_version: int = Header(...)):
    check_origin(request)
    with tx() as conn:
        cart_id = require_cart(conn, request, x_cart_id)
        version = conn.execute("SELECT version FROM carts WHERE id=?", (cart_id,)).fetchone()["version"]
        if version != x_cart_version:
            raise HTTPException(409, "Your cart changed on another device. Refresh it before clearing.")
        conn.execute("DELETE FROM cart_imports WHERE cart_id=?", (cart_id,))
        conn.execute("DELETE FROM carts WHERE id=?", (cart_id,))
    response.delete_cookie(GUEST_COOKIE, path="/api/cart", httponly=True, samesite="lax")
    return {"deleted": True}


@router.post("/import")
def import_cart(body: ImportCart, request: Request, x_cart_id: str = Header("")):
    check_origin(request)
    with tx() as conn:
        cart_id = require_cart(conn, request, x_cart_id)
        import_id = str(body.import_id)
        previous = conn.execute("SELECT cart_id FROM cart_imports WHERE import_id=?", (import_id,)).fetchone()
        if previous and previous["cart_id"] != cart_id:
            raise HTTPException(409, "This browser cart was imported into a different cart.")
        if not previous:
            for entry in body.items:
                add_item(conn, cart_id, entry)
            conn.execute("INSERT INTO cart_imports(import_id,cart_id) VALUES (?,?)", (import_id, cart_id))
        return cart_view(conn, cart_id)
