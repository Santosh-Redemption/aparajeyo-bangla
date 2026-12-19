"""Idempotent PostGIS Travel POI import pipeline with batched writes and collision guards."""

from __future__ import annotations

import json
import math
import sys
from collections import defaultdict
from collections.abc import Callable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import psycopg
from psycopg.rows import DictRow

from travel_poi_import.models import (
    TRAVEL_SEASONS,
    PoiImportSummary,
    RejectedPoiCandidate,
    TravelPoiCandidate,
)
from travel_shared.bangla_norm import (
    name_similarity,
    normalize_name_key,
    transliterate_bn_to_roman,
)
from travel_shared.cache import bump_travel_epoch
from travel_shared.db import (
    finish_sync_run,
    now_bst,
    now_bst_ymd,
    stable_uuid_v4,
    start_sync_run,
)
from travel_shared.geo import (
    COASTAL_DISTRICT_IDS,
    COASTAL_TOLERANCE_M,
    GeoDirectory,
    load_geo_directory,
)

SYNC_SOURCE = "travel_poi_import"
DEFAULT_BATCH_SIZE = 500
MERGE_DISTANCE_M = 75.0
MERGE_SIMILARITY_MIN = 0.75
QUEUE_MIN_DISTANCE_M = 40.0
QUEUE_MAX_DISTANCE_M = 150.0
EARTH_RADIUS_M = 6_371_000.0
GRID_CELL_DEG = 0.002


@dataclass
class _InBatchPlace:
    place_id: str
    source: str
    source_id: str
    district_id: str
    upazila_id: str | None
    lng: float
    lat: float
    name_en: str | None
    name_bn: str | None
    name_norm: str
    name_roman: str
    category: str
    tags: dict[str, Any]
    merged_source_ids: list[str]
    source_license: str
    source_confidence: float | None
    is_featured: bool

    def as_row(self) -> dict[str, Any]:
        return {
            "id": self.place_id,
            "source": self.source,
            "source_id": self.source_id,
            "name_en": self.name_en,
            "name_bn": self.name_bn,
            "name_norm": self.name_norm,
            "tags": self.tags,
            "merged_source_ids": self.merged_source_ids,
        }


@dataclass
class _DbSurvivorState:
    place_id: str
    source: str
    source_id: str
    name_en: str | None
    name_bn: str | None
    name_norm: str
    name_roman: str
    tags: dict[str, Any]
    merged_source_ids: list[str]
    dirty: bool = False

    def as_row(self) -> dict[str, Any]:
        return {
            "id": self.place_id,
            "source": self.source,
            "source_id": self.source_id,
            "name_en": self.name_en,
            "name_bn": self.name_bn,
            "name_norm": self.name_norm,
            "tags": self.tags,
            "merged_source_ids": self.merged_source_ids,
        }


@dataclass(frozen=True)
class _ResolvedCandidate:
    candidate: TravelPoiCandidate
    district_id: str
    upazila_id: str | None


@dataclass(frozen=True)
class _NeighborMatch:
    place_id: str
    distance_m: float
    row: dict[str, Any]
    in_batch_place: _InBatchPlace | None = None
    db_survivor: _DbSurvivorState | None = None


class _SpatialGrid:
    """Lightweight O(1) 2D grid index for intra-batch nearby POI conflation checks."""

    def __init__(self, cell_deg: float = GRID_CELL_DEG) -> None:
        self._cell_deg = cell_deg
        self._cells: dict[tuple[int, int], list[_InBatchPlace]] = defaultdict(list)

    def _cell(self, lng: float, lat: float) -> tuple[int, int]:
        return math.floor(lng / self._cell_deg), math.floor(lat / self._cell_deg)

    def add(self, place: _InBatchPlace) -> None:
        self._cells[self._cell(place.lng, place.lat)].append(place)

    def query(
        self, lng: float, lat: float, max_distance_m: float
    ) -> list[tuple[float, _InBatchPlace]]:
        cx, cy = self._cell(lng, lat)
        matches: list[tuple[float, _InBatchPlace]] = []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for place in self._cells.get((cx + dx, cy + dy), ()):
                    dist_m = _haversine_distance_m(lng, lat, place.lng, place.lat)
                    if dist_m <= max_distance_m:
                        matches.append((dist_m, place))
        return matches


def _chunked[T](items: Sequence[T], size: int) -> Iterator[Sequence[T]]:
    for start in range(0, len(items), size):
        yield items[start : start + size]


def _haversine_distance_m(lng1: float, lat1: float, lng2: float, lat2: float) -> float:
    lat1_r = math.radians(lat1)
    lat2_r = math.radians(lat2)
    d_lat = lat2_r - lat1_r
    d_lng = math.radians(lng2 - lng1)
    a = math.sin(d_lat / 2.0) ** 2 + (
        math.cos(lat1_r) * math.cos(lat2_r) * math.sin(d_lng / 2.0) ** 2
    )
    return 2.0 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


def _merge_best_seasons(existing: Any, incoming: Any) -> list[str]:
    merged: set[str] = set()
    for container in (existing, incoming):
        if isinstance(container, Sequence) and not isinstance(container, (str, bytes)):
            for val in container:
                s = str(val)
                if s in TRAVEL_SEASONS:
                    merged.add(s)
    return [season for season in TRAVEL_SEASONS if season in merged]


def _merge_tags(
    existing_tags: Mapping[str, Any], incoming_tags: Mapping[str, Any]
) -> dict[str, Any]:
    merged: dict[str, Any] = dict(incoming_tags)
    merged.update(existing_tags)
    seasons = _merge_best_seasons(
        existing_tags.get("best_seasons"), incoming_tags.get("best_seasons")
    )
    if seasons:
        merged["best_seasons"] = seasons
    else:
        merged.pop("best_seasons", None)
    return merged


def _build_name_keys(candidate: TravelPoiCandidate) -> tuple[str, str]:
    primary_text = candidate.name_bn or candidate.name_en or ""
    en_key = normalize_name_key(candidate.name_en) if candidate.name_en else ""
    bn_key = normalize_name_key(candidate.name_bn) if candidate.name_bn else ""
    name_norm = normalize_name_key(f"{en_key} {bn_key}".strip()) or normalize_name_key(primary_text)
    roman = transliterate_bn_to_roman(candidate.name_bn or candidate.name_en)
    return name_norm, roman or en_key


def _candidate_similarity(row: Mapping[str, Any], candidate: TravelPoiCandidate) -> float:
    scores = [
        name_similarity(str(row.get("name_en") or ""), candidate.name_en),
        name_similarity(str(row.get("name_bn") or ""), candidate.name_bn),
        name_similarity(str(row.get("name_en") or ""), candidate.name_bn),
        name_similarity(str(row.get("name_bn") or ""), candidate.name_en),
        name_similarity(str(row.get("name_norm") or ""), candidate.name_en or candidate.name_bn),
    ]
    return max(scores)


def _apply_merge_to_survivor(
    survivor: _InBatchPlace | _DbSurvivorState,
    candidate: TravelPoiCandidate,
) -> None:
    survivor.tags = _merge_tags(survivor.tags, candidate.tags)
    source_ref = f"{candidate.source}:{candidate.source_id}"
    if source_ref not in survivor.merged_source_ids and (
        survivor.source != candidate.source or survivor.source_id != candidate.source_id
    ):
        survivor.merged_source_ids.append(source_ref)

    name_norm, name_roman = _build_name_keys(candidate)
    if survivor.name_en is None and candidate.name_en is not None:
        survivor.name_en = candidate.name_en
    if survivor.name_bn is None and candidate.name_bn is not None:
        survivor.name_bn = candidate.name_bn
    if survivor.name_norm == "":
        survivor.name_norm = name_norm
    if survivor.name_roman == "":
        survivor.name_roman = name_roman
    if isinstance(survivor, _DbSurvivorState):
        survivor.dirty = True


def _ensure_stage_table(cur: psycopg.Cursor[DictRow]) -> None:
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS travel_osm_stage.poi_candidates (
          run_id            integer NOT NULL REFERENCES public.sync_runs(id) ON DELETE CASCADE,
          source            text NOT NULL,
          source_id         text NOT NULL,
          name_en           text,
          name_bn           text,
          category          text NOT NULL,
          geom              geometry(Point, 4326) NOT NULL,
          tags              jsonb NOT NULL DEFAULT '{}'::jsonb,
          source_license    text NOT NULL,
          source_confidence numeric(3,2),
          is_featured       boolean NOT NULL DEFAULT false,
          staged_at         timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (run_id, source, source_id)
        )
        """
    )


def _stage_candidates(
    cur: psycopg.Cursor[DictRow],
    *,
    run_id: int,
    candidates: Sequence[TravelPoiCandidate],
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> None:
    _ensure_stage_table(cur)
    cur.execute("DELETE FROM travel_osm_stage.poi_candidates WHERE run_id = %s", (run_id,))
    if not candidates:
        return

    for chunk in _chunked(candidates, batch_size):
        cur.execute(
            """
            INSERT INTO travel_osm_stage.poi_candidates (
              run_id, source, source_id, name_en, name_bn, category,
              geom, tags, source_license, source_confidence, is_featured
            )
            SELECT
              %s,
              t.source,
              t.source_id,
              t.name_en,
              t.name_bn,
              t.category,
              ST_SetSRID(ST_MakePoint(t.lng, t.lat), 4326),
              t.tags::jsonb,
              t.source_license,
              t.source_confidence,
              t.is_featured
            FROM unnest(
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::double precision[],
              %s::double precision[],
              %s::text[],
              %s::text[],
              %s::numeric[],
              %s::boolean[]
            ) AS t(
              source,
              source_id,
              name_en,
              name_bn,
              category,
              lng,
              lat,
              tags,
              source_license,
              source_confidence,
              is_featured
            )
            ON CONFLICT (run_id, source, source_id) DO UPDATE
            SET name_en           = EXCLUDED.name_en,
                name_bn           = EXCLUDED.name_bn,
                category          = EXCLUDED.category,
                geom              = EXCLUDED.geom,
                tags              = EXCLUDED.tags,
                source_license    = EXCLUDED.source_license,
                source_confidence = EXCLUDED.source_confidence,
                is_featured       = EXCLUDED.is_featured,
                staged_at         = now()
            """,
            (
                run_id,
                [c.source for c in chunk],
                [c.source_id for c in chunk],
                [c.name_en for c in chunk],
                [c.name_bn for c in chunk],
                [c.category for c in chunk],
                [c.lng for c in chunk],
                [c.lat for c in chunk],
                [json.dumps(c.tags, ensure_ascii=False) for c in chunk],
                [c.source_license for c in chunk],
                [c.source_confidence for c in chunk],
                [c.is_featured for c in chunk],
            ),
        )


def _bulk_lookup_existing_places(
    cur: psycopg.Cursor[DictRow],
    *,
    run_id: int,
) -> dict[tuple[str, str], dict[str, Any]]:
    cur.execute(
        """
        SELECT p.id, p.overlay_type, p.source, p.source_id
        FROM public.places p
        JOIN travel_osm_stage.poi_candidates s
          ON s.run_id = %s
         AND p.source = s.source
         AND p.source_id = s.source_id
        """,
        (run_id,),
    )
    return {(str(row["source"]), str(row["source_id"])): dict(row) for row in cur.fetchall()}


def _bulk_resolve_admin_codes(
    cur: psycopg.Cursor[DictRow],
    *,
    run_id: int,
    candidates: Sequence[TravelPoiCandidate],
    geo: GeoDirectory,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> dict[tuple[str, str], tuple[str | None, str | None]]:
    resolved: dict[tuple[str, str], tuple[str | None, str | None]] = {}
    need_pg: list[TravelPoiCandidate] = []
    for candidate in candidates:
        key = (candidate.source, candidate.source_id)
        if candidate.district_id and geo.has_district(candidate.district_id):
            upazila_id = (
                candidate.upazila_id
                if candidate.upazila_id
                and geo.is_upazila_in_district(candidate.upazila_id, candidate.district_id)
                else None
            )
            resolved[key] = (candidate.district_id, upazila_id)
        else:
            need_pg.append(candidate)

    for chunk in _chunked(need_pg, batch_size):
        cur.execute(
            """
            SELECT k.source,
                   k.source_id,
                   COALESCE(exact_d.id, coastal_d.id) AS district_id,
                   upz.id AS upazila_id
            FROM unnest(%s::text[], %s::text[]) AS k(source, source_id)
            JOIN travel_osm_stage.poi_candidates s
              ON s.run_id = %s
             AND s.source = k.source
             AND s.source_id = k.source_id
            LEFT JOIN LATERAL (
              SELECT gd.id
              FROM public.geo_districts gd
              WHERE ST_Covers(gd.geom, s.geom)
              ORDER BY gd.id ASC
              LIMIT 1
            ) exact_d ON true
            LEFT JOIN LATERAL (
              SELECT gd.id
              FROM public.geo_districts gd
              WHERE exact_d.id IS NULL
                AND gd.id = ANY(%s)
                AND ST_DWithin(gd.geom::geography, s.geom::geography, %s)
              ORDER BY ST_Distance(gd.geom::geography, s.geom::geography) ASC, gd.id ASC
              LIMIT 1
            ) coastal_d ON true
            LEFT JOIN LATERAL (
              SELECT gu.id
              FROM public.geo_upazilas gu
              WHERE gu.district_id = COALESCE(exact_d.id, coastal_d.id)
                AND ST_Covers(gu.geom, s.geom)
              ORDER BY gu.id ASC
              LIMIT 1
            ) upz ON true
            """,
            (
                [c.source for c in chunk],
                [c.source_id for c in chunk],
                run_id,
                list(COASTAL_DISTRICT_IDS),
                COASTAL_TOLERANCE_M,
            ),
        )
        for row in cur.fetchall():
            district_id = str(row["district_id"]) if row["district_id"] is not None else None
            upazila_id = str(row["upazila_id"]) if row["upazila_id"] is not None else None
            resolved[(str(row["source"]), str(row["source_id"]))] = (district_id, upazila_id)
        for candidate in chunk:
            resolved.setdefault((candidate.source, candidate.source_id), (None, None))

    return resolved


def _bulk_find_nearby_travel_places(
    cur: psycopg.Cursor[DictRow],
    *,
    run_id: int,
    candidates: Sequence[TravelPoiCandidate],
    max_distance_m: float,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> dict[tuple[str, str], list[dict[str, Any]]]:
    nearby_map: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    if not candidates:
        return nearby_map

    for chunk in _chunked(candidates, batch_size):
        cur.execute(
            """
            SELECT k.source AS cand_source,
                   k.source_id AS cand_source_id,
                   p.id,
                   p.source,
                   p.source_id,
                   p.name_en,
                   p.name_bn,
                   p.name_norm,
                   p.name_roman,
                   p.tags,
                   p.merged_source_ids,
                   ST_Distance(p.eff_geom::geography, s.geom::geography) AS distance_m
            FROM unnest(%s::text[], %s::text[]) AS k(source, source_id)
            JOIN travel_osm_stage.poi_candidates s
              ON s.run_id = %s
             AND s.source = k.source
             AND s.source_id = k.source_id
            JOIN public.places p
              ON p.overlay_type = 'travel'
             AND p.is_active
             AND NOT p.is_hidden
             AND p.merged_into IS NULL
             AND p.eff_geom && ST_Expand(s.geom, 0.0025)
             AND ST_DWithin(p.eff_geom::geography, s.geom::geography, %s)
            ORDER BY k.source, k.source_id, distance_m ASC, p.id ASC
            """,
            (
                [c.source for c in chunk],
                [c.source_id for c in chunk],
                run_id,
                max_distance_m,
            ),
        )
        for row in cur.fetchall():
            key = (str(row["cand_source"]), str(row["cand_source_id"]))
            nearby_map[key].append(dict(row))

    return nearby_map


def _batch_upsert_travel_places(
    cur: psycopg.Cursor[DictRow],
    places: Sequence[_InBatchPlace],
    *,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> tuple[int, int]:
    if not places:
        return 0, 0

    inserted_count = 0
    updated_count = 0
    for chunk in _chunked(places, batch_size):
        cur.execute(
            """
            INSERT INTO public.places (
              id, overlay_type, source, source_id, district_id, upazila_id,
              geom, name_en, name_bn, name_norm, name_roman,
              category, cuisines, tags, merged_source_ids, source_license, source_confidence,
              is_featured, publish_state, missed_imports, first_seen_at, last_seen_at, updated_at
            )
            SELECT
              t.id,
              'travel',
              t.source,
              t.source_id,
              t.district_id,
              t.upazila_id,
              ST_SetSRID(ST_MakePoint(t.lng, t.lat), 4326),
              t.name_en,
              t.name_bn,
              t.name_norm,
              t.name_roman,
              t.category,
              '{}'::text[],
              t.tags::jsonb,
              t.merged_source_ids::jsonb,
              t.source_license,
              t.source_confidence,
              t.is_featured,
              'published',
              0,
              now(),
              now(),
              now()
            FROM unnest(
              %s::uuid[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::double precision[],
              %s::double precision[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::numeric[],
              %s::boolean[]
            ) AS t(
              id,
              source,
              source_id,
              district_id,
              upazila_id,
              lng,
              lat,
              name_en,
              name_bn,
              name_norm,
              name_roman,
              category,
              tags,
              merged_source_ids,
              source_license,
              source_confidence,
              is_featured
            )
            ON CONFLICT (source, source_id) DO UPDATE
            SET district_id       = EXCLUDED.district_id,
                upazila_id        = COALESCE(EXCLUDED.upazila_id, public.places.upazila_id),
                geom              = EXCLUDED.geom,
                name_en           = COALESCE(EXCLUDED.name_en, public.places.name_en),
                name_bn           = COALESCE(EXCLUDED.name_bn, public.places.name_bn),
                name_norm         = EXCLUDED.name_norm,
                name_roman        = EXCLUDED.name_roman,
                category          = EXCLUDED.category,
                cuisines          = '{}'::text[],
                tags              = public.places.tags || EXCLUDED.tags,
                merged_source_ids = CASE
                  WHEN jsonb_array_length(EXCLUDED.merged_source_ids) = 0
                    THEN public.places.merged_source_ids
                  ELSE (
                    SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
                    FROM jsonb_array_elements_text(
                      public.places.merged_source_ids || EXCLUDED.merged_source_ids
                    ) AS val
                  )
                END,
                source_license    = EXCLUDED.source_license,
                source_confidence = EXCLUDED.source_confidence,
                missed_imports    = 0,
                last_seen_at      = now(),
                updated_at        = now()
            WHERE public.places.overlay_type = 'travel'
            RETURNING id, (xmax = 0) AS inserted
            """,
            (
                [p.place_id for p in chunk],
                [p.source for p in chunk],
                [p.source_id for p in chunk],
                [p.district_id for p in chunk],
                [p.upazila_id for p in chunk],
                [p.lng for p in chunk],
                [p.lat for p in chunk],
                [p.name_en for p in chunk],
                [p.name_bn for p in chunk],
                [p.name_norm for p in chunk],
                [p.name_roman for p in chunk],
                [p.category for p in chunk],
                [json.dumps(p.tags, ensure_ascii=False) for p in chunk],
                [json.dumps(p.merged_source_ids, ensure_ascii=False) for p in chunk],
                [p.source_license for p in chunk],
                [p.source_confidence for p in chunk],
                [p.is_featured for p in chunk],
            ),
        )
        rows = cur.fetchall()
        if len(rows) != len(chunk):
            raise RuntimeError(f"Upsert returned {len(rows)} rows for {len(chunk)} places")
        chunk_inserted = sum(1 for row in rows if bool(row["inserted"]))
        inserted_count += chunk_inserted
        updated_count += len(rows) - chunk_inserted
    return inserted_count, updated_count


def _batch_merge_db_survivors(
    cur: psycopg.Cursor[DictRow],
    survivors: Sequence[_DbSurvivorState],
    *,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> None:
    dirty = [s for s in survivors if s.dirty]
    if not dirty:
        return

    for chunk in _chunked(dirty, batch_size):
        cur.execute(
            """
            UPDATE public.places AS p
            SET name_en           = COALESCE(p.name_en, v.name_en),
                name_bn           = COALESCE(p.name_bn, v.name_bn),
                name_norm         = CASE
                  WHEN p.name_norm = '' THEN v.name_norm ELSE p.name_norm
                END,
                name_roman        = CASE
                  WHEN p.name_roman = '' THEN v.name_roman ELSE p.name_roman
                END,
                tags              = v.tags::jsonb,
                merged_source_ids = v.merged_source_ids::jsonb,
                missed_imports    = 0,
                last_seen_at      = now(),
                updated_at        = now()
            FROM unnest(
              %s::uuid[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[],
              %s::text[]
            ) AS v(id, name_en, name_bn, name_norm, name_roman, tags, merged_source_ids)
            WHERE p.id = v.id
              AND p.overlay_type = 'travel'
            """,
            (
                [s.place_id for s in chunk],
                [s.name_en for s in chunk],
                [s.name_bn for s in chunk],
                [s.name_norm for s in chunk],
                [s.name_roman for s in chunk],
                [json.dumps(s.tags, ensure_ascii=False) for s in chunk],
                [json.dumps(s.merged_source_ids, ensure_ascii=False) for s in chunk],
            ),
        )


def _batch_queue_conflation(
    cur: psycopg.Cursor[DictRow],
    entries: Sequence[tuple[str, str, float, float]],
    *,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> int:
    unique_entries: list[tuple[str, str, float, float]] = []
    seen_pairs: set[tuple[str, str]] = set()
    for primary_id, candidate_id, distance_m, similarity in entries:
        if primary_id == candidate_id or (primary_id, candidate_id) in seen_pairs:
            continue
        seen_pairs.add((primary_id, candidate_id))
        clamped_dist = round(min(9999.99, max(0.0, distance_m)), 2)
        clamped_sim = round(min(1.0, max(0.0, similarity)), 2)
        unique_entries.append((primary_id, candidate_id, clamped_dist, clamped_sim))

    if not unique_entries:
        return 0

    queued_count = 0
    for chunk in _chunked(unique_entries, batch_size):
        cur.execute(
            """
            INSERT INTO public.conflation_review_queue (
              primary_place_id, candidate_place_id, distance_m, name_similarity, status
            )
            SELECT
              t.primary_place_id,
              t.candidate_place_id,
              t.distance_m,
              t.name_similarity,
              'pending'
            FROM unnest(
              %s::uuid[],
              %s::uuid[],
              %s::numeric[],
              %s::numeric[]
            ) AS t(primary_place_id, candidate_place_id, distance_m, name_similarity)
            ON CONFLICT (primary_place_id, candidate_place_id) DO NOTHING
            """,
            (
                [item[0] for item in chunk],
                [item[1] for item in chunk],
                [item[2] for item in chunk],
                [item[3] for item in chunk],
            ),
        )
        queued_count += max(cur.rowcount, 0)
    return queued_count


def _batch_log_travel_rejects(
    cur: psycopg.Cursor[DictRow],
    *,
    run_id: int,
    rejects: Sequence[RejectedPoiCandidate],
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> None:
    if not rejects:
        return

    for chunk in _chunked(rejects, batch_size):
        cur.execute(
            """
            INSERT INTO public.travel_import_rejects (run_id, source, source_id, reason, payload)
            SELECT %s, t.source, t.source_id, t.reason, t.payload::jsonb
            FROM unnest(%s::text[], %s::text[], %s::text[], %s::text[])
              AS t(source, source_id, reason, payload)
            """,
            (
                run_id,
                [r.source for r in chunk],
                [r.source_id for r in chunk],
                [r.reason for r in chunk],
                [json.dumps(r.payload or {}, ensure_ascii=False, default=str) for r in chunk],
            ),
        )


def _to_in_batch_place(item: _ResolvedCandidate) -> _InBatchPlace:
    c = item.candidate
    name_norm, name_roman = _build_name_keys(c)
    return _InBatchPlace(
        place_id=stable_uuid_v4(c.source, c.source_id),
        source=c.source,
        source_id=c.source_id,
        district_id=item.district_id,
        upazila_id=item.upazila_id,
        lng=c.lng,
        lat=c.lat,
        name_en=c.name_en,
        name_bn=c.name_bn,
        name_norm=name_norm,
        name_roman=name_roman,
        category=c.category,
        tags=dict(c.tags),
        merged_source_ids=[],
        source_license=c.source_license,
        source_confidence=c.source_confidence,
        is_featured=c.is_featured,
    )


def import_travel_candidates(
    conn: psycopg.Connection[DictRow],
    *,
    candidates: Sequence[TravelPoiCandidate],
    rejected: Sequence[RejectedPoiCandidate] = (),
    valkey_url: str | None = None,
    epoch_bumper: Callable[[str], int] = bump_travel_epoch,
    geo: GeoDirectory | None = None,
    started_at: datetime | None = None,
    dataset_version: str | None = None,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> PoiImportSummary:
    """Import Travel POIs transactionally into PostGIS using batched SQL operations."""
    if batch_size < 1:
        raise ValueError("batch_size must be >= 1")

    geo_dir = geo or load_geo_directory()
    ts = started_at or now_bst()
    version = dataset_version or now_bst_ymd()

    all_rejects: list[RejectedPoiCandidate] = list(rejected)
    deduped_map: dict[tuple[str, str], TravelPoiCandidate] = {}
    missing_name_count = 0
    for candidate in candidates:
        if not candidate.name_en and not candidate.name_bn:
            all_rejects.append(
                RejectedPoiCandidate(
                    source=candidate.source,
                    source_id=candidate.source_id,
                    reason="missing_name",
                    payload={"category": candidate.category},
                )
            )
            missing_name_count += 1
            continue
        deduped_map[(candidate.source, candidate.source_id)] = candidate
    staged_candidates = list(deduped_map.values())

    inserted_count = 0
    updated_count = 0
    merged_count = 0
    conflation_queued_count = 0
    skipped_food_collisions = 0
    outside_bd_count = 0

    with conn.transaction(), conn.cursor() as cur:
        run_id = start_sync_run(cur, source=SYNC_SOURCE, dataset_version=version, started_at=ts)
        _stage_candidates(cur, run_id=run_id, candidates=staged_candidates, batch_size=batch_size)
        print(
            f"[travel-poi-import] run={run_id} staged={len(staged_candidates)} "
            f"pre_rejected={len(all_rejects)}",
            file=sys.stderr,
        )

        existing_by_key = _bulk_lookup_existing_places(cur, run_id=run_id)
        non_colliding: list[TravelPoiCandidate] = []
        for candidate in staged_candidates:
            existing = existing_by_key.get((candidate.source, candidate.source_id))
            if existing is not None and existing["overlay_type"] != "travel":
                all_rejects.append(
                    RejectedPoiCandidate(
                        source=candidate.source,
                        source_id=candidate.source_id,
                        reason="food_overlay_owner",
                        payload={
                            "existing_place_id": str(existing["id"]),
                            "existing_overlay_type": str(existing["overlay_type"]),
                        },
                    )
                )
                skipped_food_collisions += 1
                continue
            non_colliding.append(candidate)

        admin_codes = _bulk_resolve_admin_codes(
            cur,
            run_id=run_id,
            candidates=non_colliding,
            geo=geo_dir,
            batch_size=batch_size,
        )

        existing_travel_updates: list[_InBatchPlace] = []
        new_candidates: list[_ResolvedCandidate] = []
        for candidate in non_colliding:
            district_id, upazila_id = admin_codes.get(
                (candidate.source, candidate.source_id), (None, None)
            )
            if district_id is None:
                all_rejects.append(
                    RejectedPoiCandidate(
                        source=candidate.source,
                        source_id=candidate.source_id,
                        reason="outside_bangladesh",
                        payload={"lng": candidate.lng, "lat": candidate.lat},
                    )
                )
                outside_bd_count += 1
                continue

            resolved = _ResolvedCandidate(
                candidate=candidate,
                district_id=district_id,
                upazila_id=upazila_id,
            )
            if (candidate.source, candidate.source_id) in existing_by_key:
                existing_travel_updates.append(_to_in_batch_place(resolved))
            else:
                new_candidates.append(resolved)

        print(
            f"[travel-poi-import] run={run_id} existing_updates={len(existing_travel_updates)} "
            f"new_candidates={len(new_candidates)} food_collisions={skipped_food_collisions} "
            f"outside_bd={outside_bd_count}",
            file=sys.stderr,
        )

        if existing_travel_updates:
            ins_existing, upd_existing = _batch_upsert_travel_places(
                cur, existing_travel_updates, batch_size=batch_size
            )
            inserted_count += ins_existing
            updated_count += upd_existing

        db_nearby_by_key = _bulk_find_nearby_travel_places(
            cur,
            run_id=run_id,
            candidates=[item.candidate for item in new_candidates],
            max_distance_m=QUEUE_MAX_DISTANCE_M,
            batch_size=batch_size,
        )

        db_survivor_states: dict[str, _DbSurvivorState] = {}
        in_batch_grid = _SpatialGrid()
        pending_inserts: list[_InBatchPlace] = []
        pending_conflations: list[tuple[str, str, float, float]] = []

        for item in new_candidates:
            candidate = item.candidate
            key = (candidate.source, candidate.source_id)

            combined_neighbors: list[_NeighborMatch] = []
            for db_row in db_nearby_by_key.get(key, ()):
                db_id = str(db_row["id"])
                survivor_state = db_survivor_states.get(db_id)
                if survivor_state is None:
                    raw_tags = db_row.get("tags")
                    raw_merged = db_row.get("merged_source_ids")
                    survivor_state = _DbSurvivorState(
                        place_id=db_id,
                        source=str(db_row["source"]),
                        source_id=str(db_row["source_id"]),
                        name_en=str(db_row["name_en"]) if db_row["name_en"] is not None else None,
                        name_bn=str(db_row["name_bn"]) if db_row["name_bn"] is not None else None,
                        name_norm=str(db_row.get("name_norm") or ""),
                        name_roman=str(db_row.get("name_roman") or ""),
                        tags=dict(raw_tags) if isinstance(raw_tags, Mapping) else {},
                        merged_source_ids=(
                            [str(v) for v in raw_merged]
                            if isinstance(raw_merged, Sequence)
                            and not isinstance(raw_merged, (str, bytes))
                            else []
                        ),
                    )
                    db_survivor_states[db_id] = survivor_state
                combined_neighbors.append(
                    _NeighborMatch(
                        place_id=db_id,
                        distance_m=float(db_row["distance_m"]),
                        row=survivor_state.as_row(),
                        db_survivor=survivor_state,
                    )
                )

            for dist_m, in_batch in in_batch_grid.query(
                candidate.lng, candidate.lat, QUEUE_MAX_DISTANCE_M
            ):
                combined_neighbors.append(
                    _NeighborMatch(
                        place_id=in_batch.place_id,
                        distance_m=dist_m,
                        row=in_batch.as_row(),
                        in_batch_place=in_batch,
                    )
                )

            combined_neighbors.sort(key=lambda m: (m.distance_m, m.place_id))
            best_match: _NeighborMatch | None = None
            best_sim = 0.0
            for neighbor in combined_neighbors[:10]:
                sim = _candidate_similarity(neighbor.row, candidate)
                dist = neighbor.distance_m
                if (sim > best_sim or (best_match is None and dist <= QUEUE_MAX_DISTANCE_M)) and (
                    sim >= best_sim
                ):
                    best_match = neighbor
                    best_sim = sim

            if (
                best_match is not None
                and best_match.distance_m <= MERGE_DISTANCE_M
                and best_sim >= MERGE_SIMILARITY_MIN
            ):
                target = best_match.db_survivor or best_match.in_batch_place
                if target is not None:
                    _apply_merge_to_survivor(target, candidate)
                merged_count += 1
                continue

            new_place = _to_in_batch_place(item)
            pending_inserts.append(new_place)
            in_batch_grid.add(new_place)

            if (
                best_match is not None
                and QUEUE_MIN_DISTANCE_M <= best_match.distance_m <= QUEUE_MAX_DISTANCE_M
                and best_sim >= 0.30
            ):
                pending_conflations.append(
                    (best_match.place_id, new_place.place_id, best_match.distance_m, best_sim)
                )

        _batch_merge_db_survivors(cur, list(db_survivor_states.values()), batch_size=batch_size)
        ins_new, upd_new = _batch_upsert_travel_places(cur, pending_inserts, batch_size=batch_size)
        inserted_count += ins_new
        updated_count += upd_new
        conflation_queued_count += _batch_queue_conflation(
            cur, pending_conflations, batch_size=batch_size
        )
        _batch_log_travel_rejects(cur, run_id=run_id, rejects=all_rejects, batch_size=batch_size)
        rejected_count = len(all_rejects)

        print(
            f"[travel-poi-import] run={run_id} inserted={inserted_count} updated={updated_count} "
            f"merged={merged_count} conflation_queued={conflation_queued_count} "
            f"rejected={rejected_count}",
            file=sys.stderr,
        )

        cur.execute("DELETE FROM travel_osm_stage.poi_candidates WHERE run_id = %s", (run_id,))
        imported_count = inserted_count + updated_count + merged_count
        finish_sync_run(
            cur,
            run_id=run_id,
            imported_count=imported_count,
            status="succeeded",
            dataset_version=version,
            notes={
                "inserted": inserted_count,
                "updated": updated_count,
                "merged": merged_count,
                "conflation_queued": conflation_queued_count,
                "rejected": rejected_count,
                "skipped_food_collisions": skipped_food_collisions,
            },
        )

    epoch: int | None = None
    if imported_count > 0 and valkey_url:
        epoch = epoch_bumper(valkey_url)

    return PoiImportSummary(
        run_id=run_id,
        dataset_version=version,
        imported_count=imported_count,
        inserted_count=inserted_count,
        updated_count=updated_count,
        merged_count=merged_count,
        conflation_queued_count=conflation_queued_count,
        rejected_count=rejected_count,
        skipped_food_collisions=skipped_food_collisions,
        epoch=epoch,
    )
