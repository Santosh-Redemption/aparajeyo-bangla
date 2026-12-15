"""Typed domain models and closed enums for Travel POI ingestion."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

TravelCategory = Literal[
    "beach_coast",
    "hill_nature",
    "heritage_historical",
    "forest_wildlife",
    "river_haor",
    "island",
    "religious_cultural",
    "park_resort",
    "museum_landmark",
    "other",
]

TRAVEL_CATEGORIES: tuple[TravelCategory, ...] = (
    "beach_coast",
    "hill_nature",
    "heritage_historical",
    "forest_wildlife",
    "river_haor",
    "island",
    "religious_cultural",
    "park_resort",
    "museum_landmark",
    "other",
)

TravelSeason = Literal["winter", "monsoon", "summer", "year_round"]

TRAVEL_SEASONS: tuple[TravelSeason, ...] = (
    "winter",
    "monsoon",
    "summer",
    "year_round",
)

PlaceSource = Literal["osm", "overture"]

BANGLADESH_BBOX: tuple[float, float, float, float] = (88.0, 20.5, 92.7, 26.7)


@dataclass(frozen=True)
class TravelPoiCandidate:
    source: PlaceSource
    source_id: str
    name_en: str | None
    name_bn: str | None
    category: TravelCategory
    lng: float
    lat: float
    tags: dict[str, Any] = field(default_factory=dict)
    source_license: str = "ODbL-1.0"
    source_confidence: float | None = None
    is_featured: bool = False
    district_id: str | None = None
    upazila_id: str | None = None


@dataclass(frozen=True)
class RejectedPoiCandidate:
    source: str
    source_id: str
    reason: str
    payload: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class PoiImportSummary:
    run_id: int
    dataset_version: str
    imported_count: int
    inserted_count: int
    updated_count: int
    merged_count: int
    conflation_queued_count: int
    rejected_count: int
    skipped_food_collisions: int
    epoch: int | None
