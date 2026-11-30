"""Warms the API's cache by requesting the pins it serves: the featured set and every district.

The API builds and stores each response itself, so a warmed entry is identical to a computed one.
`food-cache-warm` reads FOOD_API_BASE_URL and GEO_CODES_PATH.
"""

from __future__ import annotations

import json
import os
from collections.abc import Mapping
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import httpx

from food_shared import telemetry
from food_shared.config import district_ids, load_env_files, load_geo_codes, require

PINS_PATH = "/api/v1/pins"
CONCURRENCY = 4


def warm(api_base_url: str, districts: list[str]) -> dict[str, Any]:
    """Every request is attempted; a failed one then raises."""
    queries = [{"overlay": "food"}] + [
        {"overlay": "food", "district_id": district_id} for district_id in districts
    ]
    with httpx.Client(base_url=api_base_url, timeout=30.0) as client:

        def request(query: dict[str, str]) -> None:
            client.get(PINS_PATH, params=query).raise_for_status()

        with ThreadPoolExecutor(max_workers=CONCURRENCY) as pool:
            list(pool.map(request, queries))
    return {"status": "warmed", "districts_warmed": len(districts)}


def run_configured_warm(env: Mapping[str, str]) -> dict[str, Any]:
    """Warms the API at FOOD_API_BASE_URL for the districts of GEO_CODES_PATH."""
    (api_base_url,) = require(env, "FOOD_API_BASE_URL")
    return warm(api_base_url, district_ids(load_geo_codes(env)))


def main() -> None:
    load_env_files()
    telemetry.configure_from_env(os.environ)
    print(json.dumps(run_configured_warm(os.environ)))


if __name__ == "__main__":
    main()
