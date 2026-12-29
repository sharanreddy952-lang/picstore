"""Daily spend guards for recommendations and the separately capped image API."""
from datetime import date
import logging

from fastapi import HTTPException

from ..config import get_settings

log = logging.getLogger("wraply.agent")
_daily = {"day": date.today(), "turns": 0}
_image_daily = {"day": date.today(), "images": 0}


def count_turn() -> None:
    today = date.today()
    if _daily["day"] != today:
        _daily.update(day=today, turns=0)
    if _daily["turns"] >= get_settings().agent_daily_turn_cap:
        log.error("daily assistant cap reached")
        raise HTTPException(status_code=503, detail="The assistant is resting for today. Please contact our team.")
    _daily["turns"] += 1


def count_image_generation(images: int = 1) -> None:
    today = date.today()
    if _image_daily["day"] != today:
        _image_daily.update(day=today, images=0)
    if _image_daily["images"] + images > get_settings().openai_image_daily_cap:
        log.error("daily image generation cap reached")
        raise HTTPException(status_code=503, detail="Today's image generation limit has been reached. Template previews are still available.")
    _image_daily["images"] += images
