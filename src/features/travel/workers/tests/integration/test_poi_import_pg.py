"""Live Docker PostGIS + Valkey integration tests for Travel POI importer."""

from __future__ import annotations

import os
import shutil
import subprocess
import uuid
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import urlparse, urlunparse

import psycopg
import pytest
from psycopg.rows import DictRow, dict_row

from travel_poi_import.models import RejectedPoiCandidate, TravelPoiCandidate
from travel_poi_import.osm_ingest import parse_overpass_elements
from travel_poi_import.overture_ingest import parse_overture_records
from travel_poi_import.pipeline import import_travel_candidates
from travel_shared.cache import get_travel_epoch
from travel_shared.config import TRAVEL_ROOT

pytestmark = pytest.mark.integration

DEFAULT_PG_ADMIN_URL = "postgresql://travel@127.0.0.1:55434/postgres?sslmode=disable"
DEFAULT_VALKEY_URL = "valkey://127.0.0.1:56381/0"


def _with_database(base_url: str, db_name: str) -> str:
    parsed = urlparse(base_url)
    return urlunparse(parsed._replace(path=f"/{db_name}"))


def _seed_test_admin_polygons(conn: psycopg.Connection[DictRow]) -> None:
    """Seed realistic COD-AB polygons for test districts & upazilas."""
    districts = [
        (
            "BD3026",
            "Dhaka",
            "ঢাকা",
            "SRID=4326;MULTIPOLYGON(((90.30 23.68,90.50 23.68,90.50 23.88,90.30 23.88,"
            "90.30 23.68)))",
        ),
        (
            "BD2022",
            "Cox's Bazar",
            "কক্সবাজার",
            "SRID=4326;MULTIPOLYGON(((91.90 21.35,92.15 21.35,92.15 21.55,91.90 21.55,"
            "91.90 21.35)))",
        ),
        (
            "BD4001",
            "Bagerhat",
            "বাগেরহাট",
            "SRID=4326;MULTIPOLYGON(((89.65 22.60,89.85 22.60,89.85 22.75,89.65 22.75,"
            "89.65 22.60)))",
        ),
        (
            "BD6090",
            "Sunamganj",
            "সুনামগঞ্জ",
            "SRID=4326;MULTIPOLYGON(((91.00 25.00,91.20 25.00,91.20 25.20,91.00 25.20,"
            "91.00 25.00)))",
        ),
    ]
    upazilas = [
        (
            "BD30264200",
            "BD3026",
            "Lalbagh",
            "লালবাগ",
            "SRID=4326;MULTIPOLYGON(((90.35 23.70,90.42 23.70,90.42 23.75,90.35 23.75,"
            "90.35 23.70)))",
        ),
        (
            "BD20222400",
            "BD2022",
            "Cox's Bazar Sadar",
            "কক্সবাজার সদর",
            "SRID=4326;MULTIPOLYGON(((91.93 21.39,92.05 21.39,92.05 21.48,91.93 21.48,"
            "91.93 21.39)))",
        ),
        (
            "BD40010800",
            "BD4001",
            "Bagerhat Sadar",
            "বাগেরহাট সদর",
            "SRID=4326;MULTIPOLYGON(((89.70 22.63,89.80 22.63,89.80 22.72,89.70 22.72,"
            "89.70 22.63)))",
        ),
    ]
    with conn.transaction(), conn.cursor() as cur:
        for d_id, name_en, name_bn, ewkt in districts:
            cur.execute(
                """
                INSERT INTO public.geo_districts (id, name_en, name_bn, geom)
                VALUES (%s, %s, %s, ST_GeomFromEWKT(%s))
                ON CONFLICT (id) DO NOTHING
                """,
                (d_id, name_en, name_bn, ewkt),
            )
        for u_id, d_id, name_en, name_bn, ewkt in upazilas:
            cur.execute(
                """
                INSERT INTO public.geo_upazilas (id, district_id, name_en, name_bn, geom)
                VALUES (%s, %s, %s, %s, ST_GeomFromEWKT(%s))
                ON CONFLICT (id) DO NOTHING
                """,
                (u_id, d_id, name_en, name_bn, ewkt),
            )


def _run_travel_migrations(db_url: str) -> None:
    bun = shutil.which("bun")
    if bun is None:
        raise RuntimeError("bun is required to run src/features/travel/scripts/migrate.ts")
    script = str(Path(TRAVEL_ROOT) / "scripts" / "migrate.ts")
    for cmd_name in ("bootstrap-baseline", "up"):
        subprocess.run([bun, "run", script, cmd_name, db_url], check=True)  # noqa: S603


@pytest.fixture
def isolated_pg_db() -> Iterator[tuple[psycopg.Connection[DictRow], str]]:
    admin_url = os.environ.get("TRAVEL_TEST_PG_URL", DEFAULT_PG_ADMIN_URL)
    db_name = f"travel_py_test_{uuid.uuid4().hex[:12]}"
    test_url = _with_database(admin_url, db_name)

    with psycopg.Connection[DictRow].connect(
        admin_url, row_factory=dict_row, autocommit=True
    ) as admin_conn:
        admin_conn.execute(f'CREATE DATABASE "{db_name}"')

    try:
        _run_travel_migrations(test_url)
        conn = psycopg.Connection[DictRow].connect(test_url, row_factory=dict_row, autocommit=False)
        try:
            _seed_test_admin_polygons(conn)
            yield conn, test_url
        finally:
            conn.close()
    finally:
        with psycopg.Connection[DictRow].connect(
            admin_url, row_factory=dict_row, autocommit=True
        ) as admin_conn:
            admin_conn.execute(
                """
                SELECT pg_terminate_backend(pid)
                FROM pg_stat_activity
                WHERE datname = %s AND pid <> pg_backend_pid()
                """,
                (db_name,),
            )
            admin_conn.execute(f'DROP DATABASE IF EXISTS "{db_name}"')


def test_poi_import_round_trip_collision_guard_and_idempotency(
    isolated_pg_db: tuple[psycopg.Connection[DictRow], str],
) -> None:
    conn, _ = isolated_pg_db
    valkey_url = os.environ.get("TRAVEL_TEST_VALKEY_URL", DEFAULT_VALKEY_URL)

    # Pre-insert an active Food row using osm node/999001 to verify cross-overlay isolation.
    food_id = str(uuid.uuid4())
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO public.places (
              id, overlay_type, source, source_id, district_id, upazila_id,
              geom, name_en, name_bn, name_norm, name_roman,
              category, cuisines, tags, source_license, publish_state
            )
            VALUES (
              %s::uuid, 'food', 'osm', 'node/999001', 'BD3026', 'BD30264200',
              ST_SetSRID(ST_MakePoint(90.3910, 23.7210), 4326),
              'Haji Biriyani Food Owner', 'হাজী বিরিয়ানি',
              'haji biriyani', 'haji biriyani',
              'restaurant', ARRAY['biryani_kacchi']::text[],
              '{"cuisine": "biryani_kacchi"}'::jsonb, 'ODbL-1.0', 'published'
            )
            """,
            (food_id,),
        )

    osm_cands, osm_rejects = parse_overpass_elements(
        [
            {
                "type": "node",
                "id": 1001,
                "lat": 23.7189,
                "lon": 90.3881,
                "tags": {
                    "historic": "fort",
                    "name": "Lalbagh Fort",
                    "name:bn": "লালবাগ কেল্লা",
                    "best_seasons": "winter,year_round",
                    "fee": "yes",
                    "charge": "20 BDT",
                },
            },
            {
                "type": "way",
                "id": 2002,
                "center": {"lat": 21.4272, "lon": 91.9701},
                "tags": {
                    "natural": "beach",
                    "name": "Cox's Bazar Sea Beach",
                    "name:bn": "কক্সবাজার সমুদ্র সৈকত",
                    "best_seasons": "winter",
                },
            },
            {
                "type": "node",
                "id": 3003,
                "lat": 23.7200,
                "lon": 90.3900,
                "tags": {"amenity": "restaurant", "name": "Filtered Cafe"},
            },
        ]
    )
    ovt_cands, ovt_rejects = parse_overture_records(
        [
            # Near-duplicate (<75m) of Lalbagh Fort -> should auto-merge into OSM survivor.
            {
                "id": "ovt-lalbagh-dup",
                "geometry": {"type": "Point", "coordinates": [90.3882, 23.7189]},
                "confidence": 0.91,
                "names": {"primary": "Lalbagh Fort", "common": {}},
                "categories": {"primary": "fort", "alternate": []},
                "websites": ["https://archaeology.gov.bd"],
            },
            # Distinct Mosque in Bagerhat
            {
                "id": "ovt-bagerhat-mosque",
                "geometry": {"type": "Point", "coordinates": [89.7418, 22.6745]},
                "confidence": 0.95,
                "names": {"primary": "Sixty Dome Mosque", "common": {"bn": "ষাট গম্বুজ মসজিদ"}},
                "categories": {"primary": "mosque", "alternate": []},
            },
            # Ambiguous near-match ~90m from Cox's Bazar beach -> inserts + queues conflation review
            {
                "id": "ovt-coxs-laboni",
                "geometry": {"type": "Point", "coordinates": [91.9709, 21.4272]},
                "confidence": 0.85,
                "names": {"primary": "Cox's Bazar Laboni Beach", "common": {}},
                "categories": {"primary": "beach", "alternate": []},
            },
            {
                "id": "ovt-low",
                "geometry": {"type": "Point", "coordinates": [90.38, 23.72]},
                "confidence": 0.20,
                "names": {"primary": "Low Conf"},
                "categories": {"primary": "park"},
            },
        ]
    )

    collision_candidate = TravelPoiCandidate(
        source="osm",
        source_id="node/999001",
        name_en="Fake Colliding Travel POI",
        name_bn=None,
        category="heritage_historical",
        lng=90.3910,
        lat=23.7210,
        tags={"best_seasons": ["winter"]},
    )

    before_epoch = get_travel_epoch(valkey_url)

    all_candidates = [*osm_cands, *ovt_cands, collision_candidate]
    all_rejects: list[RejectedPoiCandidate] = [*osm_rejects, *ovt_rejects]

    first = import_travel_candidates(
        conn,
        candidates=all_candidates,
        rejected=all_rejects,
        valkey_url=valkey_url,
    )

    assert first.inserted_count == 4
    assert first.merged_count == 1
    assert first.conflation_queued_count == 1
    assert first.skipped_food_collisions == 1
    assert first.epoch is not None
    assert first.epoch >= before_epoch + 1

    # Verify Food row is 100% untouched.
    with conn.cursor() as cur:
        cur.execute(
            "SELECT overlay_type, name_en, category, cuisines "
            "FROM public.places WHERE id = %s::uuid",
            (food_id,),
        )
        food_row = cur.fetchone()
        assert food_row is not None
        assert food_row["overlay_type"] == "food"
        assert food_row["name_en"] == "Haji Biriyani Food Owner"
        assert food_row["category"] == "restaurant"
        assert food_row["cuisines"] == ["biryani_kacchi"]

        cur.execute(
            """
            SELECT source, source_id, district_id, upazila_id, cuisines, tags, merged_source_ids
            FROM public.places
            WHERE overlay_type = 'travel'
            ORDER BY source_id ASC
            """
        )
        travel_rows = cur.fetchall()
        assert len(travel_rows) == 4  # Lalbagh, Cox's Bazar, Sixty Dome Mosque, Laboni Beach
        for row in travel_rows:
            assert row["cuisines"] == []
            assert row["district_id"] in {"BD3026", "BD2022", "BD4001"}

        lalbagh = next(r for r in travel_rows if r["source_id"] == "node/1001")
        assert lalbagh["tags"]["best_seasons"] == ["winter", "year_round"]
        assert lalbagh["tags"]["website"] == "https://archaeology.gov.bd"
        assert "overture:ovt-lalbagh-dup" in lalbagh["merged_source_ids"]

        cur.execute("SELECT reason FROM public.travel_import_rejects ORDER BY id ASC")
        reject_reasons = [r["reason"] for r in cur.fetchall()]
        assert "non_travel_category" in reject_reasons
        assert "low_overture_confidence" in reject_reasons
        assert "food_overlay_owner" in reject_reasons

        cur.execute("SELECT status FROM public.conflation_review_queue")
        queue_rows = cur.fetchall()
        assert len(queue_rows) == 1
        assert queue_rows[0]["status"] == "pending"

    # Second run must be idempotent (0 new places created, Valkey epoch advances again cleanly).
    second = import_travel_candidates(
        conn,
        candidates=all_candidates,
        rejected=all_rejects,
        valkey_url=valkey_url,
    )
    assert second.inserted_count == 0
    assert second.skipped_food_collisions == 1
    assert second.epoch is not None
    assert second.epoch > first.epoch

    with conn.cursor() as cur:
        cur.execute("SELECT count(*) AS cnt FROM public.places WHERE overlay_type = 'travel'")
        count_row = cur.fetchone()
        assert count_row is not None
        assert count_row["cnt"] == 4
