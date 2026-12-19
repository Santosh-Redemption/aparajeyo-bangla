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


def test_pipeline_stages_into_travel_osm_stage_and_skips_food_collision(
    capsys: pytest.CaptureFixture[str],
) -> None:
    executed_sql: list[tuple[str, Any]] = []

    class _FakeCursor:
        def __init__(self) -> None:
            self._next_result: list[dict[str, Any]] = []
            self.rowcount = 0

        def __enter__(self) -> _FakeCursor:
            return self

        def __exit__(self, *_args: object) -> None:
            return None

        def execute(self, query: str, params: Any = None) -> None:
            normalized = " ".join(query.split())
            executed_sql.append((normalized, params))
            if "INSERT INTO public.sync_runs" in normalized:
                self._next_result = [{"id": 42}]
                self.rowcount = 1
            elif (
                "JOIN travel_osm_stage.poi_candidates s" in normalized
                and "FROM public.places p" in normalized
            ):
                self._next_result = [
                    {
                        "id": "00000000-0000-4000-8000-000000000099",
                        "overlay_type": "food",
                        "source": "osm",
                        "source_id": "node/food-1",
                    }
                ]
                self.rowcount = 1
            elif "FROM unnest" in normalized and "JOIN public.places p" in normalized:
                self._next_result = []
                self.rowcount = 0
            elif "INSERT INTO public.places" in normalized:
                assert params is not None
                ids = params[0]
                self._next_result = [{"id": uid, "inserted": True} for uid in ids]
                self.rowcount = len(ids)
            elif "INSERT INTO public.travel_import_rejects" in normalized:
                assert params is not None
                self._next_result = []
                self.rowcount = len(params[1])
            else:
                self._next_result = []
                self.rowcount = 1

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

    sql_only = [q for q, _ in executed_sql]
    assert any("CREATE TABLE IF NOT EXISTS travel_osm_stage.poi_candidates" in s for s in sql_only)
    assert any(
        "INSERT INTO travel_osm_stage.poi_candidates" in s and "FROM unnest" in s for s in sql_only
    )
    assert any(
        "FROM public.places p JOIN travel_osm_stage.poi_candidates s ON s.run_id = %s" in s
        for s in sql_only
    )
    assert any("INSERT INTO public.places" in s and "FROM unnest" in s for s in sql_only)
    assert any(
        "INSERT INTO public.travel_import_rejects" in s and "FROM unnest" in s for s in sql_only
    )
    assert any("DELETE FROM travel_osm_stage.poi_candidates" in s for s in sql_only)

    captured = capsys.readouterr()
    assert captured.out == ""
    assert "[travel-poi-import] run=42 staged=2" in captured.err
    assert "[travel-poi-import] run=42 inserted=1" in captured.err


def test_pipeline_batches_chunks_in_batch_merges_and_conflation(
    capsys: pytest.CaptureFixture[str],
) -> None:
    executed_sql: list[tuple[str, Any]] = []

    class _FakeBatchCursor:
        def __init__(self) -> None:
            self._next_result: list[dict[str, Any]] = []
            self.rowcount = 0

        def __enter__(self) -> _FakeBatchCursor:
            return self

        def __exit__(self, *_args: object) -> None:
            return None

        def execute(self, query: str, params: Any = None) -> None:
            normalized = " ".join(query.split())
            executed_sql.append((normalized, params))
            if "INSERT INTO public.sync_runs" in normalized:
                self._next_result = [{"id": 77}]
                self.rowcount = 1
            elif (
                "JOIN travel_osm_stage.poi_candidates s" in normalized
                and "FROM public.places p" in normalized
            ):
                self._next_result = []
                self.rowcount = 0
            elif "FROM unnest" in normalized and "FROM public.geo_districts gd" in normalized:
                assert params is not None
                sources, source_ids = params[0], params[1]
                self._next_result = [
                    {
                        "source": s,
                        "source_id": sid,
                        "district_id": "BD2022",
                        "upazila_id": "BD20222400",
                    }
                    for s, sid in zip(sources, source_ids, strict=True)
                ]
                self.rowcount = len(self._next_result)
            elif "FROM unnest" in normalized and "JOIN public.places p" in normalized:
                self._next_result = []
                self.rowcount = 0
            elif "INSERT INTO public.places" in normalized:
                assert params is not None
                ids = params[0]
                self._next_result = [{"id": uid, "inserted": True} for uid in ids]
                self.rowcount = len(ids)
            elif "INSERT INTO public.conflation_review_queue" in normalized:
                assert params is not None
                self._next_result = []
                self.rowcount = len(params[0])
            elif "INSERT INTO public.travel_import_rejects" in normalized:
                assert params is not None
                self._next_result = []
                self.rowcount = len(params[1])
            else:
                self._next_result = []
                self.rowcount = 1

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

        def cursor(self) -> _FakeBatchCursor:
            return _FakeBatchCursor()

    # 5 candidates: Lalbagh OSM + near dup (<75m) -> merge;
    # Cox's Bazar beach + ~90m near match -> conflation queue;
    # Sixty Dome Mosque -> independent insert.
    candidates = [
        TravelPoiCandidate(
            source="osm",
            source_id="node/1001",
            name_en="Lalbagh Fort",
            name_bn="লালবাগ কেল্লা",
            category="heritage_historical",
            lng=90.3881,
            lat=23.7189,
            district_id="BD3026",
            tags={"best_seasons": ["winter"]},
        ),
        TravelPoiCandidate(
            source="overture",
            source_id="ovt-1001-dup",
            name_en="Lalbagh Fort",
            name_bn=None,
            category="heritage_historical",
            lng=90.3882,
            lat=23.7189,
            district_id="BD3026",
            tags={"website": "https://archaeology.gov.bd"},
        ),
        TravelPoiCandidate(
            source="osm",
            source_id="way/2002",
            name_en="Cox's Bazar Sea Beach",
            name_bn="কক্সবাজার সমুদ্র সৈকত",
            category="beach_coast",
            lng=91.9701,
            lat=21.4272,
        ),
        TravelPoiCandidate(
            source="overture",
            source_id="ovt-2002-laboni",
            name_en="Cox's Bazar Laboni Beach",
            name_bn=None,
            category="beach_coast",
            lng=91.9709,
            lat=21.4272,
        ),
        TravelPoiCandidate(
            source="overture",
            source_id="ovt-3003",
            name_en="Sixty Dome Mosque",
            name_bn="ষাট গম্বুজ মসজিদ",
            category="religious_cultural",
            lng=89.7418,
            lat=22.6745,
            district_id="BD4001",
        ),
    ]

    summary = pipeline.import_travel_candidates(
        _FakeConn(),  # type: ignore[arg-type]
        candidates=candidates,
        batch_size=2,
    )
    assert summary.inserted_count == 4
    assert summary.merged_count == 1
    assert summary.conflation_queued_count == 1
    assert summary.rejected_count == 0

    stage_batches = [
        len(p[1]) for q, p in executed_sql if "INSERT INTO travel_osm_stage.poi_candidates" in q
    ]
    place_batches = [len(p[0]) for q, p in executed_sql if "INSERT INTO public.places" in q]
    conflation_batches = [
        len(p[0]) for q, p in executed_sql if "INSERT INTO public.conflation_review_queue" in q
    ]
    assert stage_batches == [2, 2, 1]
    assert place_batches == [2, 2]
    assert conflation_batches == [1]

    # Verify merged tags + merged_source_ids were folded into Lalbagh Fort before batch insert.
    first_place_batch_params = next(p for q, p in executed_sql if "INSERT INTO public.places" in q)
    lalbagh_tags = json.loads(first_place_batch_params[12][0])
    lalbagh_merged = json.loads(first_place_batch_params[13][0])
    assert lalbagh_tags["website"] == "https://archaeology.gov.bd"
    assert lalbagh_tags["best_seasons"] == ["winter"]
    assert lalbagh_merged == ["overture:ovt-1001-dup"]
    assert "[travel-poi-import] run=77" in capsys.readouterr().err


def test_cli_overpass_url_flag_and_invalid_url_exit_code(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    rc_bad = run.main(["--fetch-overpass", "--overpass-url", "ftp://invalid.example/api"])
    assert rc_bad == 2
    assert "OVERPASS_URL" in capsys.readouterr().err

    seen_endpoints: list[tuple[str, ...]] = []

    def fake_fetch(*, endpoints: Any = None, **_kwargs: Any) -> list[dict[str, Any]]:
        seen_endpoints.append(tuple(endpoints))
        return [
            {
                "type": "node",
                "id": 9001,
                "lat": 23.7189,
                "lon": 90.3881,
                "tags": {"historic": "fort", "name": "Lalbagh Fort"},
            }
        ]

    monkeypatch.setattr(run, "fetch_overpass_pois", fake_fetch)
    rc_ok = run.main(
        [
            "--fetch-overpass",
            "--overpass-url",
            "https://custom-overpass.example/api/interpreter",
            "--dry-run",
        ]
    )
    assert rc_ok == 0
    assert seen_endpoints[0][0] == "https://custom-overpass.example/api/interpreter"
    assert "https://maps.mail.ru/osm/tools/overpass/api/interpreter" in seen_endpoints[0]
    out = json.loads(capsys.readouterr().out)
    assert out["candidates_count"] == 1
