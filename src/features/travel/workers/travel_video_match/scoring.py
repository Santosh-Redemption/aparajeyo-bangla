"""Bilingual deterministic scoring for Travel YouTube video-to-POI matching."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from travel_shared.bangla_norm import (
    contains_bengali,
    name_similarity,
    normalize_name_key,
    transliterate_bn_to_roman,
)
from travel_shared.config import GEO_CODES_PATH
from travel_shared.geo import load_geo_directory
from travel_video_match.chapters import VideoChapter, parse_video_chapters

AUTO_APPROVE_THRESHOLD = 0.85
PENDING_THRESHOLD = 0.60
MIN_FUZZY_KEY_LEN = 6

_RAW_TRAVEL_STOPWORDS = (
    "bangladesh",
    "vlog",
    "vlogs",
    "tour",
    "travel",
    "trip",
    "guide",
    "park",
    "parks",
    "resort",
    "resorts",
    "lake",
    "lakes",
    "beach",
    "beaches",
    "hill",
    "hills",
    "forest",
    "forests",
    "mosque",
    "mosques",
    "temple",
    "temples",
    "fort",
    "forts",
    "island",
    "islands",
    "waterfall",
    "waterfalls",
    "ভ্রমণ",
    "ব্লগ",
    "ট্যুর",
    "বাংলাদেশ",
    "পার্ক",
    "রিসোর্ট",
    "লেক",
)

TRAVEL_STOPWORDS: frozenset[str] = frozenset(
    token
    for word in _RAW_TRAVEL_STOPWORDS
    for token in (normalize_name_key(word), transliterate_bn_to_roman(word))
    if token
)

MatchMethod = Literal["chapter", "title_fuzzy"]
MatchDecisionStatus = Literal["auto_approved", "pending", "rejected"]


@dataclass(frozen=True)
class TravelVideoInput:
    video_id: str
    title: str
    description: str = ""
    chapters: tuple[VideoChapter, ...] = ()


@dataclass(frozen=True)
class TravelPlaceInput:
    place_id: str
    district_id: str
    name_en: str | None
    name_bn: str | None


@dataclass(frozen=True)
class MatchCandidateScore:
    place_id: str
    confidence: float
    method: MatchMethod
    start_seconds: int | None
    status: MatchDecisionStatus
    district_disambiguated: bool
    conflicting_district: bool
    reason: str


@lru_cache(maxsize=1)
def _default_district_names() -> dict[str, tuple[str, str]]:
    if not GEO_CODES_PATH.exists():
        return {}
    geo = load_geo_directory()
    return {
        d_id: (district.name_en, district.name_bn)
        for d_id in _all_district_ids()
        if (district := geo.get_district(d_id)) is not None
    }


def _all_district_ids() -> list[str]:
    import json

    raw: dict[str, object] = json.loads(GEO_CODES_PATH.read_text(encoding="utf-8"))
    districts = raw.get("districts")
    if not isinstance(districts, list):
        return []
    return [str(item["id"]) for item in districts if isinstance(item, dict) and "id" in item]


def _distinctive_tokens(name: str | None) -> list[str]:
    norm = normalize_name_key(name)
    if not norm:
        return []
    tokens = [tok for tok in norm.split() if len(tok) >= 2 and tok not in TRAVEL_STOPWORDS]
    return tokens


def _word_present(word: str, text_tokens: set[str]) -> bool:
    return word in text_tokens


def _segment_matches_distinctive(
    seg_norm: str,
    seg_roman_tokens: tuple[str, ...],
    tokens: Sequence[str],
    full_norm: str,
    roman_tokens: Sequence[str],
) -> tuple[bool, float]:
    """Return `(exact_or_all_tokens, trigram_score)` between one place variant and a segment."""
    if not tokens or not seg_norm:
        return False, 0.0

    seg_words = set(seg_norm.split())
    exact_phrase = bool(full_norm) and (f" {full_norm} " in f" {seg_norm} ")
    all_distinctive = all(_word_present(tok, seg_words) for tok in tokens)

    # Guard overly short single-token names unless full phrase appears.
    if all_distinctive and (len(tokens) >= 2 or len(tokens[0]) >= 5 or exact_phrase):
        return True, 1.0

    # Cross-script matching using romanized Bangla forms when scripts differ.
    if roman_tokens and seg_roman_tokens:
        seg_roman_set = set(seg_roman_tokens)
        if all(rt in seg_roman_set for rt in roman_tokens) and (
            len(roman_tokens) >= 2 or len(roman_tokens[0]) >= 5
        ):
            return True, 0.92
        joined_roman = " ".join(roman_tokens)
        if len(joined_roman) >= MIN_FUZZY_KEY_LEN:
            best_sim = 0.0
            win_len = len(roman_tokens)
            for idx in range(max(1, len(seg_roman_tokens) - win_len + 1)):
                span = " ".join(seg_roman_tokens[idx : idx + win_len])
                sim = name_similarity(joined_roman, span)
                if sim > best_sim:
                    best_sim = sim
            if best_sim >= 0.78:
                return False, best_sim

    distinctive_phrase = " ".join(tokens)
    if len(distinctive_phrase) >= MIN_FUZZY_KEY_LEN:
        seg_word_list = seg_norm.split()
        best_sim = 0.0
        win = len(tokens)
        for idx in range(max(1, len(seg_word_list) - win + 1)):
            span = " ".join(seg_word_list[idx : idx + win])
            sim = name_similarity(distinctive_phrase, span)
            if sim > best_sim:
                best_sim = sim
        if best_sim >= 0.75:
            return False, best_sim

    return False, 0.0


def _contains_district(
    full_text_norm: str,
    full_text_tokens: set[str],
    district_en: str | None,
    district_bn: str | None,
) -> bool:
    for raw_name in (district_en, district_bn):
        norm = normalize_name_key(raw_name)
        if not norm:
            continue
        if len(norm) >= 4 and (
            f" {norm} " in f" {full_text_norm} " or norm in full_text_tokens
        ):
            return True
    return False


def _detect_conflicting_district(
    full_text_norm: str,
    full_text_tokens: set[str],
    own_district_id: str,
    all_districts: Mapping[str, tuple[str, str]],
) -> bool:
    for dist_id, (d_en, d_bn) in all_districts.items():
        if dist_id == own_district_id:
            continue
        if _contains_district(full_text_norm, full_text_tokens, d_en, d_bn):
            return True
    return False


def _score_segment(
    *,
    segment_text: str,
    kind: Literal["chapter", "title", "description"],
    en_tokens: list[str],
    en_norm: str,
    en_roman: list[str],
    bn_tokens: list[str],
    bn_norm: str,
    bn_roman: list[str],
    district_disambiguated: bool,
    conflicting_district: bool,
) -> tuple[float, str]:
    seg_norm = normalize_name_key(segment_text)
    if not seg_norm:
        return 0.0, "empty_segment"
    seg_roman = tuple(transliterate_bn_to_roman(segment_text).split())

    variants = [
        (en_tokens, en_norm, en_roman),
        (bn_tokens, bn_norm, bn_roman),
    ]

    best_score = 0.0
    best_reason = "no_match"

    for tokens, full_norm, roman_tokens in variants:
        if not tokens:
            continue
        exact_hit, fuzzy_sim = _segment_matches_distinctive(
            seg_norm, seg_roman, tokens, full_norm, roman_tokens
        )
        score = 0.0
        reason = "no_match"
        is_strong_name = len(tokens) >= 2 or len(tokens[0]) >= 6

        if exact_hit:
            if kind == "chapter":
                if is_strong_name or district_disambiguated:
                    score = 0.91
                    reason = "chapter_exact_match"
                else:
                    score = 0.78
                    reason = "chapter_short_token"
            elif kind == "title":
                if is_strong_name or district_disambiguated:
                    score = 0.87
                    reason = "title_exact_match"
                else:
                    score = 0.74
                    reason = "title_short_token"
            else:
                if district_disambiguated and is_strong_name:
                    score = 0.85
                    reason = "description_exact_with_district"
                elif is_strong_name:
                    score = 0.70
                    reason = "description_exact"
                else:
                    score = 0.55
                    reason = "description_short_token"
        elif fuzzy_sim >= 0.78 and kind in {"chapter", "title"}:
            if len(tokens) >= 2 and district_disambiguated:
                score = 0.85
                reason = "cross_script_match_with_district"
            else:
                score = 0.72
                reason = "fuzzy_or_cross_script"
        elif fuzzy_sim >= 0.75:
            score = round(0.60 + 0.16 * (fuzzy_sim - 0.75) / 0.25, 2)
            reason = "fuzzy_similarity"

        if score > 0.0:
            if district_disambiguated:
                score = min(0.99, score + 0.06)
            elif conflicting_district:
                score = max(0.0, score - 0.25)
                reason = f"{reason}_conflicting_district"

        if score > best_score:
            best_score = score
            best_reason = reason

    return round(min(0.99, max(0.0, best_score)), 2), best_reason


def score_video_against_place(
    video: TravelVideoInput,
    place: TravelPlaceInput,
    district_name_en: str | None,
    district_name_bn: str | None,
    *,
    all_districts: Mapping[str, tuple[str, str]] | None = None,
) -> MatchCandidateScore:
    """Deterministically score a Travel video against one Travel POI."""
    en_norm = normalize_name_key(place.name_en)
    bn_norm = normalize_name_key(place.name_bn)
    en_tokens = _distinctive_tokens(place.name_en)
    bn_tokens = _distinctive_tokens(place.name_bn)
    en_roman = [
        tok
        for tok in transliterate_bn_to_roman(en_norm).split()
        if tok not in TRAVEL_STOPWORDS
    ]
    bn_roman = [
        tok
        for tok in transliterate_bn_to_roman(bn_norm).split()
        if tok not in TRAVEL_STOPWORDS
    ]

    if not en_tokens and not bn_tokens:
        return MatchCandidateScore(
            place_id=place.place_id,
            confidence=0.0,
            method="title_fuzzy",
            start_seconds=None,
            status="rejected",
            district_disambiguated=False,
            conflicting_district=False,
            reason="generic_place_name_only",
        )

    chapters = (
        list(video.chapters)
        if video.chapters
        else parse_video_chapters(video.description)
    )

    combined_text = f"{video.title}\n{video.description}"
    combined_norm = normalize_name_key(combined_text)
    combined_tokens = set(combined_norm.split())
    district_map = all_districts if all_districts is not None else _default_district_names()

    district_disambiguated = _contains_district(
        combined_norm, combined_tokens, district_name_en, district_name_bn
    )
    conflicting_district = (
        False
        if district_disambiguated
        else _detect_conflicting_district(
            combined_norm, combined_tokens, place.district_id, district_map
        )
    )

    best_score = 0.0
    best_method: MatchMethod = "title_fuzzy"
    best_start: int | None = None
    best_reason = "no_match"

    # 1. Evaluate timestamped chapters first to capture exact start_seconds.
    for chapter in chapters:
        ch_score, ch_reason = _score_segment(
            segment_text=chapter.title,
            kind="chapter",
            en_tokens=en_tokens,
            en_norm=en_norm,
            en_roman=en_roman,
            bn_tokens=bn_tokens,
            bn_norm=bn_norm,
            bn_roman=bn_roman,
            district_disambiguated=district_disambiguated,
            conflicting_district=conflicting_district,
        )
        if ch_score > best_score:
            best_score = ch_score
            best_method = "chapter"
            best_start = chapter.start_seconds
            best_reason = ch_reason

    # 2. Evaluate video title.
    title_score, title_reason = _score_segment(
        segment_text=video.title,
        kind="title",
        en_tokens=en_tokens,
        en_norm=en_norm,
        en_roman=en_roman,
        bn_tokens=bn_tokens,
        bn_norm=bn_norm,
        bn_roman=bn_roman,
        district_disambiguated=district_disambiguated,
        conflicting_district=conflicting_district,
    )
    if title_score > best_score:
        best_score = title_score
        best_method = "title_fuzzy"
        best_start = None
        best_reason = title_reason

    # 3. Evaluate non-chapter description prose if still below auto-approve.
    if best_score < AUTO_APPROVE_THRESHOLD and video.description:
        # Ignore Bangla script penalty when comparing English-only descriptions cleanly.
        _has_bn = contains_bengali(combined_text)
        desc_score, desc_reason = _score_segment(
            segment_text=video.description,
            kind="description",
            en_tokens=en_tokens,
            en_norm=en_norm,
            en_roman=en_roman,
            bn_tokens=bn_tokens if _has_bn or bn_roman else [],
            bn_norm=bn_norm,
            bn_roman=bn_roman,
            district_disambiguated=district_disambiguated,
            conflicting_district=conflicting_district,
        )
        if desc_score > best_score:
            best_score = desc_score
            best_method = "title_fuzzy"
            best_start = None
            best_reason = desc_reason

    if best_score >= AUTO_APPROVE_THRESHOLD:
        status: MatchDecisionStatus = "auto_approved"
    elif best_score >= PENDING_THRESHOLD:
        status = "pending"
    else:
        status = "rejected"

    return MatchCandidateScore(
        place_id=place.place_id,
        confidence=best_score,
        method=best_method,
        start_seconds=best_start,
        status=status,
        district_disambiguated=district_disambiguated,
        conflicting_district=conflicting_district,
        reason=best_reason,
    )
