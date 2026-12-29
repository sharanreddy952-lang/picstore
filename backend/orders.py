"""Orders: creation, payment state transitions, customer tracking and staff operations. Money is integer paise."""
from __future__ import annotations

import json
import re
import secrets
import sqlite3
from datetime import datetime, timezone
from typing import Annotated, Optional
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pydantic import BaseModel, Field

from . import catalog
from .config import get_settings
from .db import Connection, add_handoff, connect, now_iso, tx
from .design_previews import TemplateId

IST = ZoneInfo("Asia/Kolkata")
PAID_STATES = {"paid", "processing", "shipped", "delivered"}
ADMIN_STATUSES = {"processing", "shipped", "delivered", "cancelled"}
FULFILLABLE = {"paid", "cod_confirmed", "processing", "shipped"}
CANCELLABLE_BY_REQUEST = {"paid", "cod_confirmed", "processing"}
RETRYABLE = ("awaiting_payment", "payment_failed")  # uploads on these orders may be re-claimed by a new order

STATUS_LABELS = {
    "awaiting_payment": "Waiting for payment",
    "payment_failed": "Payment not completed",
    "paid": "Order confirmed (paid online)",
    "cod_confirmed": "Order confirmed (cash on delivery)",
    "processing": "Being personalized and prepared",
    "shipped": "Shipped",
    "delivered": "Delivered",
    "cancelled": "Cancelled",
    "needs_review": "Under review by our team",
}
UI_STATUS = {
    "awaiting_payment": "Processing", "payment_failed": "Processing", "paid": "Processing",
    "cod_confirmed": "Processing", "needs_review": "Processing", "processing": "Processing",
    "shipped": "Shipped", "delivered": "Delivered", "cancelled": "Cancelled",
}


# ------------------------------ request models ------------------------------ #
class CartItem(BaseModel):
    cartId: str = Field(min_length=1, max_length=160)
    id: str = Field(min_length=1, max_length=100)
    quantity: Annotated[int, Field(ge=1, le=25)]
    details: str = Field(default="", max_length=500)       # personalization text shown in the cart
    uploads: list[str] = Field(default=[], max_length=6)   # ids returned by POST /api/uploads
    design_id: TemplateId | None = None


class Customer(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str = Field(pattern=r"^[0-9+\-\s]{10,15}$")
    address: str = Field(min_length=1, max_length=400)
    city: str = Field(min_length=1, max_length=100)
    state: str = Field(min_length=1, max_length=100)
    postalCode: str = Field(min_length=4, max_length=10)
    note: str = Field(default="", max_length=500)


class CreateOrderRequest(BaseModel):
    items: list[CartItem] = Field(min_length=1, max_length=50)
    customer: Customer


class VerifyPaymentRequest(BaseModel):
    razorpayOrderId: str = Field(min_length=1, max_length=100)
    razorpayPaymentId: str = Field(min_length=1, max_length=100)
    razorpaySignature: str = Field(min_length=1, max_length=256)


class AdminStatusUpdate(BaseModel):
    status: str
    status_note: Optional[str] = Field(default=None, max_length=300)
    carrier: Optional[str] = Field(default=None, max_length=80)
    tracking_id: Optional[str] = Field(default=None, max_length=80)


class LookupRequest(BaseModel):
    order_id: str = Field(min_length=6, max_length=40)
    phone: str = Field(pattern=r"^[0-9+\-\s]{10,15}$")


class CancelRequest(LookupRequest):
    reason: str = Field(min_length=1, max_length=200)


# --------------------------------- helpers ---------------------------------- #
def normalize_phone(phone: str) -> str:
    return re.sub(r"\D", "", phone or "")[-10:]


def _new_order_id(conn: Connection) -> str:
    stamp = datetime.now(timezone.utc).strftime("%y%m%d")
    while True:
        oid = f"WRP-{stamp}-{secrets.token_hex(2).upper()}"
        if conn.execute("SELECT 1 FROM orders WHERE id=?", (oid,)).fetchone() is None:
            return oid


def _event(conn: Connection, order_id: str, status: str, note: str | None = None) -> None:
    conn.execute(
        "INSERT INTO order_events(order_id,status,note,created_at) VALUES (?,?,?,?)", (order_id, status, note, now_iso())
    )


def price_items(items: list[CartItem]) -> tuple[list[dict], int]:
    """Trusted prices from the catalog. Returns (lines, total in paise)."""
    lines = []
    for it in items:
        if it.cartId.startswith("design-") and it.design_id != it.id:
            raise HTTPException(status_code=400, detail="The selected design does not match this order item. Please select it again.")
        resolved = catalog.resolve_item(it.cartId, it.id)
        lines.append({
            "product_id": catalog.slugify(it.id), "cart_id": it.cartId, "name": resolved["name"],
            "quantity": it.quantity, "unit_price": resolved["price"], "details": it.details.strip(),
            "uploads": list(dict.fromkeys(it.uploads)),
            "design_id": it.design_id,
        })
    total_minor = sum(l["unit_price"] * l["quantity"] for l in lines) * 100
    return lines, total_minor


def _claim_uploads(conn: Connection, order_id: str, lines: list[dict]) -> None:
    require = get_settings().require_photos
    for line in lines:
        if require and not line["uploads"]:
            raise HTTPException(
                status_code=400,
                detail=f"Photos are missing for '{line['name']}'. Remove it from your cart and add it again with your photos.",
            )
        for uid in line["uploads"]:
            row = conn.execute(
                "SELECT u.order_id, o.status FROM uploads u LEFT JOIN orders o ON o.id = u.order_id "
                "WHERE u.id=? AND u.deleted=0", (uid,),
            ).fetchone()
            if row is None or (row["order_id"] and row["status"] not in RETRYABLE):
                raise HTTPException(status_code=400, detail="A photo upload is missing or has expired. Please upload it again.")
            conn.execute("UPDATE uploads SET order_id=?, item_cart_id=? WHERE id=?", (order_id, line["cart_id"], uid))


def create_order(method: str, req: CreateOrderRequest) -> dict:
    """Persist a new order. Razorpay orders start as awaiting_payment; COD is confirmed immediately."""
    lines, amount_minor = price_items(req.items)
    c = req.customer
    status = "cod_confirmed" if method == "cod" else "awaiting_payment"
    address = {k: getattr(c, k) for k in ("address", "city", "state", "postalCode", "note")}
    with tx() as conn:
        oid = _new_order_id(conn)
        ts = now_iso()
        conn.execute(
            "INSERT INTO orders(id,method,status,amount_minor,customer_name,customer_email,customer_phone,"
            "address_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (oid, method, status, amount_minor, c.name, c.email, c.phone, json.dumps(address), ts, ts),
        )
        conn.executemany(
            "INSERT INTO order_items(order_id,product_id,cart_id,name,quantity,unit_price,details,design_id) VALUES (?,?,?,?,?,?,?,?)",
            [(oid, l["product_id"], l["cart_id"], l["name"], l["quantity"], l["unit_price"], l["details"], l["design_id"]) for l in lines],
        )
        _claim_uploads(conn, oid, lines)
        _event(conn, oid, status)
    return {"id": oid, "amount_minor": amount_minor, "status": status}


def attach_razorpay_order(order_id: str, razorpay_order_id: str) -> None:
    with tx() as conn:
        conn.execute(
            "UPDATE orders SET razorpay_order_id=?, updated_at=? WHERE id=?", (razorpay_order_id, now_iso(), order_id)
        )


def mark_abandoned(order_id: str, note: str) -> None:
    with tx() as conn:
        cur = conn.execute(
            "UPDATE orders SET status='payment_failed', status_note=?, updated_at=? WHERE id=? AND status='awaiting_payment'",
            (note, now_iso(), order_id),
        )
        if cur.rowcount:
            _event(conn, order_id, "payment_failed", note)


def mark_paid(razorpay_order_id: str, payment_id: str, amount_minor: int | None = None,
              event_id: str | None = None) -> str:
    """Single entry point for the browser verify call, the webhook and reconciliation. Idempotent, amount-checked.

    Returns: paid | already_paid | needs_review | unknown_order | duplicate_event
    """
    with tx() as conn:
        if event_id:
            inserted = conn.execute(
                "INSERT INTO webhook_events(event_id,received_at) VALUES (?,?) ON CONFLICT(event_id) DO NOTHING",
                (event_id, now_iso()),
            )
            if not inserted.rowcount:
                return "duplicate_event"
        o = conn.execute("SELECT * FROM orders WHERE razorpay_order_id=?", (razorpay_order_id,)).fetchone()
        if o is None:
            return "unknown_order"
        if o["status"] in PAID_STATES:
            return "already_paid"
        if o["status"] == "needs_review":
            return "needs_review"
        if o["status"] == "cancelled" or (amount_minor is not None and amount_minor != o["amount_minor"]):
            reason = "paid_after_cancel" if o["status"] == "cancelled" else "amount_mismatch"
            conn.execute(
                "UPDATE orders SET status='needs_review', payment_id=?, status_note=?, updated_at=? WHERE id=?",
                (payment_id, reason, now_iso(), o["id"]),
            )
            _event(conn, o["id"], "needs_review", reason)
            add_handoff(conn, "payments", o["id"], reason,
                        f"{o['id']}: payment {payment_id}, expected {o['amount_minor']}, received {amount_minor}")
            return "needs_review"
        conn.execute(
            "UPDATE orders SET status='paid', payment_id=?, status_note=NULL, updated_at=? WHERE id=?",
            (payment_id, now_iso(), o["id"]),
        )
        _event(conn, o["id"], "paid")
        return "paid"


def get_by_razorpay_id(razorpay_order_id: str) -> sqlite3.Row | dict | None:
    with connect() as conn:
        return conn.execute("SELECT * FROM orders WHERE razorpay_order_id=?", (razorpay_order_id,)).fetchone()


# ------------------------------- staff operations ------------------------------- #
def admin_update(order_id: str, upd: AdminStatusUpdate) -> dict | None:
    if upd.status not in ADMIN_STATUSES:
        raise ValueError(f"status must be one of {sorted(ADMIN_STATUSES)}")
    with tx() as conn:
        o = conn.execute("SELECT * FROM orders WHERE id=?", (order_id,)).fetchone()
        if o is None:
            return None
        if upd.status != "cancelled" and o["status"] not in FULFILLABLE:
            raise ValueError(f"Cannot move an order in '{o['status']}' to '{upd.status}'.")
        conn.execute(
            "UPDATE orders SET status=?, status_note=COALESCE(?,status_note), carrier=COALESCE(?,carrier), "
            "tracking_id=COALESCE(?,tracking_id), updated_at=? WHERE id=?",
            (upd.status, upd.status_note, upd.carrier, upd.tracking_id, now_iso(), order_id),
        )
        _event(conn, order_id, upd.status, upd.status_note)
        if upd.status == "cancelled":  # a cancelled order no longer needs its cancellation request
            conn.execute("UPDATE handoffs SET resolved=1 WHERE reference=? AND reason='cancellation_request'", (order_id,))
    return {"id": order_id, "status": upd.status}


def admin_list_orders(status: str | None = None, limit: int = 50, offset: int = 0) -> list[dict]:
    limit = max(1, min(limit, 200))
    sql = ("SELECT id,method,status,status_note,amount_minor,customer_name,customer_phone,created_at,updated_at "
           "FROM orders")
    args: list = []
    if status:
        sql += " WHERE status=?"
        args.append(status)
    sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
    with connect() as conn:
        return [dict(r) for r in conn.execute(sql, (*args, limit, max(0, offset))).fetchall()]


def admin_order_detail(order_id: str) -> dict | None:
    with connect() as conn:
        o = conn.execute("SELECT * FROM orders WHERE id=?", (order_id,)).fetchone()
        if o is None:
            return None
        items = [dict(r) for r in conn.execute("SELECT * FROM order_items WHERE order_id=?", (order_id,)).fetchall()]
        uploads = [dict(r) for r in conn.execute(
            "SELECT id,filename,content_type,size,item_cart_id,deleted FROM uploads WHERE order_id=? ORDER BY created_at",
            (order_id,)).fetchall()]
        events = [dict(r) for r in conn.execute(
            "SELECT status,note,created_at FROM order_events WHERE order_id=? ORDER BY id", (order_id,)).fetchall()]
    d = dict(o)
    d["address"] = json.loads(d.pop("address_json") or "{}")
    return {**d, "items": items, "uploads": uploads, "events": events}


def admin_handoffs(resolved: bool = False, limit: int = 100) -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM handoffs WHERE resolved=? ORDER BY id DESC LIMIT ?", (1 if resolved else 0, min(limit, 500))
        ).fetchall()
    return [dict(r) for r in rows]


def admin_resolve_handoff(handoff_id: int) -> bool:
    with tx() as conn:
        return conn.execute("UPDATE handoffs SET resolved=1 WHERE id=?", (handoff_id,)).rowcount > 0


def get_upload(upload_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT id,filename,content_type,size,sha256,storage_key,order_id,item_cart_id,deleted,created_at "
            "FROM uploads WHERE id=? AND deleted=0", (upload_id,),
        ).fetchone()
    return dict(row) if row else None


# ------------------------------- customer lookups -------------------------------- #
def _verified(conn: Connection, order_id: str, phone: str) -> sqlite3.Row | dict | None:
    """Order number AND the checkout phone must match. Same result for 'no such order' and 'wrong phone'."""
    want = normalize_phone(phone)
    if len(want) < 10:
        return None
    o = conn.execute("SELECT * FROM orders WHERE id=?", ((order_id or "").strip().upper(),)).fetchone()
    if o is None or normalize_phone(o["customer_phone"]) != want:
        return None
    return o


def lookup_for_customer(order_id: str, phone: str) -> dict | None:
    """Compact summary used by the AI assistant."""
    with connect() as conn:
        o = _verified(conn, order_id, phone)
        if o is None:
            return None
        items = conn.execute("SELECT name, quantity FROM order_items WHERE order_id=?", (o["id"],)).fetchall()
    addr = json.loads(o["address_json"] or "{}")
    return {
        "order_id": o["id"],
        "placed_on": o["created_at"][:10],
        "status": o["status"],
        "status_label": STATUS_LABELS.get(o["status"], o["status"]),
        "status_note": o["status_note"],
        "payment_method": "Cash on delivery" if o["method"] == "cod" else "Paid online",
        "items": [f"{i['name']} x{i['quantity']}" for i in items],
        "total_inr": o["amount_minor"] / 100,
        "deliver_to": f"{addr.get('city', '')}, {addr.get('state', '')}".strip(", "),
        "carrier": o["carrier"],
        "tracking_id": o["tracking_id"],
    }


def _fmt(ts: str, with_year: bool = False) -> str:
    dt = datetime.fromisoformat(ts).astimezone(IST)
    return dt.strftime("%d %b %Y" if with_year else "%d %b, %I:%M %p")


def tracking_view(order_id: str, phone: str) -> dict | None:
    """Everything the My orders page needs for one order (UI-shaped)."""
    with connect() as conn:
        o = _verified(conn, order_id, phone)
        if o is None:
            return None
        items = conn.execute("SELECT name, quantity FROM order_items WHERE order_id=?", (o["id"],)).fetchall()
        events = conn.execute("SELECT status, note, created_at FROM order_events WHERE order_id=? ORDER BY id", (o["id"],)).fetchall()
        requested = conn.execute(
            "SELECT 1 FROM handoffs WHERE reference=? AND reason='cancellation_request' AND resolved=0", (o["id"],)
        ).fetchone() is not None

    first = {}
    for e in events:
        first.setdefault(e["status"], e["created_at"])
    status = o["status"]
    ui = UI_STATUS.get(status, "Processing")
    addr = json.loads(o["address_json"] or "{}")
    confirmed_at = first.get("paid") or first.get("cod_confirmed")
    confirm_detail = {
        "cod_confirmed": "Cash on delivery confirmed",
    }.get(status, "Payment verified" if o["method"] == "razorpay" else "Order received")

    def when(key: str, fallback: str = "Pending") -> str:
        return _fmt(first[key]) if key in first else fallback

    if ui == "Cancelled":
        steps = [
            {"title": "Order confirmed", "detail": confirm_detail, "time": _fmt(confirmed_at) if confirmed_at else _fmt(o["created_at"])},
            {"title": "Order cancelled", "detail": o["status_note"] or "This order was cancelled", "time": when("cancelled", _fmt(o["updated_at"]))},
        ]
        active, arrival = 1, "Order cancelled"
    else:
        if status in ("awaiting_payment", "payment_failed"):
            confirm_detail = STATUS_LABELS[status]
        steps = [
            {"title": "Order confirmed", "detail": confirm_detail, "time": _fmt(confirmed_at) if confirmed_at else "Pending"},
            {"title": "Gift preparation", "detail": "Our team is personalizing your gift",
             "time": when("processing", "In progress" if status in ("paid", "cod_confirmed", "needs_review") else "Pending")},
            {"title": "Shipped", "detail": f"Handed to {o['carrier']}" if o["carrier"] else "Tracking details will appear here", "time": when("shipped")},
            {"title": "Delivered", "detail": "Package delivered safely", "time": when("delivered")},
        ]
        active = {"awaiting_payment": 0, "payment_failed": 0, "shipped": 2, "delivered": 3}.get(status, 1)
        arrival = {
            "shipped": "On its way to you",
            "delivered": f"Delivered on {_fmt(first['delivered'], True)}" if "delivered" in first else "Delivered",
        }.get(status, "Estimated shipping 5-7 working days after confirmation")

    return {
        "id": o["id"],
        "date": _fmt(o["created_at"], True),
        "status": ui,
        "statusNote": o["status_note"] if status == "shipped" and o["status_note"] else STATUS_LABELS.get(status, ui),
        "arrival": arrival,
        "total": o["amount_minor"] / 100,
        "itemCount": sum(i["quantity"] for i in items),
        "items": [i["name"] + (f" x{i['quantity']}" if i["quantity"] > 1 else "") for i in items],
        "destination": f"{addr.get('address', '')}, {addr.get('city', '')}, {addr.get('state', '')} {addr.get('postalCode', '')}".strip(", "),
        "carrier": o["carrier"] or ("Not dispatched" if ui == "Cancelled" else "Carrier assigned after dispatch"),
        "trackingId": o["tracking_id"] or ("Not available" if ui == "Cancelled" else "Pending"),
        "activeStep": active,
        "steps": steps,
        "canRequestCancellation": status in CANCELLABLE_BY_REQUEST and not requested,
        "cancellationRequested": requested,
    }


def request_cancellation(order_id: str, phone: str, reason: str) -> str:
    """Customers cannot cancel directly; this queues a request for staff. Returns requested | already_requested | not_allowed | not_found."""
    with tx() as conn:
        o = _verified(conn, order_id, phone)
        if o is None:
            return "not_found"
        if o["status"] not in CANCELLABLE_BY_REQUEST:
            return "not_allowed"
        if conn.execute(
            "SELECT 1 FROM handoffs WHERE reference=? AND reason='cancellation_request' AND resolved=0", (o["id"],)
        ).fetchone():
            return "already_requested"
        add_handoff(conn, "customer", o["id"], "cancellation_request", f"{o['id']}: customer reason: {reason.strip()[:200]}")
        return "requested"
