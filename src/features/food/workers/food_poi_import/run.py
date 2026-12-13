"""The POI import: OSM, Overture, Foursquare, AllThePlaces and the chain websites -> staging ->
admin areas -> places -> conflation.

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

from food_poi_import import (
    alltheplaces_ingest,
    chain_scraper,
    foursquare_ingest,
    osm_ingest,
    overture_ingest,
    staging,
)
from food_poi_import.alltheplaces_ingest import AllThePlacesInput
from food_poi_import.boundaries import seed_cod_ab_boundaries
from food_poi_import.chain_scraper import ChainInput
from food_poi_import.conflate import (
    backfill_merged_into,
    conflate_osm_and_overture,
    keep_merged_details,
)
from food_poi_import.foursquare_ingest import FoursquareInput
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
    foursquare: FoursquareInput | None = None,
    alltheplaces: AllThePlacesInput | None = None,
    chains: ChainInput | None = None,
) -> dict[str, Any]:
    """Imports both sources in one transaction and commits it, then invalidates the API cache if any
    place changed. `conn` must have no transaction open.

    `overture_path=None` leaves Overture rows untouched. `overture_release` is the STAC release ID
    of a freshly downloaded Overture file; it goes into the run notes. `foursquare=None` leaves
    Foursquare rows untouched; otherwise its release and NOTICE text go into the run notes too.
    `chains=None` leaves chain rows untouched; the chain websites are read before the transaction
    opens (v0.6 B-6).
    """
    cmap = yaml.safe_load(CATEGORY_MAP_PATH.read_text(encoding="utf-8"))
    started_at = clock.now()
    fetched = chain_scraper.fetch_chains(chains) if chains is not None else None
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
        if foursquare is not None:
            fsq = foursquare_ingest.read_candidates(
                foursquare.path, cmap, started_at.astimezone(BST).date()
            )
            sources["foursquare"] = fsq.candidates
            overture_notes["foursquare_unmapped"] = fsq.unmapped
            if foursquare.release is not None:
                overture_notes["foursquare_release"] = foursquare.release
            if foursquare.notice is not None:
                overture_notes["foursquare_notice"] = foursquare.notice
        atp: alltheplaces_ingest.AllThePlacesRead | None = None
        if alltheplaces is not None:
            atp = alltheplaces_ingest.read_feeds(
                alltheplaces, cmap, staging.present_per_feed(cur, "alltheplaces"), run_id
            )
            sources["alltheplaces"] = atp.candidates
            if alltheplaces.release is not None:
                overture_notes["alltheplaces_release"] = alltheplaces.release
        counts = {source: len(rows) for source, rows in sources.items()}

        staging.create_candidates(cur, [c for rows in sources.values() for c in rows])
        chains_read: chain_scraper.ChainRead | None = None
        if chains is not None and fetched is not None:
            chains_read = chain_scraper.read_feeds(
                chains, fetched, staging.present_per_feed(cur, chain_scraper.SOURCE), run_id
            )
            # Placed against the national candidates just staged (ADR-F07).
            branches, overture_notes["chains"] = chain_scraper.chain_candidates(
                cur, chains_read, cmap
            )
            staging.append_candidates(cur, branches)
            counts[chain_scraper.SOURCE] = len(branches)
        staging.assign_admin_areas(cur)
        rejected = staging.reject_unassigned(cur, run_id)
        # ADR-F08: a national source under 80 % aborts the run; a spider only falls back.
        feeds: dict[str, Any] = {}
        for source in sources:
            if source != "alltheplaces":
                feeds[source] = {"status": "ok", **staging.require_complete_source(cur, source)}
        if atp is not None:
            feeds |= {k: alltheplaces_ingest.report_json(v) for k, v in atp.feeds.items()}
        if chains_read is not None:
            feeds |= {k: chain_scraper.report_json(v) for k, v in chains_read.feeds.items()}
        keep_merged_details(cur)
        staging.upsert_places(cur)
        conflation = conflate_osm_and_overture(cur)
        staging.apply_reality_gate(cur)
        for source in sources:
            staging.deactivate_missing(
                cur, source, atp.healthy if source == "alltheplaces" and atp else None
            )
        if chains_read is not None:
            staging.deactivate_missing(cur, chain_scraper.SOURCE, chains_read.healthy)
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
                        "feeds": feeds,
                        **overture_notes,
                    }
                ),
                run_id,
            ),
        )
    conn.commit()
    if alltheplaces is not None and atp is not None:
        alltheplaces_ingest.keep_snapshots(alltheplaces, atp, run_id)
    if chains is not None and chains_read is not None:
        chain_scraper.keep_snapshots(chains, chains_read, run_id)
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
        "--skip-foursquare",
        action="store_true",
        help="leave Foursquare rows alone even when FOOD_FSQ_PARQUET or HF_TOKEN is set",
    )
    parser.add_argument(
        "--skip-alltheplaces",
        action="store_true",
        help="leave AllThePlaces rows alone even when FOOD_ATP_DIR or FOOD_ATP_DOWNLOAD is set",
    )
    parser.add_argument(
        "--skip-chains",
        action="store_true",
        help="leave chain rows alone even when FOOD_CHAINS_FIXTURES or FOOD_CHAINS_LIVE is set",
    )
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
        skip_foursquare=args.skip_foursquare,
        skip_alltheplaces=args.skip_alltheplaces,
        skip_chains=args.skip_chains,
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
    skip_foursquare: bool = False,
    skip_alltheplaces: bool = False,
    skip_chains: bool = False,
) -> dict[str, Any]:
    """Downloads what is needed and imports it. Foursquare is read from FOOD_FSQ_PARQUET or, with
    HF_TOKEN, downloaded; with neither it is skipped (v0.6 B-4). AllThePlaces is read from
    FOOD_ATP_DIR or, with FOOD_ATP_DOWNLOAD=1, downloaded; otherwise it is skipped (v0.6 B-5). The
    chain websites are replayed from FOOD_CHAINS_FIXTURES or, with FOOD_CHAINS_LIVE=1, crawled;
    otherwise they are skipped (v0.6 B-6)."""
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
        foursquare = None if skip_foursquare else foursquare_ingest.locate_foursquare(os.environ)
        alltheplaces = (
            None if skip_alltheplaces else alltheplaces_ingest.locate_alltheplaces(os.environ)
        )
        chains = None if skip_chains else chain_scraper.locate_chains(os.environ)
        with from_url(config.valkey_url) as valkey:
            return run_import(
                osm_path,
                overture_path,
                conn,
                SystemClock(),
                valkey=valkey,
                overture_release=overture_release,
                foursquare=foursquare,
                alltheplaces=alltheplaces,
                chains=chains,
            )


if __name__ == "__main__":
    main()
