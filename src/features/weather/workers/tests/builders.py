"""Builders for synthetic Open-Meteo data. No network, no services."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import numpy as np

import weather_sync as ws

HOURS = ws.THRESHOLDS.forecast_hours


def series(values: float | Sequence[float]) -> ws.FloatArray:
    """A 48-hour float array from a constant or a pattern repeated to 48 entries."""
    if isinstance(values, int | float):
        return np.full(HOURS, float(values), dtype=np.float64)
    pattern = np.asarray(values, dtype=np.float64)
    return np.resize(pattern, HOURS)


def make_forecast(
    start: datetime,
    *,
    temperature: float | Sequence[float] = 28.0,
    apparent: float | Sequence[float] = 30.0,
    humidity: float | Sequence[float] = 70.0,
    precipitation: float | Sequence[float] = 0.0,
    probability: float | Sequence[float] = 0.0,
    uv: float | Sequence[float] = 5.0,
    code: float | Sequence[float] = 1.0,
    is_day: float | Sequence[float] = 1.0,
) -> ws.HourlyForecast:
    return ws.HourlyForecast(
        start=start,
        temperature_2m=series(temperature),
        apparent_temperature=series(apparent),
        relative_humidity_2m=series(humidity),
        precipitation=series(precipitation),
        precipitation_probability=series(probability),
        uv_index=series(uv),
        weather_code=series(code),
        is_day=series(is_day),
    )


# ---- fakes for the openmeteo_requests FlatBuffers response objects


@dataclass
class FakeVariable:
    values: ws.FloatArray

    def ValuesAsNumpy(self) -> ws.FloatArray:
        return self.values


@dataclass
class FakeHourly:
    forecast: ws.HourlyForecast
    interval: int = 3600

    def Time(self) -> int:
        return int(self.forecast.start.timestamp())

    def Interval(self) -> int:
        return self.interval

    def Variables(self, index: int) -> FakeVariable:
        name = ws.HOURLY_VARIABLES[index]
        values: ws.FloatArray = getattr(self.forecast, name)
        return FakeVariable(values)


@dataclass
class FakeResponse:
    lat: float
    lon: float
    hourly: FakeHourly | None

    def Latitude(self) -> float:
        return self.lat

    def Longitude(self) -> float:
        return self.lon

    def Hourly(self) -> FakeHourly | None:
        return self.hourly


@dataclass
class FakeClient:
    responses: list[FakeResponse]
    calls: list[tuple[str, dict[str, Any]]] = field(default_factory=list)

    def weather_api(self, url: str, params: dict[str, Any]) -> Sequence[Any]:
        self.calls.append((url, dict(params)))
        return self.responses


def responses_for(
    districts: Sequence[ws.District], forecast: ws.HourlyForecast
) -> list[FakeResponse]:
    # Simulate grid snapping by nudging each point by 0.05 degrees.
    return [FakeResponse(d.lat + 0.05, d.lon - 0.05, FakeHourly(forecast)) for d in districts]


@dataclass
class FakeStore:
    writes: list[dict[str, Any]] = field(default_factory=list)

    def write(
        self,
        hourly: Sequence[ws.WeatherHour],
        summaries: Sequence[ws.DistrictSummary],
        *,
        issued_at: datetime,
        hourly_start: datetime,
    ) -> None:
        self.writes.append(
            {
                "hourly": list(hourly),
                "summaries": list(summaries),
                "issued_at": issued_at,
                "hourly_start": hourly_start,
            }
        )


@dataclass
class FakeCache:
    epoch: int = 0
    payloads: list[bytes] = field(default_factory=list)

    def publish(self, payload: bytes) -> int:
        self.payloads.append(payload)
        self.epoch += 1
        return self.epoch
