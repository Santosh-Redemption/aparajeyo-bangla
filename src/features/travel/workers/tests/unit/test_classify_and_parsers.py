"""Unit tests for Travel POI classification, normalization, OSM Overpass & Overture parsers."""

from __future__ import annotations

from pathlib import Path

import httpx
import pyarrow as pa
import pyarrow.parquet as pq
import pytest
import respx
from shapely.geometry import Point

from travel_poi_import.classify import (
    classify_osm_tags,
    classify_overture_categories,
    extract_best_seasons,
    extract_entry_fee_note,
    is_in_bangladesh_bbox,
)
from travel_poi_import.models import TRAVEL_CATEGORIES
from travel_poi_import.osm_ingest import (
    DEFAULT_OVERPASS_MIRRORS,
    DEFAULT_OVERPASS_URL,
    fetch_overpass_pois,
    parse_overpass_elements,
    resolve_overpass_endpoints,
)
from travel_poi_import.overture_ingest import parse_overture_records, read_overture_parquet
from travel_shared.bangla_norm import (
    name_similarity,
    normalize_search_text,
    resolve_bilingual_names,
    transliterate_bn_to_roman,
)
from travel_shared.config import ConfigError, load_travel_worker_config
from travel_shared.db import stable_uuid_v4

pytestmark = pytest.mark.unit


@pytest.mark.parametrize(
    ("tags", "expected_category"),
    [
        ({"natural": "beach", "name": "Cox's Bazar Sea Beach"}, "beach_coast"),
        ({"tourism": "viewpoint", "natural": "peak", "name": "Sajek Hill View"}, "hill_nature"),
        ({"historic": "fort", "name": "Lalbagh Fort"}, "heritage_historical"),
        ({"leisure": "nature_reserve", "name": "Sundarbans Reserve Forest"}, "forest_wildlife"),
        ({"natural": "water", "water": "lake", "name": "Tanguar Haor"}, "river_haor"),
        ({"place": "island", "name": "Saint Martin's Island"}, "island"),
        (
            {"historic": "mosque", "amenity": "place_of_worship", "name": "Sixty Dome Mosque"},
            "religious_cultural",
        ),
        ({"leisure": "botanical_garden", "name": "National Botanical Garden"}, "park_resort"),
        ({"tourism": "museum", "name": "Liberation War Museum"}, "museum_landmark"),
        ({"tourism": "viewpoint", "name": "General River Viewpoint"}, "other"),
    ],
)
def test_classify_osm_covers_all_10_travel_categories(
    tags: dict[str, str], expected_category: str
) -> None:
    outcome = classify_osm_tags(tags)
    assert outcome.reject_reason is None
    assert outcome.category == expected_category
    assert expected_category in TRAVEL_CATEGORIES


@pytest.mark.parametrize(
    ("primary", "alternates", "expected_category"),
    [
        ("beach", (), "beach_coast"),
        ("waterfall", (), "hill_nature"),
        ("fort", (), "heritage_historical"),
        ("wildlife_sanctuary", (), "forest_wildlife"),
        ("lake", (), "river_haor"),
        ("island", (), "island"),
        ("mosque", (), "religious_cultural"),
        ("botanical_garden", (), "park_resort"),
        ("museum", (), "museum_landmark"),
        ("tourist_attraction", (), "other"),
    ],
)
def test_classify_overture_covers_all_10_travel_categories(
    primary: str, alternates: tuple[str, ...], expected_category: str
) -> None:
    outcome = classify_overture_categories(primary=primary, alternates=alternates)
    assert outcome.reject_reason is None
    assert outcome.category == expected_category


@pytest.mark.parametrize(
    ("tags", "expected_reason"),
    [
        ({"amenity": "restaurant", "name": "Star Kabab"}, "non_travel_category"),
        ({"amenity": "cafe", "name": "North End Coffee"}, "non_travel_category"),
        ({"amenity": "fast_food", "name": "Burger Express"}, "non_travel_category"),
        ({"shop": "supermarket", "name": "Agora"}, "non_travel_category"),
        ({"disused:tourism": "museum", "name": "Old Museum"}, "closed_or_disused"),
        ({"abandoned:historic": "fort", "name": "Abandoned Site"}, "closed_or_disused"),
        ({"tourism": "attraction", "disused": "yes", "name": "Closed Park"}, "closed_or_disused"),
    ],
)
def test_classify_osm_rejects_non_travel_and_closed_sites(
    tags: dict[str, str], expected_reason: str
) -> None:
    outcome = classify_osm_tags(tags)
    assert outcome.category is None
    assert outcome.reject_reason == expected_reason


def test_extract_seasons_and_entry_fee_and_bbox() -> None:
    assert extract_best_seasons({"best_seasons": "monsoon, autumn, winter, monsoon"}) == [
        "winter",
        "monsoon",
    ]
    assert extract_best_seasons({"travel:best_seasons": ["year_round", "summer"]}) == [
        "summer",
        "year_round",
    ]
    assert extract_entry_fee_note({"fee": "yes", "charge": "20 BDT"}) == "Entry fee: 20 BDT"
    assert extract_entry_fee_note({"fee": "no"}) == "Free entry"

    assert is_in_bangladesh_bbox(90.3881, 23.7189) is True
    assert is_in_bangladesh_bbox(92.32, 20.62) is True
    assert is_in_bangladesh_bbox(85.32, 27.71) is False  # Kathmandu
    assert is_in_bangladesh_bbox(96.15, 16.84) is False  # Yangon


def test_parse_overpass_elements_node_way_and_rejects() -> None:
    elements = [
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
                "charge": "20 BDT (locals)",
                "phone": "+8801711000001",
            },
        },
        {
            "type": "way",
            "id": 2002,
            "center": {"lat": 21.4272, "lon": 91.9701},
            "tags": {
                "natural": "beach",
                "name": "কক্সবাজার সমুদ্র সৈকত",
                "name:en": "Cox's Bazar Sea Beach",
            },
        },
        {
            "type": "node",
            "id": 3003,
            "lat": 23.75,
            "lon": 90.39,
            "tags": {"amenity": "restaurant", "name": "Haji Biriyani"},
        },
        {
            "type": "node",
            "id": 3004,
            "lat": 23.75,
            "lon": 90.39,
            "tags": {"tourism": "viewpoint"},
        },
        {
            "type": "node",
            "id": 3005,
            "lat": 16.84,
            "lon": 96.15,
            "tags": {"tourism": "museum", "name": "Outside BD"},
        },
    ]

    candidates, rejects = parse_overpass_elements(elements)
    assert len(candidates) == 2
    assert candidates[0].source == "osm"
    assert candidates[0].source_id == "node/1001"
    assert candidates[0].category == "heritage_historical"
    assert candidates[0].tags["best_seasons"] == ["winter", "year_round"]
    assert candidates[0].tags["entry_fee_note"] == "Entry fee: 20 BDT (locals)"
    assert candidates[0].tags["phone"] == "+8801711000001"

    assert candidates[1].source_id == "way/2002"
    assert candidates[1].category == "beach_coast"
    assert candidates[1].name_en == "Cox's Bazar Sea Beach"
    assert candidates[1].name_bn == "কক্সবাজার সমুদ্র সৈকত"

    reasons = {r.source_id: r.reason for r in rejects}
    assert reasons == {
        "node/3003": "non_travel_category",
        "node/3004": "missing_name",
        "node/3005": "outside_bangladesh",
    }


def test_parse_overture_records_and_parquet(tmp_path: Path) -> None:
    records = [
        {
            "id": "ovt-001",
            "geometry": {"type": "Point", "coordinates": [91.9702, 21.4273]},
            "confidence": 0.92,
            "names": {"primary": "Laboni Point Beach", "common": {"bn": "লাবণী পয়েন্ট সৈকত"}},
            "categories": {"primary": "beach", "alternate": ["tourist_attraction"]},
            "operating_status": "open",
            "websites": ["https://parjatan.gov.bd"],
        },
        {
            "id": "ovt-low-conf",
            "geometry": {"type": "Point", "coordinates": [90.40, 23.72]},
            "confidence": 0.35,
            "names": {"primary": "Weak Match"},
            "categories": {"primary": "museum"},
        },
        {
            "id": "ovt-closed",
            "geometry": {"type": "Point", "coordinates": [90.40, 23.72]},
            "confidence": 0.90,
            "names": {"primary": "Closed Heritage"},
            "categories": {"primary": "museum"},
            "operating_status": "permanently_closed",
        },
    ]
    candidates, rejects = parse_overture_records(records)
    assert len(candidates) == 1
    assert candidates[0].category == "beach_coast"
    assert candidates[0].source_license == "CDLA-Permissive-2.0"
    assert candidates[0].source_confidence == 0.92

    reject_map = {r.source_id: r.reason for r in rejects}
    assert reject_map == {
        "ovt-low-conf": "low_overture_confidence",
        "ovt-closed": "closed_or_disused",
    }

    parquet_path = tmp_path / "sample_overture.parquet"
    table = pa.table(
        {
            "id": ["ovt-pq-1", "ovt-pq-2"],
            "geometry": [Point(89.7418, 22.6745).wkb, Point(90.40, 23.72).wkb],
            "confidence": [0.88, 0.25],
            "names": [
                {"primary": "Sixty Dome Mosque", "common": {"bn": "ষাট গম্বুজ মসজিদ"}},
                {"primary": "Low Conf PQ", "common": {}},
            ],
            "categories": [
                {"primary": "mosque", "alternate": []},
                {"primary": "park", "alternate": []},
            ],
            "operating_status": ["open", "open"],
        }
    )
    pq.write_table(table, parquet_path)

    pq_candidates, pq_rejects = read_overture_parquet(parquet_path)
    assert len(pq_candidates) == 1
    assert pq_candidates[0].source_id == "ovt-pq-1"
    assert pq_candidates[0].category == "religious_cultural"
    assert pq_candidates[0].name_bn == "ষাট গম্বুজ মসজিদ"
    assert [r.reason for r in pq_rejects] == ["low_overture_confidence"]


@respx.mock
def test_fetch_overpass_pois_uses_polite_user_agent() -> None:
    route = respx.post(DEFAULT_OVERPASS_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "elements": [
                    {
                        "type": "node",
                        "id": 42,
                        "lat": 24.36,
                        "lon": 88.60,
                        "tags": {"tourism": "museum", "name": "Varendra Research Museum"},
                    }
                ]
            },
        )
    )
    elements = fetch_overpass_pois()
    assert route.called
    assert len(elements) == 1
    sent_headers = route.calls[0].request.headers
    assert "AparajeyoTravelSync" in sent_headers["user-agent"]


@respx.mock
def test_fetch_overpass_pois_falls_back_across_mirrors_on_429_5xx_and_invalid_json(
    capsys: pytest.CaptureFixture[str],
) -> None:
    assert len(DEFAULT_OVERPASS_MIRRORS) == 3
    m1, m2, m3 = DEFAULT_OVERPASS_MIRRORS

    r1 = respx.post(m1).mock(return_value=httpx.Response(429, text="rate limited"))
    r2 = respx.post(m2).mock(return_value=httpx.Response(200, text="<html>Overpass busy</html>"))
    r3 = respx.post(m3).mock(
        return_value=httpx.Response(
            200,
            json={
                "elements": [
                    {
                        "type": "node",
                        "id": 43,
                        "lat": 24.36,
                        "lon": 88.60,
                        "tags": {"tourism": "museum", "name": "Varendra Museum"},
                    }
                ]
            },
        )
    )

    elements = fetch_overpass_pois()
    assert r1.called
    assert r2.called
    assert r3.called
    assert len(elements) == 1
    assert elements[0]["id"] == 43
    err = capsys.readouterr().err
    assert "429" in err
    assert "falling back" in err


@respx.mock
def test_fetch_overpass_pois_respects_env_overpass_url_and_fails_fast_on_400() -> None:
    custom = "https://mirror.custom.bd/api/interpreter"
    endpoints = resolve_overpass_endpoints(env={"OVERPASS_URL": custom})
    assert endpoints[0] == custom
    assert len(endpoints) == 4

    route_custom = respx.post(custom).mock(return_value=httpx.Response(503, text="unavailable"))
    route_default = respx.post(DEFAULT_OVERPASS_MIRRORS[0]).mock(
        return_value=httpx.Response(400, text="bad syntax")
    )

    with pytest.raises(httpx.HTTPStatusError):
        fetch_overpass_pois(env={"OVERPASS_URL": custom})
    assert route_custom.called
    assert route_default.called


def test_normalization_config_and_stable_uuid() -> None:
    # Decomposed ন + ় vs NFC য়
    decomposed = "কোথা\u09af\u09bc"
    assert normalize_search_text(decomposed) == "কোথায়"
    assert resolve_bilingual_names("সুন্দরবন", None, None) == (None, "সুন্দরবন")
    assert transliterate_bn_to_roman("সুন্দরবন") == "sundrbn"
    assert name_similarity("Lalbagh Fort", "lalbagh fort") == 1.0
    assert stable_uuid_v4("osm", "node/1001") == stable_uuid_v4("osm", "node/1001")
    assert stable_uuid_v4("osm", "node/1001")[14] == "4"

    with pytest.raises(ConfigError, match="DATABASE_URL"):
        load_travel_worker_config({"VALKEY_URL": "valkey://127.0.0.1:6379/0"})
    cfg = load_travel_worker_config(
        {
            "DATABASE_URL": "postgresql://travel@127.0.0.1:55434/postgres",
            "VALKEY_URL": "valkey://127.0.0.1:56381/0",
        }
    )
    assert cfg.database_url.startswith("postgresql://")
