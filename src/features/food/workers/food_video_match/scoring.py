"""How strongly one piece of a video's text names a place: the table of Guide §9.2 rule 5."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal, TypedDict

from food_shared.bangla_norm import match_keys

IGNORED_BELOW_LENGTH = 4
LONG_KEY_LENGTH = 6

# Scores have two decimals, like video_place_matches.confidence (numeric(3,2)).
SCORE_PLACES = 2
SCORE_STEP = 10**-SCORE_PLACES
MIN_SCORE = 0.50  # below this a match is discarded and logged
AUTO_APPROVE_SCORE = 0.85

CHAPTER = 0.95
WITH_DISTRICT = 0.90
WITHOUT_DISTRICT = 0.80
SHORT_WITH_DISTRICT = 0.75
SUBSTRING = 0.60
# A resemblance is never evidence enough to approve, so it stays one step under each threshold.
SIMILAR_BASE, SIMILAR_SLOPE = MIN_SCORE, 0.85
SIMILAR_CAP = round(AUTO_APPROVE_SCORE - SCORE_STEP, SCORE_PLACES)
UNDER_MIN = round(MIN_SCORE - SCORE_STEP, SCORE_PLACES)
SIMILARITY_FLOOR = 0.6  # from here on a resemblance is kept for review
SIMILARITY_NOTICED = 0.3  # pg_trgm's default: below this two names do not resemble each other


Evidence = Literal["token", "substring", "similarity"]


class Candidate(TypedDict):
    """A place as the matcher sees it: its stored match keys (Guide §9.2 rule 4)."""

    id: str
    name_norm: str
    name_roman: str | None


@dataclass(frozen=True)
class Match:
    place_id: str
    confidence: float
    evidence: Evidence


@lru_cache(maxsize=2**14)  # the windows of one segment are compared with every candidate
def _trigrams(words: tuple[str, ...]) -> frozenset[str]:
    """The trigrams of each word, padded as pg_trgm pads them."""
    return frozenset(
        padded[i : i + 3] for w in words for padded in (f"  {w} ",) for i in range(len(w) + 1)
    )


@dataclass(frozen=True)
class _Segment:
    """One normalized segment, with what every candidate is compared against."""

    text: str
    padded: str
    words: tuple[str, ...]
    trigrams: frozenset[str]

    @classmethod
    def of(cls, text: str) -> _Segment:
        words = tuple(text.split())
        return cls(text, f" {text} ", words, _trigrams(words))


def _similarity(key: str, segment: _Segment) -> float:
    """The best trigram similarity between a key and a run of about as many words of the
    segment."""
    key_words, words = tuple(key.split()), segment.words
    wanted = _trigrams(key_words)
    # No run can score higher than the share of the key found anywhere in the segment.
    if not wanted or len(wanted & segment.trigrams) < SIMILARITY_NOTICED * len(wanted):
        return 0.0
    best = 0.0
    smallest, largest = max(1, len(key_words) - 1), len(key_words) + 1
    for size in range(smallest, largest + 1):
        for start in range(max(1, len(words) - size + 1)):
            found = _trigrams(words[start : start + size])
            if shared := len(wanted & found):
                best = max(best, shared / (len(wanted) + len(found) - shared))
    return best


def _score(
    key: str, segment: _Segment, *, district_detected: bool, chapter_line: bool
) -> tuple[float, Evidence] | None:
    """The score of one match key against a segment normalized the same way."""
    if len(key) < IGNORED_BELOW_LENGTH:
        return None
    if f" {key} " in segment.padded:
        if len(key) < LONG_KEY_LENGTH:
            return (SHORT_WITH_DISTRICT, "token") if district_detected else None
        if chapter_line:
            return CHAPTER, "token"
        return (WITH_DISTRICT if district_detected else WITHOUT_DISTRICT), "token"
    if key in segment.text:
        return SUBSTRING, "substring"
    if not district_detected:
        return None
    resemblance = _similarity(key, segment)
    if resemblance < SIMILARITY_NOTICED:
        return None
    score = round(SIMILAR_BASE + SIMILAR_SLOPE * (resemblance - SIMILARITY_FLOOR), SCORE_PLACES)
    # Rounding must not lift a resemblance under the floor over the threshold.
    return min(score, SIMILAR_CAP if resemblance >= SIMILARITY_FLOOR else UNDER_MIN), "similarity"


def match_segment(
    segment_text: str,
    candidates: Iterable[Candidate],
    *,
    district_detected: bool,
    chapter_line: bool,
) -> list[Match]:
    """Scores a title, description line or chapter line against places' stored match keys, best
    match first. A match under MIN_SCORE is returned too, so that it can be logged."""
    norm, roman = (_Segment.of(text) for text in match_keys(segment_text))
    matches: list[Match] = []
    for place in candidates:
        scores = [
            found
            for key, segment in ((place["name_norm"], norm), (place["name_roman"], roman))
            if key
            and (
                found := _score(
                    key, segment, district_detected=district_detected, chapter_line=chapter_line
                )
            )
        ]
        if scores:
            confidence, evidence = max(scores, key=lambda s: s[0])
            matches.append(Match(place["id"], confidence, evidence))
    return sorted(matches, key=lambda m: m.confidence, reverse=True)
