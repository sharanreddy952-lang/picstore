"""Background upkeep. Run as a sidecar: python -m backend.maintenance loop
One-offs: python -m backend.maintenance [reconcile|expire|purge|backup|all]
"""
from __future__ import annotations

import logging
import sqlite3
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException

from . import orders, razorpay
from .config import get_settings
from .db import connect, init_db, tx
from .storage import get_storage

log = logging.getLogger("wraply.maintenance")


def _cutoff(**delta) -> str:
    return (datetime.now(timezone.utc) - timedelta(**delta)).replace(microsecond=0).isoformat()


def reconcile_payments() -> int:
    """Recover payments whose webhook never arrived: ask Razorpay what happened to unpaid orders."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT razorpay_order_id FROM orders WHERE status='awaiting_payment' AND razorpay_order_id IS NOT NULL "
            "AND created_at < ? AND created_at > ?", (_cutoff(minutes=3), _cutoff(days=7)),
        ).fetchall()
    fixed = 0
    for row in rows:
        rzp_id = row["razorpay_order_id"]
        try:
            captured = [p for p in razorpay.fetch_order_payments(rzp_id) if p.get("status") == "captured"]
        except (RuntimeError, HTTPException) as e:
            log.warning("reconcile skipped %s: %s", rzp_id, getattr(e, "detail", e))
            continue
        if captured:
            p = captured[0]
            result = orders.mark_paid(rzp_id, p["id"], p.get("amount"))
            log.info("reconciled %s -> %s", rzp_id, result)
            fixed += result in ("paid", "needs_review")
    return fixed


def expire_stale_orders() -> int:
    """Unpaid online orders older than ORDER_EXPIRY_HOURS stop waiting (a late payment is still honoured by mark_paid)."""
    cutoff = _cutoff(hours=get_settings().order_expiry_hours)
    with connect() as conn:
        ids = [r["id"] for r in conn.execute(
            "SELECT id FROM orders WHERE status='awaiting_payment' AND created_at < ?", (cutoff,)).fetchall()]
    for oid in ids:
        orders.mark_abandoned(oid, "expired: payment not completed")
    return len(ids)


def purge_uploads() -> dict:
    s = get_settings()
    storage = get_storage()
    removed = {"unclaimed": 0, "retention": 0}
    with connect() as conn:
        stale = conn.execute(
            "SELECT u.id, u.storage_key FROM uploads u LEFT JOIN orders o ON o.id=u.order_id "
            "WHERE u.deleted=0 AND u.created_at < ? AND (u.order_id IS NULL OR o.status IN ('awaiting_payment','payment_failed'))",
            (_cutoff(hours=s.unclaimed_upload_ttl_hours),),
        ).fetchall()
        old = conn.execute(
            "SELECT u.id, u.storage_key FROM uploads u JOIN orders o ON o.id=u.order_id "
            "WHERE u.deleted=0 AND o.status IN ('delivered','cancelled') AND o.updated_at < ?",
            (_cutoff(days=s.upload_retention_days),),
        ).fetchall()
    for kind, rows in (("unclaimed", stale), ("retention", old)):
        for r in rows:
            try:
                storage.delete(r["storage_key"])
            except OSError:
                log.exception("could not delete %s", r["id"])
                continue
            with tx() as conn:
                conn.execute("UPDATE uploads SET deleted=1 WHERE id=?", (r["id"],))
            removed[kind] += 1
    return removed


def backup_db() -> str:
    """Consistent online copy using SQLite's backup API (safe while the app is running)."""
    s = get_settings()
    if s.database_url:
        raise RuntimeError("SQLite backup is unavailable for PostgreSQL; configure and verify PostgreSQL backups separately")
    out_dir = Path(s.backup_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / f"wraply-{datetime.now(timezone.utc):%Y%m%d-%H%M%S}.db"
    src = sqlite3.connect(s.db_path)
    dst = sqlite3.connect(target)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    for old in sorted(out_dir.glob("wraply-*.db"))[:-s.backup_keep]:
        old.unlink(missing_ok=True)
    return str(target)


def _latest_backup_age_hours() -> float:
    files = sorted(Path(get_settings().backup_dir).glob("wraply-*.db"))
    if not files:
        return 1e9
    return (time.time() - files[-1].stat().st_mtime) / 3600


def run_all() -> dict:
    return {"reconciled": reconcile_payments(), "expired": expire_stale_orders(), "purged": purge_uploads()}


def loop() -> None:
    log.info("maintenance loop started")
    if get_settings().database_url:
        log.info("PostgreSQL backups must be configured and verified separately")
    last_purge = 0.0
    while True:
        try:
            log.info("reconcile/expire: %s", {"reconciled": reconcile_payments(), "expired": expire_stale_orders()})
            if time.time() - last_purge > 3600:
                log.info("purge: %s", purge_uploads())
                last_purge = time.time()
            if not get_settings().database_url and _latest_backup_age_hours() >= 24:
                log.info("backup written: %s", backup_db())
        except Exception:
            log.exception("maintenance iteration failed")
        time.sleep(300)


if __name__ == "__main__":
    from .logging_setup import configure_logging

    configure_logging()
    init_db()
    cmd = (sys.argv[1] if len(sys.argv) > 1 else "all")
    actions = {
        "reconcile": reconcile_payments, "expire": expire_stale_orders, "purge": purge_uploads,
        "backup": backup_db, "all": run_all, "loop": loop,
    }
    if cmd not in actions:
        sys.exit(f"usage: python -m backend.maintenance [{'|'.join(actions)}]")
    result = actions[cmd]()
    if result is not None:
        print(result)
