"""Chat endpoint for the storefront widget."""
from __future__ import annotations

import asyncio
import logging
from collections import defaultdict

from fastapi import APIRouter, HTTPException, Request
from langchain_core.messages import HumanMessage
from langgraph.errors import GraphRecursionError
from pydantic import BaseModel, Field

from ..config import get_settings
from ..ratelimit import check, client_ip
from .. import safety
from .budget import count_turn as _count_turn
from .turns import extract_turn

log = logging.getLogger("wraply.agent.api")
router = APIRouter()

_locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)  # one turn at a time per session
class ChatIn(BaseModel):
    session_id: str = Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")
    message: str = Field(min_length=1, max_length=1000)


class ChatOut(BaseModel):
    reply: str
    cards: list[dict] = []


@router.get("/api/agent/health")
def agent_health(request: Request):
    return {"available": getattr(request.app.state, "agent", None) is not None}


@router.post("/api/agent/chat", response_model=ChatOut)
async def chat(body: ChatIn, request: Request):
    graph = getattr(request.app.state, "agent", None)
    if graph is None:
        raise HTTPException(status_code=503, detail="The assistant is not available right now.")
    check(f"chat-ip:{client_ip(request)}", limit=40, window_s=600)
    check(f"chat-session:{body.session_id}", limit=60, window_s=3600)

    try:
        message = await asyncio.to_thread(safety.sanitize_text, body.message)
    except safety.UnsafeContent:
        raise HTTPException(status_code=422, detail="This message cannot be processed safely. Please rephrase.") from None
    except safety.SafetyUnavailable:
        raise HTTPException(status_code=503, detail="The assistant's safety checks are unavailable. Please try again later.") from None

    _count_turn()
    # Do not reuse checkpoints created before the safety controls were enabled.
    thread_id = f"web:safe-v1:{body.session_id}"
    cfg = {"configurable": {"thread_id": thread_id}, "recursion_limit": get_settings().agent_max_steps}
    if len(_locks) > 5000:  # drop idle locks so anonymous sessions cannot grow memory forever
        for k in [k for k, v in _locks.items() if not v.locked()]:
            del _locks[k]
    async with _locks[thread_id]:
        try:
            result = await graph.ainvoke({"messages": [HumanMessage(message)]}, cfg)
        except safety.UnsafeContent:
            raise HTTPException(status_code=422, detail="The assistant could not process this request safely.") from None
        except safety.SafetyUnavailable:
            raise HTTPException(status_code=503, detail="The assistant's safety checks are unavailable. Please try again later.") from None
        except GraphRecursionError:
            return ChatOut(reply="I couldn't work that out. Could you rephrase, or would you like me to connect you with our team?")
        except Exception:
            log.exception("agent turn failed")
            raise HTTPException(status_code=502, detail="The assistant hit a problem. Please try again.")
    reply, cards = extract_turn(result["messages"])
    return ChatOut(reply=reply or "Sorry, I couldn't come up with an answer. Please try again.", cards=cards)
