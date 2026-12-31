"""Environment-driven settings for the Wraply backend."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR.parent / ".env")


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default)


def _bool(name: str, default: bool) -> bool:
    return _env(name, "1" if default else "0").strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    env: str = field(default_factory=lambda: _env("APP_ENV", "development").lower())  # development | production
    trust_proxy: bool = field(default_factory=lambda: _bool("TRUST_PROXY", False))  # honour X-Forwarded-For
    log_json: bool = field(default_factory=lambda: _bool("LOG_JSON", _env("APP_ENV", "development").lower() == "production"))
    log_level: str = field(default_factory=lambda: _env("LOG_LEVEL", "INFO").upper())

    uploads_dir: str = field(default_factory=lambda: _env("UPLOADS_DIR", str(BASE_DIR / "data" / "uploads")))
    max_upload_bytes: int = field(default_factory=lambda: int(_env("MAX_UPLOAD_BYTES", str(8 * 1024 * 1024))))
    require_photos: bool = field(default_factory=lambda: _bool("REQUIRE_PHOTOS", True))
    unclaimed_upload_ttl_hours: int = field(default_factory=lambda: int(_env("UNCLAIMED_UPLOAD_TTL_HOURS", "48")))
    upload_retention_days: int = field(default_factory=lambda: int(_env("UPLOAD_RETENTION_DAYS", "180")))
    order_expiry_hours: int = field(default_factory=lambda: int(_env("ORDER_EXPIRY_HOURS", "24")))
    backup_dir: str = field(default_factory=lambda: _env("BACKUP_DIR", str(BASE_DIR / "data" / "backups")))
    backup_keep: int = field(default_factory=lambda: int(_env("BACKUP_KEEP", "14")))
    agent_daily_turn_cap: int = field(default_factory=lambda: int(_env("AGENT_DAILY_TURN_CAP", "5000")))
    agent_max_tokens: int = field(default_factory=lambda: int(_env("AGENT_MAX_TOKENS", "2000")))

    allowed_origins: list[str] = field(default_factory=lambda: [
        o.strip()
        for o in _env("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
        if o.strip()
    ])
    db_path: str = field(default_factory=lambda: _env("WRAPLY_DB_PATH", str(BASE_DIR / "data" / "wraply.db")))
    database_url: str = field(default_factory=lambda: _env("DATABASE_URL").strip(), repr=False)
    checkpoint_path: str = field(default_factory=lambda: _env("AGENT_CHECKPOINT_PATH", str(BASE_DIR / "data" / "agent.db")))

    razorpay_key_id: str = field(default_factory=lambda: _env("RAZORPAY_KEY_ID"))
    razorpay_key_secret: str = field(default_factory=lambda: _env("RAZORPAY_KEY_SECRET"))
    razorpay_webhook_secret: str = field(default_factory=lambda: _env("RAZORPAY_WEBHOOK_SECRET"))

    admin_token: str = field(default_factory=lambda: _env("ADMIN_TOKEN"))  # empty = admin API disabled
    auth_secret: str = field(default_factory=lambda: _env("AUTH_SECRET"), repr=False)
    auth_public_url: str = field(default_factory=lambda: _env("AUTH_PUBLIC_URL", "http://localhost:5173").rstrip("/"))
    google_client_id: str = field(default_factory=lambda: _env("GOOGLE_CLIENT_ID"))
    google_client_secret: str = field(default_factory=lambda: _env("GOOGLE_CLIENT_SECRET"), repr=False)
    microsoft_client_id: str = field(default_factory=lambda: _env("MICROSOFT_CLIENT_ID"))
    microsoft_client_secret: str = field(default_factory=lambda: _env("MICROSOFT_CLIENT_SECRET"), repr=False)

    agent_model: str = field(default_factory=lambda: _env("AGENT_MODEL", "gpt-6.2-sol").removeprefix("openai:"))
    agent_max_steps: int = field(default_factory=lambda: int(_env("AGENT_MAX_STEPS", "14")))
    agent_max_history: int = field(default_factory=lambda: int(_env("AGENT_MAX_HISTORY_MESSAGES", "30")))
    agent_tool_timeout: float = field(default_factory=lambda: float(_env("AGENT_TOOL_TIMEOUT", "10")))
    openai_api_key: str = field(default_factory=lambda: _env("OPENAI_API_KEY") or _env("OPEN_AI_KEY"))
    openai_image_model: str = field(default_factory=lambda: _env("OPENAI_IMAGE_MODEL", "gpt-image-2.6-flare").removeprefix("openai:"))
    openai_image_quality: str = field(default_factory=lambda: _env("OPENAI_IMAGE_QUALITY", "low"))
    openai_image_daily_cap: int = field(default_factory=lambda: int(_env("OPENAI_IMAGE_DAILY_CAP", "20")))

    support_phone: str = field(default_factory=lambda: _env("SUPPORT_PHONE", "+91 98863 04131"))
    support_email: str = field(default_factory=lambda: _env("SUPPORT_EMAIL", "hello@wraply.com"))


@lru_cache
def get_settings() -> Settings:
    return Settings()


def production_problems(s: Settings) -> list[str]:
    """Misconfigurations that must stop the server from starting in production."""
    problems = []
    if not (s.razorpay_key_id and s.razorpay_key_secret):
        problems.append("RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set")
    if len(s.razorpay_webhook_secret) < 16:
        problems.append("RAZORPAY_WEBHOOK_SECRET must be set (16+ characters)")
    if len(s.admin_token) < 24:
        problems.append("ADMIN_TOKEN must be set (24+ characters) so orders can be managed")
    if not s.trust_proxy:
        problems.append("TRUST_PROXY must be 1 when running behind nginx/a load balancer (client IPs and rate limits)")
    if len(s.auth_secret) < 32:
        problems.append("AUTH_SECRET must be set (32+ characters)")
    if not s.auth_public_url.startswith("https://"):
        problems.append("AUTH_PUBLIC_URL must use HTTPS in production")
    bad_origins = [o for o in s.allowed_origins if o == "*" or "localhost" in o or "127.0.0.1" in o]
    if bad_origins:
        problems.append(f"ALLOWED_ORIGINS contains development origins: {bad_origins}")
    return problems
