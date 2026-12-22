"""A pooler closes a connection left idle while the websites are read five seconds apart, so the
menu run reads every page before it opens its database connection."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from food_menu_sync import sync
from food_menu_sync.allowlist import DEFAULT_ALLOWLIST, load_allowlist
from food_poi_import.chain_scraper import FixtureTransport

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "menus"


class _Connected(Exception):
    """Stops the run where it would start writing."""


class _Recording(httpx.BaseTransport):
    def __init__(self, events: list[str]) -> None:
        self._inner = FixtureTransport(FIXTURES)
        self._events = events

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        self._events.append(f"GET {request.url.host}{request.url.path}")
        return self._inner.handle_request(request)


def test_the_run_reads_every_page_before_it_connects_to_the_database(monkeypatch):
    events: list[str] = []
    sources = tuple(s for s in load_allowlist(DEFAULT_ALLOWLIST) if s.feed in {"herfy", "sargaam"})
    menus = sync.MenuInput(sources, transport=lambda: _Recording(events), sleep=lambda _s: None)
    monkeypatch.setattr(sync, "locate_menus", lambda _env: menus)

    def connect(_url: str) -> None:
        events.append("connect")
        raise _Connected

    monkeypatch.setattr(sync, "get_pg_connection", connect)

    with pytest.raises(_Connected):
        sync.run_configured_sync({"DATABASE_URL": "postgresql://x", "VALKEY_URL": "redis://x"})

    assert events[-1] == "connect"
    assert events.count("connect") == 1
    assert any("herfybd.com" in e for e in events)
    assert any("sargaam" in e for e in events)
