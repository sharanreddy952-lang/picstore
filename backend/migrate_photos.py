"""Copy local photos into PostgreSQL uploads.data. Safe to re-run; local files and SQLite are not modified.

    python -m backend.migrate_photos

Orders that own a migrated photo are copied too (with items, events and handoffs), so the link is kept.
"""
from __future__ import annotations

import hashlib
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

from .config import get_settings
from .db import Connection, connect, init_db, tx
from .storage import LocalStorage

ORDER_COLUMNS = ("id,method,status,status_note,razorpay_order_id,payment_id,amount_minor,currency,customer_name,"
                 "customer_email,customer_phone,address_json,carrier,tracking_id,created_at,updated_at")
CHILD_TABLES = (
    ("order_items", "order_id", "order_id,product_id,cart_id,name,quantity,unit_price,details,design_id"),
    ("order_events", "order_id", "order_id,status,note,created_at"),
    ("handoffs", "reference", "source,reference,reason,summary,created_at,resolved"),
)
UPLOAD_COLUMNS = "id,filename,content_type,size,sha256,storage_key,order_id,item_cart_id,deleted,created_at"


def _insert(conn: Connection, table: str, columns: str, row, suffix: str = ""):
    names = columns.split(",")
    marks = ",".join("?" * len(names))
    return conn.execute(f"INSERT INTO {table}({columns}) VALUES ({marks}) {suffix}", tuple(row[n] for n in names))


def _copy_order(source: sqlite3.Connection, conn: Connection, order_id: str) -> bool:
    order = source.execute("SELECT * FROM orders WHERE id=?", (order_id,)).fetchone()
    if not _insert(conn, "orders", ORDER_COLUMNS, order, "ON CONFLICT(id) DO NOTHING").rowcount:
        return False
    for table, key, columns in CHILD_TABLES:
        for row in source.execute(f"SELECT * FROM {table} WHERE {key}=? ORDER BY id", (order_id,)):
            _insert(conn, table, columns, row)
    return True


def _read_verified(files: LocalStorage, row) -> bytes | None:
    try:
        data = files.get(row["storage_key"])
    except FileNotFoundError:
        return None
    return data if hashlib.sha256(data).hexdigest() == row["sha256"] else None


def migrate() -> dict:
    settings = get_settings()
    if not settings.database_url:
        raise RuntimeError("DATABASE_URL must be set")
    init_db()
    files = LocalStorage(settings.uploads_dir)
    result = {"photos": 0, "orders": 0, "failed": []}

    if Path(settings.db_path).exists():
        with closing(sqlite3.connect(f"{Path(settings.db_path).resolve().as_uri()}?mode=ro", uri=True)) as source:
            source.row_factory = sqlite3.Row
            for row in source.execute("SELECT * FROM uploads ORDER BY created_at").fetchall():
                data = None if row["deleted"] else _read_verified(files, row)
                if data is None and not row["deleted"]:
                    result["failed"].append(row["id"])
                    continue
                with tx() as conn:
                    if row["order_id"]:
                        result["orders"] += _copy_order(source, conn, row["order_id"])
                    values = {**dict(row), "data": data}
                    # Only fill in missing bytes: never undo changes (or a purge) made in PostgreSQL.
                    changed = _insert(
                        conn, "uploads", UPLOAD_COLUMNS + ",data", values,
                        "ON CONFLICT(id) DO UPDATE SET data=excluded.data "
                        "WHERE uploads.data IS NULL AND uploads.deleted=0 AND excluded.data IS NOT NULL",
                    ).rowcount
                    result["photos"] += bool(changed and data is not None)

    # Photos uploaded after switching to PostgreSQL, while bytes were still written to disk.
    with connect() as conn:
        pending = conn.execute("SELECT id,storage_key,sha256 FROM uploads WHERE data IS NULL AND deleted=0").fetchall()
    for row in pending:
        data = _read_verified(files, row)
        if data is None:
            if row["id"] not in result["failed"]:
                result["failed"].append(row["id"])
            continue
        with connect() as conn:
            conn.execute("UPDATE uploads SET data=? WHERE id=?", (data, row["id"]))
        result["photos"] += 1
    return result


if __name__ == "__main__":
    outcome = migrate()
    print(outcome)
    if outcome["failed"]:
        sys.exit("Some photos are missing or do not match their checksum; see 'failed'.")
