"""CLI entrypoint for `travel-poi-import`."""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter
from collections.abc import Sequence
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from travel_poi_import.models import RejectedPoiCandidate, TravelPoiCandidate
from travel_poi_import.osm_ingest import (
    fetch_overpass_pois,
    parse_overpass_elements,
    resolve_overpass_endpoints,
)
from travel_poi_import.overture_ingest import parse_overture_records, read_overture_parquet
from travel_poi_import.pipeline import import_travel_candidates
from travel_shared.db import get_pg_connection, now_bst_ymd
from travel_shared.geo import load_geo_directory


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Import OSM and Overture Travel POIs into PostGIS")
    parser.add_argument(
        "--source",
        choices=("osm", "overture"),
        help="Input source type paired with --input",
    )
    parser.add_argument(
        "--input",
        type=Path,
        help="Path to local input fixture (.json/.geojson for osm or .parquet/.json for overture)",
    )
    parser.add_argument("--osm-json", type=Path, help="Path to local Overpass JSON file")
    parser.add_argument(
        "--fetch-overpass",
        action="store_true",
        help="Fetch fresh Bangladesh Travel POIs from Overpass API",
    )
    parser.add_argument(
        "--overpass-url",
        type=str,
        default=None,
        help=(
            "Primary Overpass API interpreter URL (defaults to OVERPASS_URL env var; "
            "built-in mirrors used as fallback)"
        ),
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
    parser.add_argument(
        "--database-url",
        type=str,
        default=None,
        help="PostgreSQL/PostGIS connection URL (defaults to DATABASE_URL env var)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Parse and validate input records without connecting to PostgreSQL or Valkey",
    )
    return parser


def _resolve_db_and_valkey_urls(raw_database_url: str | None) -> tuple[str, str | None]:
    db_url = (raw_database_url or os.environ.get("DATABASE_URL") or "").strip()
    if not db_url:
        raise ValueError("Missing DATABASE_URL (pass --database-url or set DATABASE_URL)")
    parsed_db = urlparse(db_url)
    if parsed_db.scheme not in {"postgresql", "postgres"} or not parsed_db.netloc:
        raise ValueError("DATABASE_URL must be a valid postgres:// or postgresql:// URL")

    valkey_url = os.environ.get("VALKEY_URL", "").strip() or None
    if valkey_url is not None:
        parsed_vk = urlparse(valkey_url)
        if parsed_vk.scheme not in {"valkey", "valkeys"} or not parsed_vk.netloc:
            raise ValueError("VALKEY_URL must be a valid valkey:// or valkeys:// URL")
    return db_url, valkey_url


def _load_overture_file(path: Path) -> tuple[list[TravelPoiCandidate], list[RejectedPoiCandidate]]:
    if path.suffix.lower() in {".parquet", ".pq"}:
        return read_overture_parquet(path)
    raw_ovt: Any = json.loads(path.read_text(encoding="utf-8"))
    rows = raw_ovt.get("features", raw_ovt) if isinstance(raw_ovt, dict) else raw_ovt
    return parse_overture_records(rows)


def _validate_dry_run_candidates(
    candidates: Sequence[TravelPoiCandidate],
    rejected: Sequence[RejectedPoiCandidate],
) -> tuple[list[TravelPoiCandidate], list[RejectedPoiCandidate]]:
    geo = load_geo_directory()
    valid: list[TravelPoiCandidate] = []
    all_rejects = list(rejected)
    for cand in candidates:
        if not cand.name_en and not cand.name_bn:
            all_rejects.append(
                RejectedPoiCandidate(
                    source=cand.source,
                    source_id=cand.source_id,
                    reason="missing_name",
                    payload={"category": cand.category},
                )
            )
            continue
        if cand.district_id is not None and not geo.has_district(cand.district_id):
            all_rejects.append(
                RejectedPoiCandidate(
                    source=cand.source,
                    source_id=cand.source_id,
                    reason="invalid_district",
                    payload={"district_id": cand.district_id},
                )
            )
            continue
        if (
            cand.upazila_id is not None
            and cand.district_id is not None
            and not geo.is_upazila_in_district(cand.upazila_id, cand.district_id)
        ):
            all_rejects.append(
                RejectedPoiCandidate(
                    source=cand.source,
                    source_id=cand.source_id,
                    reason="invalid_upazila",
                    payload={"district_id": cand.district_id, "upazila_id": cand.upazila_id},
                )
            )
            continue
        valid.append(cand)
    return valid, all_rejects


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    if (args.source is None) != (args.input is None):
        print("--source and --input must be supplied together", file=sys.stderr)
        return 2

    has_input = any(
        [args.input, args.osm_json, args.fetch_overpass, args.overture_parquet, args.overture_json]
    )
    if not has_input:
        print(
            "At least one input (--source/--input, --osm-json, --fetch-overpass, "
            "--overture-parquet, --overture-json) is required",
            file=sys.stderr,
        )
        return 2

    candidates: list[TravelPoiCandidate] = []
    rejects: list[RejectedPoiCandidate] = []

    if args.source == "osm" and args.input is not None:
        raw_osm: dict[str, Any] = json.loads(args.input.read_text(encoding="utf-8"))
        cands, rejs = parse_overpass_elements(raw_osm.get("elements", []))
        candidates.extend(cands)
        rejects.extend(rejs)
    elif args.source == "overture" and args.input is not None:
        cands, rejs = _load_overture_file(args.input)
        candidates.extend(cands)
        rejects.extend(rejs)

    if args.osm_json is not None:
        raw: dict[str, Any] = json.loads(args.osm_json.read_text(encoding="utf-8"))
        cands, rejs = parse_overpass_elements(raw.get("elements", []))
        candidates.extend(cands)
        rejects.extend(rejs)
    elif args.fetch_overpass:
        try:
            endpoints = resolve_overpass_endpoints(args.overpass_url)
        except ValueError as exc:
            print(str(exc), file=sys.stderr)
            return 2
        elements = fetch_overpass_pois(endpoints=endpoints)
        cands, rejs = parse_overpass_elements(elements)
        candidates.extend(cands)
        rejects.extend(rejs)

    if args.overture_parquet is not None:
        cands, rejs = read_overture_parquet(args.overture_parquet)
        candidates.extend(cands)
        rejects.extend(rejs)
    elif args.overture_json is not None:
        cands, rejs = _load_overture_file(args.overture_json)
        candidates.extend(cands)
        rejects.extend(rejs)

    if args.dry_run:
        valid_cands, all_rejects = _validate_dry_run_candidates(candidates, rejects)
        category_counts = Counter(c.category for c in valid_cands)
        reject_counts = Counter(r.reason for r in all_rejects)
        print(
            json.dumps(
                {
                    "dry_run": True,
                    "dataset_version": now_bst_ymd(),
                    "candidates_count": len(valid_cands),
                    "rejected_count": len(all_rejects),
                    "categories": dict(sorted(category_counts.items())),
                    "reject_reasons": dict(sorted(reject_counts.items())),
                }
            )
        )
        return 0

    try:
        database_url, valkey_url = _resolve_db_and_valkey_urls(args.database_url)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2

    with get_pg_connection(database_url) as conn:
        summary = import_travel_candidates(
            conn,
            candidates=candidates,
            rejected=rejects,
            valkey_url=valkey_url,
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
