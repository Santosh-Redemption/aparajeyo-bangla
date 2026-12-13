"""Unit tests for weather_sync. Synthetic data only: no network, no PostGIS, no Valkey."""

from __future__ import annotations

import json
import math
import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from pydantic import ValidationError

import weather_sync as ws
from tests.builders import (
    FakeCache,
    FakeClient,
    FakeHourly,
    FakeResponse,
    FakeStore,
    make_forecast,
    responses_for,
    series,
)

pytestmark = pytest.mark.unit

MONSOON_START = datetime(2026, 7, 15, 0, 0, tzinfo=ws.BST)
PRE_MONSOON_START = datetime(2026, 4, 20, 14, 0, tzinfo=ws.BST)
WINTER_START = datetime(2026, 1, 8, 6, 0, tzinfo=ws.BST)


# ---------------------------------------------------------------- districts


def test_load_districts_returns_64_adm2_keyed_districts(districts: list[ws.District]) -> None:
    ids = [d.district_id for d in districts]
    assert len(ids) == 64
    assert len(set(ids)) == 64
    assert ids == sorted(ids)
    assert all(re.fullmatch(ws.ADM2_PATTERN, i) for i in ids)
    assert all(d.name_en and d.name_bn for d in districts)


def test_centroids_are_inside_bangladesh_and_feature_bboxes(
    districts: list[ws.District],
) -> None:
    features = {
        f["properties"]["bbs_code"]: f
        for f in json.loads(ws.DEFAULT_GEOJSON.read_text(encoding="utf-8"))["features"]
    }
    for d in districts:
        assert ws.LON_MIN <= d.lon <= ws.LON_MAX
        assert ws.LAT_MIN <= d.lat <= ws.LAT_MAX
        feat = features[d.district_id]
        geom = feat["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        pts = [pt for poly in polys for ring in poly for pt in ring]
        lons = [pt[0] for pt in pts]
        lats = [pt[1] for pt in pts]
        assert min(lons) <= d.lon <= max(lons), d.district_id
        assert min(lats) <= d.lat <= max(lats), d.district_id
        # Area centroid and HQ label point agree within ~50 km even on long coastal islands.
        assert abs(d.lon - feat["properties"]["lon"]) < 0.5, d.district_id
        assert abs(d.lat - feat["properties"]["lat"]) < 0.5, d.district_id


def test_polygon_centroid_subtracts_holes() -> None:
    square = [[0.0, 0.0], [4.0, 0.0], [4.0, 4.0], [0.0, 4.0], [0.0, 0.0]]
    hole = [[0.0, 0.0], [0.0, 2.0], [2.0, 2.0], [2.0, 0.0], [0.0, 0.0]]
    lon, lat = ws.polygon_centroid({"type": "Polygon", "coordinates": [square, hole]})
    # 16 area at (2,2) minus 4 area at (1,1) -> (32-4)/12 = 7/3.
    assert lon == pytest.approx(7 / 3)
    assert lat == pytest.approx(7 / 3)


# ---------------------------------------------------------------- classification


@pytest.mark.parametrize(
    ("temp_c", "apparent_c", "tier"),
    [
        (9.0, 7.0, "cold_wave"),
        (10.0, 30.0, "cold_wave"),
        (10.1, 9.0, "cool"),
        (18.0, 18.0, "cool"),
        (18.1, 18.1, "comfortable"),
        (28.0, 31.9, "comfortable"),
        (28.0, 32.0, "muggy"),
        (30.0, 37.9, "muggy"),
        (30.0, 38.0, "heat_caution"),
        (35.0, 41.9, "heat_caution"),
        (35.0, 42.0, "extreme_heat"),
        (39.0, 44.0, "extreme_heat"),
    ],
)
def test_classify_comfort_boundaries(temp_c: float, apparent_c: float, tier: str) -> None:
    assert ws.classify_comfort(temp_c, apparent_c) == tier


@pytest.mark.parametrize(
    ("total_mm", "level"),
    [
        (0.0, "none"),
        (0.19, "none"),
        (0.2, "light"),
        (10.9, "light"),
        (11.0, "moderate"),
        (22.9, "moderate"),
        (23.0, "moderately_heavy"),
        (43.9, "moderately_heavy"),
        (44.0, "heavy"),
        (88.0, "heavy"),
        (88.1, "very_heavy"),
        (250.0, "very_heavy"),
    ],
)
def test_classify_rain_level_bmd_boundaries(total_mm: float, level: str) -> None:
    assert ws.classify_rain_level(total_mm) == level


@pytest.mark.parametrize("bad", [math.nan, math.inf, -0.1])
def test_classify_rain_level_rejects_invalid_totals(bad: float) -> None:
    with pytest.raises(ValueError, match="invalid 24 h rain total"):
        ws.classify_rain_level(bad)


def test_classify_comfort_rejects_nan() -> None:
    with pytest.raises(ValueError, match="non-finite"):
        ws.classify_comfort(math.nan, 30.0)


def test_thresholds_match_typescript_enums() -> None:
    enums_ts = (ws.FEATURE_DIR / "contract" / "enums.ts").read_text(encoding="utf-8")
    for tier in ws.COMFORT_TIERS:
        assert f'"{tier}"' in enums_ts
    for level in ws.RAIN_LEVELS:
        assert f'"{level}"' in enums_ts
    t = ws.THRESHOLDS
    for key, value in [
        ("cold_wave_max_temp", t.cold_wave_max_temp),
        ("cool_max_temp", t.cool_max_temp),
        ("muggy_min_apparent", t.muggy_min_apparent),
        ("heat_caution_min_apparent", t.heat_caution_min_apparent),
        ("extreme_heat_min_apparent", t.extreme_heat_min_apparent),
        ("light_min", t.light_min),
        ("moderate_min", t.moderate_min),
        ("moderately_heavy_min", t.moderately_heavy_min),
        ("heavy_min", t.heavy_min),
        ("heavy_max", t.heavy_max),
    ]:
        assert f"{key}: {value:g}," in enums_ts, key


# ---------------------------------------------------------------- scenario summaries


def test_monsoon_heavy_rain_sylhet(by_name: dict[str, ws.District]) -> None:
    sylhet = by_name["Sylhet"]
    forecast = make_forecast(
        MONSOON_START,
        temperature=29.0,
        apparent=35.5,
        humidity=94.0,
        precipitation=[4.0, 6.0, 8.0, 10.0, 12.0],
        probability=90.0,
        code=65.0,
    )
    summary = ws.summarize(sylhet, forecast, MONSOON_START + timedelta(minutes=20))

    assert summary.district_id == sylhet.district_id
    assert summary.rain.next_rain_in_hours == 0
    assert summary.rain.rain_24h_total_mm > 88.0
    assert summary.rain.rain_24h_total_mm == pytest.approx(sum(series([4, 6, 8, 10, 12])[:24]))
    assert summary.rain.rain_level_24h == "very_heavy"
    assert summary.rain.max_rain_prob_24h == 90
    assert summary.comfort.comfort_tier == "muggy"
    assert summary.comfort.weather_code == 65


def test_rain_arrives_later_and_by_probability_alone(by_name: dict[str, ws.District]) -> None:
    dhaka = by_name["Dhaka"]
    precipitation = [0.0] * 48
    probability = [10.0] * 48
    probability[5] = 55.0  # rain chance only, no amount yet
    precipitation[9] = 3.0
    forecast = make_forecast(MONSOON_START, precipitation=precipitation, probability=probability)
    summary = ws.summarize(dhaka, forecast, MONSOON_START)

    assert summary.rain.next_rain_in_hours == 5
    assert summary.rain.rain_24h_total_mm == 3.0
    assert summary.rain.rain_level_24h == "light"
    assert summary.rain.max_rain_prob_24h == 55


def test_next_rain_counts_from_the_current_hour(by_name: dict[str, ws.District]) -> None:
    precipitation = [0.0] * 48
    precipitation[6] = 1.0
    forecast = make_forecast(MONSOON_START, precipitation=precipitation)
    now = MONSOON_START + timedelta(hours=2, minutes=5)
    summary = ws.summarize(by_name["Dhaka"], forecast, now)
    assert summary.rain.next_rain_in_hours == 4


def test_dry_48_hours_has_no_next_rain(by_name: dict[str, ws.District]) -> None:
    forecast = make_forecast(MONSOON_START, precipitation=0.0, probability=20.0)
    summary = ws.summarize(by_name["Dhaka"], forecast, MONSOON_START)
    assert summary.rain.next_rain_in_hours is None
    assert summary.rain.rain_24h_total_mm == 0.0
    assert summary.rain.rain_level_24h == "none"


def test_rain_total_uses_displayed_hourly_values(by_name: dict[str, ws.District]) -> None:
    # 3.66 mm/h displays as 3.7; 24 x 3.7 = 88.8 -> very_heavy, consistent with what users see.
    forecast = make_forecast(MONSOON_START, precipitation=3.66, probability=80.0)
    summary = ws.summarize(by_name["Dhaka"], forecast, MONSOON_START)
    assert summary.rain.precipitation_mm[0] == 3.7
    assert summary.rain.rain_24h_total_mm == pytest.approx(88.8)
    assert summary.rain.rain_level_24h == "very_heavy"


def test_extreme_heat_44c_apparent_rajshahi(by_name: dict[str, ws.District]) -> None:
    rajshahi = by_name["Rajshahi"]
    forecast = make_forecast(
        PRE_MONSOON_START, temperature=39.2, apparent=44.0, humidity=38.0, uv=11.0
    )
    summary = ws.summarize(rajshahi, forecast, PRE_MONSOON_START + timedelta(minutes=30))

    assert summary.comfort.temperature_c == 39.2
    assert summary.comfort.apparent_temperature_c == 44.0
    assert summary.comfort.comfort_tier == "extreme_heat"
    assert summary.comfort.uv_index == 11.0
    assert summary.rain.rain_level_24h == "none"


def test_apparent_41_95_rounds_into_extreme_heat(by_name: dict[str, ws.District]) -> None:
    forecast = make_forecast(PRE_MONSOON_START, temperature=37.0, apparent=41.96)
    summary = ws.summarize(by_name["Rajshahi"], forecast, PRE_MONSOON_START)
    assert summary.comfort.apparent_temperature_c == 42.0
    assert summary.comfort.comfort_tier == "extreme_heat"


def test_winter_cold_wave_9c_panchagarh(by_name: dict[str, ws.District]) -> None:
    panchagarh = by_name["Panchagarh"]
    forecast = make_forecast(
        WINTER_START, temperature=9.0, apparent=6.8, humidity=92.0, uv=0.0, code=45.0, is_day=0.0
    )
    summary = ws.summarize(panchagarh, forecast, WINTER_START + timedelta(minutes=10))

    assert summary.comfort.temperature_c == 9.0
    assert summary.comfort.comfort_tier == "cold_wave"
    assert summary.comfort.is_day is False
    assert summary.comfort.weather_code == 45


def test_stale_forecast_is_rejected(by_name: dict[str, ws.District]) -> None:
    forecast = make_forecast(MONSOON_START)
    with pytest.raises(ws.WeatherSyncError, match="stale"):
        ws.summarize(by_name["Dhaka"], forecast, MONSOON_START + timedelta(hours=25))


def test_hourly_rows_are_bst(by_name: dict[str, ws.District]) -> None:
    rows = ws.hourly_rows(by_name["Dhaka"], make_forecast(MONSOON_START))
    assert len(rows) == 48
    assert rows[0].valid_at == MONSOON_START
    assert rows[-1].valid_at == MONSOON_START + timedelta(hours=47)
    assert all(r.valid_at.utcoffset() == timedelta(hours=6) for r in rows)


def test_weather_hour_rejects_utc_timestamps() -> None:
    with pytest.raises(ValidationError, match=r"\+06:00"):
        ws.WeatherHour(
            district_id="BD3026",
            valid_at=datetime(2026, 7, 15, tzinfo=ZoneInfo("UTC")),
            temperature_2m=30.0,
            apparent_temperature=33.0,
            relative_humidity_2m=80,
            precipitation=0.0,
            precipitation_probability=10,
            uv_index=4.0,
            weather_code=1,
            is_day=True,
        )


# ---------------------------------------------------------------- fetch


def test_fetch_makes_one_batch_request_for_all_64(districts: list[ws.District]) -> None:
    client = FakeClient(responses_for(districts, make_forecast(MONSOON_START)))
    forecasts = ws.fetch_forecasts(
        client, districts, base_url=ws.DEFAULT_API_BASE_URL, api_key=None
    )

    assert len(client.calls) == 1
    url, params = client.calls[0]
    assert url == "https://api.open-meteo.com/v1/forecast"
    assert len(params["latitude"].split(",")) == 64
    assert len(params["longitude"].split(",")) == 64
    assert params["forecast_hours"] == 48
    assert params["timezone"] == "Asia/Dhaka"
    assert params["models"] == "best_match"
    assert params["hourly"].split(",") == list(ws.HOURLY_VARIABLES)
    assert "apikey" not in params
    assert len(forecasts) == 64
    assert forecasts[0].start == MONSOON_START


def test_fetch_sends_api_key_only_when_set(districts: list[ws.District]) -> None:
    client = FakeClient(responses_for(districts, make_forecast(MONSOON_START)))
    ws.fetch_forecasts(client, districts, base_url="https://x.test/v1/forecast", api_key="k")
    assert client.calls[0][1]["apikey"] == "k"


def test_fetch_rejects_missing_districts(districts: list[ws.District]) -> None:
    client = FakeClient(responses_for(districts[:63], make_forecast(MONSOON_START)))
    with pytest.raises(ws.WeatherSyncError, match="asked for 64 districts, got 63"):
        ws.fetch_forecasts(client, districts, base_url=ws.DEFAULT_API_BASE_URL, api_key=None)


def test_fetch_rejects_misordered_responses(districts: list[ws.District]) -> None:
    responses = responses_for(districts, make_forecast(MONSOON_START))
    responses[0], responses[-1] = responses[-1], responses[0]
    with pytest.raises(ws.WeatherSyncError, match="location does not match"):
        ws.fetch_forecasts(
            FakeClient(responses), districts, base_url=ws.DEFAULT_API_BASE_URL, api_key=None
        )


def test_extract_rejects_missing_values() -> None:
    forecast = make_forecast(MONSOON_START)
    forecast.precipitation[3] = math.nan
    response = FakeResponse(24.0, 90.0, FakeHourly(forecast))
    with pytest.raises(ws.WeatherSyncError, match="precipitation has missing values"):
        ws.extract_hourly(response, "BD3026")


def test_extract_rejects_non_hourly_interval() -> None:
    response = FakeResponse(24.0, 90.0, FakeHourly(make_forecast(MONSOON_START), interval=900))
    with pytest.raises(ws.WeatherSyncError, match="not 3600 s"):
        ws.extract_hourly(response, "BD3026")


# ---------------------------------------------------------------- run_sync


def test_run_sync_writes_db_then_publishes_compact_payload(
    districts: list[ws.District],
) -> None:
    client = FakeClient(responses_for(districts, make_forecast(MONSOON_START, precipitation=1.0)))
    store, cache = FakeStore(), FakeCache(epoch=41)
    now = MONSOON_START + timedelta(minutes=12, seconds=34, microseconds=5)

    result = ws.run_sync(now=now, client=client, store=store, cache=cache)

    assert len(client.calls) == 1
    assert result.epoch == 42
    assert result.hourly_row_count == 64 * 48
    assert len(store.writes) == 1
    assert len(store.writes[0]["summaries"]) == 64
    assert store.writes[0]["hourly_start"] == MONSOON_START

    payload = json.loads(cache.payloads[0].decode("utf-8"))
    assert payload["overlay"] == "weather"
    assert payload["issued_at"] == "2026-07-15T00:12:34+06:00"
    assert payload["hourly_start"] == "2026-07-15T00:00:00+06:00"
    assert len(payload["districts"]) == 64
    first = payload["districts"][0]
    assert first["district_id"] == districts[0].district_id
    assert first["rain"]["rain_level_24h"] == "moderately_heavy"  # 24 x 1.0 mm
    assert len(first["rain"]["precipitation_mm"]) == 48
    assert len(first["comfort"]["weather_code_hourly"]) == 48
    assert len(first["comfort"]["relative_humidity_hourly_pct"]) == 48
    assert len(first["comfort"]["uv_index_hourly"]) == 48
    assert len(first["comfort"]["is_day_hourly"]) == 48
    assert b": " not in cache.payloads[0]  # compact separators
    assert "\\u" not in cache.payloads[0].decode("utf-8")  # Bangla kept as UTF-8


def test_run_sync_dry_run_skips_db_and_cache(districts: list[ws.District]) -> None:
    client = FakeClient(responses_for(districts, make_forecast(MONSOON_START)))
    result = ws.run_sync(now=MONSOON_START, client=client, store=None, cache=None)
    assert result.epoch is None
    assert len(result.overlay.districts) == 64


def test_run_sync_requires_aware_now(districts: list[ws.District]) -> None:
    client = FakeClient(responses_for(districts, make_forecast(MONSOON_START)))
    with pytest.raises(ValueError, match="timezone-aware"):
        ws.run_sync(now=datetime(2026, 7, 15), client=client, store=None, cache=None)


def test_overlay_rejects_duplicate_districts(districts: list[ws.District]) -> None:
    client = FakeClient(responses_for(districts, make_forecast(MONSOON_START)))
    overlay = ws.run_sync(now=MONSOON_START, client=client, store=None, cache=None).overlay
    duplicated = [overlay.districts[0], *overlay.districts[:-1]]
    with pytest.raises(ValidationError, match="unique"):
        ws.build_overlay(duplicated, issued_at=MONSOON_START, hourly_start=MONSOON_START)
