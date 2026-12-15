"""Atomic daily YouTube Data API quota ledger keyed by Asia/Dhaka date."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any, Protocol

DEFAULT_DAILY_BUDGET = 10000
DEFAULT_TRAVEL_CAP = 2500


class QuotaCursor(Protocol):
    def execute(self, query: str, params: tuple[Any, ...]) -> object:
        ...

    def fetchone(self) -> Any:
        ...


@dataclass(frozen=True)
class QuotaStatus:
    bst_date: date
    units_budget: int
    units_used: int
    travel_cap: int

    @property
    def travel_remaining(self) -> int:
        return max(0, min(self.units_budget, self.travel_cap) - self.units_used)


def try_reserve_quota(
    cur: QuotaCursor,
    bst_date: date,
    *,
    units: int = 1,
    daily_budget: int = DEFAULT_DAILY_BUDGET,
    travel_cap: int = DEFAULT_TRAVEL_CAP,
) -> bool:
    """Atomically reserve `units` quota under `LEAST(units_budget, travel_cap)`."""
    if units <= 0:
        raise ValueError("units must be positive")
    if daily_budget <= 0 or travel_cap <= 0:
        return False

    cur.execute(
        """
        INSERT INTO public.youtube_quota_ledger (bst_date, units_budget, units_used)
        VALUES (%s, %s, 0)
        ON CONFLICT (bst_date) DO NOTHING
        """,
        (bst_date, daily_budget),
    )
    cur.execute(
        """
        UPDATE public.youtube_quota_ledger
        SET units_used = units_used + %s
        WHERE bst_date = %s
          AND units_used + %s <= LEAST(units_budget, %s)
        RETURNING units_used
        """,
        (units, bst_date, units, travel_cap),
    )
    return cur.fetchone() is not None


def get_quota_status(
    cur: QuotaCursor,
    bst_date: date,
    *,
    daily_budget: int = DEFAULT_DAILY_BUDGET,
    travel_cap: int = DEFAULT_TRAVEL_CAP,
) -> QuotaStatus:
    """Return current YouTube quota consumption for `bst_date`."""
    cur.execute(
        """
        SELECT bst_date, units_budget, units_used
        FROM public.youtube_quota_ledger
        WHERE bst_date = %s
        """,
        (bst_date,),
    )
    row = cur.fetchone()
    if row is None:
        return QuotaStatus(
            bst_date=bst_date,
            units_budget=daily_budget,
            units_used=0,
            travel_cap=travel_cap,
        )
    return QuotaStatus(
        bst_date=bst_date,
        units_budget=int(row["units_budget"]),
        units_used=int(row["units_used"]),
        travel_cap=travel_cap,
    )
