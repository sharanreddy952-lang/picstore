import os
from contextlib import contextmanager

from backend import storage
from backend.config import get_settings


@contextmanager
def env_override(**values):
    """Temporarily change environment settings (and refresh cached Settings)."""
    old = {k: os.environ.get(k) for k in values}
    os.environ.update({k: str(v) for k, v in values.items()})
    get_settings.cache_clear(); storage.get_storage.cache_clear()
    try:
        yield
    finally:
        for k, v in old.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        get_settings.cache_clear(); storage.get_storage.cache_clear()
