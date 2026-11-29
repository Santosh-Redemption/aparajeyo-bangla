"""The `on_failure` step: work that failed for good, kept for an operator to replay."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from food_shared.clock import Clock


def on_failure(
    conn: psycopg.Connection[Any],
    clock: Clock,
    *,
    workflow: str,
    step: str,
    idempotency_key: str,
    payload: Mapping[str, Any],
    error: BaseException,
) -> None:
    """One row per failed piece of work. Failing again updates it and reopens it."""
    now = clock.now()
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
                type(error).__name__,
                str(error),
                now,
                now,
            ),
        )
