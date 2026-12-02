"""Finds the places that a piece of text can match without comparing it with every place.

A name scores only when the text shares most of its trigrams: all of them for a whole word, all but
the three at its edges for a name inside a longer word, SIMILARITY_NOTICED of those of its
distinctive words for a resemblance. A place is indexed by the rarest trigrams that suffice to tell,
so any text that shares enough trigrams shares one of them. Only the places found this way are
scored, which gives the same matches as scoring all of them (Guide §9.2 rule 5).
"""

from __future__ import annotations

import math
from collections import Counter
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field

from food_shared.generic_keys import KeyFilter
from food_video_match.scoring import (
    IGNORED_BELOW_LENGTH,
    LONG_KEY_LENGTH,
    MIN_FUZZY_KEY_LENGTH,
    SIMILARITY_NOTICED,
    Candidate,
    Segment,
    trigrams,
)

Places = Mapping[str, Sequence[Candidate]]  # by district id
EDGE_TRIGRAMS = 3  # a name inside a longer word loses at most these: "  s", " st" and "r  "


def _whole_name_needs(key: str, found: int) -> int:
    """How many trigrams of the key the text shares if it holds the name as a word, or inside a
    longer word, which only counts for a long name."""
    return found - EDGE_TRIGRAMS if len(key) >= LONG_KEY_LENGTH else found


def _resemblance_needs(_key: str, found: int) -> int:
    return math.ceil(SIMILARITY_NOTICED * found)


@dataclass
class _TrigramIndex:
    """Places by the rarest trigrams of one of their keys."""

    postings: dict[str, list[int]] = field(default_factory=dict)

    @classmethod
    def of(
        cls, keys: Sequence[str], needs: Callable[[str, int], int], *, minimum_length: int
    ) -> _TrigramIndex:
        grams = [
            trigrams(tuple(key.split())) if len(key) >= minimum_length else frozenset[str]()
            for key in keys
        ]
        rarity = Counter(gram for found in grams for gram in found)
        index = cls()
        for place, (key, found) in enumerate(zip(keys, grams, strict=True)):
            if not found:
                continue
            # The text shares at least this many trigrams, so it shares one of this many others.
            leeway = len(found) - max(1, needs(key, len(found))) + 1
            for gram in sorted(found, key=lambda gram: (rarity[gram], gram))[:leeway]:
                index.postings.setdefault(gram, []).append(place)
        return index

    def find(self, text_trigrams: Iterable[str]) -> set[int]:
        found: set[int] = set()
        for gram in text_trigrams:
            found.update(self.postings.get(gram, ()))
        return found


@dataclass
class _Side:
    """Everything that is found by the keys of one script."""

    whole: _TrigramIndex
    resembling: _TrigramIndex

    def find(self, segment: Segment) -> set[int]:
        return self.whole.find(segment.trigrams) | self.resembling.find(segment.trigrams)


@dataclass
class _District:
    places: list[Candidate]
    norm: _Side
    roman: _Side


class PlaceIndex:
    """The places by district, with the generic match keys taken out (Guide §9.2 rule 4)."""

    def __init__(self, places: Places, keys: KeyFilter) -> None:
        self.keys = keys
        self._districts: dict[str, _District] = {}
        for district, candidates in places.items():
            kept = [self._without_generic_keys(place) for place in candidates]
            kept = [place for place in kept if place["name_norm"] or place["name_roman"]]
            self._districts[district] = _District(
                kept,
                self._side([place["name_norm"] for place in kept]),
                self._side([place["name_roman"] or "" for place in kept]),
            )

    def _without_generic_keys(self, place: Candidate) -> Candidate:
        norm, roman = place["name_norm"], place["name_roman"] or ""
        return Candidate(
            id=place["id"],
            name_norm="" if self.keys.is_generic(norm) else norm,
            name_roman="" if self.keys.is_generic(roman) else roman,
        )

    def _side(self, keys: Sequence[str]) -> _Side:
        return _Side(
            _TrigramIndex.of(keys, _whole_name_needs, minimum_length=IGNORED_BELOW_LENGTH),
            # A resemblance is compared by what is left of the name once its common words are gone.
            _TrigramIndex.of(
                [self.keys.distinctive(key) for key in keys],
                _resemblance_needs,
                minimum_length=MIN_FUZZY_KEY_LENGTH,
            ),
        )

    @property
    def districts(self) -> list[str]:
        return list(self._districts)

    def find(self, districts: Iterable[str], norm: Segment, roman: Segment) -> list[Candidate]:
        """The places of these districts whose name the segments may hold."""
        found: list[Candidate] = []
        for district_id in districts:
            district = self._districts.get(district_id)
            if district is None:
                continue
            hits = district.norm.find(norm) | district.roman.find(roman)
            found += (district.places[i] for i in sorted(hits))
        return found
