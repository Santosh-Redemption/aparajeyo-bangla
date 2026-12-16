"""Typed domain models and closed enums loaded from contract/travel_enums.json."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, get_args

from travel_shared.config import TRAVEL_ROOT

TRAVEL_ENUMS_PATH: Path = TRAVEL_ROOT / "contract" / "travel_enums.json"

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

TravelSeason = Literal["winter", "monsoon", "summer", "year_round"]

PlaceSource = Literal["osm", "overture"]

_CATEGORY_LOOKUP: dict[str, TravelCategory] = {value: value for value in get_args(TravelCategory)}
_SEASON_LOOKUP: dict[str, TravelSeason] = {value: value for value in get_args(TravelSeason)}


def load_contract_enums(
    enums_path: Path = TRAVEL_ENUMS_PATH,
) -> tuple[tuple[TravelCategory, ...], tuple[TravelSeason, ...]]:
    """Load closed category and season enums directly from `contract/travel_enums.json`."""
    payload: dict[str, Any] = json.loads(enums_path.read_text(encoding="utf-8"))

    raw_categories = payload.get("categories")
    if not isinstance(raw_categories, list):
        raise RuntimeError("travel_enums.json is missing a 'categories' array")
    categories: list[TravelCategory] = []
    for item in raw_categories:
        key = str(item)
        matched_cat = _CATEGORY_LOOKUP.get(key)
        if matched_cat is None:
            raise RuntimeError(f"Unknown TravelCategory in travel_enums.json: {key}")
        categories.append(matched_cat)
    if len(categories) != len(_CATEGORY_LOOKUP) or set(categories) != set(_CATEGORY_LOOKUP):
        raise RuntimeError("travel_enums.json categories drifted from TravelCategory Literal")

    raw_seasons = payload.get("seasons")
    if not isinstance(raw_seasons, list):
        raise RuntimeError("travel_enums.json is missing a 'seasons' array")
    seasons: list[TravelSeason] = []
    for item in raw_seasons:
        key = str(item)
        matched_season = _SEASON_LOOKUP.get(key)
        if matched_season is None:
            raise RuntimeError(f"Unknown TravelSeason in travel_enums.json: {key}")
        seasons.append(matched_season)
    if len(seasons) != len(_SEASON_LOOKUP) or set(seasons) != set(_SEASON_LOOKUP):
        raise RuntimeError("travel_enums.json seasons drifted from TravelSeason Literal")

    return tuple(categories), tuple(seasons)


TRAVEL_CATEGORIES, TRAVEL_SEASONS = load_contract_enums()

BANGLADESH_BBOX: tuple[float, float, float, float] = (87.5, 20.3, 93.0, 26.8)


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
