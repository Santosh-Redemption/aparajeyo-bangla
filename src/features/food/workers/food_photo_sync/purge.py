"""Deletes non-allowlisted photos and their Garage objects (Guide §6.4 Slice 0B.2).

Run before migration 0002, which refuses to apply while any such row exists.
"""

from __future__ import annotations

import json
import os

import psycopg
from psycopg.rows import DictRow
from valkey import Valkey

from food_photo_sync.license import ALLOWED_LICENSE
from food_photo_sync.s3_store import GarageS3Store, S3Store
from food_shared import telemetry
from food_shared.cache import bump_epoch
from food_shared.config import load_env_files, load_s3_settings, require
from food_shared.db import get_pg_connection


def purge_nonfree(
    conn: psycopg.Connection[DictRow], s3: S3Store, *, valkey: Valkey
) -> dict[str, int]:
    rows = conn.execute(
        "SELECT id, s3_key FROM place_photos WHERE license !~ %s", (ALLOWED_LICENSE.pattern,)
    ).fetchall()
    deleted = 0
    try:
        for row in rows:
            # Object first: if this fails, the row survives and a rerun can find the object again.
            s3.delete(row["s3_key"])
            conn.execute("DELETE FROM place_photos WHERE id = %s", (row["id"],))
            conn.commit()
            deleted += 1
    finally:
        # Also when the run dies part way: cached responses must drop the deleted photos.
        if deleted:
            bump_epoch(valkey, "food-photo-purge-nonfree")
    return {"rows_deleted": deleted}


def main() -> None:
    load_env_files()
    telemetry.configure_from_env(os.environ)
    database_url, valkey_url = require(os.environ, "DATABASE_URL", "VALKEY_URL")
    s3 = GarageS3Store(load_s3_settings(os.environ))
    with get_pg_connection(database_url) as conn, Valkey.from_url(valkey_url) as valkey:
        print(json.dumps(purge_nonfree(conn, s3, valkey=valkey)))


if __name__ == "__main__":
    main()
