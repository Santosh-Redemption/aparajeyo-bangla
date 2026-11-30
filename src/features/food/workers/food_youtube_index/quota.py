"""The daily YouTube quota ledger, shared by every worker step that calls the API."""

from __future__ import annotations

import logging
from datetime import date
from typing import Any, Literal

import psycopg

from food_shared import telemetry

Call = Literal["playlistItems.list", "videos.list"]  # one unit each

log = logging.getLogger(__name__)


class QuotaBudgetExceeded(RuntimeError):
    """The day's own budget is spent. Expected: the work is deferred to another day."""


class QuotaLedger:
    """`conn` must not be in a transaction: each unit is committed as it is taken."""

    def __init__(self, conn: psycopg.Connection[Any], bst_date: date, budget: int) -> None:
        self._conn = conn
        self._bst_date = bst_date
        self._budget = budget
        self.spent = 0  # units taken through this instance

    def open(self) -> None:
        """Records the day's budget, unless the day already has one."""
        with self._conn.transaction():
            self._insert_budget()

    def _insert_budget(self) -> None:
        self._conn.execute(
            "INSERT INTO youtube_quota_ledger (bst_date, units_budget) VALUES (%s, %s)"
            " ON CONFLICT (bst_date) DO NOTHING",
            (self._bst_date, self._budget),
        )

    def reserve(self, call: Call) -> None:
        """Takes one unit before a call, or raises QuotaBudgetExceeded."""
        with self._conn.transaction():
            self._insert_budget()
            reserved = self._conn.execute(
                "UPDATE youtube_quota_ledger SET units_used = units_used + 1"
                " WHERE bst_date = %s AND units_used + 1 <= units_budget"
                " RETURNING units_used",
                (self._bst_date,),
            ).fetchone()
        if reserved is None:
            raise QuotaBudgetExceeded(f"YouTube quota budget for {self._bst_date} is spent")
        self.spent += 1
        telemetry.youtube_unit_used(call)
        log.info('food_youtube_units_used_total{call="%s"} +1', call)

    def close(self) -> None:
        """Allows no more units today. The count of those used stays as it is."""
        with self._conn.transaction():
            self._conn.execute(
                "UPDATE youtube_quota_ledger SET units_budget = units_used WHERE bst_date = %s",
                (self._bst_date,),
            )
