"""The `on_failure` step: work that failed for good, kept for an operator to replay."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from food_shared.clock import Clock


@dataclass(frozen=True)
class ReportedError:
    """A failure known only by what the workflow engine recorded of it."""

    error_class: str
    message: str


def record_dead_letter(
    database_url: str,
    clock: Clock,
    *,
    workflow: str,
    step: str,
    idempotency_key: str,
    payload: Mapping[str, Any],
    errors: Mapping[str, str],
) -> None:
    """`on_failure` for the workflow engine, which hands over each failed task's error as text:
    `ClassName: message` followed by the traceback."""
    text = "\n".join(errors.values())
    header = text.split("\n", 1)[0]
    error_class, separator, message = header.partition(": ")
    reported = (
        ReportedError(error_class, message) if separator else ReportedError("Unknown", header)
    )
    with psycopg.connect(database_url, autocommit=True) as conn:
        on_failure(
            conn,
            clock,
            workflow=workflow,
            step=step,
            idempotency_key=idempotency_key,
            payload=payload,
            error=reported,
        )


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
