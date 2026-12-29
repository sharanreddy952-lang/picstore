"""Photo storage behind a tiny interface: PostgreSQL when DATABASE_URL is set, otherwise a persistent volume.

To move to S3/R2 later, implement put/get/delete with the same signatures and return it from get_storage().
"""
from __future__ import annotations

import os
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Protocol

from . import db
from .config import get_settings


class Storage(Protocol):
    def put(self, key: str, data: bytes) -> None: ...
    def get(self, key: str) -> bytes: ...
    def delete(self, key: str) -> None: ...
    def check(self) -> None: ...


class LocalStorage:
    def __init__(self, root: str):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        path = (self.root / key).resolve()
        if self.root not in path.parents:  # defence in depth against path traversal
            raise ValueError("invalid storage key")
        return path

    def put(self, key: str, data: bytes) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=path.parent)
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(data)
            os.replace(tmp, path)  # atomic: readers never see a partial file
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise

    def get(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)

    def check(self) -> None:
        probe = self.root / ".healthcheck"
        probe.write_bytes(b"ok")
        probe.unlink()


class PostgresStorage:
    """Photo bytes live in uploads.data; the uploads row must exist before put()."""

    def put(self, key: str, data: bytes) -> None:
        with db.connect() as conn:
            if not conn.execute("UPDATE uploads SET data=? WHERE storage_key=?", (data, key)).rowcount:
                raise FileNotFoundError(key)

    def get(self, key: str) -> bytes:
        with db.connect() as conn:
            row = conn.execute("SELECT data FROM uploads WHERE storage_key=?", (key,)).fetchone()
        if row is None or row["data"] is None:
            raise FileNotFoundError(key)
        return bytes(row["data"])

    def delete(self, key: str) -> None:
        with db.connect() as conn:
            conn.execute("UPDATE uploads SET data=NULL WHERE storage_key=?", (key,))

    def check(self) -> None:
        with db.connect() as conn:
            conn.execute("SELECT data FROM uploads WHERE 1=0")


@lru_cache
def get_storage() -> Storage:
    settings = get_settings()
    return PostgresStorage() if settings.database_url else LocalStorage(settings.uploads_dir)
