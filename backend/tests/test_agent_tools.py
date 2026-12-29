import json

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage
from langchain_core.tools import ToolException

from backend import orders
from backend.catalog import load
from backend.agent import tools as T
from backend.agent.turns import extract_turn
from backend.main import app

CFG = {"configurable": {"thread_id": "web:test-session"}}


def test_product_catalog_routes_use_checkout_catalog():
    client = TestClient(app)
    response = client.get("/api/products")
    assert response.status_code == 200
    products = response.json()
    assert [item["id"] for item in products] == load()["collection_product_ids"]
    product = next(item for item in products if item["id"] == "forever-rose-message")
    assert client.get(f"/api/products/{product['id']}").json() == product
    assert client.get("/api/products/celestial-memory-lamp").status_code == 200
    assert client.get("/api/products/no-such-product").status_code == 404


def run(tool, args=None, config=None):
    return json.loads(tool.invoke(args or {}, config or CFG))


def test_search_respects_budget():
    r = run(T.search_products, {"query": "anniversary gift for wife", "max_price": 1500})
    assert r["results"] and all(p["price_inr"] <= 1500 for p in r["results"])


def test_search_finds_lamps():
    names = [p["name"].lower() for p in run(T.search_products, {"query": "lamp"})["results"]]
    assert names and all("lamp" in n for n in names[:3])


def test_search_no_match_falls_back_with_note():
    r = run(T.search_products, {"query": "zzzzqqq"})
    assert r["results"] and "note" in r


def test_show_products_validates_ids():
    ok = run(T.show_products, {"product_ids": ["celestial-memory-lamp", "nope"]})
    assert ok["displayed"] == 1 and ok["unknown_ids"] == ["nope"]
    with pytest.raises(ToolException):
        T.show_products.invoke({"product_ids": ["nope"]}, CFG)


def test_frame_browsing():
    assert any(c["key"] == "family" for c in run(T.browse_frames)["collections"])
    assert run(T.browse_frames, {"collection": "family"})["price_inr"] == 1499
    with pytest.raises(ToolException):
        T.browse_frames.invoke({"collection": "nope"}, CFG)


def test_undocumented_topic_is_not_invented():
    r = run(T.get_store_info, {"topic": "refund policy"})
    assert r["info"] is None and "escalate_to_human" in r["note"]
    assert "5-7 working days" in run(T.get_store_info, {"topic": "shipping"})["info"]


def test_track_order_requires_phone_and_locks_out():
    c = orders.Customer(name="A", email="a@b.co", phone="9876543210", address="x", city="Pune", state="MH", postalCode="411001")
    o = orders.create_order("cod", orders.CreateOrderRequest(
        items=[orders.CartItem(cartId="product-a", id="forever-rose-message", quantity=1)], customer=c))
    cfg = {"configurable": {"thread_id": "web:lock-test"}}
    assert run(T.track_order, {"order_id": o["id"], "phone": "9876543210"}, cfg)["order_id"] == o["id"]
    for _ in range(T.MAX_FAILED_LOOKUPS):
        with pytest.raises(ToolException):
            T.track_order.invoke({"order_id": o["id"], "phone": "9111111111"}, cfg)
    with pytest.raises(ToolException) as e:  # locked even with the correct phone now
        T.track_order.invoke({"order_id": o["id"], "phone": "9876543210"}, cfg)
    assert "Too many" in str(e.value)


def test_escalation_is_recorded():
    run(T.escalate_to_human, {"reason": "refund", "summary": "Wants refund for WRP-1"})
    from backend.db import connect
    with connect() as conn:
        row = conn.execute("SELECT * FROM handoffs WHERE source='agent'").fetchone()
    assert row["reason"] == "refund"


def test_extract_turn_collects_only_this_turns_cards():
    old = ToolMessage(json.dumps({"cards": [{"href": "/products/old"}]}), tool_call_id="1", name="show_products")
    new = ToolMessage(json.dumps({"cards": [{"href": "/products/new"}, {"href": "/products/new"}]}),
                      tool_call_id="2", name="show_products")
    msgs = [HumanMessage("a"), old, AIMessage("first"), HumanMessage("b"),
            AIMessage("", tool_calls=[{"name": "show_products", "args": {}, "id": "2"}]), new, AIMessage("Here you go")]
    reply, cards = extract_turn(msgs)
    assert reply == "Here you go" and [c["href"] for c in cards] == ["/products/new"]
