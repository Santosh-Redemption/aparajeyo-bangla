"""Geo directory loader and PostGIS spatial boundary lookup for Travel workers."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import psycopg
from psycopg.rows import DictRow

from travel_shared.config import GEO_CODES_CHECKSUM_PATH, GEO_CODES_PATH

# Coastal Bay of Bengal districts whose coarse COD-AB coastline clips waterfront beaches/ports.
COASTAL_DISTRICT_IDS = (
    "BD1004",  # Barguna
    "BD1006",  # Barishal
    "BD1009",  # Bhola
    "BD1078",  # Patuakhali
    "BD1079",  # Pirojpur
    "BD2015",  # Chattogram
    "BD2022",  # Cox's Bazar
    "BD2030",  # Feni
    "BD2051",  # Lakshmipur
    "BD2075",  # Noakhali
    "BD4001",  # Bagerhat
    "BD4047",  # Khulna
    "BD4087",  # Satkhira
)
COASTAL_TOLERANCE_M = 200


class GeoDataError(RuntimeError):
    """Raised when vendored geo_codes.v03.json fails checksum or schema validation."""


@dataclass(frozen=True)
class GeoDistrict:
    id: str
    name_en: str
    name_bn: str


@dataclass(frozen=True)
class GeoUpazila:
    id: str
    district_id: str
    name_en: str
    name_bn: str


class GeoDirectory:
    """In-memory lookup directory backed by checksum-verified `geo_codes.v03.json`."""

    def __init__(
        self,
        districts: dict[str, GeoDistrict],
        upazilas: dict[str, GeoUpazila],
    ) -> None:
        self._districts = districts
        self._upazilas = upazilas

    def has_district(self, district_id: str) -> bool:
        return district_id in self._districts

    def get_district(self, district_id: str) -> GeoDistrict | None:
        return self._districts.get(district_id)

    def has_upazila(self, upazila_id: str) -> bool:
        return upazila_id in self._upazilas

    def get_upazila(self, upazila_id: str) -> GeoUpazila | None:
        return self._upazilas.get(upazila_id)

    def is_upazila_in_district(self, upazila_id: str, district_id: str) -> bool:
        upazila = self._upazilas.get(upazila_id)
        return upazila is not None and upazila.district_id == district_id


def load_geo_directory(
    geo_path: Path = GEO_CODES_PATH,
    checksum_path: Path = GEO_CODES_CHECKSUM_PATH,
) -> GeoDirectory:
    """Verify SHA-256 checksum and load `geo_codes.v03.json` into a `GeoDirectory`."""
    try:
        raw_bytes = geo_path.read_bytes()
        expected_hash = checksum_path.read_text(encoding="utf-8").split()[0].lower()
    except OSError as exc:
        raise GeoDataError(f"Failed to read geo codes asset: {exc}") from exc

    actual_hash = hashlib.sha256(raw_bytes).hexdigest().lower()
    if actual_hash != expected_hash:
        raise GeoDataError(
            f"Geo codes SHA-256 mismatch: expected {expected_hash}, got {actual_hash}"
        )

    payload: dict[str, Any] = json.loads(raw_bytes.decode("utf-8"))
    districts = {
        str(d["id"]): GeoDistrict(
            id=str(d["id"]),
            name_en=str(d["name_en"]),
            name_bn=str(d["name_bn"]),
        )
        for d in payload.get("districts", [])
    }
    upazilas = {
        str(u["id"]): GeoUpazila(
            id=str(u["id"]),
            district_id=str(u["district_id"]),
            name_en=str(u["name_en"]),
            name_bn=str(u["name_bn"]),
        )
        for u in payload.get("upazilas", [])
    }
    if not districts:
        raise GeoDataError("geo_codes.v03.json contains zero districts")
    return GeoDirectory(districts=districts, upazilas=upazilas)


def resolve_admin_area_pg(
    cur: psycopg.Cursor[DictRow],
    *,
    lng: float,
    lat: float,
) -> tuple[str | None, str | None]:
    """Resolve `(district_id, upazila_id)` in PostGIS using exact containment + coastal fallback."""
    cur.execute(
        """
        WITH pt AS (
          SELECT ST_SetSRID(ST_MakePoint(%s, %s), 4326) AS g
        ),
        exact_district AS (
          SELECT gd.id
          FROM public.geo_districts gd, pt
          WHERE ST_Covers(gd.geom, pt.g)
          ORDER BY gd.id ASC
          LIMIT 1
        ),
        coastal_district AS (
          SELECT gd.id
          FROM public.geo_districts gd, pt
          WHERE gd.id = ANY(%s)
            AND ST_DWithin(gd.geom::geography, pt.g::geography, %s)
          ORDER BY ST_Distance(gd.geom::geography, pt.g::geography) ASC, gd.id ASC
          LIMIT 1
        ),
        chosen_district AS (
          SELECT id FROM exact_district
          UNION ALL
          SELECT id FROM coastal_district
          WHERE NOT EXISTS (SELECT 1 FROM exact_district)
          LIMIT 1
        )
        SELECT cd.id AS district_id,
               (
                 SELECT gu.id
                 FROM public.geo_upazilas gu, pt
                 WHERE gu.district_id = cd.id
                   AND ST_Covers(gu.geom, pt.g)
                 ORDER BY gu.id ASC
                 LIMIT 1
               ) AS upazila_id
        FROM chosen_district cd
        """,
        (lng, lat, list(COASTAL_DISTRICT_IDS), COASTAL_TOLERANCE_M),
    )
    row = cur.fetchone()
    if row is None:
        return None, None
    district_id = str(row["district_id"]) if row["district_id"] is not None else None
    upazila_id = str(row["upazila_id"]) if row["upazila_id"] is not None else None
    return district_id, upazila_id
