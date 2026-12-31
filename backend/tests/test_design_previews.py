import base64
import json
from collections import Counter
from io import BytesIO
from types import SimpleNamespace
from typing import get_args
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from openai import APIConnectionError, AuthenticationError, BadRequestError, RateLimitError
from PIL import Image

from backend import design_previews as designs, orders, ratelimit, uploads
from backend.agent import budget
from backend.config import get_settings
from backend.db import tx
from backend.storage import get_storage


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-not-a-real-key")
    get_settings.cache_clear()
    ratelimit._hits.clear()
    monkeypatch.setitem(budget._daily, "turns", 0)
    monkeypatch.setattr(designs.safety, "check_image", lambda _data: None)
    monkeypatch.setattr(designs.safety, "sanitize_text", lambda text: text)
    app = FastAPI()
    app.include_router(designs.router)
    with TestClient(app) as client:
        yield client
    ratelimit._hits.clear()


def image_bytes(size=(80, 120)):
    output = BytesIO()
    image = Image.new("RGB", size, (90, 130, 170))
    exif = Image.Exif()
    exif[270] = "Private metadata"
    image.save(output, format="JPEG", exif=exif)
    return output.getvalue()


def save_photo(data=None):
    return uploads.save_upload(image_bytes() if data is None else data, "photo.jpg")["id"]


def recommendations():
    return {"recommendations": [
        {"template_id": "frame-classic", "reason": "The warm frame complements the colors."},
        {"template_id": "canvas-gallery", "reason": "The composition suits an edge-to-edge display."},
        {"template_id": "portrait-mono", "reason": "The contrast works well in monochrome."},
    ]}


def mock_provider(monkeypatch, response=None, error=None):
    create = AsyncMock(
        return_value=SimpleNamespace(output=[
            SimpleNamespace(type="function_call", name="recommend_designs",
                            arguments=json.dumps(response or recommendations())),
        ]),
        side_effect=error,
    )
    provider = SimpleNamespace(responses=SimpleNamespace(create=create))

    class Client:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return provider

        async def __aexit__(self, *args):
            pass

    monkeypatch.setattr("openai.AsyncOpenAI", Client)
    return create


def test_catalog_has_all_five_design_types_and_unique_ids(client):
    response = client.get("/api/design-previews")
    assert response.status_code == 200
    body = response.json()
    assert body["ai_available"] is True
    assert len(body["templates"]) == len({t["id"] for t in body["templates"]}) == 50
    assert Counter(t["category"] for t in body["templates"]) == {
        "Photo frames": 10, "Collages": 10, "Canvas prints": 10, "Mugs": 10, "Artistic portraits": 10,
    }
    assert {t["id"] for t in body["templates"]} == set(get_args(designs.TemplateId))
    assert len({t["name"] for t in body["templates"]}) == 50
    assert len({t["description"] for t in body["templates"]}) == 50
    for template in body["templates"]:
        designs.Recommendation(template_id=template["id"], reason="Test")
        count = template.get("photo_count", 1)
        assert 1 <= count <= 6
        if template["category"] == "Collages":
            assert count >= 2


def test_no_key_keeps_templates_available_but_disables_analysis(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("OPEN_AI_KEY", "")
    get_settings.cache_clear()
    assert client.get("/api/design-previews").json()["ai_available"] is False
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": [save_photo()], "consent": True})
    assert response.status_code == 503
    assert len(client.get("/api/design-previews").json()["templates"]) == 50


@pytest.mark.parametrize(("error", "status"), [
    (designs.safety.UnsafeContent, 422), (designs.safety.SafetyUnavailable, 503),
])
def test_recommendations_do_not_send_unchecked_images(client, monkeypatch, error, status):
    create = mock_provider(monkeypatch)
    def reject(_image):
        raise error()
    monkeypatch.setattr(designs.safety, "check_image", reject)
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": [save_photo()], "consent": True})
    assert response.status_code == status
    create.assert_not_awaited()


def test_original_design_ids_remain_supported():
    original = {
        "frame-classic", "frame-modern", "collage-grid", "collage-polaroid",
        "canvas-gallery", "canvas-warm", "mug-classic", "mug-color", "portrait-mono", "portrait-sepia",
    }
    assert original <= {t["id"] for t in designs.TEMPLATES}


@pytest.mark.parametrize("body", [
    {"upload_ids": ["one"]},
    {"upload_ids": ["one"], "consent": False},
    {"upload_ids": [], "consent": True},
    {"upload_ids": ["one", "two", "three", "four"], "consent": True},
    {"upload_ids": ["one", "one"], "consent": True},
])
def test_analysis_requires_consent_and_one_to_three_distinct_photos(client, body):
    assert client.post("/api/design-previews/recommendations", json=body).status_code == 422


def test_preparation_resizes_and_strips_metadata():
    blocks = designs.prepare_images([save_photo(image_bytes((1800, 1200)))])
    assert len(blocks) == 1
    media_type, data = blocks[0]["image_url"].split(",", 1)
    assert media_type == "data:image/jpeg;base64"
    with Image.open(BytesIO(base64.b64decode(data))) as image:
        assert image.size == (1024, 683)
        assert not image.getexif()


@pytest.mark.parametrize("state", ["unknown", "deleted", "missing", "claimed"])
def test_unavailable_photos_never_reach_provider(client, monkeypatch, state):
    create = mock_provider(monkeypatch)
    upload_id = save_photo()
    if state == "unknown":
        upload_id = "up_unknown"
    elif state == "deleted":
        with tx() as conn:
            conn.execute("UPDATE uploads SET deleted=1 WHERE id=?", (upload_id,))
    elif state == "missing":
        get_storage().delete(orders.get_upload(upload_id)["storage_key"])
    else:
        orders.create_order("cod", orders.CreateOrderRequest(
            items=[orders.CartItem(cartId="test", id="forever-rose-message", quantity=1, uploads=[upload_id])],
            customer=orders.Customer(name="Test", email="test@example.com", phone="9876543210",
                                     address="Test", city="Pune", state="MH", postalCode="411001"),
        ))
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": [upload_id], "consent": True})
    assert response.status_code == 404
    create.assert_not_awaited()


def test_corrupt_image_is_rejected(client, monkeypatch):
    create = mock_provider(monkeypatch)
    upload_id = save_photo(b"\xff\xd8\xff" + b"not a decodable photo")
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": [upload_id], "consent": True})
    assert response.status_code == 415
    create.assert_not_awaited()


def test_oversized_pixel_count_rejected_before_decode(monkeypatch):
    photo = SimpleNamespace(width=6000, height=5000, format="JPEG")

    class Context:
        def __enter__(self):
            return photo

        def __exit__(self, *args):
            pass

    monkeypatch.setattr(Image, "open", lambda *args: Context())
    with pytest.raises(HTTPException) as error:
        designs.prepare_images([save_photo()])
    assert error.value.status_code == 413


def test_ai_recommendations_use_images_and_do_not_change_original(client, monkeypatch):
    create = mock_provider(monkeypatch)
    ids = [save_photo(), save_photo()]
    original = get_storage().get(orders.get_upload(ids[0])["storage_key"])
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": ids, "consent": True})
    assert response.status_code == 200
    assert response.json() == recommendations()
    content = create.await_args.kwargs["input"][0]["content"]
    assert sum(block["type"] == "input_image" for block in content) == 2
    assert get_storage().get(orders.get_upload(ids[0])["storage_key"]) == original
    assert budget._daily["turns"] == 1


@pytest.mark.parametrize("invalid", [
    {"recommendations": [{"template_id": "invented-product", "reason": "Wrong"}] * 3},
    {"recommendations": [{"template_id": "frame-classic", "reason": "Repeated"}] * 3},
    {"recommendations": []},
])
def test_invalid_provider_output_is_explicit_error(client, monkeypatch, invalid):
    mock_provider(monkeypatch, response=invalid)
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": [save_photo()], "consent": True})
    assert response.status_code == 502
    assert "template previews are still available" in response.json()["detail"]


def test_provider_connection_error_is_explicit(client, monkeypatch):
    mock_provider(monkeypatch, error=APIConnectionError(request=httpx.Request("POST", "https://example.com")))
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": [save_photo()], "consent": True})
    assert response.status_code == 502


@pytest.mark.parametrize(("error_type", "upstream_status", "status", "message"), [
    (AuthenticationError, 401, 503, "API key"),
    (RateLimitError, 429, 503, "quota"),
    (BadRequestError, 400, 502, "AGENT_MODEL"),
])
def test_provider_errors_explain_how_to_resolve_them(client, monkeypatch, error_type, upstream_status, status, message):
    upstream = httpx.Response(upstream_status, request=httpx.Request("POST", "https://example.com"))
    mock_provider(monkeypatch, error=error_type("provider error", response=upstream, body=None))
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": [save_photo()], "consent": True})
    assert response.status_code == status
    assert message in response.json()["detail"]


def test_daily_cap_prevents_provider_call(client, monkeypatch):
    create = mock_provider(monkeypatch)
    monkeypatch.setenv("AGENT_DAILY_TURN_CAP", "0")
    get_settings.cache_clear()
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": [save_photo()], "consent": True})
    assert response.status_code == 503
    create.assert_not_awaited()


def test_ip_rate_limit_prevents_provider_call(client, monkeypatch):
    create = mock_provider(monkeypatch)
    for _ in range(10):
        ratelimit.check("design-ip:testclient", limit=10, window_s=600)
    response = client.post("/api/design-previews/recommendations", json={"upload_ids": [save_photo()], "consent": True})
    assert response.status_code == 429
    create.assert_not_awaited()
