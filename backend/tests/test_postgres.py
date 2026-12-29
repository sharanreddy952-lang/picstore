import asyncio
import os
from contextlib import contextmanager
from pathlib import Path

import psycopg
import pytest
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import dict_row

from backend import db, maintenance, migrate_photos, orders, storage, uploads
from backend.config import get_settings

SQLITE_CONNECT = db.connect


def test_postgres_connection_requires_tls_by_default():
    options = conninfo_to_dict(db.postgres_conninfo("postgresql://user:pass@localhost/store"))
    assert options["sslmode"] == "require"
    assert options["connect_timeout"] == "10"
    assert conninfo_to_dict(db.postgres_conninfo("postgresql://localhost/store?sslmode=verify-full"))["sslmode"] == "verify-full"
    with pytest.raises(ValueError, match="PostgreSQL"):
        db.postgres_conninfo("sqlite:///store")


@pytest.fixture
def postgres(monkeypatch):
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to run PostgreSQL integration tests")
    with psycopg.connect(db.postgres_conninfo(url), autocommit=True, row_factory=dict_row) as raw:
        schema = (Path(__file__).resolve().parents[1] / "postgres_schema.sql").read_text(encoding="utf-8")
        raw.execute(schema.replace("CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE IF NOT EXISTS"))
        raw.execute("SET search_path TO pg_temp")

        @contextmanager
        def temporary_connection():
            yield db.PostgresConnection(raw)

        for module in (db, orders, uploads, migrate_photos):
            monkeypatch.setattr(module, "connect", temporary_connection)
        monkeypatch.setenv("DATABASE_URL", url)
        get_settings.cache_clear()
        storage.get_storage.cache_clear()
        yield raw


def test_postgres_stores_photo_bytes_in_uploads_table(postgres):
    saved = uploads.save_upload(b"\xff\xd8\xffphoto", "p.jpg")
    key = orders.get_upload(saved["id"])["storage_key"]
    assert bytes(postgres.execute("SELECT data FROM uploads").fetchone()["data"]) == b"\xff\xd8\xffphoto"
    assert storage.get_storage().get(key) == b"\xff\xd8\xffphoto"
    assert not (Path(get_settings().uploads_dir) / key).exists()
    storage.get_storage().delete(key)
    with pytest.raises(FileNotFoundError):
        storage.get_storage().get(key)


def test_photo_migration_keeps_order_link_and_is_repeatable(postgres, monkeypatch):
    url = os.environ["TEST_DATABASE_URL"]
    with monkeypatch.context() as local:
        local.setenv("DATABASE_URL", "")
        local.setattr(db, "connect", SQLITE_CONNECT)
        local.setattr(uploads, "connect", SQLITE_CONNECT)
        local.setattr(orders, "connect", SQLITE_CONNECT)
        get_settings.cache_clear()
        storage.get_storage.cache_clear()
        photo = uploads.save_upload(b"\xff\xd8\xfflocal", "local.jpg")
        customer = orders.Customer(name="Test", email="test@example.com", phone="9876543210", address="Test",
                                   city="Test", state="Test", postalCode="123456")
        item = orders.CartItem(cartId="product-test", id="forever-rose-message", quantity=1, uploads=[photo["id"]])
        order = orders.create_order("cod", orders.CreateOrderRequest(items=[item], customer=customer))
    monkeypatch.setenv("DATABASE_URL", url)
    get_settings.cache_clear()
    storage.get_storage.cache_clear()

    assert migrate_photos.migrate() == {"photos": 1, "orders": 1, "failed": []}
    assert migrate_photos.migrate() == {"photos": 0, "orders": 0, "failed": []}
    detail = orders.admin_order_detail(order["id"])
    assert len(detail["items"]) == 1 and len(detail["events"]) == 1
    assert detail["uploads"][0]["id"] == photo["id"]
    assert storage.get_storage().get(orders.get_upload(photo["id"])["storage_key"]) == b"\xff\xd8\xfflocal"


def test_postgres_orders_uploads_and_idempotent_webhook(postgres):
    customer = orders.Customer(name="Test", email="test@example.com", phone="9876543210", address="Test",
                               city="Test", state="Test", postalCode="123456")
    photo = uploads.save_upload(b"\xff\xd8\xfftest", "test.jpg")
    item = orders.CartItem(cartId="product-test", id="forever-rose-message", quantity=1, uploads=[photo["id"]])
    order = orders.create_order("razorpay", orders.CreateOrderRequest(items=[item], customer=customer))
    orders.attach_razorpay_order(order["id"], "test_razorpay_order")
    assert orders.mark_paid("test_razorpay_order", "test_payment", order["amount_minor"], "test_event") == "paid"
    assert orders.mark_paid("test_razorpay_order", "test_payment", order["amount_minor"], "test_event") == "duplicate_event"
    detail = orders.admin_order_detail(order["id"])
    assert detail["items"][0]["name"] == "Forever Rose Message"
    assert detail["uploads"][0]["id"] == photo["id"]
    assert orders.lookup_for_customer(order["id"], "9876543210")["status"] == "paid"


def test_postgres_transaction_rolls_back(postgres):
    with pytest.raises(RuntimeError, match="rollback"):
        with db.tx() as conn:
            db.add_handoff(conn, "customer", None, "test", "test")
            raise RuntimeError("rollback")
    assert postgres.execute("SELECT COUNT(*) AS count FROM handoffs").fetchone()["count"] == 0


def test_postgres_schema_validation_detects_missing_columns(postgres, monkeypatch):
    postgres.execute("ALTER TABLE order_items DROP COLUMN design_id")
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    get_settings.cache_clear()
    with pytest.raises(psycopg.errors.UndefinedColumn):
        db.init_db()


def test_postgres_backup_does_not_create_sqlite_copy(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    get_settings.cache_clear()
    with pytest.raises(RuntimeError, match="PostgreSQL"):
        maintenance.backup_db()


def test_postgres_checkpoint_roundtrip():
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to run PostgreSQL integration tests")

    async def run():
        from langgraph.checkpoint.base import empty_checkpoint
        from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

        async with await psycopg.AsyncConnection.connect(
            db.postgres_conninfo(url), autocommit=True, prepare_threshold=0, row_factory=dict_row
        ) as conn:
            await conn.execute("CREATE TEMP TABLE checkpoint_test_sentinel (id integer)")
            await conn.execute("SET search_path TO pg_temp")
            saver = AsyncPostgresSaver(conn)
            await saver.setup()
            checkpoint = empty_checkpoint()
            config = {"configurable": {"thread_id": "test", "checkpoint_ns": ""}}
            saved_config = await saver.aput(config, checkpoint, {}, {})
            saved = await saver.aget_tuple(saved_config)
            assert saved is not None
            assert saved.checkpoint["id"] == checkpoint["id"]

    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        runner.run(run())
