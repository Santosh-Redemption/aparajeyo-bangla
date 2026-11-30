"""How a day's run of YouTube work ends, for every step that spends quota."""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date, timedelta
from typing import Any, Literal

import psycopg

from food_youtube_index.errors import YouTubeQuotaRejected
from food_youtube_index.quota import QuotaBudgetExceeded, QuotaLedger

# A run still `running` after this long has lost its worker: the next caller takes it over.
STALE_AFTER = timedelta(minutes=30)

RunStatus = Literal["succeeded", "deferred", "failed"]
# Records the end of the run: its status, the units it took and the error, if any.
Finish = Callable[[RunStatus, int, str | None], None]

log = logging.getLogger(__name__)


@contextmanager
def metered_run(
    conn: psycopg.Connection[Any], day: date, daily_budget: int, what: str, finish: Finish
) -> Iterator[QuotaLedger]:
    """The day's quota ledger for the work inside the block, whose end is recorded by `finish`.

    Spending the day's own budget defers the rest of the work: expected, so it is not raised. Any
    other error fails the run and is raised. When YouTube itself refuses for quota, the day is
    closed, so that every later run is deferred without a call.
    """
    ledger = QuotaLedger(conn, day, daily_budget)
    try:
        yield ledger
    except QuotaBudgetExceeded:
        log.info("YouTube budget spent; %s is deferred", what)
        finish("deferred", ledger.spent, None)
        return
    except YouTubeQuotaRejected as error:
        ledger.close()
        finish("failed", ledger.spent, str(error))
        raise
    except Exception as error:
        finish("failed", ledger.spent, str(error))
        raise
    finish("succeeded", ledger.spent, None)
