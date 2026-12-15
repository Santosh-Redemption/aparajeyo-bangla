"""PostgreSQL helpers, sync_runs tracking, and reject logging for Travel workers."""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import psycopg
from psycopg.rows import DictRow, dict_row

BST = timezone(timedelta(hours=6), name="Asia/Dhaka")


def now_bst() -> datetime:
    """Return current timezone-aware timestamp in Asia/Dhaka (+06:00)."""
    return datetime.now(BST)


def now_bst_iso() -> str:
    """Return current ISO 8601 timestamp in Asia/Dhaka (+06:00)."""
    return now_bst().isoformat(timespec="seconds")


def now_bst_ymd() -> str:
    """Return current YYYY-MM-DD date string in Asia/Dhaka (+06:00)."""
    return now_bst().strftime("%Y-%m-%d")


def stable_uuid_v4(source: str, source_id: str) -> str:
    """Generate a deterministic RFC 4122 UUID v4 from `(source, source_id)`."""
    digest = bytearray(hashlib.sha256(f"{source}:{source_id}".encode()).digest()[:16])
    digest[6] = (digest[6] & 0x0F) | 0x40
    digest[8] = (digest[8] & 0x3F) | 0x80
    return str(uuid.UUID(bytes=bytes(digest)))


def get_pg_connection(
    database_url: str, *, autocommit: bool = False
) -> psycopg.Connection[DictRow]:
    """Open a psycopg connection returning dict rows."""
    return psycopg.Connection[DictRow].connect(
        database_url, row_factory=dict_row, autocommit=autocommit
    )


def start_sync_run(
    cur: psycopg.Cursor[DictRow],
    *,
    source: str,
    dataset_version: str,
    started_at: datetime | None = None,
) -> int:
    """Insert a `running` row into `public.sync_runs` and return its integer ID."""
    ts = started_at or now_bst()
    cur.execute(
        """
        INSERT INTO public.sync_runs (source, dataset_version, imported_count, status, started_at)
        VALUES (%s, %s, 0, 'running', %s)
        RETURNING id
        """,
        (source, dataset_version, ts),
    )
    row = cur.fetchone()
    if row is None:
        raise RuntimeError("Failed to create public.sync_runs row")
    return int(row["id"])


def finish_sync_run(
    cur: psycopg.Cursor[DictRow],
    *,
    run_id: int,
    imported_count: int,
    status: str,
    dataset_version: str | None = None,
    notes: dict[str, Any] | None = None,
    finished_at: datetime | None = None,
) -> None:
    """Finalize a `public.sync_runs` record with final count, status, and notes."""
    ts = finished_at or now_bst()
    payload = json.dumps(notes or {}, ensure_ascii=False, default=str)
    if dataset_version is None:
        cur.execute(
            """
            UPDATE public.sync_runs
            SET imported_count = %s,
                status = %s,
                finished_at = %s,
                notes = %s::jsonb
            WHERE id = %s
            """,
            (imported_count, status, ts, payload, run_id),
        )
    else:
        cur.execute(
            """
            UPDATE public.sync_runs
            SET imported_count = %s,
                status = %s,
                dataset_version = %s,
                finished_at = %s,
                notes = %s::jsonb
            WHERE id = %s
            """,
            (imported_count, status, dataset_version, ts, payload, run_id),
        )


def log_travel_reject(
    cur: psycopg.Cursor[DictRow],
    *,
    run_id: int | None,
    source: str,
    source_id: str,
    reason: str,
    payload: dict[str, Any] | None = None,
) -> None:
    """Insert an audit row into `public.travel_import_rejects`."""
    cur.execute(
        """
        INSERT INTO public.travel_import_rejects (run_id, source, source_id, reason, payload)
        VALUES (%s, %s, %s, %s, %s::jsonb)
        """,
        (
            run_id,
            source,
            source_id,
            reason,
            json.dumps(payload or {}, ensure_ascii=False, default=str),
        ),
    )
