"""TDD tests for Slice 3.1 contract parity, CLI flags (--source/--input/--dry-run), and staging."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from travel_poi_import import pipeline, run
from travel_poi_import.models import (
    BANGLADESH_BBOX,
    TRAVEL_CATEGORIES,
    TRAVEL_SEASONS,
    TravelPoiCandidate,
)
from travel_shared.config import TRAVEL_ROOT

pytestmark = pytest.mark.unit


def test_enums_loaded_from_contract_travel_enums_json() -> None:
    enums_path = TRAVEL_ROOT / "contract" / "travel_enums.json"
    raw = json.loads(enums_path.read_text(encoding="utf-8"))
    assert tuple(raw["categories"]) == TRAVEL_CATEGORIES
    assert tuple(raw["seasons"]) == TRAVEL_SEASONS
    assert BANGLADESH_BBOX == (87.5, 20.3, 93.0, 26.8)


def test_cli_dry_run_osm_and_overture(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    osm_fixture = tmp_path / "osm_sample.json"
    osm_fixture.write_text(
        json.dumps(
            {
                "elements": [
                    {
                        "type": "node",
                        "id": 7001,
                        "lat": 23.7189,
                        "lon": 90.3881,
                        "tags": {
                            "historic": "fort",
                            "name": "Lalbagh Fort",
                            "name:bn": "লালবাগ কেল্লা",
                            "best_seasons": "winter",
                            "fee": "yes",
                            "charge": "30 BDT",
                        },
                    },
                    {
                        "type": "node",
                        "id": 7002,
                        "lat": 16.84,
                        "lon": 96.15,
                        "tags": {"tourism": "museum", "name": "Outside BD"},
                    },
                ]
            }
        ),
        encoding="utf-8",
    )

    rc = run.main(["--source", "osm", "--input", str(osm_fixture), "--dry-run"])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert out["dry_run"] is True
    assert out["candidates_count"] == 1
    assert out["rejected_count"] == 1
    assert out["categories"] == {"heritage_historical": 1}
    assert out["reject_reasons"] == {"outside_bangladesh": 1}

    ovt_fixture = tmp_path / "ovt_sample.json"
    ovt_fixture.write_text(
        json.dumps(
            [
                {
                    "id": "ovt-31",
                    "geometry": {"type": "Point", "coordinates": [91.9702, 21.4273]},
                    "confidence": 0.90,
                    "names": {"primary": "Inani Beach", "common": {"bn": "ইনানী সৈকত"}},
                    "categories": {"primary": "beach", "alternate": []},
                }
            ]
        ),
        encoding="utf-8",
    )
    rc2 = run.main(["--source", "overture", "--input", str(ovt_fixture), "--dry-run"])
    assert rc2 == 0
    out2 = json.loads(capsys.readouterr().out)
    assert out2["dry_run"] is True
    assert out2["candidates_count"] == 1
    assert out2["rejected_count"] == 0
    assert out2["categories"] == {"beach_coast": 1}


def test_cli_supports_database_url_without_requiring_env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    osm_fixture = tmp_path / "osm_empty.json"
    osm_fixture.write_text(json.dumps({"elements": []}), encoding="utf-8")

    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("VALKEY_URL", raising=False)

    seen: dict[str, Any] = {}

    class _FakeConn:
        def __enter__(self) -> _FakeConn:
            return self

        def __exit__(self, *_args: object) -> None:
            return None

    def fake_connect(db_url: str) -> _FakeConn:
        seen["db_url"] = db_url
        return _FakeConn()

    def fake_import(
        conn: Any,
        *,
        candidates: Any,
        rejected: Any = (),
        valkey_url: str | None = None,
        **_kwargs: Any,
    ) -> Any:
        seen["conn"] = conn
        seen["valkey_url"] = valkey_url
        from travel_poi_import.models import PoiImportSummary

        return PoiImportSummary(
            run_id=9,
            dataset_version="2026-12-17",
            imported_count=0,
            inserted_count=0,
            updated_count=0,
            merged_count=0,
            conflation_queued_count=0,
            rejected_count=0,
            skipped_food_collisions=0,
            epoch=None,
        )

    monkeypatch.setattr(run, "get_pg_connection", fake_connect)
    monkeypatch.setattr(run, "import_travel_candidates", fake_import)

    rc = run.main(
        [
            "--source",
            "osm",
            "--input",
            str(osm_fixture),
            "--database-url",
            "postgresql://travel@127.0.0.1:55434/postgres",
        ]
    )
    assert rc == 0
    assert seen["db_url"] == "postgresql://travel@127.0.0.1:55434/postgres"
    assert seen["valkey_url"] is None
    payload = json.loads(capsys.readouterr().out)
    assert payload["run_id"] == 9


def test_pipeline_stages_into_travel_osm_stage_and_skips_food_collision() -> None:
    executed_sql: list[str] = []

    class _FakeCursor:
        def __init__(self) -> None:
            self._next_result: list[dict[str, Any]] = []
            self.rowcount = 1

        def __enter__(self) -> _FakeCursor:
            return self

        def __exit__(self, *_args: object) -> None:
            return None

        def execute(self, query: str, params: Any = None) -> None:
            executed_sql.append(" ".join(query.split()))
            q = executed_sql[-1]
            if "INSERT INTO public.sync_runs" in q:
                self._next_result = [{"id": 42}]
            elif "SELECT id, overlay_type FROM public.places" in q:
                if params == ("osm", "node/food-1"):
                    self._next_result = [
                        {"id": "00000000-0000-4000-8000-000000000099", "overlay_type": "food"}
                    ]
                else:
                    self._next_result = []
            elif "FROM public.places" in q and "ST_DWithin" in q:
                self._next_result = []
            elif "INSERT INTO public.places" in q:
                self._next_result = [
                    {"id": "11111111-1111-4111-8111-111111111111", "inserted": True}
                ]
            else:
                self._next_result = []

        def fetchone(self) -> dict[str, Any] | None:
            return self._next_result[0] if self._next_result else None

        def fetchall(self) -> list[dict[str, Any]]:
            return self._next_result

    class _FakeTx:
        def __enter__(self) -> _FakeTx:
            return self

        def __exit__(self, *_args: object) -> None:
            return None

    class _FakeConn:
        def transaction(self) -> _FakeTx:
            return _FakeTx()

        def cursor(self) -> _FakeCursor:
            return _FakeCursor()

    candidates = [
        TravelPoiCandidate(
            source="osm",
            source_id="node/food-1",
            name_en="Food Place",
            name_bn=None,
            category="other",
            lng=90.39,
            lat=23.72,
            district_id="BD3026",
        ),
        TravelPoiCandidate(
            source="osm",
            source_id="node/travel-1",
            name_en="Lalbagh Fort",
            name_bn="লালবাগ কেল্লা",
            category="heritage_historical",
            lng=90.3881,
            lat=23.7189,
            district_id="BD3026",
            upazila_id="BD30262000",
            tags={"best_seasons": ["winter"], "entry_fee_note": "Entry fee: 30 BDT"},
        ),
    ]

    summary = pipeline.import_travel_candidates(_FakeConn(), candidates=candidates)  # type: ignore[arg-type]
    assert summary.skipped_food_collisions == 1
    assert summary.inserted_count == 1
    assert summary.rejected_count == 1
    assert any(
        "CREATE TABLE IF NOT EXISTS travel_osm_stage.poi_candidates" in s for s in executed_sql
    )
    assert any("INSERT INTO travel_osm_stage.poi_candidates" in s for s in executed_sql)
    assert any("DELETE FROM travel_osm_stage.poi_candidates" in s for s in executed_sql)
