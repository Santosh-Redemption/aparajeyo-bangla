"""Weather overlay sync (Phase 1).

One run fetches all 64 Bangladesh districts from Open-Meteo in ONE batch request, computes
deterministic citizen summaries (Rain Forecast, Temperature & Feels-Like Comfort), upserts them
into PostGIS, caches a compact 64-district JSON payload in Valkey, and runs `INCR weather:epoch`.

This module is the only code in the repo allowed to call Open-Meteo (see
.agents/rules/weather-track.md). Districts are keyed by HDX COD-AB v03 ADM2_PCODE and every
timestamp is Asia/Dhaka (+06:00).
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import os
import re
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Annotated, Any, Final, Literal, Protocol, cast, get_args
from zoneinfo import ZoneInfo

import numpy as np
from numpy.typing import NDArray
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

log = logging.getLogger("weather_sync")

BST: Final = ZoneInfo("Asia/Dhaka")
BST_OFFSET: Final = timedelta(hours=6)

WORKERS_DIR: Final = Path(__file__).resolve().parent
FEATURE_DIR: Final = WORKERS_DIR.parent
REPO_ROOT: Final = WORKERS_DIR.parents[3]
ENUMS_PATH: Final = FEATURE_DIR / "contract" / "weather_enums.json"
DEFAULT_GEOJSON: Final = REPO_ROOT / "public" / "data" / "bangladesh-districts.geojson"
DEFAULT_API_BASE_URL: Final = "https://api.open-meteo.com/v1/forecast"

OVERLAY_KEY: Final = "weather:overlay:v1"
EPOCH_KEY: Final = "weather:epoch"

TIMEZONE: Final = "Asia/Dhaka"
MODEL: Final = "best_match"
HOURLY_VARIABLES: Final = (
    "temperature_2m",
    "apparent_temperature",
    "relative_humidity_2m",
    "precipitation",
    "precipitation_probability",
    "uv_index",
    "weather_code",
    "is_day",
)

ADM2_PATTERN: Final = r"^BD\d{4}$"
BST_ISO_PATTERN: Final = r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?\+06:00$"

# Bangladesh bounding box, the same bounds as the contract's LngLatSchema.
LON_MIN, LON_MAX = 88.0, 93.0
LAT_MIN, LAT_MAX = 20.5, 26.8
# Open-Meteo snaps each point to its model grid; a bigger gap means responses were mis-ordered.
MAX_GRID_SNAP_DEG: Final = 0.5
# Open-Meteo responses are cached briefly so a retried run does not refetch.
HTTP_CACHE_SECONDS: Final = 900

ComfortTier = Literal["cold_wave", "cool", "comfortable", "muggy", "heat_caution", "extreme_heat"]
RainLevel = Literal["none", "light", "moderate", "moderately_heavy", "heavy", "very_heavy"]
COMFORT_TIERS: Final[tuple[str, ...]] = get_args(ComfortTier)
RAIN_LEVELS: Final[tuple[str, ...]] = get_args(RainLevel)

FloatArray = NDArray[np.float64]


class WeatherSyncError(RuntimeError):
    """A sync run cannot produce a trustworthy 64-district result."""


# --------------------------------------------------------------------------- thresholds


@dataclass(frozen=True)
class Thresholds:
    """Tier and level boundaries from contract/weather_enums.json (shared with enums.ts)."""

    cold_wave_max_temp: float
    cool_max_temp: float
    muggy_min_apparent: float
    heat_caution_min_apparent: float
    extreme_heat_min_apparent: float
    light_min: float
    moderate_min: float
    moderately_heavy_min: float
    heavy_min: float
    heavy_max: float
    rain_min_precipitation_mm: float
    rain_min_probability_pct: float
    forecast_hours: int
    window_hours: int
    district_count: int


def load_thresholds(path: Path = ENUMS_PATH) -> Thresholds:
    raw: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    if tuple(raw["comfort_tiers"]) != COMFORT_TIERS:
        raise WeatherSyncError("comfort_tiers in weather_enums.json drifted from ComfortTier")
    if tuple(raw["rain_levels"]) != RAIN_LEVELS:
        raise WeatherSyncError("rain_levels in weather_enums.json drifted from RainLevel")
    comfort = raw["comfort_thresholds_c"]
    rain = raw["rain_level_thresholds_mm"]
    event = raw["rain_event"]
    return Thresholds(
        cold_wave_max_temp=float(comfort["cold_wave_max_temp"]),
        cool_max_temp=float(comfort["cool_max_temp"]),
        muggy_min_apparent=float(comfort["muggy_min_apparent"]),
        heat_caution_min_apparent=float(comfort["heat_caution_min_apparent"]),
        extreme_heat_min_apparent=float(comfort["extreme_heat_min_apparent"]),
        light_min=float(rain["light_min"]),
        moderate_min=float(rain["moderate_min"]),
        moderately_heavy_min=float(rain["moderately_heavy_min"]),
        heavy_min=float(rain["heavy_min"]),
        heavy_max=float(rain["heavy_max"]),
        rain_min_precipitation_mm=float(event["min_precipitation_mm"]),
        rain_min_probability_pct=float(event["min_probability_pct"]),
        forecast_hours=int(raw["forecast_hours"]),
        window_hours=int(raw["summary_window_hours"]),
        district_count=int(raw["district_count"]),
    )


THRESHOLDS: Final = load_thresholds()


# --------------------------------------------------------------------------- classification


def classify_comfort(temp_c: float, apparent_c: float, t: Thresholds = THRESHOLDS) -> ComfortTier:
    """Map one hour to a comfort tier. Cold tiers use air temperature; warm tiers use apparent."""
    if not (math.isfinite(temp_c) and math.isfinite(apparent_c)):
        raise ValueError(f"non-finite temperature: temp={temp_c}, apparent={apparent_c}")
    if temp_c <= t.cold_wave_max_temp:
        return "cold_wave"
    if temp_c <= t.cool_max_temp:
        return "cool"
    if apparent_c >= t.extreme_heat_min_apparent:
        return "extreme_heat"
    if apparent_c >= t.heat_caution_min_apparent:
        return "heat_caution"
    if apparent_c >= t.muggy_min_apparent:
        return "muggy"
    return "comfortable"


def classify_rain_level(total_mm: float, t: Thresholds = THRESHOLDS) -> RainLevel:
    """BMD 24-hour rainfall category for a total already rounded to 0.1 mm (gapless bounds)."""
    if not math.isfinite(total_mm) or total_mm < 0:
        raise ValueError(f"invalid 24 h rain total: {total_mm}")
    if total_mm < t.light_min:
        return "none"
    if total_mm < t.moderate_min:
        return "light"
    if total_mm < t.moderately_heavy_min:
        return "moderate"
    if total_mm < t.heavy_min:
        return "moderately_heavy"
    if total_mm <= t.heavy_max:
        return "heavy"
    return "very_heavy"


def round1(value: float) -> float:
    return float(round(value, 1))


# --------------------------------------------------------------------------- districts


@dataclass(frozen=True)
class District:
    district_id: str
    name_en: str
    name_bn: str
    lon: float
    lat: float


def _ring_area_centroid(ring: FloatArray) -> tuple[float, float, float]:
    """Absolute area and centroid of one closed ring (shoelace formula, planar lon/lat)."""
    if not np.array_equal(ring[0], ring[-1]):
        ring = np.vstack([ring, ring[:1]])
    x, y = ring[:, 0], ring[:, 1]
    cross = x[:-1] * y[1:] - x[1:] * y[:-1]
    signed_area = float(cross.sum()) / 2.0
    if signed_area == 0.0:
        return 0.0, float(x.mean()), float(y.mean())
    cx = float(((x[:-1] + x[1:]) * cross).sum()) / (6.0 * signed_area)
    cy = float(((y[:-1] + y[1:]) * cross).sum()) / (6.0 * signed_area)
    return abs(signed_area), cx, cy


def polygon_centroid(geometry: dict[str, Any]) -> tuple[float, float]:
    """Area-weighted (lon, lat) centroid of a GeoJSON Polygon or MultiPolygon; holes subtract."""
    kind = geometry.get("type")
    if kind == "Polygon":
        polygons = [geometry["coordinates"]]
    elif kind == "MultiPolygon":
        polygons = geometry["coordinates"]
    else:
        raise WeatherSyncError(f"unsupported district geometry: {kind}")
    area_sum = cx_sum = cy_sum = 0.0
    for polygon in polygons:
        for ring_index, ring in enumerate(polygon):
            area, cx, cy = _ring_area_centroid(np.asarray(ring, dtype=np.float64)[:, :2])
            sign = 1.0 if ring_index == 0 else -1.0
            area_sum += sign * area
            cx_sum += sign * area * cx
            cy_sum += sign * area * cy
    if area_sum <= 0.0:
        raise WeatherSyncError("district geometry has no area")
    return cx_sum / area_sum, cy_sum / area_sum


def load_districts(path: Path = DEFAULT_GEOJSON, t: Thresholds = THRESHOLDS) -> list[District]:
    """The 64 districts, sorted by ADM2_PCODE, with centroids derived from their polygons."""
    collection: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    districts: list[District] = []
    for feature in collection["features"]:
        props = feature["properties"]
        # `bbs_code` in this file is the HDX COD-AB v03 ADM2_PCODE.
        district_id = str(props["bbs_code"])
        if re.fullmatch(ADM2_PATTERN, district_id) is None:
            raise WeatherSyncError(f"district code is not an ADM2_PCODE: {district_id!r}")
        lon, lat = polygon_centroid(feature["geometry"])
        if not (LON_MIN <= lon <= LON_MAX and LAT_MIN <= lat <= LAT_MAX):
            raise WeatherSyncError(f"{district_id} centroid outside Bangladesh: {lon}, {lat}")
        districts.append(
            District(
                district_id=district_id,
                name_en=str(props["district_name"]),
                name_bn=str(props["district_name_bn"]),
                lon=round(lon, 4),
                lat=round(lat, 4),
            )
        )
    ids = [d.district_id for d in districts]
    if len(ids) != t.district_count or len(set(ids)) != t.district_count:
        raise WeatherSyncError(
            f"expected {t.district_count} unique districts, got {len(ids)} ({len(set(ids))} unique)"
        )
    return sorted(districts, key=lambda d: d.district_id)


# --------------------------------------------------------------------------- Open-Meteo fetch


@dataclass(frozen=True)
class HourlyForecast:
    """48 hourly values for one district; index 0 is `start` (Asia/Dhaka)."""

    start: datetime
    temperature_2m: FloatArray
    apparent_temperature: FloatArray
    relative_humidity_2m: FloatArray
    precipitation: FloatArray
    precipitation_probability: FloatArray
    uv_index: FloatArray
    weather_code: FloatArray
    is_day: FloatArray


class ForecastClient(Protocol):
    """The slice of `openmeteo_requests.Client` this worker uses."""

    def weather_api(self, url: str, params: dict[str, Any]) -> Sequence[Any]: ...


def build_params(
    districts: Sequence[District], api_key: str | None, t: Thresholds = THRESHOLDS
) -> dict[str, Any]:
    params: dict[str, Any] = {
        "latitude": ",".join(f"{d.lat:.4f}" for d in districts),
        "longitude": ",".join(f"{d.lon:.4f}" for d in districts),
        "hourly": ",".join(HOURLY_VARIABLES),
        "forecast_hours": t.forecast_hours,
        "timezone": TIMEZONE,
        "models": MODEL,
    }
    if api_key:
        params["apikey"] = api_key
    return params


def extract_hourly(response: Any, label: str, t: Thresholds = THRESHOLDS) -> HourlyForecast:
    """Decode one Open-Meteo FlatBuffers response into numpy arrays, failing on gaps."""
    hourly = response.Hourly()
    if hourly is None:
        raise WeatherSyncError(f"{label}: response has no hourly block")
    if int(hourly.Interval()) != 3600:
        raise WeatherSyncError(f"{label}: hourly interval is {hourly.Interval()} s, not 3600 s")
    values: dict[str, FloatArray] = {}
    for index, name in enumerate(HOURLY_VARIABLES):
        array = np.asarray(hourly.Variables(index).ValuesAsNumpy(), dtype=np.float64)
        if array.shape != (t.forecast_hours,):
            raise WeatherSyncError(f"{label}: {name} has shape {array.shape}")
        if not np.all(np.isfinite(array)):
            raise WeatherSyncError(f"{label}: {name} has missing values")
        values[name] = array
    start = datetime.fromtimestamp(int(hourly.Time()), tz=BST)
    return HourlyForecast(start=start, **values)


def fetch_forecasts(
    client: ForecastClient,
    districts: Sequence[District],
    *,
    base_url: str,
    api_key: str | None,
    t: Thresholds = THRESHOLDS,
) -> list[HourlyForecast]:
    """ONE batch request for every district; responses come back in request order."""
    responses = client.weather_api(base_url, params=build_params(districts, api_key, t))
    if len(responses) != len(districts):
        raise WeatherSyncError(f"asked for {len(districts)} districts, got {len(responses)}")
    forecasts: list[HourlyForecast] = []
    for district, response in zip(districts, responses, strict=True):
        lat_gap = abs(float(response.Latitude()) - district.lat)
        lon_gap = abs(float(response.Longitude()) - district.lon)
        if lat_gap > MAX_GRID_SNAP_DEG or lon_gap > MAX_GRID_SNAP_DEG:
            raise WeatherSyncError(f"{district.district_id}: response location does not match")
        forecasts.append(extract_hourly(response, district.district_id, t))
    return forecasts


# --------------------------------------------------------------------------- output models

_STRICT = ConfigDict(extra="forbid", allow_inf_nan=False, frozen=True)

Precipitation = Annotated[float, Field(ge=0)]
Probability = Annotated[int, Field(ge=0, le=100)]
TemperatureC = Annotated[float, Field(ge=-10, le=60)]
UvIndex = Annotated[float, Field(ge=0, le=20)]
WmoCode = Annotated[int, Field(ge=0, le=99)]
Longitude = Annotated[float, Field(ge=LON_MIN, le=LON_MAX)]
Latitude = Annotated[float, Field(ge=LAT_MIN, le=LAT_MAX)]
DistrictId = Annotated[str, Field(pattern=ADM2_PATTERN)]
BstTimestamp = Annotated[str, Field(pattern=BST_ISO_PATTERN)]
HOURS = THRESHOLDS.forecast_hours


class WeatherHour(BaseModel):
    """One row of weather_district_hourly."""

    model_config = _STRICT

    district_id: DistrictId
    valid_at: datetime
    temperature_2m: TemperatureC
    apparent_temperature: TemperatureC
    relative_humidity_2m: Probability
    precipitation: Precipitation
    precipitation_probability: Probability
    uv_index: UvIndex
    weather_code: WmoCode
    is_day: bool

    @field_validator("valid_at")
    @classmethod
    def _bst(cls, value: datetime) -> datetime:
        if value.utcoffset() != BST_OFFSET:
            raise ValueError("valid_at must be Asia/Dhaka (+06:00)")
        return value


class RainSummary(BaseModel):
    """Rain Forecast. Mirrors WeatherRainSummarySchema in contract/schemas.ts."""

    model_config = _STRICT

    next_rain_in_hours: Annotated[int, Field(ge=0, lt=HOURS)] | None
    rain_24h_total_mm: Precipitation
    max_rain_prob_24h: Probability
    rain_level_24h: RainLevel
    precipitation_mm: Annotated[list[Precipitation], Field(min_length=HOURS, max_length=HOURS)]
    precipitation_probability: Annotated[
        list[Probability], Field(min_length=HOURS, max_length=HOURS)
    ]


class ComfortSummary(BaseModel):
    """Temperature & Feels-Like Comfort. Mirrors WeatherComfortSummarySchema."""

    model_config = _STRICT

    temperature_c: TemperatureC
    apparent_temperature_c: TemperatureC
    relative_humidity_pct: Probability
    uv_index: UvIndex
    weather_code: WmoCode
    is_day: bool
    comfort_tier: ComfortTier
    temperature_hourly_c: Annotated[list[TemperatureC], Field(min_length=HOURS, max_length=HOURS)]
    apparent_temperature_hourly_c: Annotated[
        list[TemperatureC], Field(min_length=HOURS, max_length=HOURS)
    ]
    relative_humidity_hourly_pct: Annotated[
        list[Probability], Field(min_length=HOURS, max_length=HOURS)
    ]
    uv_index_hourly: Annotated[list[UvIndex], Field(min_length=HOURS, max_length=HOURS)]
    weather_code_hourly: Annotated[list[WmoCode], Field(min_length=HOURS, max_length=HOURS)]
    is_day_hourly: Annotated[list[bool], Field(min_length=HOURS, max_length=HOURS)]


class DistrictSummary(BaseModel):
    """Mirrors WeatherDistrictSummarySchema."""

    model_config = _STRICT

    district_id: DistrictId
    name_en: Annotated[str, Field(min_length=1)]
    name_bn: Annotated[str, Field(min_length=1)]
    centroid: tuple[Longitude, Latitude]
    rain: RainSummary
    comfort: ComfortSummary


class WeatherOverlay(BaseModel):
    """The compact payload cached at `weather:overlay:v1`. Mirrors WeatherOverlaySchema."""

    model_config = _STRICT

    overlay: Literal["weather"] = "weather"
    schema_version: Literal[1] = 1
    issued_at: BstTimestamp
    hourly_start: BstTimestamp
    forecast_hours: Literal[48] = 48
    timezone: Literal["Asia/Dhaka"] = "Asia/Dhaka"
    model: Literal["best_match"] = "best_match"
    districts: Annotated[
        list[DistrictSummary],
        Field(min_length=THRESHOLDS.district_count, max_length=THRESHOLDS.district_count),
    ]

    @model_validator(mode="after")
    def _unique_districts(self) -> WeatherOverlay:
        ids = [d.district_id for d in self.districts]
        if len(set(ids)) != len(ids):
            raise ValueError("district_id values must be unique")
        return self


# --------------------------------------------------------------------------- summaries


def bst_iso(value: datetime) -> str:
    if value.tzinfo is None:
        raise ValueError("timestamps must be timezone-aware")
    return value.astimezone(BST).isoformat(timespec="seconds")


def current_index(start: datetime, now: datetime, t: Thresholds = THRESHOLDS) -> int:
    """Index of the hour containing `now`; fails when fewer than 24 forecast hours remain."""
    elapsed_hours = math.floor((now - start).total_seconds() / 3600)
    index = max(elapsed_hours, 0)
    if index + t.window_hours > t.forecast_hours:
        raise WeatherSyncError(f"forecast starting {bst_iso(start)} is stale at {bst_iso(now)}")
    return index


def summarize(
    district: District, forecast: HourlyForecast, now: datetime, t: Thresholds = THRESHOLDS
) -> DistrictSummary:
    """Deterministic citizen summary. Everything is computed on the values shown to users
    (precipitation and temperatures rounded to 0.1, percentages to whole numbers)."""
    i = current_index(forecast.start, now, t)
    window = slice(i, i + t.window_hours)

    precipitation = np.round(forecast.precipitation, 1)
    probability = np.rint(forecast.precipitation_probability)
    temperature = np.round(forecast.temperature_2m, 1)
    apparent = np.round(forecast.apparent_temperature, 1)

    is_rain = (precipitation[i:] >= t.rain_min_precipitation_mm) | (
        probability[i:] >= t.rain_min_probability_pct
    )
    rain_hours = np.flatnonzero(is_rain)
    next_rain = int(rain_hours[0]) if rain_hours.size else None
    total_24h = round1(float(precipitation[window].sum()))

    rain = RainSummary(
        next_rain_in_hours=next_rain,
        rain_24h_total_mm=total_24h,
        max_rain_prob_24h=int(probability[window].max()),
        rain_level_24h=classify_rain_level(total_24h, t),
        precipitation_mm=[float(v) for v in precipitation],
        precipitation_probability=[int(v) for v in probability],
    )
    humidity = np.rint(forecast.relative_humidity_2m)
    uv = np.round(forecast.uv_index, 1)

    comfort = ComfortSummary(
        temperature_c=float(temperature[i]),
        apparent_temperature_c=float(apparent[i]),
        relative_humidity_pct=int(humidity[i]),
        uv_index=float(uv[i]),
        weather_code=int(forecast.weather_code[i]),
        is_day=bool(forecast.is_day[i]),
        comfort_tier=classify_comfort(float(temperature[i]), float(apparent[i]), t),
        temperature_hourly_c=[float(v) for v in temperature],
        apparent_temperature_hourly_c=[float(v) for v in apparent],
        relative_humidity_hourly_pct=[int(v) for v in humidity],
        uv_index_hourly=[float(v) for v in uv],
        weather_code_hourly=[int(v) for v in forecast.weather_code],
        is_day_hourly=[bool(v) for v in forecast.is_day],
    )
    return DistrictSummary(
        district_id=district.district_id,
        name_en=district.name_en,
        name_bn=district.name_bn,
        centroid=(district.lon, district.lat),
        rain=rain,
        comfort=comfort,
    )


def hourly_rows(district: District, forecast: HourlyForecast) -> list[WeatherHour]:
    rows: list[WeatherHour] = []
    for h in range(forecast.temperature_2m.shape[0]):
        rows.append(
            WeatherHour(
                district_id=district.district_id,
                valid_at=forecast.start + timedelta(hours=h),
                temperature_2m=round1(float(forecast.temperature_2m[h])),
                apparent_temperature=round1(float(forecast.apparent_temperature[h])),
                relative_humidity_2m=int(np.rint(forecast.relative_humidity_2m[h])),
                precipitation=round1(float(forecast.precipitation[h])),
                precipitation_probability=int(np.rint(forecast.precipitation_probability[h])),
                uv_index=round1(float(forecast.uv_index[h])),
                weather_code=int(forecast.weather_code[h]),
                is_day=bool(forecast.is_day[h]),
            )
        )
    return rows


def build_overlay(
    summaries: Sequence[DistrictSummary], *, issued_at: datetime, hourly_start: datetime
) -> WeatherOverlay:
    return WeatherOverlay(
        issued_at=bst_iso(issued_at),
        hourly_start=bst_iso(hourly_start),
        districts=list(summaries),
    )


def encode_overlay(overlay: WeatherOverlay) -> bytes:
    """Compact UTF-8 JSON (Bangla names kept as-is, no whitespace)."""
    return json.dumps(
        overlay.model_dump(mode="json"), ensure_ascii=False, separators=(",", ":")
    ).encode("utf-8")


# --------------------------------------------------------------------------- persistence


class WeatherStore(Protocol):
    def write(
        self,
        hourly: Sequence[WeatherHour],
        summaries: Sequence[DistrictSummary],
        *,
        issued_at: datetime,
        hourly_start: datetime,
    ) -> None: ...


class OverlayCache(Protocol):
    def publish(self, payload: bytes) -> int:
        """Store the payload and return the new `weather:epoch`."""
        ...


HOURLY_UPSERT: Final = """
INSERT INTO weather_district_hourly (
  district_id, valid_at, temperature_2m, apparent_temperature, relative_humidity_2m,
  precipitation, precipitation_probability, uv_index, weather_code, is_day, fetched_at
) VALUES (
  %(district_id)s, %(valid_at)s, %(temperature_2m)s, %(apparent_temperature)s,
  %(relative_humidity_2m)s, %(precipitation)s, %(precipitation_probability)s, %(uv_index)s,
  %(weather_code)s, %(is_day)s, %(fetched_at)s
)
ON CONFLICT (district_id, valid_at) DO UPDATE SET
  temperature_2m = EXCLUDED.temperature_2m,
  apparent_temperature = EXCLUDED.apparent_temperature,
  relative_humidity_2m = EXCLUDED.relative_humidity_2m,
  precipitation = EXCLUDED.precipitation,
  precipitation_probability = EXCLUDED.precipitation_probability,
  uv_index = EXCLUDED.uv_index,
  weather_code = EXCLUDED.weather_code,
  is_day = EXCLUDED.is_day,
  fetched_at = EXCLUDED.fetched_at
"""

SUMMARY_UPSERT: Final = """
INSERT INTO weather_district_summary (
  district_id, name_en, name_bn, centroid, issued_at, hourly_start,
  next_rain_in_hours, rain_24h_total_mm, max_rain_prob_24h, rain_level_24h,
  temperature_c, apparent_temperature_c, relative_humidity_pct, uv_index, weather_code, is_day,
  comfort_tier, updated_at
) VALUES (
  %(district_id)s, %(name_en)s, %(name_bn)s, ST_SetSRID(ST_MakePoint(%(lon)s, %(lat)s), 4326),
  %(issued_at)s, %(hourly_start)s, %(next_rain_in_hours)s, %(rain_24h_total_mm)s,
  %(max_rain_prob_24h)s, %(rain_level_24h)s, %(temperature_c)s, %(apparent_temperature_c)s,
  %(relative_humidity_pct)s, %(uv_index)s, %(weather_code)s, %(is_day)s, %(comfort_tier)s, now()
)
ON CONFLICT (district_id) DO UPDATE SET
  name_en = EXCLUDED.name_en,
  name_bn = EXCLUDED.name_bn,
  centroid = EXCLUDED.centroid,
  issued_at = EXCLUDED.issued_at,
  hourly_start = EXCLUDED.hourly_start,
  next_rain_in_hours = EXCLUDED.next_rain_in_hours,
  rain_24h_total_mm = EXCLUDED.rain_24h_total_mm,
  max_rain_prob_24h = EXCLUDED.max_rain_prob_24h,
  rain_level_24h = EXCLUDED.rain_level_24h,
  temperature_c = EXCLUDED.temperature_c,
  apparent_temperature_c = EXCLUDED.apparent_temperature_c,
  relative_humidity_pct = EXCLUDED.relative_humidity_pct,
  uv_index = EXCLUDED.uv_index,
  weather_code = EXCLUDED.weather_code,
  is_day = EXCLUDED.is_day,
  comfort_tier = EXCLUDED.comfort_tier,
  updated_at = now()
"""

# Hourly rows older than this before the current forecast start are pruned on every run.
HOURLY_RETENTION: Final = timedelta(days=2)


def summary_params(
    s: DistrictSummary, *, issued_at: datetime, hourly_start: datetime
) -> dict[str, Any]:
    return {
        "district_id": s.district_id,
        "name_en": s.name_en,
        "name_bn": s.name_bn,
        "lon": s.centroid[0],
        "lat": s.centroid[1],
        "issued_at": issued_at,
        "hourly_start": hourly_start,
        "next_rain_in_hours": s.rain.next_rain_in_hours,
        "rain_24h_total_mm": s.rain.rain_24h_total_mm,
        "max_rain_prob_24h": s.rain.max_rain_prob_24h,
        "rain_level_24h": s.rain.rain_level_24h,
        "temperature_c": s.comfort.temperature_c,
        "apparent_temperature_c": s.comfort.apparent_temperature_c,
        "relative_humidity_pct": s.comfort.relative_humidity_pct,
        "uv_index": s.comfort.uv_index,
        "weather_code": s.comfort.weather_code,
        "is_day": s.comfort.is_day,
        "comfort_tier": s.comfort.comfort_tier,
    }


class PostgresStore:
    """Writes both weather tables in one transaction."""

    def __init__(self, conn: Any) -> None:
        # psycopg.Connection; typed as Any so tests and callers need not import psycopg.
        self._conn = conn

    def write(
        self,
        hourly: Sequence[WeatherHour],
        summaries: Sequence[DistrictSummary],
        *,
        issued_at: datetime,
        hourly_start: datetime,
    ) -> None:
        with self._conn.transaction(), self._conn.cursor() as cur:
            cur.executemany(
                HOURLY_UPSERT,
                [{**row.model_dump(), "fetched_at": issued_at} for row in hourly],
            )
            cur.executemany(
                SUMMARY_UPSERT,
                [
                    summary_params(s, issued_at=issued_at, hourly_start=hourly_start)
                    for s in summaries
                ],
            )
            cur.execute(
                "DELETE FROM weather_district_hourly WHERE valid_at < %s",
                (hourly_start - HOURLY_RETENTION,),
            )


class ValkeyCache:
    """SET the overlay payload and INCR the epoch atomically (MULTI/EXEC)."""

    def __init__(self, client: Any) -> None:
        # valkey.Valkey; typed as Any because valkey.from_url ships without annotations.
        self._client = client

    def publish(self, payload: bytes) -> int:
        pipe = self._client.pipeline(transaction=True)
        pipe.set(OVERLAY_KEY, payload)
        pipe.incr(EPOCH_KEY)
        results = pipe.execute()
        return int(results[1])


# --------------------------------------------------------------------------- run


@dataclass(frozen=True)
class SyncResult:
    overlay: WeatherOverlay
    hourly_row_count: int
    payload_bytes: int
    epoch: int | None


def run_sync(
    *,
    now: datetime,
    client: ForecastClient,
    store: WeatherStore | None,
    cache: OverlayCache | None,
    geojson_path: Path = DEFAULT_GEOJSON,
    base_url: str = DEFAULT_API_BASE_URL,
    api_key: str | None = None,
    t: Thresholds = THRESHOLDS,
) -> SyncResult:
    """One full sync. With `store` and `cache` set to None it is a dry run (fetch + summarise).

    The DB is written before the cache is published, so the cache never runs ahead of PostGIS.
    """
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    issued_at = now.astimezone(BST).replace(microsecond=0)

    districts = load_districts(geojson_path, t)
    forecasts = fetch_forecasts(client, districts, base_url=base_url, api_key=api_key, t=t)

    starts = {f.start for f in forecasts}
    if len(starts) != 1:
        raise WeatherSyncError(f"batch returned {len(starts)} different forecast start hours")
    hourly_start = starts.pop()

    summaries = [summarize(d, f, issued_at, t) for d, f in zip(districts, forecasts, strict=True)]
    rows = [row for d, f in zip(districts, forecasts, strict=True) for row in hourly_rows(d, f)]
    overlay = build_overlay(summaries, issued_at=issued_at, hourly_start=hourly_start)
    payload = encode_overlay(overlay)

    if store is not None:
        store.write(rows, summaries, issued_at=issued_at, hourly_start=hourly_start)
    epoch = cache.publish(payload) if cache is not None else None

    return SyncResult(
        overlay=overlay, hourly_row_count=len(rows), payload_bytes=len(payload), epoch=epoch
    )


def _open_meteo_client() -> ForecastClient:
    import openmeteo_requests
    import requests_cache
    from retry_requests import retry

    session = requests_cache.CachedSession(
        str(WORKERS_DIR / ".open_meteo_cache"), expire_after=HTTP_CACHE_SECONDS
    )
    retrying = retry(session, retries=5, backoff_factor=0.2)
    # openmeteo_requests types its session as niquests.Session; a requests.Session has the same
    # get/post surface, which is the setup Open-Meteo documents.
    return cast(ForecastClient, openmeteo_requests.Client(session=retrying))


def _require_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"weather-sync: {name} is not set (use --dry-run to skip DB and cache)")
    return value


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="weather-sync", description=__doc__.splitlines()[0])
    parser.add_argument(
        "--dry-run", action="store_true", help="fetch and summarise only; skip PostGIS and Valkey"
    )
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")

    base_url = os.environ.get("OPEN_METEO_API_BASE_URL", "").strip() or DEFAULT_API_BASE_URL
    api_key = os.environ.get("OPEN_METEO_API_KEY", "").strip() or None
    geojson_env = os.environ.get("WEATHER_DISTRICTS_GEOJSON", "").strip()
    geojson_path = Path(geojson_env) if geojson_env else DEFAULT_GEOJSON
    now = datetime.now(tz=BST)
    client = _open_meteo_client()

    if args.dry_run:
        result = run_sync(
            now=now, client=client, store=None, cache=None,
            geojson_path=geojson_path, base_url=base_url, api_key=api_key,
        )  # fmt: skip
    else:
        import psycopg
        import valkey

        cache_client = valkey.from_url(_require_env("VALKEY_URL"))
        with psycopg.connect(_require_env("DATABASE_URL")) as conn:
            result = run_sync(
                now=now, client=client, store=PostgresStore(conn),
                cache=ValkeyCache(cache_client), geojson_path=geojson_path,
                base_url=base_url, api_key=api_key,
            )  # fmt: skip

    overlay = result.overlay
    tiers: dict[str, int] = {}
    levels: dict[str, int] = {}
    for d in overlay.districts:
        tiers[d.comfort.comfort_tier] = tiers.get(d.comfort.comfort_tier, 0) + 1
        levels[d.rain.rain_level_24h] = levels.get(d.rain.rain_level_24h, 0) + 1
    report = {
        "issued_at": overlay.issued_at,
        "hourly_start": overlay.hourly_start,
        "districts": len(overlay.districts),
        "hourly_rows": result.hourly_row_count,
        "payload_bytes": result.payload_bytes,
        "epoch": result.epoch,
        "dry_run": args.dry_run,
        "comfort_tiers": tiers,
        "rain_levels": levels,
    }
    print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
