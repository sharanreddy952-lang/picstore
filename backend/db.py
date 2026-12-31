"""Business data persistence for SQLite and PostgreSQL."""
from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

import psycopg
from psycopg.conninfo import conninfo_to_dict, make_conninfo
from psycopg.rows import dict_row

from .config import get_settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY,                       -- public order number, also the Razorpay receipt
  method TEXT NOT NULL,                      -- razorpay | cod
  status TEXT NOT NULL,                      -- awaiting_payment | paid | cod_confirmed | payment_failed
                                             -- | needs_review | processing | shipped | delivered | cancelled
  status_note TEXT,
  razorpay_order_id TEXT UNIQUE,
  payment_id TEXT,
  amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  customer_name TEXT, customer_email TEXT, customer_phone TEXT,
  address_json TEXT,
  carrier TEXT, tracking_id TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(customer_phone);
CREATE TABLE IF NOT EXISTS order_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id),
  product_id TEXT NOT NULL, cart_id TEXT NOT NULL, name TEXT NOT NULL,
  quantity INTEGER NOT NULL, unit_price INTEGER NOT NULL,
  details TEXT,                              -- personalization text entered by the customer
  design_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
CREATE TABLE IF NOT EXISTS order_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id),
  status TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_order ON order_events(order_id);
CREATE TABLE IF NOT EXISTS uploads(
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL, content_type TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  order_id TEXT REFERENCES orders(id),       -- NULL until attached to an order at checkout
  item_cart_id TEXT,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_uploads_order ON uploads(order_id);
CREATE TABLE IF NOT EXISTS webhook_events(
  event_id TEXT PRIMARY KEY, received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS handoffs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,                      -- agent | payments | customer
  reference TEXT, reason TEXT NOT NULL, summary TEXT,
  created_at TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS auth_users(
  id TEXT PRIMARY KEY, email TEXT NOT NULL, full_name TEXT NOT NULL,
  password_hash TEXT, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_users_password_email
  ON auth_users(email) WHERE password_hash IS NOT NULL;
CREATE TABLE IF NOT EXISTS auth_identities(
  provider TEXT NOT NULL, subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES auth_users(id),
  PRIMARY KEY(provider, subject)
);
CREATE TABLE IF NOT EXISTS auth_sessions(
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES auth_users(id),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_users(
  user_id TEXT PRIMARY KEY REFERENCES auth_users(id)
);
CREATE TABLE IF NOT EXISTS carts(
  id TEXT PRIMARY KEY, user_id TEXT UNIQUE REFERENCES auth_users(id),
  guest_token_hash TEXT UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  CHECK ((user_id IS NULL) != (guest_token_hash IS NULL))
);
CREATE TABLE IF NOT EXISTS cart_items(
  cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL, item_json TEXT NOT NULL,
  PRIMARY KEY(cart_id, item_id)
);
CREATE TABLE IF NOT EXISTS cart_imports(
  import_id TEXT PRIMARY KEY, cart_id TEXT NOT NULL REFERENCES carts(id)
);
"""


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def postgres_conninfo(url: str) -> str:
    if not url.startswith(("postgresql://", "postgres://")):
        raise ValueError("DATABASE_URL must be a PostgreSQL connection URL")
    options = conninfo_to_dict(url)
    options.setdefault("sslmode", "require")
    options.setdefault("connect_timeout", "10")
    return make_conninfo(**options)


class PostgresConnection:
    def __init__(self, conn: psycopg.Connection):
        self.conn = conn

    def execute(self, sql: str, params: tuple = ()):
        return self.conn.execute(sql.replace("?", "%s"), params)

    def executemany(self, sql: str, params):
        cursor = self.conn.cursor()
        cursor.executemany(sql.replace("?", "%s"), params)
        return cursor


Connection = sqlite3.Connection | PostgresConnection


@contextmanager
def connect() -> Iterator[Connection]:
    settings = get_settings()
    if settings.database_url:
        from .database import engine

        pooled = engine.raw_connection()
        pg = pooled.driver_connection
        row_factory = pg.row_factory
        try:
            pg.autocommit, pg.row_factory = True, dict_row
            yield PostgresConnection(pg)
        finally:
            # Hand the connection back the way SQLAlchemy sessions expect it.
            if not pg.closed:
                pg.autocommit, pg.row_factory = False, row_factory
            pooled.close()
        return
    conn = sqlite3.connect(settings.db_path, timeout=10, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def tx() -> Iterator[Connection]:
    with connect() as conn:
        if isinstance(conn, PostgresConnection):
            conn.execute("BEGIN")
        else:
            conn.execute("BEGIN IMMEDIATE")
        try:
            if isinstance(conn, PostgresConnection):
                # Match SQLite's serialized writes across API and maintenance processes.
                conn.execute("SELECT pg_advisory_xact_lock(82737783449435)")
            yield conn
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise


def init_db() -> None:
    settings = get_settings()
    if settings.database_url:
        # PostgreSQL schema is provisioned separately using postgres_schema.sql.
        with connect() as conn:
            for table, columns in (
                ("orders", "id,method,status,status_note,razorpay_order_id,payment_id,amount_minor,currency,"
                 "customer_name,customer_email,customer_phone,address_json,carrier,tracking_id,created_at,updated_at"),
                ("order_items", "id,order_id,product_id,cart_id,name,quantity,unit_price,details,design_id"),
                ("order_events", "id,order_id,status,note,created_at"),
                ("uploads", "id,filename,content_type,size,sha256,storage_key,order_id,item_cart_id,deleted,created_at,data"),
                ("webhook_events", "event_id,received_at"),
                ("handoffs", "id,source,reference,reason,summary,created_at,resolved"),
                ("auth_users", "id,email,full_name,password_hash,created_at"),
                ("auth_identities", "provider,subject,user_id"),
                ("auth_sessions", "token_hash,user_id,expires_at"),
                ("admin_users", "user_id"),
                ("carts", "id,user_id,guest_token_hash,created_at,updated_at,version"),
                ("cart_items", "cart_id,item_id,item_json"),
                ("cart_imports", "import_id,cart_id"),
            ):
                conn.execute(f"SELECT {columns} FROM {table} WHERE 1=0")
        return
    Path(settings.db_path).parent.mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        conn.executescript(SCHEMA)
        columns = {row["name"] for row in conn.execute("PRAGMA table_info(order_items)")}
        if "design_id" not in columns:
            conn.execute("ALTER TABLE order_items ADD COLUMN design_id TEXT")


def add_handoff(conn: Connection, source: str, reference: str | None, reason: str, summary: str) -> None:
    conn.execute(
        "INSERT INTO handoffs(source,reference,reason,summary,created_at) VALUES (?,?,?,?,?)",
        (source, reference, reason, summary[:4000], now_iso()),
    )
