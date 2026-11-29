"""The injected clock (Guide §4.1 rule 7)."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Protocol

BST = timezone(timedelta(hours=6))


class Clock(Protocol):
    def now(self) -> datetime:
        """The current time, timezone-aware."""
        ...


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(BST)


def bst_date(clock: Clock) -> date:
    """The calendar day in Bangladesh: the key of a daily run."""
    return clock.now().astimezone(BST).date()
