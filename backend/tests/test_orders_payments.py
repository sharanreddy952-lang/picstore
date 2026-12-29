import hashlib
import hmac

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from backend import catalog, orders, razorpay
from backend.db import connect, init_db
from backend.design_previews import TEMPLATES

CUSTOMER = dict(name="Asha Rao", email="asha@example.com", phone="+91 98765 43210",
                address="12 MG Road", city="Bengaluru", state="Karnataka", postalCode="560001", note="")


def req(*items):
    return orders.CreateOrderRequest(items=list(items), customer=orders.Customer(**CUSTOMER))


def item(cart_id, pid, qty=1, details=""):
    return orders.CartItem(cartId=cart_id, id=pid, quantity=qty, details=details)


def test_prices_come_from_catalog_not_client():
    lines, total = orders.price_items([item("product-x", "celestial-memory-lamp", 2)])
    assert lines[0]["unit_price"] == 1299 and total == 1299 * 2 * 100


def test_unknown_product_rejected():
    with pytest.raises(HTTPException) as e:
        orders.price_items([item("product-x", "free-gold-bar")])
    assert e.value.status_code == 400


def test_combo_frames_are_purchasable():
    # Regression: the old prefix whitelist rejected family/friends/events frames.
    for fid in ("family-four-stories", "friends-squad", "events-wedding", "her-botanical"):
        assert catalog.resolve_item(f"frame-{fid}-x", fid)["price"] == 1499


def test_fake_frame_id_rejected():
    with pytest.raises(HTTPException):
        catalog.resolve_item("frame-birthday-cheap", "birthday-cheap")


def test_cod_order_is_persisted_and_confirmed():
    o = orders.create_order("cod", req(item("product-a", "forever-rose-message", 1, "For Asha")))
    assert o["status"] == "cod_confirmed" and o["amount_minor"] == 89900


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda template: template["id"])
@pytest.mark.parametrize("direct_design", [False, True], ids=["shopping-frame", "gallery-design"])
def test_selected_design_is_saved_for_fulfillment(template, direct_design):
    selected = orders.CartItem(
        cartId=f"design-{template['id']}-test" if direct_design else f"frame-family-four-stories-{template['id']}",
        id=template["id"] if direct_design else "family-four-stories", quantity=1, design_id=template["id"],
        details=f"For Asha · Design: {template['name']}",
    )
    order = orders.create_order("cod", req(selected))
    saved = orders.admin_order_detail(order["id"])["items"][0]
    assert saved["design_id"] == template["id"]
    assert saved["details"] == selected.details
    assert order["amount_minor"] == 149900
    assert saved["name"] == (template["name"] if direct_design else catalog.frames_by_id()["family-four-stories"]["name"])


@pytest.mark.parametrize("design_id", [None, "frame-classic"])
def test_direct_design_requires_matching_selection(design_id):
    selected = orders.CartItem(cartId="design-collage-grid-test", id="collage-grid", quantity=1, design_id=design_id)
    with pytest.raises(HTTPException, match="selected design does not match"):
        orders.create_order("cod", req(selected))


def test_fake_direct_design_is_rejected():
    with pytest.raises(HTTPException, match="Unknown design"):
        catalog.resolve_item("design-unknown-test", "unknown")


def test_unknown_selected_design_is_rejected():
    with pytest.raises(ValidationError):
        orders.CartItem(cartId="product-a", id="forever-rose-message", quantity=1, design_id="unknown")


def test_legacy_cart_without_design_still_orders():
    order = orders.create_order("cod", req(item("product-a", "forever-rose-message")))
    assert orders.admin_order_detail(order["id"])["items"][0]["design_id"] is None


def test_design_column_migration_preserves_existing_orders():
    order = orders.create_order("cod", req(item("product-a", "forever-rose-message", details="For Asha")))
    with connect() as conn:
        conn.execute("ALTER TABLE order_items DROP COLUMN design_id")
    init_db()
    init_db()
    saved = orders.admin_order_detail(order["id"])["items"][0]
    assert saved["details"] == "For Asha"
    assert saved["design_id"] is None


def test_online_payment_happy_path_is_idempotent():
    o = orders.create_order("razorpay", req(item("product-a", "forever-rose-message")))
    orders.attach_razorpay_order(o["id"], "order_RZP1")
    assert orders.mark_paid("order_RZP1", "pay_1") == "paid"
    assert orders.mark_paid("order_RZP1", "pay_1") == "already_paid"  # verify + webhook both arrive


def test_duplicate_webhook_event_ignored():
    o = orders.create_order("razorpay", req(item("product-a", "forever-rose-message")))
    orders.attach_razorpay_order(o["id"], "order_RZP2")
    assert orders.mark_paid("order_RZP2", "pay_2", 89900, "evt_1") == "paid"
    assert orders.mark_paid("order_RZP2", "pay_2", 89900, "evt_1") == "duplicate_event"


def test_wrong_amount_flags_for_review_not_paid():
    o = orders.create_order("razorpay", req(item("product-a", "forever-rose-message")))
    orders.attach_razorpay_order(o["id"], "order_RZP3")
    assert orders.mark_paid("order_RZP3", "pay_3", 100) == "needs_review"
    assert orders.lookup_for_customer(o["id"], "9876543210")["status"] == "needs_review"


def test_unknown_razorpay_order():
    assert orders.mark_paid("order_nope", "pay_x") == "unknown_order"


def test_checkout_and_webhook_signatures():
    sig = hmac.new(b"secret", b"order_1|pay_1", hashlib.sha256).hexdigest()
    assert razorpay.verify_checkout_signature("order_1", "pay_1", sig)
    assert not razorpay.verify_checkout_signature("order_1", "pay_2", sig)
    body = b'{"event":"order.paid"}'
    good = hmac.new(b"whsec", body, hashlib.sha256).hexdigest()
    assert razorpay.verify_webhook_signature(body, good)
    assert not razorpay.verify_webhook_signature(body + b" ", good)
    assert not razorpay.verify_webhook_signature(body, "")


def test_customer_lookup_needs_matching_phone():
    o = orders.create_order("cod", req(item("product-a", "forever-rose-message")))
    assert orders.lookup_for_customer(o["id"], "9876543210")["items"] == ["Forever Rose Message x1"]
    assert orders.lookup_for_customer(o["id"].lower(), "+91-98765-43210") is not None
    assert orders.lookup_for_customer(o["id"], "9000000000") is None
    assert orders.lookup_for_customer("WRP-000000-0000", "9876543210") is None


def test_admin_status_flow():
    o = orders.create_order("cod", req(item("product-a", "forever-rose-message")))
    orders.admin_update(o["id"], orders.AdminStatusUpdate(status="shipped", carrier="Blue Dart", tracking_id="BD1"))
    s = orders.lookup_for_customer(o["id"], "9876543210")
    assert s["status"] == "shipped" and s["tracking_id"] == "BD1"
    pending = orders.create_order("razorpay", req(item("product-a", "forever-rose-message")))
    with pytest.raises(ValueError):
        orders.admin_update(pending["id"], orders.AdminStatusUpdate(status="shipped"))
