"""Overture Maps place GeoParquet and JSON record parser for Travel POIs."""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any

from travel_poi_import.classify import (
    classify_overture_categories,
    extract_best_seasons,
    extract_entry_fee_note,
    is_in_bangladesh_bbox,
)
from travel_poi_import.models import (
    RejectedPoiCandidate,
    TravelPoiCandidate,
)
from travel_shared.bangla_norm import resolve_bilingual_names

OVERTURE_MIN_CONFIDENCE = 0.40
OVERTURE_LICENSE = "CDLA-Permissive-2.0"

OVERTURE_COLUMNS = (
    "id",
    "geometry",
    "confidence",
    "names",
    "categories",
    "taxonomy",
    "basic_category",
    "operating_status",
    "addresses",
    "phones",
    "websites",
    "sources",
)


def _extract_names(names_obj: Any) -> tuple[str | None, str | None]:
    if not isinstance(names_obj, Mapping):
        return None, None
    common_raw = names_obj.get("common")
    common: dict[str, str] = {}
    if isinstance(common_raw, Mapping):
        for k, v in common_raw.items():
            if isinstance(v, str):
                common[str(k)] = v
    elif isinstance(common_raw, Sequence) and not isinstance(common_raw, (str, bytes)):
        for item in common_raw:
            if isinstance(item, (list, tuple)) and len(item) == 2:
                common[str(item[0])] = str(item[1])
            elif isinstance(item, Mapping) and "key" in item and "value" in item:
                common[str(item["key"])] = str(item["value"])

    primary = names_obj.get("primary")
    return resolve_bilingual_names(
        str(primary) if primary is not None else None,
        common.get("en"),
        common.get("bn"),
    )


def _extract_point(row: Mapping[str, Any]) -> tuple[float, float] | None:
    geom = row.get("geometry")
    if isinstance(geom, (bytes, bytearray, memoryview)):
        from shapely import wkb

        parsed = wkb.loads(bytes(geom))
        centroid = parsed.centroid
        return float(centroid.x), float(centroid.y)
    if isinstance(geom, Mapping) and geom.get("type") == "Point":
        coords = geom.get("coordinates")
        if isinstance(coords, Sequence) and len(coords) >= 2:
            lng, lat = coords[0], coords[1]
            if isinstance(lng, (int, float)) and isinstance(lat, (int, float)):
                return float(lng), float(lat)

    lon = row.get("lng", row.get("lon"))
    lat = row.get("lat")
    if isinstance(lon, (int, float)) and isinstance(lat, (int, float)):
        return float(lon), float(lat)
    return None


def _extract_categories(row: Mapping[str, Any]) -> tuple[str | None, list[str], list[str]]:
    cats = row.get("categories")
    if isinstance(cats, Mapping):
        primary = cats.get("primary")
        alternate_raw = cats.get("alternate")
        alternates = (
            [str(item) for item in alternate_raw]
            if isinstance(alternate_raw, Sequence) and not isinstance(alternate_raw, (str, bytes))
            else []
        )
        return str(primary) if primary is not None else None, alternates, []

    tax = row.get("taxonomy")
    if isinstance(tax, Mapping):
        primary = tax.get("primary") or row.get("basic_category")
        alt_raw = tax.get("alternates")
        hier_raw = tax.get("hierarchy")
        alternates = (
            [str(item) for item in alt_raw]
            if isinstance(alt_raw, Sequence) and not isinstance(alt_raw, (str, bytes))
            else []
        )
        hierarchy = (
            [str(item) for item in hier_raw]
            if isinstance(hier_raw, Sequence) and not isinstance(hier_raw, (str, bytes))
            else []
        )
        return str(primary) if primary is not None else None, alternates, hierarchy

    basic = row.get("basic_category")
    return (str(basic) if basic is not None else None), [], []


def _extract_tags(row: Mapping[str, Any]) -> dict[str, Any]:
    tags: dict[str, Any] = {}
    seasons = extract_best_seasons(row)
    if seasons:
        tags["best_seasons"] = list(seasons)

    fee_note = extract_entry_fee_note(row)
    if fee_note is not None:
        tags["entry_fee_note"] = fee_note

    addresses = row.get("addresses")
    if isinstance(addresses, Sequence) and not isinstance(addresses, (str, bytes)) and addresses:
        first_addr = addresses[0]
        if isinstance(first_addr, Mapping) and isinstance(first_addr.get("freeform"), str):
            freeform = str(first_addr["freeform"]).strip()
            if freeform:
                tags["addr:full"] = freeform

    phones = row.get("phones")
    if isinstance(phones, Sequence) and not isinstance(phones, (str, bytes)) and phones:
        first_phone = str(phones[0]).strip()
        if first_phone:
            tags["phone"] = first_phone

    websites = row.get("websites")
    if isinstance(websites, Sequence) and not isinstance(websites, (str, bytes)) and websites:
        first_web = str(websites[0]).strip()
        if first_web:
            tags["website"] = first_web

    return tags


def parse_overture_records(
    records: Iterable[Mapping[str, Any]],
    *,
    min_confidence: float = OVERTURE_MIN_CONFIDENCE,
) -> tuple[list[TravelPoiCandidate], list[RejectedPoiCandidate]]:
    """Parse Overture Maps records into Travel candidates and structured rejects."""
    candidates: list[TravelPoiCandidate] = []
    rejects: list[RejectedPoiCandidate] = []

    for row in records:
        source_id = str(row.get("id") or "").strip()
        if not source_id:
            continue

        coords = _extract_point(row)
        if coords is None:
            rejects.append(
                RejectedPoiCandidate(
                    source="overture",
                    source_id=source_id,
                    reason="outside_bangladesh",
                    payload={"detail": "missing_geometry"},
                )
            )
            continue

        lng, lat = coords
        if not is_in_bangladesh_bbox(lng, lat):
            rejects.append(
                RejectedPoiCandidate(
                    source="overture",
                    source_id=source_id,
                    reason="outside_bangladesh",
                    payload={"lng": lng, "lat": lat},
                )
            )
            continue

        raw_conf = row.get("confidence")
        confidence = float(raw_conf) if isinstance(raw_conf, (int, float)) else 0.0
        if confidence < min_confidence:
            rejects.append(
                RejectedPoiCandidate(
                    source="overture",
                    source_id=source_id,
                    reason="low_overture_confidence",
                    payload={"confidence": confidence},
                )
            )
            continue

        primary, alternates, hierarchy = _extract_categories(row)
        operating_status = (
            str(row["operating_status"]) if row.get("operating_status") is not None else None
        )
        outcome = classify_overture_categories(
            primary=primary,
            alternates=alternates,
            hierarchy=hierarchy,
            operating_status=operating_status,
        )
        if outcome.category is None:
            rejects.append(
                RejectedPoiCandidate(
                    source="overture",
                    source_id=source_id,
                    reason=outcome.reject_reason or "non_travel_category",
                    payload={"primary": primary, "alternates": alternates},
                )
            )
            continue

        name_en, name_bn = _extract_names(row.get("names"))
        if not name_en and not name_bn:
            rejects.append(
                RejectedPoiCandidate(
                    source="overture",
                    source_id=source_id,
                    reason="missing_name",
                    payload={"category": outcome.category, "lng": lng, "lat": lat},
                )
            )
            continue

        candidates.append(
            TravelPoiCandidate(
                source="overture",
                source_id=source_id,
                name_en=name_en,
                name_bn=name_bn,
                category=outcome.category,
                lng=lng,
                lat=lat,
                tags=_extract_tags(row),
                source_license=OVERTURE_LICENSE,
                source_confidence=round(min(1.0, max(0.0, confidence)), 2),
            )
        )

    return candidates, rejects


def read_overture_parquet(
    parquet_path: Path,
    *,
    min_confidence: float = OVERTURE_MIN_CONFIDENCE,
) -> tuple[list[TravelPoiCandidate], list[RejectedPoiCandidate]]:
    """Read an Overture GeoParquet file and classify rows into Travel candidates & rejects."""
    import pyarrow.parquet as pq

    schema = pq.read_schema(parquet_path)
    columns = [col for col in OVERTURE_COLUMNS if col in schema.names]
    table = pq.read_table(parquet_path, columns=columns)
    return parse_overture_records(table.to_pylist(), min_confidence=min_confidence)
