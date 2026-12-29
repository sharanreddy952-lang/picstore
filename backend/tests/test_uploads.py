import pytest
from fastapi import HTTPException

from backend import maintenance, orders, uploads
from backend.db import connect, tx
from backend.storage import LocalStorage, get_storage
from helpers import env_override

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 200
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 200
WEBP = b"RIFF\x00\x00\x00\x00WEBP" + b"0" * 200
CUSTOMER = dict(name="Asha", email="a@b.co", phone="9876543210", address="x", city="Pune", state="MH", postalCode="411001", note="")


def make_req(*items):
    return orders.CreateOrderRequest(items=list(items), customer=orders.Customer(**CUSTOMER))


def cart_item(uploads_ids, cart_id="product-a", pid="forever-rose-message"):
    return orders.CartItem(cartId=cart_id, id=pid, quantity=1, uploads=uploads_ids)


def test_content_sniffing_ignores_claimed_type():
    assert uploads.sniff(JPEG) == "image/jpeg" and uploads.sniff(PNG) == "image/png" and uploads.sniff(WEBP) == "image/webp"
    for bad in (b"<html><script>alert(1)</script>", b"GIF89a....", b"<svg xmlns='x'></svg>", b"%PDF-1.4", b""):
        assert uploads.sniff(bad) is None


def test_save_upload_rejects_non_images_and_cleans_names():
    with pytest.raises(HTTPException) as e:
        uploads.save_upload(b"<html>nope</html>", "evil.jpg")
    assert e.value.status_code == 415
    saved = uploads.save_upload(JPEG, "../../etc/pass wd?.jpg")
    assert saved["filename"] == "pass wd_.jpg"  # directories stripped, unsafe characters replaced
    assert saved["id"].startswith("up_") and saved["size"] == len(JPEG)
    assert get_storage().get(orders.get_upload(saved["id"])["storage_key"]) == JPEG


def test_storage_blocks_path_traversal(tmp_path):
    store = LocalStorage(str(tmp_path / "s"))
    with pytest.raises(ValueError):
        store.put("../escape.txt", b"x")


def test_checkout_requires_photos_when_enforced():
    with env_override(REQUIRE_PHOTOS=1):
        with pytest.raises(HTTPException) as e:
            orders.create_order("cod", make_req(cart_item([])))
        assert e.value.status_code == 400 and "Photos are missing" in e.value.detail


def test_uploads_are_claimed_by_order_and_not_reusable():
    with env_override(REQUIRE_PHOTOS=1):
        a, b = uploads.save_upload(JPEG, "a.jpg")["id"], uploads.save_upload(PNG, "b.png")["id"]
        o = orders.create_order("cod", make_req(cart_item([a, b])))
        detail = orders.admin_order_detail(o["id"])
        assert {u["id"] for u in detail["uploads"]} == {a, b}
        with pytest.raises(HTTPException):  # same photos cannot be attached to a second (confirmed) order
            orders.create_order("cod", make_req(cart_item([a])))


def test_unknown_upload_id_rejected():
    with env_override(REQUIRE_PHOTOS=1):
        with pytest.raises(HTTPException):
            orders.create_order("cod", make_req(cart_item(["up_doesnotexist"])))


def test_photos_can_be_reused_after_failed_payment_attempt():
    with env_override(REQUIRE_PHOTOS=1):
        a = uploads.save_upload(JPEG, "a.jpg")["id"]
        first = orders.create_order("razorpay", make_req(cart_item([a])))
        orders.mark_abandoned(first["id"], "gateway down")
        second = orders.create_order("razorpay", make_req(cart_item([a])))  # retry with the same cart works
        assert second["id"] != first["id"]


def test_purge_removes_stale_unclaimed_but_keeps_paid_order_photos():
    stale = uploads.save_upload(JPEG, "old.jpg")["id"]
    kept = uploads.save_upload(PNG, "keep.png")["id"]
    o = orders.create_order("cod", make_req(cart_item([kept])))
    with tx() as conn:
        conn.execute("UPDATE uploads SET created_at='2020-01-01T00:00:00+00:00'")
    result = maintenance.purge_uploads()
    assert result["unclaimed"] == 1
    assert orders.get_upload(stale) is None and orders.get_upload(kept) is not None
    assert o["id"]
