"""Tiny in-memory sliding-window limiter (per process). Use Redis if you run several workers."""
from __future__ import annotations

import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

_hits: dict[str, deque[float]] = defaultdict(deque)


def client_ip(request: Request) -> str:
    """X-Forwarded-For is client-controlled unless a trusted proxy sets it, so only honour it when TRUST_PROXY=1.
    The proxy must overwrite (not append to) the header; see deploy/nginx.conf."""
    from .config import get_settings

    if get_settings().trust_proxy:
        fwd = request.headers.get("x-forwarded-for")
        if fwd:
            return fwd.split(",")[-1].strip()  # the address our proxy saw
    return request.client.host if request.client else "unknown"


def check(key: str, limit: int, window_s: int) -> None:
    now = time.monotonic()
    q = _hits[key]
    while q and now - q[0] > window_s:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(status_code=429, detail="Too many requests. Please slow down and try again shortly.")
    q.append(now)
