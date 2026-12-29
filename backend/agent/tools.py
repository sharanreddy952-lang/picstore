"""Agent tools. They are read-only except escalate_to_human; the agent never touches money or orders."""
from __future__ import annotations

import json
import math
import re
from collections import defaultdict

from langchain_core.runnables import RunnableConfig
from langchain_core.tools import ToolException, tool

from .. import catalog, orders
from ..config import get_settings
from ..db import add_handoff, tx
from .store_info import UNKNOWN_TOPIC_HELP, topics

_WORD = re.compile(r"[a-z0-9]+")
_STOP = {"a", "an", "the", "for", "to", "of", "and", "or", "in", "on", "with", "my", "me", "i", "gift", "gifts",
         "something", "want", "need", "looking", "idea", "ideas", "under", "below", "good", "best", "nice"}

# Maps how people talk about gifting onto words that appear in the catalog.
_SYNONYMS = {
    **dict.fromkeys(["wife", "husband", "girlfriend", "boyfriend", "partner", "couple", "valentine", "valentines",
                     "love", "romantic", "fiance", "fiancee"], ["couples", "loved", "romantic", "rose", "heart"]),
    **dict.fromkeys(["mom", "mother", "mum", "dad", "father", "parents", "grandma", "grandmother", "grandpa",
                     "grandfather"], ["loved", "frames", "album", "memory"]),
    **dict.fromkeys(["boss", "colleague", "office", "corporate", "client", "team", "manager", "coworker"],
                    ["executive", "premium", "wallet", "set"]),
    **dict.fromkeys(["friend", "friends", "bestie", "bff"], ["keychain", "journal", "hamper", "box"]),
    **dict.fromkeys(["lamp", "light", "glow", "night"], ["glowing", "lamp", "moon"]),
    **dict.fromkeys(["photo", "picture", "pictures", "frame", "wall", "decor"], ["frame", "frames", "photo", "wall"]),
    **dict.fromkeys(["album", "book", "scrapbook"], ["album", "book", "memory"]),
    "bday": ["birthday"],
    "anniv": ["anniversary"],
}

_failed_lookups: dict[str, int] = defaultdict(int)
MAX_FAILED_LOOKUPS = 5


def _tokens(text: str) -> set[str]:
    return {t for t in _WORD.findall((text or "").lower()) if t not in _STOP}


def _expand(tokens: set[str]) -> set[str]:
    out = set(tokens)
    for t in tokens:
        out.update(_SYNONYMS.get(t, []))
    return out


def _compact(p: dict) -> dict:
    return {
        "id": p["id"], "name": p["name"], "category": p["category"], "price_inr": p["price"],
        "was_inr": p["old_price"], "rating": p["rating"], "reviews": p["reviews"],
        "badge": p.get("badge"), "description": p["description"],
    }


def _thread(config: RunnableConfig) -> str:
    return (config.get("configurable") or {}).get("thread_id", "unknown")


@tool
def search_products(query: str = "", category: str = "", min_price: int | None = None,
                    max_price: int | None = None, limit: int = 5) -> str:
    """Search the gift catalog. Use for any gift idea, occasion, recipient or budget question.

    Args:
        query: Free text, e.g. 'anniversary gift for wife', 'lamp', 'keychain'.
        category: Optional exact category (use list_categories for valid values).
        min_price: Optional minimum price in INR.
        max_price: Optional maximum price in INR.
        limit: Max results (1-8).
    """
    limit = max(1, min(int(limit), 8))
    cat = category.strip().lower()
    pool = catalog.load()["products"]
    if cat and cat != "all products":
        pool = [p for p in pool if cat in p["category"].lower()]
    if min_price is not None:
        pool = [p for p in pool if p["price"] >= min_price]
    if max_price is not None:
        pool = [p for p in pool if p["price"] <= max_price]

    q = _expand(_tokens(query))
    scored = []
    for p in pool:
        s = 3 * len(q & _tokens(p["name"])) + 2 * len(q & _tokens(p["category"])) + len(q & _tokens(p["description"]))
        scored.append((s, p["rating"] * math.log1p(p["reviews"]), p))
    matches = [x for x in scored if x[0] > 0] if q else scored
    note = None
    if q and not matches:
        matches, note = scored, "No direct matches; showing popular items within the filters."
    matches.sort(key=lambda x: (-x[0], -x[1]))
    result = {"results": [_compact(p) for _, _, p in matches[:limit]]}
    if note:
        result["note"] = note
    if not result["results"]:
        result["note"] = "Nothing matches those filters. Suggest loosening the budget or category."
    return json.dumps(result, ensure_ascii=False)


@tool
def get_product(product_id: str) -> str:
    """Get full details for one product by id (e.g. 'celestial-memory-lamp') or exact name."""
    p = catalog.products_by_id().get(catalog.slugify(product_id))
    if p is None:
        raise ToolException(f"No product '{product_id}'. Use search_products to find valid ids.")
    d = _compact(p)
    d["personalization"] = "Customer uploads photos and adds a name on the product page before adding to cart."
    d["page"] = f"/products/{p['id']}"
    return json.dumps(d, ensure_ascii=False)


@tool
def list_categories() -> str:
    """List the store's product categories."""
    cats = [c for c in catalog.load()["categories"] if c != "All products"]
    return json.dumps({"categories": cats})


@tool
def browse_frames(collection: str = "") -> str:
    """Browse photo frame collections. Leave collection empty to list collections; pass a key to list its designs.

    Args:
        collection: One of birthday, anniversary, for-her, for-him, kids, home-living, corporate, family, friends, events.
    """
    cat = catalog.load()
    if not collection:
        counts: dict[str, int] = defaultdict(int)
        for f in cat["frames"]:
            counts[f["collection"]] += 1
        return json.dumps({
            "frame_price_inr": cat["frame_price"],
            "collections": [
                {"key": k, "title": v["title"], "description": v["description"], "designs": counts[k]}
                for k, v in cat["frame_collections"].items()
            ],
        }, ensure_ascii=False)
    key = collection.strip().lower()
    if key not in cat["frame_collections"]:
        raise ToolException(f"Unknown frame collection '{collection}'. Call browse_frames with no argument to list them.")
    designs = [
        {"name": f["name"], "finish": f["finish"], "orientation": f["orientation"], "photos": f["photo_count"]}
        for f in cat["frames"] if f["collection"] == key
    ]
    return json.dumps({"collection": key, "title": cat["frame_collections"][key]["title"],
                       "price_inr": cat["frame_price"], "designs": designs}, ensure_ascii=False)


@tool
def show_products(product_ids: list[str]) -> str:
    """Display product cards (image, price, link) to the customer. Call after choosing recommendations.

    Args:
        product_ids: 1-4 product ids returned by search_products.
    """
    cards, bad = [], []
    for pid in product_ids[:4]:
        p = catalog.products_by_id().get(catalog.slugify(pid))
        if p is None:
            bad.append(pid)
            continue
        cards.append({"kind": "product", "id": p["id"], "title": p["name"], "subtitle": p["category"],
                      "price": p["price"], "image": p["image"], "href": f"/products/{p['id']}"})
    if not cards:
        raise ToolException("None of those ids exist. Use ids from search_products.")
    out: dict = {"cards": cards, "displayed": len(cards)}
    if bad:
        out["unknown_ids"] = bad
    return json.dumps(out, ensure_ascii=False)


@tool
def show_frame_collection(collection: str) -> str:
    """Display a link card to a frame collection page (customers pick a design and upload their photo there)."""
    cat = catalog.load()
    key = collection.strip().lower()
    info = cat["frame_collections"].get(key)
    if info is None:
        raise ToolException(f"Unknown frame collection '{collection}'.")
    card = {"kind": "frames", "id": key, "title": info["title"], "subtitle": "Personalized frames",
            "price": cat["frame_price"], "image": None, "href": f"/frames/{key}"}
    return json.dumps({"cards": [card], "displayed": 1}, ensure_ascii=False)


@tool
def get_store_info(topic: str) -> str:
    """Official store information.

    Args:
        topic: One of shipping, replacement, personalization, payment, tracking, cancellation, contact.
               Anything else (refund amounts/timelines, bulk orders, GST invoices) is not documented.
    """
    t = topics()
    key = topic.strip().lower()
    if key in t:
        return json.dumps({"topic": key, "info": t[key]})
    return json.dumps({"topic": key, "info": None, "note": UNKNOWN_TOPIC_HELP, "available_topics": list(t)})


@tool
def track_order(order_id: str, phone: str, config: RunnableConfig) -> str:
    """Look up an order's status. Requires BOTH the order number and the phone used at checkout.

    Args:
        order_id: e.g. WRP-261029-AB12.
        phone: Phone number used at checkout.
    """
    thread = _thread(config)
    if _failed_lookups[thread] >= MAX_FAILED_LOOKUPS:
        raise ToolException("Too many unsuccessful lookups in this chat. Offer escalate_to_human instead.")
    result = orders.lookup_for_customer(order_id, phone)
    if result is None:
        _failed_lookups[thread] += 1
        raise ToolException("No order matches that order number and phone number. Ask the customer to re-check both.")
    _failed_lookups[thread] = 0
    return json.dumps(result, ensure_ascii=False)


@tool
def escalate_to_human(reason: str, summary: str, config: RunnableConfig) -> str:
    """Hand the conversation to the Wraply team. Use for cancellations, refunds, replacements, address changes,
    complaints, bulk/corporate orders, anything undocumented, or when the customer asks for a person.

    Args:
        reason: Short category, e.g. 'cancellation', 'replacement', 'refund', 'complaint', 'other'.
        summary: 2-4 sentences: what the customer wants, order number and contact details if they gave them.
    """
    with tx() as conn:
        add_handoff(conn, "agent", _thread(config), reason[:80], summary)
    s = get_settings()
    return json.dumps({
        "handed_off": True,
        "message": f"The team has the details. Customers can also reach us on {s.support_phone} or {s.support_email}.",
    })


ALL_TOOLS = [
    search_products, get_product, list_categories, browse_frames, show_products,
    show_frame_collection, get_store_info, track_order, escalate_to_human,
]
