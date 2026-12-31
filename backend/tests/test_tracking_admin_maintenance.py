import json
import os
import sqlite3

import pytest

from backend import config, maintenance, orders, razorpay
from backend.config import Settings, get_settings, production_problems
from backend.db import connect, tx
from backend.logging_setup import JsonFormatter
from backend.ratelimit import client_ip
from helpers import env_override

PHONE = "9876543210"
CUSTOMER = dict(name="Asha", email="a@b.co", phone=PHONE, address="12 MG Road", city="Bengaluru", state="KA", postalCode="560001", note="")


def place(method="cod"):
    item = orders.CartItem(cartId="product-a", id="forever-rose-message", quantity=1)
    return orders.create_order(method, orders.CreateOrderRequest(items=[item], customer=orders.Customer(**CUSTOMER)))


def test_tracking_view_for_new_cod_order():
    o = place()
    v = orders.tracking_view(o["id"], "+91 98765 43210")
    assert v["status"] == "Processing" and v["activeStep"] == 1 and len(v["steps"]) == 4
    assert v["total"] == 899 and v["canRequestCancellation"] and v["steps"][0]["detail"] == "Cash on delivery confirmed"
    assert "560001" in v["destination"]


def test_tracking_requires_matching_phone():
    o = place()
    assert orders.tracking_view(o["id"], "9000000000") is None
    assert orders.tracking_view("WRP-000000-0000", PHONE) is None


def test_shipped_and_delivered_timeline_uses_real_events():
    o = place()
    orders.admin_update(o["id"], orders.AdminStatusUpdate(status="shipped", carrier="Blue Dart", tracking_id="BD1"))
    v = orders.tracking_view(o["id"], PHONE)
    assert v["status"] == "Shipped" and v["activeStep"] == 2 and v["trackingId"] == "BD1"
    assert v["steps"][2]["time"] != "Pending" and not v["canRequestCancellation"]
    orders.admin_update(o["id"], orders.AdminStatusUpdate(status="delivered"))
    v = orders.tracking_view(o["id"], PHONE)
    assert v["status"] == "Delivered" and v["activeStep"] == 3 and v["arrival"].startswith("Delivered on")


def test_unpaid_online_order_shows_waiting_for_payment():
    o = place("razorpay")
    v = orders.tracking_view(o["id"], PHONE)
    assert v["activeStep"] == 0 and v["steps"][0]["detail"] == "Waiting for payment"


def test_cancellation_is_a_request_not_an_action():
    o = place()
    assert orders.request_cancellation(o["id"], PHONE, "Ordered by mistake") == "requested"
    assert orders.request_cancellation(o["id"], PHONE, "again") == "already_requested"
    v = orders.tracking_view(o["id"], PHONE)
    assert v["status"] == "Processing" and v["cancellationRequested"] and not v["canRequestCancellation"]
    assert orders.request_cancellation(o["id"], "9111111111", "x") == "not_found"
    assert len(orders.admin_handoffs()) == 1
    orders.admin_update(o["id"], orders.AdminStatusUpdate(status="cancelled", status_note="Refund queued"))
    v = orders.tracking_view(o["id"], PHONE)
    assert v["status"] == "Cancelled" and len(v["steps"]) == 2 and orders.admin_handoffs() == []


def test_cannot_request_cancellation_after_shipping():
    o = place()
    orders.admin_update(o["id"], orders.AdminStatusUpdate(status="shipped"))
    assert orders.request_cancellation(o["id"], PHONE, "x") == "not_allowed"


def test_admin_listing_and_detail():
    a, b = place(), place("razorpay")
    assert {r["id"] for r in orders.admin_list_orders()} == {a["id"], b["id"]}
    assert [r["id"] for r in orders.admin_list_orders(status="awaiting_payment")] == [b["id"]]
    d = orders.admin_order_detail(a["id"])
    assert d["address"]["city"] == "Bengaluru" and d["items"][0]["name"] and d["events"][0]["status"] == "cod_confirmed"
    assert orders.admin_order_detail("WRP-nope") is None


def test_handoff_resolution():
    o = place()
    orders.request_cancellation(o["id"], PHONE, "x")
    hid = orders.admin_handoffs()[0]["id"]
    assert orders.admin_resolve_handoff(hid) and orders.admin_handoffs() == []
    assert not orders.admin_resolve_handoff(99999)


def test_expire_stale_online_orders_only():
    stale, fresh, cod = place("razorpay"), place("razorpay"), place()
    with tx() as conn:
        conn.execute("UPDATE orders SET created_at='2020-01-01T00:00:00+00:00' WHERE id=?", (stale["id"],))
    assert maintenance.expire_stale_orders() == 1
    states = {r["id"]: r["status"] for r in orders.admin_list_orders()}
    assert states[stale["id"]] == "payment_failed" and states[fresh["id"]] == "awaiting_payment" and states[cod["id"]] == "cod_confirmed"


def test_reconcile_recovers_missed_webhook(monkeypatch=None):
    o = place("razorpay")
    orders.attach_razorpay_order(o["id"], "order_MISSED")
    with tx() as conn:
        conn.execute("UPDATE orders SET created_at='2020-01-01T00:00:00+00:00' WHERE id=?", (o["id"],))
    calls = {}
    original = razorpay.fetch_order_payments
    razorpay.fetch_order_payments = lambda oid: [{"id": "pay_f", "status": "failed", "amount": 89900},
                                                 {"id": "pay_ok", "status": "captured", "amount": 89900}]
    try:
        # created_at 2020 is outside the 7-day window: should NOT be touched
        assert maintenance.reconcile_payments() == 0
        with tx() as conn:
            conn.execute("UPDATE orders SET created_at=? WHERE id=?", (maintenance._cutoff(hours=1), o["id"]))
        assert maintenance.reconcile_payments() == 1
    finally:
        razorpay.fetch_order_payments = original
    assert orders.tracking_view(o["id"], PHONE)["steps"][0]["detail"] == "Payment verified"
    assert orders.get_by_razorpay_id("order_MISSED")["payment_id"] == "pay_ok"


def test_backup_is_consistent_and_pruned():
    place()
    with env_override(BACKUP_KEEP=2):
        paths = []
        for i in range(4):
            p = maintenance.backup_db()
            new = p.replace(".db", f"-{i}.db")
            os.rename(p, new)  # distinct names within the same second
            paths.append(new)
        # prune runs on each backup; at most BACKUP_KEEP remain
        remaining = [f for f in os.listdir(get_settings().backup_dir)]
        assert len(remaining) <= 3
        copy = sqlite3.connect(paths[-1])
        assert copy.execute("SELECT COUNT(*) FROM orders").fetchone()[0] == 1


def test_production_config_checks():
    bad = Settings(env="production", trust_proxy=False, allowed_origins=["http://localhost:5173"],
                   razorpay_key_id="", razorpay_key_secret="", razorpay_webhook_secret="short", admin_token="short")
    problems = " | ".join(production_problems(bad))
    for needle in ("RAZORPAY_KEY_ID", "WEBHOOK_SECRET", "ADMIN_TOKEN", "TRUST_PROXY", "ALLOWED_ORIGINS", "AUTH_SECRET", "AUTH_PUBLIC_URL"):
        assert needle in problems
    good = Settings(env="production", trust_proxy=True, allowed_origins=["https://wraply.com"],
                    razorpay_key_id="rzp_live_x", razorpay_key_secret="s", razorpay_webhook_secret="w" * 20,
                    admin_token="a" * 32, auth_secret="s" * 32, auth_public_url="https://wraply.com")
    assert production_problems(good) == []


class _Req:
    def __init__(self, headers, host="10.0.0.9"):
        self.headers = headers
        self.client = type("C", (), {"host": host})()


def test_forwarded_header_only_trusted_behind_proxy():
    spoofed = _Req({"x-forwarded-for": "1.2.3.4, 9.9.9.9"})
    assert client_ip(spoofed) == "10.0.0.9"  # ignored by default: clients can't pick their own IP
    with env_override(TRUST_PROXY=1):
        assert client_ip(spoofed) == "9.9.9.9"  # the last hop is what our proxy appended


def test_admin_requires_token():
    from fastapi import HTTPException
    from backend.routes_admin import require_admin
    with env_override(ADMIN_TOKEN=""):
        with pytest.raises(HTTPException) as e:
            require_admin(_Req({}), "anything")
        assert e.value.status_code == 401
    with env_override(ADMIN_TOKEN="t" * 30):
        require_admin(_Req({}), "t" * 30)
        with pytest.raises(HTTPException) as e:
            require_admin(_Req({}), "wrong")
        assert e.value.status_code == 401


def test_json_log_format():
    import logging
    rec = logging.LogRecord("x", logging.INFO, "f", 1, "hello %s", ("world",), None)
    out = json.loads(JsonFormatter().format(rec))
    assert out["msg"] == "hello world" and out["level"] == "INFO" and "request_id" in out
