"""Which districts and upazilas a video's text names (Guide §9.2 rule 2)."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

from food_shared.bangla_norm import contains_bengali, has_match, normalize_bangla, normalize_text
from food_shared.generic_keys import KeyFilter, load_key_filter

ALIASES_PATH = Path(__file__).resolve().parents[1] / "food_shared" / "area_aliases.yaml"
FOREIGN_PATH = Path(__file__).resolve().parents[1] / "food_shared" / "foreign_locations.yaml"
# Case endings and emphatic particles written onto a Bangla place name: "ঢাকার", "ঢাকাতেই".
_ENDINGS = "|".join(map(normalize_bangla, ("য়ের", "য়ে", "ের", "এর", "তে", "কে", "র", "য়", "ে")))
_BANGLA_ENDING = f"(?:{_ENDINGS})?(?:{normalize_bangla('ই')}|{normalize_bangla('ও')})?"


@dataclass(frozen=True)
class Areas:
    districts: frozenset[str] = frozenset()
    upazilas: frozenset[str] = frozenset()


@dataclass(frozen=True)
class Gazetteer:
    """A pattern for each normalized name, with the areas it stands for."""

    names: tuple[tuple[re.Pattern[str], Areas], ...]
    # Places outside Bangladesh, whose names in a title make the video one to skip.
    foreign: tuple[re.Pattern[str], ...] = ()
    # What counts as common in a place's name: generic words and the names of areas.
    keys: KeyFilter = field(default_factory=KeyFilter)


def _pattern(name: str) -> re.Pattern[str]:
    """The name as whole words of normalized text."""
    ending = _BANGLA_ENDING if contains_bengali(name) else ""
    return re.compile(rf"(?<!\S){re.escape(name)}{ending}(?!\S)")


def load_gazetteer(geo_codes: Mapping[str, Any]) -> Gazetteer:
    """The district names and the aliases, normalized once so that detection compares like with
    like."""
    named: list[tuple[str, Areas]] = []
    for district in geo_codes["districts"]:
        areas = Areas(districts=frozenset({district["id"]}))
        named += [(raw, areas) for raw in (district["name_en"], district["name_bn"])]
    for alias in yaml.safe_load(ALIASES_PATH.read_text(encoding="utf-8")):
        areas = Areas(
            districts=frozenset({alias["district"]}),
            upazilas=frozenset({alias["upazila"]} if "upazila" in alias else ()),
        )
        named += [(raw, areas) for raw in alias["names"]]
    normalized = [(name, areas) for raw, areas in named if (name := normalize_text(raw))]
    foreign = [
        name
        for group in yaml.safe_load(FOREIGN_PATH.read_text(encoding="utf-8"))
        for raw in group["names"]
        if (name := normalize_text(raw))
    ]
    return Gazetteer(
        names=tuple((_pattern(name), areas) for name, areas in normalized),
        foreign=tuple(_pattern(name) for name in foreign),
        keys=load_key_filter().with_words(word for name, _ in normalized for word in name.split()),
    )


def detect_areas(text: str, gazetteer: Gazetteer) -> Areas:
    haystack = normalize_text(text)
    found = [areas for pattern, areas in gazetteer.names if has_match(pattern, haystack)]
    return Areas(
        districts=frozenset().union(*(a.districts for a in found)),
        upazilas=frozenset().union(*(a.upazilas for a in found)),
    )


def names_foreign_place(text: str, gazetteer: Gazetteer) -> bool:
    """Whether the text names a place outside Bangladesh and no Bangladesh district, as the title of
    a travel vlog from abroad does."""
    haystack = normalize_text(text)
    return any(has_match(pattern, haystack) for pattern in gazetteer.foreign) and not any(
        has_match(pattern, haystack) for pattern, _ in gazetteer.names
    )
