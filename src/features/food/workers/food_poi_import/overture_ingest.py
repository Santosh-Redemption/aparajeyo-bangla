"""Overture Maps source: GeoParquet download and candidate extraction."""

from __future__ import annotations

import sys
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq
from overturemaps import core as overture_core
from shapely import wkb

from food_poi_import.classify import classify_overture_row
from food_poi_import.reality_gate import HOME_KITCHEN, is_home_kitchen
from food_poi_import.staging import Candidate
from food_shared.bangla_norm import resolve_bilingual_names
from food_shared.config import DATA_DIR

OVERTURE_CACHE_PATH = DATA_DIR / "bd_overture_food.parquet"
BANGLADESH_BBOX = (88.0, 20.5, 92.7, 26.7)
# v0.6 B-2 (ADR-F06): below REJECT_BELOW (or with no confidence) a row is rejected; below
# CONFIRM_BELOW it is quarantined until another source or a video confirms it.
REJECT_BELOW = 0.40
CONFIRM_BELOW = 0.60
# How many unmapped taxonomy primaries the run notes list (v0.6 A1-2).
UNMAPPED_REPORT_SIZE = 50
# Overture operating_status -> food_import_rejects reason. A temporarily closed place is
# quarantined instead (v0.6 B-2).
CLOSED_REASONS = {"permanently_closed": "closed", "closed": "closed"}
TEMPORARILY_CLOSED = "temporarily_closed"
# Only the columns needed for Food filtering and attribution.
COLUMNS = (
    "id",
    "geometry",
    "confidence",
    "names",
    "taxonomy",
    "basic_category",
    "operating_status",
    "addresses",
    "phones",
    "websites",
    "socials",
    "sources",
)


def download_overture_if_needed(use_cache: bool = True) -> Path:
    if use_cache and OVERTURE_CACHE_PATH.exists():
        return OVERTURE_CACHE_PATH
    return _download(release=None)


def refresh_overture() -> tuple[Path, str]:
    """Downloads the latest release even when a cached file exists (`--refresh-overture`).

    Returns the file and the STAC release ID it was read from, for the run notes.
    """
    release = str(overture_core.get_latest_release())
    return _download(release=release), release


def _download(release: str | None) -> Path:
    """`release=None` reads the release the overturemaps client considers latest."""
    print("[overture] Streaming Bangladesh places from Overture S3 GeoParquet...", file=sys.stderr)
    reader = overture_core.record_batch_reader(
        "place", bbox=BANGLADESH_BBOX, release=release, connect_timeout=15, request_timeout=60
    )
    if reader is None:
        raise RuntimeError("Overture returned no reader for the Bangladesh bbox")

    tables: list[pa.Table] = []
    for number, batch in enumerate(reader, start=1):
        cols = [c for c in COLUMNS if c in batch.schema.names]
        tables.append(pa.Table.from_batches([batch]).select(cols))
        if number % 10 == 0:
            print(f"[overture] Fetched {number} row batches...", file=sys.stderr, flush=True)
    if not tables:
        raise RuntimeError("Overture returned no places for the Bangladesh bbox")

    table = pa.concat_tables(tables)
    OVERTURE_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(table, OVERTURE_CACHE_PATH)
    print(f"[overture] Cached {table.num_rows} raw places", file=sys.stderr, flush=True)
    return OVERTURE_CACHE_PATH


def _names(names_obj: dict[str, Any] | None) -> tuple[str | None, str | None]:
    if not names_obj:
        return None, None
    common_raw = names_obj.get("common")
    common: dict[str, str] = {}
    if isinstance(common_raw, dict):
        common = common_raw
    elif isinstance(common_raw, list):
        for item in common_raw:
            if isinstance(item, (list, tuple)) and len(item) == 2:
                common[item[0]] = item[1]
            elif isinstance(item, dict) and "key" in item and "value" in item:
                common[item["key"]] = item["value"]
    return resolve_bilingual_names(names_obj.get("primary"), common.get("en"), common.get("bn"))


def _home_kitchen(
    row: dict[str, Any], name_en: str | None, name_bn: str | None, cmap: dict[str, Any]
) -> bool:
    addresses = row.get("addresses") or []
    address = addresses[0].get("freeform") if addresses and isinstance(addresses[0], dict) else None
    links = [*(row.get("websites") or []), *(row.get("socials") or [])]
    return is_home_kitchen([name_en, name_bn], links, address, cmap)


@dataclass(frozen=True)
class OvertureRead:
    candidates: list[Candidate]
    # Food rows whose taxonomy.primary is not in overture_category_map, most frequent first:
    # [{"primary": ..., "count": ...}], so that the map can be extended.
    unmapped: list[dict[str, Any]]


def read_candidates(path: Path, cmap: dict[str, Any]) -> OvertureRead:
    candidates: list[Candidate] = []
    unmapped: Counter[str] = Counter()
    for row in pq.read_table(path).to_pylist():
        # The file holds every place in the bbox: only food rows are candidates, or rejects.
        category, cuisines = classify_overture_row(row, cmap)
        if not category or not row.get("geometry"):
            continue
        confidence = float(row.get("confidence") or 0.0)
        name_en, name_bn = _names(row.get("names"))
        quarantine: list[str] = []
        if confidence < REJECT_BELOW:
            reject_reason: str | None = "low_confidence"
        elif not name_en and not name_bn:
            reject_reason = "no_name"
        else:
            reject_reason = CLOSED_REASONS.get(row.get("operating_status") or "")
            if row.get("operating_status") == TEMPORARILY_CLOSED:
                quarantine.append(TEMPORARILY_CLOSED)
            if confidence < CONFIRM_BELOW:
                quarantine.append("low_confidence_unconfirmed")
            if _home_kitchen(row, name_en, name_bn, cmap):
                quarantine.append(HOME_KITCHEN)
            primary = ((row.get("taxonomy") or {}).get("primary") or "").lower()
            if primary and primary not in cmap["overture_category_map"]:
                unmapped[primary] += 1
        point = wkb.loads(row["geometry"])

        sources = row.get("sources") or []
        addresses = row.get("addresses") or []
        phones = row.get("phones") or []
        websites = row.get("websites") or []
        address = addresses[0] if addresses and isinstance(addresses[0], dict) else {}
        tags = {
            "addr:full": address.get("freeform"),
            # The importer rejects places whose country is not BD.
            "addr:country": address.get("country"),
            "phone": phones[0] if phones else None,
            "website": websites[0] if websites else None,
            "overture_taxonomy": row.get("taxonomy"),
            "overture_sources": sources,
        }
        candidates.append(
            Candidate(
                source="overture",
                source_id=str(row["id"]),
                name_en=name_en,
                name_bn=name_bn,
                category=category,
                cuisines=cuisines,
                tags={k: v for k, v in tags.items() if v is not None},
                source_license=next(
                    (s["license"] for s in sources if s.get("license")), "CDLA-Permissive-2.0"
                ),
                source_confidence=round(confidence, 2),
                lng=round(float(point.x), 6),
                lat=round(float(point.y), 6),
                reject_reason=reject_reason,
                quarantine_reasons=tuple(quarantine),
            )
        )
    report = [
        {"primary": primary, "count": count}
        for primary, count in sorted(unmapped.items(), key=lambda item: (-item[1], item[0]))
    ]
    return OvertureRead(candidates, report[:UNMAPPED_REPORT_SIZE])
