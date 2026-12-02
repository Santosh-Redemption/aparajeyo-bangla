"""How strongly one piece of a video's text names a place: the table of Guide §9.2 rule 5."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal, TypedDict

from food_shared.bangla_norm import match_keys
from food_shared.generic_keys import KeyFilter, load_key_filter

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
PENDING_CAP = round(AUTO_APPROVE_SCORE - SCORE_STEP, SCORE_PLACES)  # the best a match may have
SIMILAR_CAP = round(AUTO_APPROVE_SCORE - SCORE_STEP, SCORE_PLACES)
SIMILARITY_FLOOR = 0.75  # from here on a resemblance is kept for review
# A fuzzy match needs this many characters of a name that is not a common word: "hira" resembles
# half the titles of Dhaka.
MIN_FUZZY_KEY_LENGTH = 7
SIMILARITY_NOTICED = SIMILARITY_FLOOR  # a weaker resemblance is no evidence and is not logged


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


@lru_cache(maxsize=2**16)  # the windows of one segment are compared with every candidate
def trigrams(words: tuple[str, ...]) -> frozenset[str]:
    """The trigrams of each word, padded as pg_trgm pads them."""
    return frozenset(
        padded[i : i + 3] for w in words for padded in (f"  {w} ",) for i in range(len(w) + 1)
    )


@dataclass(frozen=True)
class Segment:
    """One normalized segment, with what every candidate is compared against."""

    text: str
    padded: str
    words: tuple[str, ...]
    trigrams: frozenset[str]

    @classmethod
    def of(cls, text: str) -> Segment:
        words = tuple(text.split())
        return cls(text, f" {text} ", words, trigrams(words))


def _similarity(key: str, segment: Segment) -> float:
    """The best trigram similarity between a key and a run of about as many words of the
    segment."""
    key_words, words = tuple(key.split()), segment.words
    wanted = trigrams(key_words)
    # No run can score higher than the share of the key found anywhere in the segment.
    if not wanted or len(wanted & segment.trigrams) < SIMILARITY_NOTICED * len(wanted):
        return 0.0
    best = 0.0
    smallest, largest = max(1, len(key_words) - 1), len(key_words) + 1
    for size in range(smallest, largest + 1):
        for start in range(max(1, len(words) - size + 1)):
            found = trigrams(words[start : start + size])
            if shared := len(wanted & found):
                best = max(best, shared / (len(wanted) + len(found) - shared))
    return best


def _score(
    key: str,
    segment: Segment,
    *,
    district_detected: bool,
    chapter_line: bool,
    in_title: bool,
    keys: KeyFilter,
) -> tuple[float, Evidence] | None:
    """The score of one match key against a segment normalized the same way."""
    if len(key) < IGNORED_BELOW_LENGTH or not keys.distinctive(key):
        return None
    if f" {key} " in segment.padded:
        if len(key) < LONG_KEY_LENGTH:
            # A short name in the middle of a description is no evidence: only the title and the
            # chapter lines are about the place.
            if district_detected and (in_title or chapter_line):
                return SHORT_WITH_DISTRICT, "token"
            return None
        if chapter_line:
            # R4: without a district a chapter hit may come from any of the 64 districts, so it
            # is left for an editor.
            return (CHAPTER if district_detected else WITHOUT_DISTRICT), "token"
        return (WITH_DISTRICT if district_detected else WITHOUT_DISTRICT), "token"
    if not district_detected:
        return None
    if len(key) >= LONG_KEY_LENGTH and key in segment.text:
        return SUBSTRING, "substring"
    # Only what is left of the name once its common words are gone can resemble the text.
    distinctive = keys.distinctive(key)
    if len(distinctive) < MIN_FUZZY_KEY_LENGTH:
        return None
    resemblance = _similarity(distinctive, segment)
    if resemblance < SIMILARITY_NOTICED:
        return None
    score = round(SIMILAR_BASE + SIMILAR_SLOPE * (resemblance - SIMILARITY_FLOOR), SCORE_PLACES)
    return min(score, SIMILAR_CAP), "similarity"


def segments_of(text: str) -> tuple[Segment, Segment]:
    """The text as the match keys of places are written: normalized, and romanized."""
    norm, roman = (Segment.of(key) for key in match_keys(text))
    return norm, roman


def match_segment(
    segment_text: str,
    candidates: Iterable[Candidate],
    *,
    district_detected: bool,
    chapter_line: bool,
    in_title: bool = True,
    keys: KeyFilter | None = None,
) -> list[Match]:
    """Scores a title, description line or chapter line against places' stored match keys, best
    match first. A match under MIN_SCORE is returned too, so that it can be logged."""
    return score_segments(
        segments_of(segment_text),
        candidates,
        district_detected=district_detected,
        chapter_line=chapter_line,
        in_title=in_title,
        keys=keys or load_key_filter(),
    )


def score_segments(
    segments: tuple[Segment, Segment],
    candidates: Iterable[Candidate],
    *,
    district_detected: bool,
    chapter_line: bool,
    in_title: bool,
    keys: KeyFilter,
) -> list[Match]:
    """`match_segment` for a segment that was normalized already."""
    norm, roman = segments
    matches: list[Match] = []
    for place in candidates:
        scores = [
            found
            for key, segment in ((place["name_norm"], norm), (place["name_roman"], roman))
            if key
            and (
                found := _score(
                    key,
                    segment,
                    district_detected=district_detected,
                    chapter_line=chapter_line,
                    in_title=in_title,
                    keys=keys,
                )
            )
        ]
        if scores:
            confidence, evidence = max(scores, key=lambda s: s[0])
            matches.append(Match(place["id"], confidence, evidence))
    return sorted(matches, key=lambda m: m.confidence, reverse=True)
