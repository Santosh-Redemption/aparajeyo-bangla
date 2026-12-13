"""The POI import: OSM and Overture -> staging -> admin areas -> places -> conflation.

`food-poi-import` runs it against the downloaded Bangladesh sources.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
from pathlib import Path
from typing import Any

import psycopg
import yaml
from psycopg.rows import dict_row
from valkey import Valkey, from_url

from food_poi_import import osm_ingest, overture_ingest, staging
from food_poi_import.boundaries import seed_cod_ab_boundaries
from food_poi_import.conflate import (
    backfill_merged_into,
    conflate_osm_and_overture,
    keep_merged_details,
)
from food_poi_import.review_queue import apply_review_queue, rescore_review_queue
from food_poi_import.staging import ImportSanityError
from food_shared import telemetry
from food_shared.cache import bump_epoch
from food_shared.clock import BST, Clock, SystemClock
from food_shared.config import WorkerConfig, load_env_files, load_worker_config, require
from food_shared.db import get_pg_connection

__all__ = ["ImportSanityError", "run_import"]

CATEGORY_MAP_PATH = Path(__file__).resolve().parents[1] / "food_shared" / "category_map.yaml"


def run_import(
    osm_path: Path,
    overture_path: Path | None,
    conn: psycopg.Connection[Any],
    clock: Clock,
    *,
    valkey: Valkey,
    overture_release: str | None = None,
) -> dict[str, Any]:
    """Imports both sources in one transaction and commits it, then invalidates the API cache if any
    place changed. `conn` must have no transaction open.

    `overture_path=None` leaves Overture rows untouched. `overture_release` is the STAC release ID
    of a freshly downloaded Overture file; it goes into the run notes.
    """
    cmap = yaml.safe_load(CATEGORY_MAP_PATH.read_text(encoding="utf-8"))
    started_at = clock.now()
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        staging.require_no_orphaned_merges(cur)
    # A separate process, so the staging table is committed before this transaction reads it.
    osm_ingest.load_osm_staging(osm_path, conn.info)

    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        # Inserted first because food_import_rejects rows point at the run.
        cur.execute(
            """
            INSERT INTO sync_runs (source, dataset_version, imported_count, status, started_at)
            VALUES ('food_poi_import', '', 0, 'running', %s) RETURNING id
            """,
            (started_at,),
        )
        (run,) = cur.fetchall()
        run_id = run["id"]

        sources = {"osm": osm_ingest.read_candidates(cur, cmap)}
        overture_notes: dict[str, Any] = {}
        if overture_path is not None:
            overture = overture_ingest.read_candidates(overture_path, cmap)
            sources["overture"] = overture.candidates
            overture_notes["overture_unmapped"] = overture.unmapped
        if overture_release is not None:
            overture_notes["overture_release"] = overture_release
        counts = {source: len(rows) for source, rows in sources.items()}

        staging.create_candidates(cur, [c for rows in sources.values() for c in rows])
        staging.assign_admin_areas(cur)
        rejected = staging.reject_unassigned(cur, run_id)
        for source in sources:
            staging.require_complete_source(cur, source)
        keep_merged_details(cur)
        staging.upsert_places(cur)
        conflation = conflate_osm_and_overture(cur)
        staging.apply_reality_gate(cur)
        for source in sources:
            staging.deactivate_missing(cur, source)
        rows_changed = staging.count_changed_places(cur)

        finished_at = clock.now()
        dataset_version = finished_at.astimezone(BST).strftime("%Y-%m-%d")
        cur.execute(
            """
            UPDATE sync_runs
            SET dataset_version = %s, imported_count = %s, status = 'succeeded',
                finished_at = %s, notes = %s::jsonb
            WHERE id = %s
            """,
            (
                dataset_version,
                sum(counts.values()) - rejected,
                finished_at,
                json.dumps(
                    {
                        "candidates": counts,
                        "rejected": rejected,
                        "conflation": conflation,
                        "rows_changed": rows_changed,
                        **overture_notes,
                    }
                ),
                run_id,
            ),
        )
    conn.commit()
    if rows_changed > 0:
        bump_epoch(valkey, "food_poi_import")

    return {
        "status": "synced",
        "candidates": counts,
        "rejected": rejected,
        "conflation": conflation,
        "rows_changed": rows_changed,
        "dataset_version": dataset_version,
        "synced_at": finished_at.isoformat(timespec="seconds"),
    }


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--skip-download", action="store_true", help="reuse the downloaded OSM file"
    )
    parser.add_argument("--skip-overture", action="store_true")
    parser.add_argument(
        "--refresh-overture",
        action="store_true",
        help="download the latest Overture release even when a cached file exists",
    )
    parser.add_argument("--backfill-merged-into", action="store_true")
    parser.add_argument(
        "--apply-review-queue",
        action="store_true",
        help="merge the conflation pairs approved in Directus, then stop",
    )
    parser.add_argument(
        "--rescore-review-queue",
        action="store_true",
        help="score the pending conflation pairs again under the v0.6 rules (once), then stop",
    )
    args = parser.parse_args()
    load_env_files()
    telemetry.configure_from_env(os.environ)

    if args.backfill_merged_into:
        (database_url,) = require(os.environ, "DATABASE_URL")
        with get_pg_connection(database_url) as conn:
            print(json.dumps({"merged_into_backfilled": backfill_merged_into(conn)}))
        return

    if args.apply_review_queue or args.rescore_review_queue:
        queue = run_configured_review_queue(
            load_worker_config(os.environ), rescore=args.rescore_review_queue
        )
        print(json.dumps(queue))
        return

    result = run_configured_import(
        load_worker_config(os.environ),
        skip_download=args.skip_download,
        skip_overture=args.skip_overture,
        refresh_overture=args.refresh_overture,
    )
    print(json.dumps(result))


def run_configured_review_queue(config: WorkerConfig, *, rescore: bool = False) -> dict[str, int]:
    """Applies the approved review-queue pairs, or with `rescore` scores the pending ones again."""
    with get_pg_connection(config.database_url) as conn, from_url(config.valkey_url) as valkey:
        if rescore:
            return rescore_review_queue(conn, valkey)
        return apply_review_queue(conn, valkey)


def run_configured_import(
    config: WorkerConfig,
    *,
    skip_download: bool = False,
    skip_overture: bool = False,
    refresh_overture: bool = False,
) -> dict[str, Any]:
    """Downloads what is needed and imports it."""
    with get_pg_connection(config.database_url) as conn:
        seed_cod_ab_boundaries(conn, config.geo_codes)
        reuse = skip_download and osm_ingest.PBF_PATH.exists()
        osm_path = osm_ingest.PBF_PATH if reuse else osm_ingest.download_pbf_if_needed()
        overture_path: Path | None = None
        overture_release: str | None = None
        if refresh_overture and not skip_overture:
            overture_path, overture_release = overture_ingest.refresh_overture()
        elif not skip_overture:
            overture_path = overture_ingest.download_overture_if_needed()
        with from_url(config.valkey_url) as valkey:
            return run_import(
                osm_path,
                overture_path,
                conn,
                SystemClock(),
                valkey=valkey,
                overture_release=overture_release,
            )


if __name__ == "__main__":
    main()
