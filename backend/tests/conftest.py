import pytest

from backend import storage
from backend.config import get_settings
from backend.db import init_db


@pytest.fixture(autouse=True)
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("WRAPLY_DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setenv("UPLOADS_DIR", str(tmp_path / "uploads"))
    monkeypatch.setenv("BACKUP_DIR", str(tmp_path / "backups"))
    monkeypatch.setenv("REQUIRE_PHOTOS", "0")  # tests that need enforcement turn it on explicitly
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_x")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "secret")
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", "whsec")
    get_settings.cache_clear()
    storage.get_storage.cache_clear()
    init_db()
    yield
    get_settings.cache_clear()
    storage.get_storage.cache_clear()
