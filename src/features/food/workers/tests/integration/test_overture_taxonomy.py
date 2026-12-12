"""v0.6 A1-2: Overture's food_and_drink taxonomy, and the report of primaries the map lacks."""

from pathlib import Path

import psycopg
import pyarrow as pa
import pyarrow.parquet as pq
from importing import OSM_FIXTURE, OVERTURE_FIXTURE, FixedClock, import_sources
from shapely.geometry import Point

from food_poi_import.run import run_import


def taxonomy_rows(directory: Path, rows: list[tuple[str, str]]) -> Path:
    """An Overture file of open, named, confident places in Dhaka, one per (id, primary)."""
    table = pa.Table.from_pylist(
        [
            {
                "id": source_id,
                "geometry": Point(90.40 + n * 0.001, 23.80).wkb,
                "confidence": 0.9,
                "names": {"primary": f"Place {source_id}"},
                "taxonomy": {"primary": primary, "hierarchy": ["food_and_drink", primary]},
                "operating_status": "open",
                "sources": [{"dataset": "meta", "license": "CDLA-Permissive-2.0"}],
            }
            for n, (source_id, primary) in enumerate(rows)
        ]
    )
    path = directory / "taxonomy.parquet"
    pq.write_table(table, path)
    return path


def notes(db) -> dict:
    (row,) = db.conn.execute("SELECT notes FROM sync_runs").fetchall()
    return row["notes"]


def test_unmapped_primaries_are_reported_by_count(import_db, tmp_path):
    overture = taxonomy_rows(
        tmp_path,
        [
            ("ovt-1", "diner"),
            ("ovt-2", "noodles_shop"),
            ("ovt-3", "diner"),
            ("ovt-4", "restaurant"),
        ],
    )

    import_sources(import_db, osm=OSM_FIXTURE, overture=overture)

    assert notes(import_db)["overture_unmapped"] == [
        {"primary": "diner", "count": 2},
        {"primary": "noodles_shop", "count": 1},
    ]


def test_a_refreshed_overture_file_records_its_release(import_db):
    with psycopg.connect(import_db.url) as conn:
        run_import(
            OSM_FIXTURE,
            OVERTURE_FIXTURE,
            conn,
            FixedClock(),
            valkey=import_db.valkey,
            overture_release="2026-11-18.0",
        )

    assert notes(import_db)["overture_release"] == "2026-11-18.0"
