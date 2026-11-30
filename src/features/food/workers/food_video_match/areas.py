"""Which districts and upazilas a video's text names (Guide §9.2 rule 2)."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from food_shared.bangla_norm import contains_bengali, has_match, normalize_bangla, normalize_text

ALIASES_PATH = Path(__file__).resolve().parents[1] / "food_shared" / "area_aliases.yaml"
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
    return Gazetteer(
        tuple((_pattern(name), areas) for raw, areas in named if (name := normalize_text(raw)))
    )


def detect_areas(text: str, gazetteer: Gazetteer) -> Areas:
    haystack = normalize_text(text)
    found = [areas for pattern, areas in gazetteer.names if has_match(pattern, haystack)]
    return Areas(
        districts=frozenset().union(*(a.districts for a in found)),
        upazilas=frozenset().union(*(a.upazilas for a in found)),
    )
