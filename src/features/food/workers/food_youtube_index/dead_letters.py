"""The `on_failure` step: work that failed for good, kept for an operator to replay."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import scalar_row
from psycopg.types.json import Jsonb

from food_shared import telemetry
from food_shared.clock import Clock


@dataclass(frozen=True)
class ReportedError:
    """A failure known only by what the workflow engine recorded of it."""

    error_class: str
    message: str


def on_failure(
    conn: psycopg.Connection[Any],
    clock: Clock,
    *,
    workflow: str,
    step: str,
    idempotency_key: str,
    payload: Mapping[str, Any],
    error: BaseException | ReportedError,
) -> None:
    """One row per failed piece of work. Failing again updates it and reopens it."""
    now = clock.now()
    if isinstance(error, BaseException):
        error = ReportedError(type(error).__name__, str(error))
    with conn.transaction():
        conn.execute(
            """
            INSERT INTO youtube_dead_letters AS d (
              workflow, step, idempotency_key, payload, error_class, error_message,
              first_failed_at, last_failed_at
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (workflow, step, idempotency_key) DO UPDATE SET
              payload = EXCLUDED.payload, error_class = EXCLUDED.error_class,
              error_message = EXCLUDED.error_message, last_failed_at = EXCLUDED.last_failed_at,
              attempts = d.attempts + 1, resolved_at = NULL
            """,
            (
                workflow,
                step,
                idempotency_key,
                Jsonb(dict(payload)),
                error.error_class,
                error.message,
                now,
                now,
            ),
        )
    telemetry.dead_letters_open(count_open(conn))


def count_open(conn: psycopg.Connection[Any]) -> int:
    """The failed pieces of work that nobody has resolved."""
    with conn.transaction(), conn.cursor(row_factory=scalar_row) as cur:
        cur.execute("SELECT count(*) FROM youtube_dead_letters WHERE resolved_at IS NULL")
        return int(cur.fetchone() or 0)
