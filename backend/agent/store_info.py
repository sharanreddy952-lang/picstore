"""Store facts the assistant may state. Keep in sync with the site (ProductPage, PaymentPage, HowItWorksPage, footer).

Anything NOT listed here is unknown to the assistant: it must hand off to the team instead of guessing.
"""
from __future__ import annotations

from ..config import get_settings


def topics() -> dict[str, str]:
    s = get_settings()
    return {
        "shipping": (
            "Estimated shipping is 5-7 working days. Shipping is currently complimentary. "
            "Tracking details appear on the 'My orders' page once an order is dispatched."
        ),
        "replacement": (
            "Products come with a 7-day replacement warranty. For a replacement request the team needs "
            "your order number, so hand off to the team for the exact steps."
        ),
        "personalization": (
            "Pick a product or frame, upload your photo(s), then add a name, message and date. A live preview "
            "shows every choice before you save. Nothing moves to crafting until the personalization is complete "
            "and approved. Each piece is made by our makers, checked by a real person and packed gift-ready."
        ),
        "payment": (
            "We accept cards (Visa, Mastercard, RuPay), UPI, netbanking and cash on delivery. Online payments are "
            "processed by Razorpay in a secure window; the store never sees card details. Customers should never "
            "share card numbers or OTPs in chat."
        ),
        "tracking": (
            "Customers can open 'My orders' on the site, or ask the assistant with their order number "
            "(for example WRP-261029-AB12) and the phone number used at checkout."
        ),
        "cancellation": (
            "Customers can send a cancellation request from the 'My orders' page, or the assistant can pass the "
            "request to the team. The team reviews each request and confirms by phone or email; orders already "
            "being prepared may not be cancellable. Refunds are handled by the team, never promised by the assistant."
        ),
        "contact": f"Phone {s.support_phone}, email {s.support_email}.",
    }


UNKNOWN_TOPIC_HELP = (
    "That is not covered by the information available. Do not guess; offer to connect the customer "
    "with the team using escalate_to_human."
)
