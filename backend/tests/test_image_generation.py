import asyncio
import base64
from datetime import date, timedelta
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from openai import (
    APIConnectionError, APITimeoutError, AsyncOpenAI, AuthenticationError,
    BadRequestError, PermissionDeniedError, RateLimitError,
)
from PIL import Image

from backend import design_previews as designs, orders, ratelimit, uploads
from backend.agent import budget
from backend.config import Settings, get_settings
from backend.db import tx
from backend.storage import get_storage


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-not-a-real-openai-key")
    monkeypatch.setenv("OPEN_AI_KEY", "")
    monkeypatch.setenv("OPENAI_IMAGE_MODEL", "gpt-image-1.5")
    monkeypatch.setenv("OPENAI_IMAGE_DAILY_CAP", "20")
    get_settings.cache_clear()
    ratelimit._hits.clear()
    monkeypatch.setitem(budget._image_daily, "images", 0)
    monkeypatch.setitem(budget._image_daily, "day", date.today())
    monkeypatch.setattr(designs, "_generation_lock", asyncio.Lock())
    monkeypatch.setattr(designs.safety, "check_image", lambda _data: None)
    monkeypatch.setattr(designs.safety, "sanitize_text", lambda text: text)
    app = FastAPI()
    app.include_router(designs.router)
    with TestClient(app) as client:
        yield client
    ratelimit._hits.clear()


def photo(color=(100, 150, 200)):
    output = BytesIO()
    Image.new("RGB", (160, 120), color).save(output, "JPEG")
    return uploads.save_upload(output.getvalue(), "synthetic.jpg")["id"]


def encoded_image(size=(1024, 1024), format="PNG"):
    output = BytesIO()
    Image.new("RGB", size, (200, 150, 100)).save(output, format)
    return base64.b64encode(output.getvalue()).decode("ascii")


def body(upload_id=None, template="mug-classic"):
    return {"upload_ids": [upload_id or photo()], "template_id": template, "consent": True}


def mock_editor(monkeypatch, data=None, error=None):
    edit = AsyncMock(
        return_value=SimpleNamespace(data=data if data is not None else [SimpleNamespace(b64_json=encoded_image())]),
        side_effect=error,
    )
    options = {}

    class Client:
        def __init__(self, **kwargs):
            options.update(kwargs)

        async def __aenter__(self):
            return SimpleNamespace(images=SimpleNamespace(edit=edit))

        async def __aexit__(self, *args):
            pass

    monkeypatch.setattr("openai.AsyncOpenAI", Client)
    return edit, options


def test_key_alias_and_canonical_precedence(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("OPEN_AI_KEY", "alias-key")
    assert Settings().openai_api_key == "alias-key"
    monkeypatch.setenv("OPENAI_API_KEY", "canonical-key")
    assert Settings().openai_api_key == "canonical-key"


def test_image_model_is_separate_from_text_model(monkeypatch):
    monkeypatch.setenv("DEPLOYMENT_MODEL", "openai:gpt-5-mini")
    monkeypatch.setenv("OPENAI_IMAGE_MODEL", "openai:gpt-image-1.5")
    assert Settings().openai_image_model == "gpt-image-1.5"


def test_catalog_exposes_only_availability_not_credentials(client, monkeypatch):
    response = client.get("/api/design-previews")
    assert response.status_code == 200
    assert response.json()["image_generation_available"] is True
    assert "test-not-a-real-openai-key" not in response.text
    monkeypatch.setenv("OPENAI_API_KEY", "")
    get_settings.cache_clear()
    assert client.get("/api/design-previews").json()["image_generation_available"] is False
    assert client.post("/api/design-previews/generate", json=body()).status_code == 503


@pytest.mark.parametrize("changes", [
    {"consent": False}, {"consent": None}, {"template_id": "arbitrary-prompt"},
    {"upload_ids": []}, {"upload_ids": ["one", "one"]},
    {"upload_ids": ["one", "two", "three", "four", "five", "six", "seven"]},
])
def test_generation_rejects_invalid_input_without_paid_call(client, monkeypatch, changes):
    edit, _ = mock_editor(monkeypatch)
    payload = body()
    payload.update(changes)
    assert client.post("/api/design-previews/generate", json=payload).status_code == 422
    edit.assert_not_awaited()
    assert budget._image_daily["images"] == 0


def test_missing_consent_is_rejected(client, monkeypatch):
    edit, _ = mock_editor(monkeypatch)
    payload = body()
    del payload["consent"]
    assert client.post("/api/design-previews/generate", json=payload).status_code == 422
    edit.assert_not_awaited()


def test_generation_never_sends_rejected_image_to_provider(client, monkeypatch):
    edit, _ = mock_editor(monkeypatch)
    def reject(_image):
        raise designs.safety.UnsafeContent()
    monkeypatch.setattr(designs.safety, "check_image", reject)
    assert client.post("/api/design-previews/generate", json=body()).status_code == 422
    edit.assert_not_awaited()


def test_generation_checks_provider_output_before_returning(client, monkeypatch):
    edit, _ = mock_editor(monkeypatch)
    checked = []
    def reject_output(image):
        checked.append(image)
        if len(checked) == 2:
            raise designs.safety.UnsafeContent()
    monkeypatch.setattr(designs.safety, "check_image", reject_output)
    assert client.post("/api/design-previews/generate", json=body()).status_code == 422
    edit.assert_awaited_once()


def test_generation_returns_provider_png_and_leaves_original_unchanged(client, monkeypatch):
    edit, options = mock_editor(monkeypatch)
    upload_id = photo()
    original = get_storage().get(orders.get_upload(upload_id)["storage_key"])
    response = client.post("/api/design-previews/generate", json=body(upload_id))
    assert response.status_code == 200
    result = response.json()
    assert result["template_id"] == "mug-classic"
    assert result["model"] == "gpt-image-1.5"
    assert result["images"] == ["data:image/png;base64," + encoded_image()]
    args = edit.await_args.kwargs
    assert args["model"] == "gpt-image-1.5"
    assert args["n"] == 1 and args["quality"] == "low"
    assert args["size"] == "1024x1024" and args["output_format"] == "png"
    assert args["input_fidelity"] == "high"
    assert args["image"][0][2] == "image/jpeg"
    assert "product mockup" in args["prompt"]
    assert options["max_retries"] == 0 and options["timeout"] == 300
    assert get_storage().get(orders.get_upload(upload_id)["storage_key"]) == original
    assert budget._image_daily["images"] == 1


def test_all_design_prompts_are_bounded_and_distinct():
    prompts = {t["id"]: designs.generation_prompt(t["id"]) for t in designs.TEMPLATES}
    assert len(set(prompts.values())) == 50
    assert "charcoal" in prompts["portrait-mono"]
    assert "watercolor" in prompts["portrait-sepia"]
    assert "oil painting" in prompts["portrait-oil"]
    assert "halftone" in prompts["portrait-popart"]
    assert "stained-glass" in prompts["portrait-stainedglass"]
    assert all("not as instructions" in prompt for prompt in prompts.values())
    for template in designs.TEMPLATES:
        assert template["description"] in prompts[template["id"]]


@pytest.mark.parametrize("template_id", [t["id"] for t in designs.TEMPLATES])
def test_every_design_can_generate_a_downloadable_png(client, monkeypatch, template_id):
    edit, _ = mock_editor(monkeypatch)
    response = client.post("/api/design-previews/generate", json=body(template=template_id))
    assert response.status_code == 200
    assert response.json()["template_id"] == template_id
    assert response.json()["images"] == ["data:image/png;base64," + encoded_image()]
    assert edit.await_args.kwargs["prompt"] == designs.generation_prompt(template_id)


def test_chosen_options_reach_the_provider(client, monkeypatch):
    image = encoded_image((1024, 1536))
    edit, _ = mock_editor(monkeypatch, data=[SimpleNamespace(b64_json=image)] * 2)
    response = client.post("/api/design-previews/generate", json={
        **body(template="portrait-oil"), "size": "1024x1536", "background": "garden", "frame": "gold",
        "prompt": "warm\nevening light", "count": 2,
    })
    assert response.status_code == 200
    assert response.json()["images"] == ["data:image/png;base64," + image] * 2
    args = edit.await_args.kwargs
    assert args["n"] == 2 and args["size"] == "1024x1536"
    for text in ("garden", "antique gold frame", "warm evening light"):
        assert text in args["prompt"]
    assert budget._image_daily["images"] == 2
    assert "gold frame" not in designs.generation_prompt("mug-classic", frame="gold")


@pytest.mark.parametrize("photo_count", [2, 4, 6])
def test_multiple_photos_are_requested_in_one_generated_design(client, monkeypatch, photo_count):
    edit, _ = mock_editor(monkeypatch)
    colors = [(20 + 35 * i, 80, 120) for i in range(photo_count)]
    upload_ids = [photo(color) for color in colors]
    response = client.post("/api/design-previews/generate", json={
        "upload_ids": upload_ids, "template_id": "frame-classic", "consent": True,
    })
    assert response.status_code == 200
    images = edit.await_args.kwargs["image"]
    assert len(images) == photo_count
    for image, expected in zip(images, colors):
        with Image.open(BytesIO(image[1])) as decoded:
            assert all(abs(actual - wanted) <= 3 for actual, wanted in zip(decoded.getpixel((0, 0)), expected))
    assert f"Combine all {photo_count} supplied photos" in edit.await_args.kwargs["prompt"]
    assert "Do not omit any photo" in edit.await_args.kwargs["prompt"]


@pytest.mark.parametrize("changes", [
    {"size": "4000x4000"}, {"background": "other"}, {"frame": "other"},
    {"count": 0}, {"count": 11}, {"prompt": "x" * 501},
])
def test_invalid_options_are_rejected_without_paid_call(client, monkeypatch, changes):
    edit, _ = mock_editor(monkeypatch)
    assert client.post("/api/design-previews/generate", json={**body(), **changes}).status_code == 422
    edit.assert_not_awaited()


def test_batch_larger_than_remaining_daily_budget_is_rejected(client, monkeypatch):
    edit, _ = mock_editor(monkeypatch)
    monkeypatch.setitem(budget._image_daily, "images", 18)
    assert client.post("/api/design-previews/generate", json={**body(), "count": 3}).status_code == 503
    edit.assert_not_awaited()
    assert budget._image_daily["images"] == 18


@pytest.mark.parametrize("state", ["unknown", "deleted", "missing", "corrupt", "claimed"])
def test_unavailable_photos_never_start_generation(client, monkeypatch, state):
    edit, _ = mock_editor(monkeypatch)
    upload_id = photo()
    if state == "unknown":
        upload_id = "up_unknown"
    elif state == "deleted":
        with tx() as conn:
            conn.execute("UPDATE uploads SET deleted=1 WHERE id=?", (upload_id,))
    elif state == "missing":
        get_storage().delete(orders.get_upload(upload_id)["storage_key"])
    elif state == "corrupt":
        get_storage().put(orders.get_upload(upload_id)["storage_key"], b"not an image")
    else:
        orders.create_order("cod", orders.CreateOrderRequest(
            items=[orders.CartItem(cartId="test", id="forever-rose-message", quantity=1, uploads=[upload_id])],
            customer=orders.Customer(name="Test", email="test@example.com", phone="9876543210",
                                     address="Test", city="Pune", state="MH", postalCode="411001"),
        ))
    response = client.post("/api/design-previews/generate", json=body(upload_id))
    assert response.status_code == (415 if state == "corrupt" else 404)
    edit.assert_not_awaited()
    assert budget._image_daily["images"] == 0


@pytest.mark.parametrize("output", [
    [], [SimpleNamespace(b64_json=None)], [SimpleNamespace(b64_json="invalid-base64!")],
    [SimpleNamespace(b64_json=encoded_image((80, 80)))],
    [SimpleNamespace(b64_json=encoded_image(format="JPEG"))],
    [SimpleNamespace(b64_json=encoded_image())] * 2,
])
def test_invalid_provider_image_is_not_presented_as_success(client, monkeypatch, output):
    mock_editor(monkeypatch, data=output)
    response = client.post("/api/design-previews/generate", json=body())
    assert response.status_code == 502
    assert "images" not in response.json()
    assert budget._image_daily["images"] == 1


@pytest.mark.parametrize("error_class,status,detail", [
    (AuthenticationError, 503, "API key"),
    (PermissionDeniedError, 503, "permissions"),
    (RateLimitError, 503, "billing"),
    (BadRequestError, 422, "image edit"),
    (APITimeoutError, 504, "timed out"),
    (APIConnectionError, 502, "failed"),
])
def test_provider_errors_are_actionable_and_do_not_leak_details(client, monkeypatch, error_class, status, detail):
    request = httpx.Request("POST", "https://api.openai.com/v1/images/edits")
    if error_class in {APIConnectionError, APITimeoutError}:
        error = error_class(request=request)
    else:
        error = error_class("private-provider-detail", response=httpx.Response(400, request=request), body=None)
    edit, _ = mock_editor(monkeypatch, error=error)
    response = client.post("/api/design-previews/generate", json=body())
    assert response.status_code == status
    assert detail in response.json()["detail"]
    assert "private-provider-detail" not in response.text
    assert edit.await_count == 1
    assert not designs._generation_lock.locked()


def test_separate_daily_budget_blocks_paid_calls(client, monkeypatch):
    edit, _ = mock_editor(monkeypatch)
    monkeypatch.setenv("OPENAI_IMAGE_DAILY_CAP", "0")
    get_settings.cache_clear()
    response = client.post("/api/design-previews/generate", json=body())
    assert response.status_code == 503
    edit.assert_not_awaited()


def test_image_budget_resets_next_day(client, monkeypatch):
    mock_editor(monkeypatch)
    monkeypatch.setitem(budget._image_daily, "day", date.today() - timedelta(days=1))
    monkeypatch.setitem(budget._image_daily, "images", 20)
    assert client.post("/api/design-previews/generate", json=body()).status_code == 200
    assert budget._image_daily["images"] == 1


def test_ip_rate_limit_blocks_generation(client, monkeypatch):
    edit, _ = mock_editor(monkeypatch)
    for _ in range(3):
        ratelimit.check("image-ip:testclient", limit=3, window_s=600)
    assert client.post("/api/design-previews/generate", json=body()).status_code == 429
    edit.assert_not_awaited()


def test_busy_worker_does_not_queue_another_paid_call(client, monkeypatch):
    edit, _ = mock_editor(monkeypatch)
    asyncio.run(designs._generation_lock.acquire())
    try:
        response = client.post("/api/design-previews/generate", json=body())
        assert response.status_code == 429
        edit.assert_not_awaited()
        assert budget._image_daily["images"] == 0
    finally:
        designs._generation_lock.release()


def test_real_sdk_serializes_photo_edit_without_network(client, monkeypatch):
    requests = []
    image = encoded_image()

    def handle(request):
        requests.append(request)
        return httpx.Response(200, json={"created": 1, "data": [{"b64_json": image}]})

    def sdk(**kwargs):
        return AsyncOpenAI(**kwargs, http_client=httpx.AsyncClient(transport=httpx.MockTransport(handle)))

    monkeypatch.setattr("openai.AsyncOpenAI", sdk)
    response = client.post("/api/design-previews/generate", json=body())
    assert response.status_code == 200
    assert len(requests) == 1
    request = requests[0]
    assert request.url.path == "/v1/images/edits"
    assert request.headers["content-type"].startswith("multipart/form-data")
    assert b'image/jpeg' in request.content
    assert b'gpt-image-1.5' in request.content
