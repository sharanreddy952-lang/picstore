"""Customer photo uploads. Raw-body upload (no multipart dependency), validated by magic bytes."""
from __future__ import annotations

import asyncio
import hashlib
import re
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Request

from .config import get_settings
from .db import connect, now_iso, tx
from .ratelimit import check, client_ip
from .storage import get_storage

router = APIRouter()
ALLOWED = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


def sniff(data: bytes) -> str | None:
    """Detect the real image type from content, ignoring whatever the client claims."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def clean_filename(name: str | None) -> str:
    base = re.sub(r"[^A-Za-z0-9._ -]", "_", (name or "photo").split("/")[-1].split("\\")[-1])
    return base.strip(" .")[:120] or "photo"


def save_upload(data: bytes, filename: str | None) -> dict:
    kind = sniff(data)
    if kind is None:
        raise HTTPException(status_code=415, detail="Upload a JPG, PNG or WebP image.")
    upload_id = "up_" + secrets.token_urlsafe(18)
    key = f"{datetime.now(timezone.utc):%Y/%m}/{upload_id}.{ALLOWED[kind]}"
    name = clean_filename(filename)
    row = (upload_id, name, kind, len(data), hashlib.sha256(data).hexdigest(), key, now_iso())
    if get_settings().database_url:
        # One atomic statement, outside tx(): a slow photo transfer must not hold the global write lock.
        with connect() as conn:
            conn.execute(
                "INSERT INTO uploads(id,filename,content_type,size,sha256,storage_key,created_at,data) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (*row, data),
            )
    else:
        get_storage().put(key, data)
        with tx() as conn:
            conn.execute(
                "INSERT INTO uploads(id,filename,content_type,size,sha256,storage_key,created_at) VALUES (?,?,?,?,?,?,?)",
                row,
            )
    return {"id": upload_id, "filename": name, "size": len(data), "contentType": kind}


@router.post("/api/uploads", status_code=201)
async def upload_photo(request: Request):
    """Body = the raw image bytes. Optional header X-Filename. Returns an id to put on the cart item."""
    limit = get_settings().max_upload_bytes
    check(f"upload:{client_ip(request)}", limit=60, window_s=600)
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise HTTPException(status_code=413, detail="That photo is larger than 8 MB.")
    data = bytearray()
    async for chunk in request.stream():  # stop reading as soon as the cap is exceeded
        data.extend(chunk)
        if len(data) > limit:
            raise HTTPException(status_code=413, detail="That photo is larger than 8 MB.")
    if not data:
        raise HTTPException(status_code=400, detail="Empty upload.")
    return await asyncio.to_thread(save_upload, bytes(data), request.headers.get("x-filename"))
