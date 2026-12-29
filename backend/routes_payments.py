"""Payment + order endpoints. Legacy paths/response shapes are kept so the existing frontend keeps working."""
from __future__ import annotations

import asyncio
import json
import logging

from fastapi import APIRouter, Header, HTTPException, Request

from . import orders, razorpay
from .config import get_settings
from .ratelimit import check, client_ip

log = logging.getLogger("wraply.payments")
router = APIRouter()


@router.get("/api/payments/health")
def payment_health():
    s = get_settings()
    return {
        "service": "available",
        "razorpayConfigured": bool(s.razorpay_key_id and s.razorpay_key_secret),
        "webhookConfigured": bool(s.razorpay_webhook_secret),
    }


@router.post("/api/payments/razorpay/order")
def create_razorpay_order(body: orders.CreateOrderRequest, request: Request):
    check(f"order:{client_ip(request)}", limit=20, window_s=600)
    key_id, _ = razorpay.credentials()  # fail fast (503) before writing anything
    order = orders.create_order("razorpay", body)
    try:
        rzp = razorpay.create_order(order["amount_minor"], receipt=order["id"], notes={"order_id": order["id"]})
    except HTTPException:
        orders.mark_abandoned(order["id"], "payment provider unavailable")
        raise
    orders.attach_razorpay_order(order["id"], rzp["id"])
    return {
        "keyId": key_id,
        "orderId": rzp["id"],
        "amount": rzp["amount"],
        "currency": rzp["currency"],
        "receipt": order["id"],
    }


@router.post("/api/payments/razorpay/verify")
def verify_razorpay_payment(body: orders.VerifyPaymentRequest):
    if not razorpay.verify_checkout_signature(body.razorpayOrderId, body.razorpayPaymentId, body.razorpaySignature):
        raise HTTPException(status_code=400, detail="Payment verification failed.")
    result = orders.mark_paid(body.razorpayOrderId, body.razorpayPaymentId)
    if result == "unknown_order":
        raise HTTPException(status_code=400, detail="This payment order is unknown or has expired.")
    order = orders.get_by_razorpay_id(body.razorpayOrderId)
    return {"verified": True, "receipt": order["id"], "paymentId": body.razorpayPaymentId}


@router.post("/api/payments/razorpay/webhook")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: str = Header(""),
    x_razorpay_event_id: str | None = Header(None),
):
    """Safety net: confirms the order even if the customer closes the tab after paying."""
    raw = await request.body()  # signature covers the exact raw bytes
    if not razorpay.verify_webhook_signature(raw, x_razorpay_signature):
        raise HTTPException(status_code=400, detail="Invalid signature")
    payload = json.loads(raw)
    event = payload.get("event", "")
    entities = payload.get("payload", {})
    payment = entities.get("payment", {}).get("entity", {})
    order_ent = entities.get("order", {}).get("entity", {})

    if event in ("order.paid", "payment.captured"):
        rzp_order_id = payment.get("order_id") or order_ent.get("id")
        if not rzp_order_id or not payment.get("id"):
            return {"status": "ignored"}
        # A DB error raises -> 500 -> Razorpay retries. Everything else answers 200.
        status = await asyncio.to_thread(
            orders.mark_paid, rzp_order_id, payment["id"], payment.get("amount"), x_razorpay_event_id
        )
        log.info("webhook %s order=%s -> %s", event, rzp_order_id, status)
        return {"status": status}

    log.info("webhook %s ignored", event)
    return {"status": "ignored"}


@router.post("/api/orders/cod")
def place_cod_order(body: orders.CreateOrderRequest, request: Request):
    check(f"cod:{client_ip(request)}", limit=5, window_s=600)
    order = orders.create_order("cod", body)
    return {"verified": True, "receipt": order["id"], "paymentId": None}


@router.post("/api/orders/lookup")
def lookup_order(body: orders.LookupRequest, request: Request):
    """My orders page: order number + checkout phone. POST so the phone never lands in URLs or access logs."""
    check(f"lookup:{client_ip(request)}", limit=30, window_s=600)
    view = orders.tracking_view(body.order_id, body.phone)
    if view is None:
        raise HTTPException(status_code=404, detail="We couldn't find an order matching those details.")
    return view


@router.post("/api/orders/cancel-request")
def request_order_cancellation(body: orders.CancelRequest, request: Request):
    """Queues a cancellation request for staff. Nothing is cancelled or refunded automatically."""
    check(f"cancel:{client_ip(request)}", limit=10, window_s=600)
    result = orders.request_cancellation(body.order_id, body.phone, body.reason)
    if result == "not_found":
        raise HTTPException(status_code=404, detail="We couldn't find an order matching those details.")
    if result == "not_allowed":
        raise HTTPException(status_code=409, detail="This order can no longer be cancelled online. Please contact our team.")
    return {"status": result}

