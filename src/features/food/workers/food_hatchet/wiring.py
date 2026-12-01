"""What the workflow declarations need besides the step functions: the services a step works with,
and the two halves of how a failure crosses Hatchet.

Hatchet hands an `on_failure` task each failed task's error as text, `ClassName: message` followed
by the traceback. `classified` raises Hatchet's NonRetryableException under the name of the step's
own exception, and `record_dead_letter` reads that name back.
"""

from __future__ import annotations

import functools
import logging
import os
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any

import psycopg
import sentry_sdk
from hatchet_sdk import NonRetryableException
from valkey import Valkey

from food_shared import telemetry
from food_shared.clock import Clock
from food_shared.config import YouTubeConfig, load_youtube_config
from food_shared.db import get_pg_connection
from food_shared.probes import import_reject_ratio, oldest_video_verification_days
from food_youtube_index import errors
from food_youtube_index.client import HttpxYouTubeClient, YouTubeClient
from food_youtube_index.dead_letters import ReportedError, count_open, on_failure

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Services:
    config: YouTubeConfig
    conn: psycopg.Connection[Any]  # in autocommit: every step opens its own transactions
    valkey: Valkey
    youtube: YouTubeClient


@contextmanager
def youtube_services() -> Iterator[Services]:
    """The configuration and what the YouTube steps work with, for the length of one task."""
    config = load_youtube_config(os.environ)
    with (
        get_pg_connection(config.database_url, autocommit=True) as conn,
        Valkey.from_url(config.valkey_url) as valkey,
        HttpxYouTubeClient(config.api_key) as youtube,
    ):
        yield Services(config, conn, valkey, youtube)


def classified[**P, R](step: Callable[P, R]) -> Callable[P, R]:
    """Tells Hatchet which failures a retry cannot help, keeping the failure's class name."""

    @functools.wraps(step)
    def run(*args: P.args, **kwargs: P.kwargs) -> R:
        try:
            return step(*args, **kwargs)
        except errors.NonRetryableException as error:
            permanent: type[Exception] = type(type(error).__name__, (NonRetryableException,), {})
            raise permanent(str(error)) from error

    return run


def reported[**P, R](step: Callable[P, R]) -> Callable[P, R]:
    """Sends a step's exception to Sentry, then raises it: Hatchet only records its text."""

    @functools.wraps(step)
    def run(*args: P.args, **kwargs: P.kwargs) -> R:
        try:
            return step(*args, **kwargs)
        except Exception as error:
            sentry_sdk.capture_exception(error)
            raise

    return run


def concludes[**P, R](workflow: str) -> Callable[[Callable[P, R]], Callable[P, R]]:
    """Marks a workflow's last step: once it returns, the run counts as succeeded."""

    def decorate(step: Callable[P, R]) -> Callable[P, R]:
        @functools.wraps(step)
        def run(*args: P.args, **kwargs: P.kwargs) -> R:
            result = step(*args, **kwargs)
            telemetry.worker_run(workflow, "succeeded")
            return result

        return run

    return decorate


def _reported(error: str) -> ReportedError:
    header = error.split("\n", 1)[0]
    error_class, separator, message = header.partition(": ")
    if separator:
        return ReportedError(error_class, message)
    log.warning("food_dead_letters_unparsed_total +1: %r", header)
    return ReportedError("Unknown", header)


def open_dead_letters(database_url: str) -> int:
    with get_pg_connection(database_url, autocommit=True) as conn:
        return count_open(conn)


def watch_database_probes(database_url: str) -> None:
    """Sends the two database probes of Guide §10.3 with the other signals."""

    def probe[T](read: Callable[[psycopg.Connection[Any]], T]) -> Callable[[], T]:
        def run() -> T:
            with get_pg_connection(database_url, autocommit=True) as conn:
                return read(conn)

        return run

    telemetry.watch_database_probes(
        probe(oldest_video_verification_days), probe(import_reject_ratio)
    )


def record_dead_letter(
    database_url: str,
    clock: Clock,
    *,
    workflow: str,
    step: str,
    idempotency_key: str,
    payload: Mapping[str, Any],
    error: str,
) -> None:
    """`on_failure` for the error text that Hatchet reports for a failed task."""
    with get_pg_connection(database_url, autocommit=True) as conn:
        on_failure(
            conn,
            clock,
            workflow=workflow,
            step=step,
            idempotency_key=idempotency_key,
            payload=payload,
            error=_reported(error),
        )
