"""Staff API (token-protected). Used with curl/Postman or a future admin UI."""
from __future__ import annotations

import asyncio
import hmac

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response

from . import orders
from .config import get_settings
from .ratelimit import check, client_ip
from .storage import get_storage

router = APIRouter(prefix="/api/admin")


def require_admin(request: Request, x_admin_token: str = Header("")) -> None:
    token = get_settings().admin_token
    if not token:
        raise HTTPException(status_code=404, detail="Not found")  # feature disabled: don't reveal it exists
    if not hmac.compare_digest(token, x_admin_token):
        check(f"admin-fail:{client_ip(request)}", limit=10, window_s=600)  # slows token guessing
        raise HTTPException(status_code=401, detail="Unauthorized")


@router.get("/orders", dependencies=[Depends(require_admin)])
def list_orders(status: str | None = None, limit: int = 50, offset: int = 0):
    return {"orders": orders.admin_list_orders(status, limit, offset)}


@router.get("/orders/{order_id}", dependencies=[Depends(require_admin)])
def order_detail(order_id: str):
    detail = orders.admin_order_detail(order_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Order not found")
    return detail


@router.post("/orders/{order_id}/status", dependencies=[Depends(require_admin)])
def update_status(order_id: str, body: orders.AdminStatusUpdate):
    try:
        result = orders.admin_update(order_id, body)
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e
    if result is None:
        raise HTTPException(status_code=404, detail="Order not found")
    return result


@router.get("/uploads/{upload_id}", dependencies=[Depends(require_admin)])
async def download_upload(upload_id: str):
    meta = orders.get_upload(upload_id)
    if meta is None:
        raise HTTPException(status_code=404, detail="Upload not found")
    data = await asyncio.to_thread(get_storage().get, meta["storage_key"])
    return Response(
        content=data,
        media_type=meta["content_type"],
        headers={
            "Content-Disposition": f'attachment; filename="{meta["filename"]}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.get("/handoffs", dependencies=[Depends(require_admin)])
def list_handoffs(resolved: bool = False):
    return {"handoffs": orders.admin_handoffs(resolved)}


@router.post("/handoffs/{handoff_id}/resolve", dependencies=[Depends(require_admin)])
def resolve_handoff(handoff_id: int):
    if not orders.admin_resolve_handoff(handoff_id):
        raise HTTPException(status_code=404, detail="Handoff not found")
    return {"resolved": True}
