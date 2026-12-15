"""Pure deterministic Travel POI classification for OSM tags and Overture categories."""

from __future__ import annotations

import math
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from travel_poi_import.models import (
    BANGLADESH_BBOX,
    TRAVEL_SEASONS,
    TravelCategory,
    TravelSeason,
)
from travel_shared.bangla_norm import normalize_search_text

LIFECYCLE_CLOSED_PREFIXES = ("disused:", "abandoned:", "razed:", "demolished:", "removed:")

FOOD_ONLY_AMENITIES = frozenset(
    {
        "restaurant",
        "cafe",
        "fast_food",
        "food_court",
        "ice_cream",
        "pub",
        "bar",
        "biergarten",
        "street_vendor",
        "vending_machine",
        "canteen",
    }
)

NON_TRAVEL_OVERTURE_CATEGORIES = frozenset(
    {
        "restaurant",
        "asian_restaurant",
        "bengali_restaurant",
        "cafe",
        "coffee_shop",
        "tea_room",
        "fast_food_restaurant",
        "bakery",
        "dessert_shop",
        "sweet_shop",
        "grocery_store",
        "supermarket",
        "convenience_store",
        "clothing_store",
        "electronics_store",
        "pharmacy",
        "hospital",
        "clinic",
        "bank",
        "atm",
        "gas_station",
        "car_repair",
        "hotel",
        "motel",
        "guest_house",
    }
)

OVERTURE_CATEGORY_MAP: dict[str, TravelCategory] = {
    # beach_coast
    "beach": "beach_coast",
    "coastal_region": "beach_coast",
    "coastline": "beach_coast",
    "seaside_resort": "beach_coast",
    "beach_resort": "beach_coast",
    # island
    "island": "island",
    "archipelago": "island",
    # hill_nature
    "mountain": "hill_nature",
    "hill": "hill_nature",
    "mountain_peak": "hill_nature",
    "waterfall": "hill_nature",
    "valley": "hill_nature",
    "cave": "hill_nature",
    "scenic_overlook": "hill_nature",
    "canyon": "hill_nature",
    # forest_wildlife
    "forest": "forest_wildlife",
    "woods": "forest_wildlife",
    "nature_reserve": "forest_wildlife",
    "national_park": "forest_wildlife",
    "state_park": "forest_wildlife",
    "wildlife_sanctuary": "forest_wildlife",
    "safari_park": "forest_wildlife",
    "zoo": "forest_wildlife",
    "swamp": "forest_wildlife",
    "mangrove": "forest_wildlife",
    # river_haor
    "lake": "river_haor",
    "river": "river_haor",
    "lagoon": "river_haor",
    "wetland": "river_haor",
    "waterfront": "river_haor",
    "marina": "river_haor",
    "pier": "river_haor",
    # heritage_historical
    "historic_site": "heritage_historical",
    "historical_landmark": "heritage_historical",
    "archaeological_site": "heritage_historical",
    "fort": "heritage_historical",
    "castle": "heritage_historical",
    "palace": "heritage_historical",
    "ruins": "heritage_historical",
    "cultural_heritage": "heritage_historical",
    # museum_landmark
    "museum": "museum_landmark",
    "art_museum": "museum_landmark",
    "history_museum": "museum_landmark",
    "science_museum": "museum_landmark",
    "art_gallery": "museum_landmark",
    "monument": "museum_landmark",
    "memorial": "museum_landmark",
    "landmark_and_historical_building": "museum_landmark",
    # religious_cultural
    "mosque": "religious_cultural",
    "hindu_temple": "religious_cultural",
    "buddhist_temple": "religious_cultural",
    "temple": "religious_cultural",
    "church_cathedral": "religious_cultural",
    "place_of_worship": "religious_cultural",
    "shrine": "religious_cultural",
    "monastery": "religious_cultural",
    "synagogue": "religious_cultural",
    # park_resort
    "park": "park_resort",
    "city_park": "park_resort",
    "amusement_park": "park_resort",
    "theme_park": "park_resort",
    "water_park": "park_resort",
    "resort": "park_resort",
    "botanical_garden": "park_resort",
    "public_garden": "park_resort",
    "campground": "park_resort",
    "recreation_area": "park_resort",
    # other
    "tourist_attraction": "other",
    "attraction": "other",
    "viewpoint": "other",
    "visitor_center": "other",
    "tourist_information": "other",
    "lookout_tower": "other",
}

_SEASON_SET: frozenset[str] = frozenset(TRAVEL_SEASONS)
_SPLIT_RE = re.compile(r"[,;|]+")


@dataclass(frozen=True)
class ClassificationOutcome:
    category: TravelCategory | None
    reject_reason: str | None = None


def is_in_bangladesh_bbox(lng: float, lat: float) -> bool:
    """Return True when `(lng, lat)` are finite WGS84 coordinates inside Bangladesh bounds."""
    if not (math.isfinite(lng) and math.isfinite(lat)):
        return False
    min_lng, min_lat, max_lng, max_lat = BANGLADESH_BBOX
    return min_lng <= lng <= max_lng and min_lat <= lat <= max_lat


def _norm_tag(tags: Mapping[str, Any], key: str) -> str:
    raw = tags.get(key)
    if raw is None:
        return ""
    return str(raw).strip().lower()


def _is_osm_closed_or_disused(tags: Mapping[str, Any]) -> bool:
    for raw_key in tags:
        key = str(raw_key).strip().lower()
        if key.startswith(LIFECYCLE_CLOSED_PREFIXES):
            return True
    if _norm_tag(tags, "disused") == "yes" or _norm_tag(tags, "abandoned") == "yes":
        return True
    if _norm_tag(tags, "lifecycle") in {"disused", "abandoned", "razed", "demolished"}:
        return True
    if _norm_tag(tags, "tourism") in {"closed", "disused"}:
        return True
    return False


def _has_active_travel_signal(tags: Mapping[str, Any]) -> bool:
    return any(
        _norm_tag(tags, key) != ""
        for key in ("tourism", "historic", "natural", "leisure", "place", "heritage", "waterway")
    )


def classify_osm_tags(tags: Mapping[str, Any]) -> ClassificationOutcome:
    """Classify OSM tag dictionary into a closed `TravelCategory` or reject reason."""
    if _is_osm_closed_or_disused(tags):
        return ClassificationOutcome(category=None, reject_reason="closed_or_disused")

    amenity = _norm_tag(tags, "amenity")
    shop = _norm_tag(tags, "shop")
    tourism = _norm_tag(tags, "tourism")
    historic = _norm_tag(tags, "historic")
    natural = _norm_tag(tags, "natural")
    leisure = _norm_tag(tags, "leisure")
    place = _norm_tag(tags, "place")
    waterway = _norm_tag(tags, "waterway")
    water = _norm_tag(tags, "water")
    landuse = _norm_tag(tags, "landuse")
    boundary = _norm_tag(tags, "boundary")
    building = _norm_tag(tags, "building")
    heritage = _norm_tag(tags, "heritage")

    if amenity in FOOD_ONLY_AMENITIES and not (tourism or historic or natural or heritage):
        return ClassificationOutcome(category=None, reject_reason="non_travel_category")

    if shop and not (tourism or historic or heritage):
        return ClassificationOutcome(category=None, reject_reason="non_travel_category")

    # 1. Islands
    if place in {"island", "islet", "archipelago"} or natural == "island":
        return ClassificationOutcome(category="island")

    # 2. Beaches & coasts
    if (
        natural in {"beach", "coastline", "shoal", "cape"}
        or tourism == "beach_resort"
        or leisure == "beach_resort"
    ):
        return ClassificationOutcome(category="beach_coast")

    # 3. Religious & cultural landmarks
    if (
        amenity == "place_of_worship"
        or tourism in {"shrine", "pilgrimage"}
        or historic
        in {
            "mosque",
            "temple",
            "church",
            "shrine",
            "monastery",
            "pagoda",
            "wayside_shrine",
        }
        or building in {"mosque", "temple", "church", "shrine", "monastery", "pagoda"}
    ):
        return ClassificationOutcome(category="religious_cultural")

    # 4. Museums & monuments / memorials
    if (
        tourism in {"museum", "gallery"}
        or historic in {"monument", "memorial", "statue"}
        or _norm_tag(tags, "memorial") != ""
        or building == "museum"
    ):
        return ClassificationOutcome(category="museum_landmark")

    # 5. Historical forts, palaces, heritage, archaeological sites
    if (
        historic
        in {
            "fort",
            "castle",
            "palace",
            "manor",
            "archaeological_site",
            "ruins",
            "heritage",
            "city_gate",
            "building",
        }
        or (heritage != "" and not amenity)
    ):
        return ClassificationOutcome(category="heritage_historical")

    # 6. Forest & wildlife sanctuaries
    if (
        leisure == "nature_reserve"
        or boundary in {"national_park", "protected_area"}
        or tourism in {"zoo", "safari_park", "wildlife_sanctuary"}
        or (
            natural == "wood"
            and (
                _norm_tag(tags, "protect_class") != ""
                or landuse == "forest"
                or tourism != ""
            )
        )
        or (landuse == "forest" and (boundary != "" or leisure != "" or tourism != ""))
        or (natural == "wetland" and _norm_tag(tags, "wetland") in {"mangrove", "swamp"})
    ):
        return ClassificationOutcome(category="forest_wildlife")

    # 7. Hills, peaks, waterfalls & caves (check waterfall before general river_haor)
    if (
        waterway == "waterfall"
        or natural in {"peak", "hill", "ridge", "valley", "cliff", "cave_entrance", "spring"}
        or tourism == "alpine_hut"
    ):
        return ClassificationOutcome(category="hill_nature")

    # 8. Rivers, haors, lakes & ghats
    if (
        (natural == "water" and water in {"lake", "lagoon", "river", "oxbow", "reservoir", ""})
        or waterway in {"river", "riverbank", "canal"}
        or natural == "wetland"
        or (
            _norm_tag(tags, "man_made") == "pier"
            and (tourism != "" or amenity == "ferry_terminal")
        )
    ):
        return ClassificationOutcome(category="river_haor")

    # 9. Parks, botanical gardens & resorts
    if (
        leisure in {"park", "garden", "botanical_garden", "water_park", "resort"}
        or tourism in {"theme_park", "resort", "chalet", "camp_site", "picnic_site"}
    ):
        return ClassificationOutcome(category="park_resort")

    # 10. General viewpoints / attractions / tourist info -> other
    if tourism in {"attraction", "viewpoint", "information", "wilderness_hut", "yes"}:
        return ClassificationOutcome(category="other")

    if not _has_active_travel_signal(tags):
        return ClassificationOutcome(category=None, reject_reason="non_travel_category")

    return ClassificationOutcome(category=None, reject_reason="non_travel_category")


def classify_overture_categories(
    *,
    primary: str | None,
    alternates: Sequence[str] = (),
    hierarchy: Sequence[str] = (),
    operating_status: str | None = None,
) -> ClassificationOutcome:
    """Classify Overture Maps place categories & status into `TravelCategory` or reject reason."""
    status_norm = (operating_status or "").strip().lower()
    if status_norm in {"closed", "permanently_closed", "disused"}:
        return ClassificationOutcome(category=None, reject_reason="closed_or_disused")

    ordered: list[str] = []
    for raw in (primary, *alternates, *hierarchy):
        val = (raw or "").strip().lower()
        if val and val not in ordered:
            ordered.append(val)

    for candidate in ordered:
        mapped = OVERTURE_CATEGORY_MAP.get(candidate)
        if mapped is not None:
            return ClassificationOutcome(category=mapped)

    if any(c in NON_TRAVEL_OVERTURE_CATEGORIES for c in ordered):
        return ClassificationOutcome(category=None, reject_reason="non_travel_category")

    return ClassificationOutcome(category=None, reject_reason="non_travel_category")


def extract_best_seasons(tags: Mapping[str, Any]) -> list[TravelSeason]:
    """Extract validated, deduplicated `TravelSeason` values ordered canonically."""
    raw_value = tags.get("best_seasons")
    if raw_value is None:
        raw_value = tags.get("travel:best_seasons")
    tokens: list[str] = []
    if isinstance(raw_value, (list, tuple)):
        tokens = [str(item) for item in raw_value]
    elif isinstance(raw_value, str):
        tokens = _SPLIT_RE.split(raw_value)

    matched: set[TravelSeason] = set()
    for token in tokens:
        norm = normalize_search_text(token).replace(" ", "_")
        if norm in _SEASON_SET:
            for season in TRAVEL_SEASONS:
                if season == norm:
                    matched.add(season)
                    break

    return [season for season in TRAVEL_SEASONS if season in matched]


def extract_entry_fee_note(tags: Mapping[str, Any]) -> str | None:
    """Extract human-readable entry fee note from OSM/editorial tags."""
    explicit = tags.get("entry_fee_note") or tags.get("fee:description")
    if isinstance(explicit, str) and explicit.strip():
        return explicit.strip()

    fee = _norm_tag(tags, "fee")
    charge = tags.get("charge")
    charge_str = charge.strip() if isinstance(charge, str) and charge.strip() else None

    if charge_str:
        return f"Entry fee: {charge_str}" if fee == "yes" else charge_str
    if fee == "no":
        return "Free entry"
    if fee == "yes":
        return "Paid entry"
    return None
