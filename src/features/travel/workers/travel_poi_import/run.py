"""CLI entrypoint for `travel-poi-import`."""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from travel_poi_import.models import RejectedPoiCandidate, TravelPoiCandidate
from travel_poi_import.osm_ingest import fetch_overpass_pois, parse_overpass_elements
from travel_poi_import.overture_ingest import parse_overture_records, read_overture_parquet
from travel_poi_import.pipeline import import_travel_candidates
from travel_shared.config import load_travel_worker_config
from travel_shared.db import get_pg_connection


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Import OSM and Overture Travel POIs into PostGIS")
    parser.add_argument("--osm-json", type=Path, help="Path to local Overpass JSON file")
    parser.add_argument(
        "--fetch-overpass",
        action="store_true",
        help="Fetch fresh Bangladesh Travel POIs from Overpass API",
    )
    parser.add_argument(
        "--overture-parquet",
        type=Path,
        help="Path to local Overture Maps GeoParquet file",
    )
    parser.add_argument(
        "--overture-json",
        type=Path,
        help="Path to local Overture JSON records file",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    if not any([args.osm_json, args.fetch_overpass, args.overture_parquet, args.overture_json]):
        print(
            "At least one input (--osm-json, --fetch-overpass, --overture-parquet, "
            "--overture-json) is required",
            file=sys.stderr,
        )
        return 2

    cfg = load_travel_worker_config()
    candidates: list[TravelPoiCandidate] = []
    rejects: list[RejectedPoiCandidate] = []

    if args.osm_json is not None:
        raw: dict[str, Any] = json.loads(args.osm_json.read_text(encoding="utf-8"))
        cands, rejs = parse_overpass_elements(raw.get("elements", []))
        candidates.extend(cands)
        rejects.extend(rejs)
    elif args.fetch_overpass:
        elements = fetch_overpass_pois()
        cands, rejs = parse_overpass_elements(elements)
        candidates.extend(cands)
        rejects.extend(rejs)

    if args.overture_parquet is not None:
        cands, rejs = read_overture_parquet(args.overture_parquet)
        candidates.extend(cands)
        rejects.extend(rejs)
    elif args.overture_json is not None:
        raw_ovt: Any = json.loads(args.overture_json.read_text(encoding="utf-8"))
        rows = raw_ovt.get("features", raw_ovt) if isinstance(raw_ovt, dict) else raw_ovt
        cands, rejs = parse_overture_records(rows)
        candidates.extend(cands)
        rejects.extend(rejs)

    with get_pg_connection(cfg.database_url) as conn:
        summary = import_travel_candidates(
            conn,
            candidates=candidates,
            rejected=rejects,
            valkey_url=cfg.valkey_url,
        )

    print(
        json.dumps(
            {
                "run_id": summary.run_id,
                "dataset_version": summary.dataset_version,
                "imported_count": summary.imported_count,
                "inserted_count": summary.inserted_count,
                "updated_count": summary.updated_count,
                "merged_count": summary.merged_count,
                "conflation_queued_count": summary.conflation_queued_count,
                "rejected_count": summary.rejected_count,
                "skipped_food_collisions": summary.skipped_food_collisions,
                "epoch": summary.epoch,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
