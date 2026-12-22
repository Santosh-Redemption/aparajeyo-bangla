"""The roman backfill of community dish names (v0.9, spec §8.3, D2).

The API writes a light `dish_name_norm` when a guest reports a price, and no `dish_name_roman`
(that key comes from this package's Python transliteration). This step fills it, so that a new
Bangla dish name is searchable in Banglish within a day. It reads no price, fetches nothing from
the network, needs no FOOD_MENUS_LIVE, and runs as the least-privilege food_worker role.
"""

from __future__ import annotations

import json
import logging
import os
from collections.abc import Mapping
from typing import Any

import psycopg
from valkey import Valkey

from food_shared import telemetry
from food_shared.bangla_norm import match_keys, normalize_text
from food_shared.cache import bump_community_menu_epoch
from food_shared.config import load_env_files, require
from food_shared.db import get_pg_connection

log = logging.getLogger(__name__)

BATCH = 2000


def backfill_community_dish_keys(conn: psycopg.Connection[Any], *, limit: int = BATCH) -> int:
    """Writes `dish_name_norm` and `dish_name_roman` for up to `limit` rows that have a norm and no
    roman key, oldest first, and returns how many it changed. Nothing else is written, and a row
    that was erased or deleted after it was read stays erased."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "SELECT id::text AS id, coalesce(dish_name_bn, dish_name_en) AS name"
            " FROM ugc.community_dish_prices"
            " WHERE dish_name_roman IS NULL AND dish_name_norm IS NOT NULL"
            " AND deleted_at IS NULL AND purged_at IS NULL"
            " ORDER BY created_at, id LIMIT %s",
            (limit,),
        )
        found = cur.fetchall()
        changed = 0
        for row in found:
            name = str(row["name"])
            cur.execute(
                "UPDATE ugc.community_dish_prices SET dish_name_norm = %s, dish_name_roman = %s"
                " WHERE id = %s AND dish_name_roman IS NULL AND dish_name_norm IS NOT NULL"
                " AND deleted_at IS NULL AND purged_at IS NULL",
                (normalize_text(name), match_keys(name)[1], row["id"]),
            )
            changed += cur.rowcount
    return changed


def run_configured_backfill(env: Mapping[str, str]) -> dict[str, int]:
    """One run from the environment. It bumps `food:cmenu:epoch` once when any row changed, and
    never `food:epoch`."""
    database_url, valkey_url = require(env, "DATABASE_URL", "VALKEY_URL")
    with get_pg_connection(database_url) as conn, Valkey.from_url(valkey_url) as valkey:
        updated = backfill_community_dish_keys(conn)
        if updated:
            bump_community_menu_epoch(valkey, "community_dish_keys")
    return {"updated": updated}


def main() -> None:
    load_env_files()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    telemetry.configure_from_env(os.environ)
    print(json.dumps(run_configured_backfill(os.environ)))
