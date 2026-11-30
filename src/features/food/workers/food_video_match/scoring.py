"""How strongly one piece of a video's text names a place: the table of Guide §9.2 rule 5."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Literal

from food_shared.bangla_norm import normalize_match_key, transliterate_bn_for_matching

IGNORED_BELOW_LENGTH = 4
LONG_KEY_LENGTH = 6

MIN_SCORE = 0.50  # below this a match is discarded and logged
AUTO_APPROVE_SCORE = 0.85

CHAPTER = 0.95
WITH_DISTRICT = 0.90
WITHOUT_DISTRICT = 0.80
SHORT_WITH_DISTRICT = 0.75
SUBSTRING = 0.60
SIMILAR_BASE, SIMILAR_SLOPE, SIMILAR_CAP = 0.50, 0.85, 0.84
SIMILARITY_FLOOR = 0.6  # from here on a resemblance is kept for review
SIMILARITY_NOTICED = 0.3  # pg_trgm's default: below this two names do not resemble each other


Evidence = Literal["token", "substring", "similarity"]


@dataclass(frozen=True)
class Match:
    place_id: str
    confidence: float
    evidence: Evidence


@lru_cache(maxsize=2**17)  # a run compares the same keys and lines against each other
def _trigrams(words: tuple[str, ...]) -> frozenset[str]:
    """The trigrams of each word, padded as pg_trgm pads them."""
    return frozenset(
        padded[i : i + 3] for w in words for padded in (f"  {w} ",) for i in range(len(w) + 1)
    )


def similarity(key: str, segment: str) -> float:
    """The best trigram similarity between a key and a run of about as many words of the
    segment."""
    key_words, words = tuple(key.split()), tuple(segment.split())
    wanted = _trigrams(key_words)
    # No run can score higher than the share of the key found anywhere in the segment.
    if not wanted or len(wanted & _trigrams(words)) < SIMILARITY_NOTICED * len(wanted):
        return 0.0
    best = 0.0
    smallest, largest = max(1, len(key_words) - 1), len(key_words) + 1
    for size in range(smallest, largest + 1):
        for start in range(len(words) - size + 1 if len(words) > size else 1):
            found = _trigrams(words[start : start + size])
            if shared := len(wanted & found):
                score = shared / (len(wanted) + len(found) - shared)
                if score > best:
                    best = score
    return best


def _score(
    key: str, segment: str, *, district_detected: bool, chapter_line: bool
) -> tuple[float, Evidence] | None:
    """The score of one match key against a segment normalized the same way."""
    if len(key) < IGNORED_BELOW_LENGTH:
        return None
    if f" {key} " in f" {segment} ":
        if len(key) < LONG_KEY_LENGTH:
            return (SHORT_WITH_DISTRICT, "token") if district_detected else None
        if chapter_line:
            return CHAPTER, "token"
        return (WITH_DISTRICT if district_detected else WITHOUT_DISTRICT), "token"
    if key in segment:
        return SUBSTRING, "substring"
    if not district_detected:
        return None
    resemblance = similarity(key, segment)
    if resemblance < SIMILARITY_NOTICED:
        return None
    score = round(SIMILAR_BASE + SIMILAR_SLOPE * (resemblance - SIMILARITY_FLOOR), 2)
    # Rounding must not lift a resemblance under the floor over the threshold.
    cap = SIMILAR_CAP if resemblance >= SIMILARITY_FLOOR else MIN_SCORE - 0.01
    return min(score, cap), "similarity"


def match_segment(
    segment_text: str,
    candidates: Iterable[Mapping[str, Any]],
    *,
    district_detected: bool,
    chapter_line: bool,
) -> list[Match]:
    """Scores a title, description line or chapter line against places' stored match keys, best
    match first. A match under MIN_SCORE is returned too, so that it can be logged."""
    segment = " ".join(normalize_match_key(segment_text).split())
    roman = transliterate_bn_for_matching(segment_text)
    matches: list[Match] = []
    for place in candidates:
        scores = [
            found
            for key, text in ((place["name_norm"], segment), (place["name_roman"], roman))
            if (
                found := _score(
                    key or "", text, district_detected=district_detected, chapter_line=chapter_line
                )
            )
        ]
        if scores:
            confidence, evidence = max(scores, key=lambda s: s[0])
            matches.append(Match(place["id"], confidence, evidence))
    return sorted(matches, key=lambda m: m.confidence, reverse=True)
