"""Minimal Razorpay client (stdlib only) and signature helpers."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import urllib.error
import urllib.request
from typing import Mapping

from fastapi import HTTPException

from .config import get_settings

log = logging.getLogger("wraply.razorpay")
API = "https://api.razorpay.com/v1"


def credentials() -> tuple[str, str]:
    s = get_settings()
    if not s.razorpay_key_id or not s.razorpay_key_secret:
        raise HTTPException(
            status_code=503,
            detail="Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the backend environment.",
        )
    return s.razorpay_key_id, s.razorpay_key_secret


def create_order(amount_minor: int, receipt: str, notes: Mapping[str, str] | None = None) -> dict:
    key_id, key_secret = credentials()
    body = json.dumps({
        "amount": amount_minor, "currency": "INR", "receipt": receipt, "notes": dict(notes or {}),
    }).encode()
    token = base64.b64encode(f"{key_id}:{key_secret}".encode()).decode()
    req = urllib.request.Request(
        f"{API}/orders", data=body, method="POST",
        headers={"Authorization": f"Basic {token}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as e:
        log.error("Razorpay rejected order: %s %s", e.code, e.read().decode(errors="replace")[:300])
        raise HTTPException(status_code=502, detail="The payment provider rejected the order. Please try again.") from e
    except urllib.error.URLError as e:
        raise HTTPException(status_code=502, detail="Could not connect to the payment provider.") from e


def _hmac_hex(secret: str, payload: bytes) -> str:
    return hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()


def verify_checkout_signature(order_id: str, payment_id: str, signature: str) -> bool:
    """Signature returned to the browser after checkout: HMAC(key_secret, 'order_id|payment_id')."""
    _, key_secret = credentials()
    return hmac.compare_digest(_hmac_hex(key_secret, f"{order_id}|{payment_id}".encode()), signature)


def verify_webhook_signature(raw_body: bytes, signature: str) -> bool:
    """Webhook signature: HMAC(webhook_secret, raw body). Uses the secret you set on the webhook, not the API secret."""
    secret = get_settings().razorpay_webhook_secret
    if not secret:
        return False
    return hmac.compare_digest(_hmac_hex(secret, raw_body), signature or "")


def fetch_order_payments(razorpay_order_id: str) -> list[dict]:
    """GET /v1/orders/{id}/payments: used to recover payments whose webhook never arrived."""
    key_id, key_secret = credentials()
    token = base64.b64encode(f"{key_id}:{key_secret}".encode()).decode()
    req = urllib.request.Request(
        f"{API}/orders/{razorpay_order_id}/payments", headers={"Authorization": f"Basic {token}"}
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read()).get("items", [])
    except (urllib.error.HTTPError, urllib.error.URLError) as e:
        raise RuntimeError(f"Razorpay lookup failed for {razorpay_order_id}: {type(e).__name__}") from e
