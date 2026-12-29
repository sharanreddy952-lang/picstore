"""Pure helpers to read what the agent produced during one turn (no web framework imports)."""
from __future__ import annotations

import json

from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

CARD_TOOLS = {"show_products", "show_frame_collection"}


def _text(msg) -> str:
    c = msg.content
    if isinstance(c, str):
        return c
    return "".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")


def extract_turn(messages: list) -> tuple[str, list[dict]]:
    """Final reply text, plus the product/frame cards the agent chose to show during THIS turn."""
    reply = ""
    for m in reversed(messages):
        if isinstance(m, AIMessage) and not m.tool_calls and _text(m).strip():
            reply = _text(m).strip()
            break

    this_turn = []
    for m in reversed(messages):
        if isinstance(m, HumanMessage):
            break
        this_turn.append(m)

    cards: list[dict] = []
    seen: set[str] = set()
    for m in reversed(this_turn):
        if isinstance(m, ToolMessage) and m.name in CARD_TOOLS and getattr(m, "status", "success") != "error":
            try:
                for card in json.loads(m.content).get("cards", []):
                    if card["href"] not in seen:
                        seen.add(card["href"])
                        cards.append(card)
            except (ValueError, TypeError, KeyError):
                continue
    return reply, cards[:4]
