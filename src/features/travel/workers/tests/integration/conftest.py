"""Skip live Docker integration tests cleanly when local Docker Postgres is unavailable."""

from __future__ import annotations

import os

import psycopg
import pytest


@pytest.fixture(autouse=True)
def _require_live_test_db() -> None:
    if os.environ.get("TRAVEL_REQUIRE_INTEGRATION") == "1" or os.environ.get("CI") == "true":
        return

    pg_url = os.environ.get(
        "TRAVEL_TEST_PG_URL",
        "postgresql://travel@127.0.0.1:55434/postgres?sslmode=disable",
    )
    try:
        with psycopg.Connection.connect(pg_url, connect_timeout=1):
            return
    except psycopg.OperationalError as exc:
        pytest.skip(f"Docker/PostGIS test DB unavailable ({exc})")
