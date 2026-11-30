"""What the compliance sweeps (Guide §10 Slices 4.6 and 4.7) share: the running stack and every
response it can give for pins and details.

The sweeps need a stack loaded by scripts/load-perf-dataset.sh:
  FOOD_API_BASE_URL       the running Food API
  FOOD_PERF_DATABASE_URL  the database that API reads. Not DATABASE_URL: the local env files fill
                          that one with the development database.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import httpx
import psycopg
from psycopg.rows import dict_row

from food_shared.config import district_ids, load_geo_codes

CONCURRENCY = 8


def active_places(database_url: str) -> list[dict[str, Any]]:
    """The places the API shows."""
    with psycopg.connect(database_url, row_factory=dict_row) as conn:
        return conn.execute(
            "SELECT id::text AS id, source, source_license FROM places"
            " WHERE overlay_type = 'food' AND is_active AND NOT is_hidden ORDER BY id"
        ).fetchall()


def pins_queries() -> list[dict[str, str]]:
    """The featured set and all 64 districts."""
    districts = district_ids(load_geo_codes({"GEO_CODES_PATH": "data/geo_codes.v03.json"}))
    return [{"overlay": "food"}] + [
        {"overlay": "food", "district_id": district} for district in districts
    ]


def _fetch_all[T](
    api_base_url: str, requests: list[T], send: Callable[[httpx.Client, T], httpx.Response]
) -> Iterator[tuple[T, httpx.Response]]:
    with httpx.Client(base_url=api_base_url, timeout=30.0) as client:

        def fetch(request: T) -> tuple[T, httpx.Response]:
            return request, send(client, request).raise_for_status()

        with ThreadPoolExecutor(max_workers=CONCURRENCY) as pool:
            yield from pool.map(fetch, requests)


def all_pins(api_base_url: str) -> Iterator[tuple[dict[str, str], httpx.Response]]:
    return _fetch_all(
        api_base_url, pins_queries(), lambda client, q: client.get("/api/v1/pins", params=q)
    )


def all_details(
    api_base_url: str, places: list[dict[str, Any]]
) -> Iterator[tuple[dict[str, Any], httpx.Response]]:
    return _fetch_all(
        api_base_url, places, lambda client, p: client.get(f"/api/v1/pins/food/{p['id']}")
    )
