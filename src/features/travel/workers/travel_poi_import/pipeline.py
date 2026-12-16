"""Idempotent PostGIS Travel POI import pipeline with collision & conflation guards."""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping, Sequence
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
    log_travel_reject,
    now_bst,
    now_bst_ymd,
    stable_uuid_v4,
    start_sync_run,
)
from travel_shared.geo import GeoDirectory, load_geo_directory, resolve_admin_area_pg

SYNC_SOURCE = "travel_poi_import"
MERGE_DISTANCE_M = 75.0
MERGE_SIMILARITY_MIN = 0.75
QUEUE_MIN_DISTANCE_M = 40.0
QUEUE_MAX_DISTANCE_M = 150.0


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


def _resolve_admin_codes(
    cur: psycopg.Cursor[DictRow],
    candidate: TravelPoiCandidate,
    geo: GeoDirectory,
) -> tuple[str | None, str | None]:
    if candidate.district_id and geo.has_district(candidate.district_id):
        upazila_id = (
            candidate.upazila_id
            if candidate.upazila_id
            and geo.is_upazila_in_district(candidate.upazila_id, candidate.district_id)
            else None
        )
        return candidate.district_id, upazila_id
    return resolve_admin_area_pg(cur, lng=candidate.lng, lat=candidate.lat)


def _find_nearby_travel_places(
    cur: psycopg.Cursor[DictRow],
    *,
    lng: float,
    lat: float,
    max_distance_m: float,
) -> list[dict[str, Any]]:
    cur.execute(
        """
        SELECT id,
               source,
               source_id,
               name_en,
               name_bn,
               name_norm,
               tags,
               merged_source_ids,
               ST_Distance(
                 eff_geom::geography,
                 ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
               ) AS distance_m
        FROM public.places
        WHERE overlay_type = 'travel'
          AND is_active
          AND NOT is_hidden
          AND merged_into IS NULL
          AND ST_DWithin(
                eff_geom::geography,
                ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography,
                %s
              )
        ORDER BY distance_m ASC, id ASC
        LIMIT 10
        """,
        (lng, lat, lng, lat, max_distance_m),
    )
    return list(cur.fetchall())


def _merge_into_survivor(
    cur: psycopg.Cursor[DictRow],
    *,
    survivor: Mapping[str, Any],
    candidate: TravelPoiCandidate,
) -> None:
    existing_tags = survivor.get("tags")
    tags_map: Mapping[str, Any] = existing_tags if isinstance(existing_tags, Mapping) else {}
    merged_tags = _merge_tags(tags_map, candidate.tags)

    existing_merged = survivor.get("merged_source_ids")
    merged_ids: list[str] = (
        [str(item) for item in existing_merged]
        if isinstance(existing_merged, Sequence) and not isinstance(existing_merged, (str, bytes))
        else []
    )
    source_ref = f"{candidate.source}:{candidate.source_id}"
    if source_ref not in merged_ids and (
        str(survivor["source"]) != candidate.source
        or str(survivor["source_id"]) != candidate.source_id
    ):
        merged_ids.append(source_ref)

    name_norm, name_roman = _build_name_keys(candidate)
    cur.execute(
        """
        UPDATE public.places
        SET name_en           = COALESCE(name_en, %s),
            name_bn           = COALESCE(name_bn, %s),
            name_norm         = CASE WHEN name_norm = '' THEN %s ELSE name_norm END,
            name_roman        = CASE WHEN name_roman = '' THEN %s ELSE name_roman END,
            tags              = %s::jsonb,
            merged_source_ids = %s::jsonb,
            missed_imports    = 0,
            last_seen_at      = now(),
            updated_at        = now()
        WHERE id = %s::uuid
          AND overlay_type = 'travel'
        """,
        (
            candidate.name_en,
            candidate.name_bn,
            name_norm,
            name_roman,
            json.dumps(merged_tags, ensure_ascii=False),
            json.dumps(merged_ids, ensure_ascii=False),
            str(survivor["id"]),
        ),
    )


def _upsert_travel_place(
    cur: psycopg.Cursor[DictRow],
    *,
    candidate: TravelPoiCandidate,
    district_id: str,
    upazila_id: str | None,
) -> tuple[str, bool]:
    place_id = stable_uuid_v4(candidate.source, candidate.source_id)
    name_norm, name_roman = _build_name_keys(candidate)
    tags_json = json.dumps(candidate.tags, ensure_ascii=False)
    cur.execute(
        """
        INSERT INTO public.places (
          id, overlay_type, source, source_id, district_id, upazila_id,
          geom, name_en, name_bn, name_norm, name_roman,
          category, cuisines, tags, source_license, source_confidence,
          is_featured, publish_state, missed_imports, first_seen_at, last_seen_at, updated_at
        )
        VALUES (
          %s::uuid, 'travel', %s, %s, %s, %s,
          ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s, %s, %s,
          %s, '{}'::text[], %s::jsonb, %s, %s,
          %s, 'published', 0, now(), now(), now()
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
            source_license    = EXCLUDED.source_license,
            source_confidence = EXCLUDED.source_confidence,
            missed_imports    = 0,
            last_seen_at      = now(),
            updated_at        = now()
        WHERE public.places.overlay_type = 'travel'
        RETURNING id, (xmax = 0) AS inserted
        """,
        (
            place_id,
            candidate.source,
            candidate.source_id,
            district_id,
            upazila_id,
            candidate.lng,
            candidate.lat,
            candidate.name_en,
            candidate.name_bn,
            name_norm,
            name_roman,
            candidate.category,
            tags_json,
            candidate.source_license,
            candidate.source_confidence,
            candidate.is_featured,
        ),
    )
    row = cur.fetchone()
    if row is None:
        raise RuntimeError(f"Upsert produced no row for {candidate.source}:{candidate.source_id}")
    return str(row["id"]), bool(row["inserted"])


def _queue_conflation(
    cur: psycopg.Cursor[DictRow],
    *,
    primary_place_id: str,
    candidate_place_id: str,
    distance_m: float,
    similarity: float,
) -> bool:
    if primary_place_id == candidate_place_id:
        return False
    clamped_dist = round(min(9999.99, max(0.0, distance_m)), 2)
    clamped_sim = round(min(1.0, max(0.0, similarity)), 2)
    cur.execute(
        """
        INSERT INTO public.conflation_review_queue (
          primary_place_id, candidate_place_id, distance_m, name_similarity, status
        )
        VALUES (%s::uuid, %s::uuid, %s, %s, 'pending')
        ON CONFLICT (primary_place_id, candidate_place_id) DO NOTHING
        """,
        (primary_place_id, candidate_place_id, clamped_dist, clamped_sim),
    )
    return cur.rowcount > 0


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
) -> None:
    _ensure_stage_table(cur)
    cur.execute("DELETE FROM travel_osm_stage.poi_candidates WHERE run_id = %s", (run_id,))
    for candidate in candidates:
        cur.execute(
            """
            INSERT INTO travel_osm_stage.poi_candidates (
              run_id, source, source_id, name_en, name_bn, category,
              geom, tags, source_license, source_confidence, is_featured
            )
            VALUES (
              %s, %s, %s, %s, %s, %s,
              ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s::jsonb, %s, %s, %s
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
                candidate.source,
                candidate.source_id,
                candidate.name_en,
                candidate.name_bn,
                candidate.category,
                candidate.lng,
                candidate.lat,
                json.dumps(candidate.tags, ensure_ascii=False),
                candidate.source_license,
                candidate.source_confidence,
                candidate.is_featured,
            ),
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
) -> PoiImportSummary:
    """Import Travel POIs transactionally into PostGIS and invalidate Valkey cache when changed."""
    geo_dir = geo or load_geo_directory()
    ts = started_at or now_bst()
    version = dataset_version or now_bst_ymd()

    inserted_count = 0
    updated_count = 0
    merged_count = 0
    conflation_queued_count = 0
    rejected_count = 0
    skipped_food_collisions = 0

    with conn.transaction(), conn.cursor() as cur:
        run_id = start_sync_run(cur, source=SYNC_SOURCE, dataset_version=version, started_at=ts)
        _stage_candidates(cur, run_id=run_id, candidates=candidates)

        for rej in rejected:
            log_travel_reject(
                cur,
                run_id=run_id,
                source=rej.source,
                source_id=rej.source_id,
                reason=rej.reason,
                payload=rej.payload,
            )
            rejected_count += 1

        for candidate in candidates:
            if not candidate.name_en and not candidate.name_bn:
                log_travel_reject(
                    cur,
                    run_id=run_id,
                    source=candidate.source,
                    source_id=candidate.source_id,
                    reason="missing_name",
                    payload={"category": candidate.category},
                )
                rejected_count += 1
                continue

            cur.execute(
                """
                SELECT id, overlay_type
                FROM public.places
                WHERE source = %s AND source_id = %s
                """,
                (candidate.source, candidate.source_id),
            )
            existing_by_source = cur.fetchone()
            if existing_by_source is not None and existing_by_source["overlay_type"] != "travel":
                log_travel_reject(
                    cur,
                    run_id=run_id,
                    source=candidate.source,
                    source_id=candidate.source_id,
                    reason="food_overlay_owner",
                    payload={
                        "existing_place_id": str(existing_by_source["id"]),
                        "existing_overlay_type": str(existing_by_source["overlay_type"]),
                    },
                )
                skipped_food_collisions += 1
                rejected_count += 1
                continue

            district_id, upazila_id = _resolve_admin_codes(cur, candidate, geo_dir)
            if district_id is None:
                log_travel_reject(
                    cur,
                    run_id=run_id,
                    source=candidate.source,
                    source_id=candidate.source_id,
                    reason="outside_bangladesh",
                    payload={"lng": candidate.lng, "lat": candidate.lat},
                )
                rejected_count += 1
                continue

            if existing_by_source is not None:
                _upsert_travel_place(
                    cur, candidate=candidate, district_id=district_id, upazila_id=upazila_id
                )
                updated_count += 1
                continue

            nearby = _find_nearby_travel_places(
                cur,
                lng=candidate.lng,
                lat=candidate.lat,
                max_distance_m=QUEUE_MAX_DISTANCE_M,
            )
            best_match: dict[str, Any] | None = None
            best_sim = 0.0
            for neighbor in nearby:
                sim = _candidate_similarity(neighbor, candidate)
                dist = float(neighbor["distance_m"])
                if (sim > best_sim or (best_match is None and dist <= QUEUE_MAX_DISTANCE_M)) and (
                    sim >= best_sim
                ):
                    best_match = neighbor
                    best_sim = sim

            if (
                best_match is not None
                and float(best_match["distance_m"]) <= MERGE_DISTANCE_M
                and best_sim >= MERGE_SIMILARITY_MIN
            ):
                _merge_into_survivor(cur, survivor=best_match, candidate=candidate)
                merged_count += 1
                continue

            new_place_id, was_inserted = _upsert_travel_place(
                cur, candidate=candidate, district_id=district_id, upazila_id=upazila_id
            )
            if was_inserted:
                inserted_count += 1
            else:
                updated_count += 1

            if (
                best_match is not None
                and QUEUE_MIN_DISTANCE_M <= float(best_match["distance_m"]) <= QUEUE_MAX_DISTANCE_M
                and best_sim >= 0.30
            ):
                queued = _queue_conflation(
                    cur,
                    primary_place_id=str(best_match["id"]),
                    candidate_place_id=new_place_id,
                    distance_m=float(best_match["distance_m"]),
                    similarity=best_sim,
                )
                if queued:
                    conflation_queued_count += 1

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
