"""Slice 3.11: the scoring table of Guide §9.2, in table order."""

import pytest

from food_shared.generic_keys import load_key_filter
from food_video_match.scoring import match_segment

AREAS = load_key_filter().with_words(["dhaka"])


def score(
    segment: str, key: str, *, district: bool, chapter: bool = False, keys=AREAS
) -> float | None:
    """The score of one place with `key` for one segment, or None when nothing was found."""
    matches = match_segment(
        segment,
        [{"id": "p1", "name_norm": key, "name_roman": ""}],
        district_detected=district,
        chapter_line=chapter,
        keys=keys,
    )
    return matches[0].confidence if matches else None


def test_row1_a_whole_name_on_a_chapter_line():
    assert score("Nanna Biryani", "nanna biryani", district=True, chapter=True) == 0.95


def test_r4_a_chapter_line_without_a_district_never_auto_approves():
    # Any of the 64 districts could be the one, so an editor decides.
    assert score("Nanna Biryani", "nanna biryani", district=False, chapter=True) == 0.80


def test_row2_a_whole_name_in_text_naming_the_district():
    assert score("Lunch at Nanna Biryani!", "nanna biryani", district=True) == 0.90


def test_row3_a_whole_name_without_a_district():
    assert score("Lunch at Nanna Biryani!", "nanna biryani", district=False) == 0.80


@pytest.mark.parametrize("chapter", [True, False])
@pytest.mark.parametrize("key", ["haji", "nanna"])
def test_row4_a_short_name_in_a_district_stays_pending(key, chapter):
    assert score(f"Lunch at {key} today", key, district=True, chapter=chapter) == 0.75


def test_a_short_name_without_a_district_is_no_evidence():
    assert score("Lunch at nanna today", "nanna", district=False) is None


def test_a_name_under_four_characters_is_never_matched():
    assert score("Lunch at abc today", "abc", district=True, chapter=True) is None


def test_row5_a_near_spelling_in_a_district_scores_by_similarity():
    # One wrong letter in a long name: most of the trigrams of the two are shared.
    near = score("Lunch at Khazana Mughlai Dhabs today", "khazana mughlai dhaba", district=True)

    assert near == 0.57


def test_row5_similarity_never_auto_approves():
    reordered = score("mohal mamtaz", "mamtaz mohal", district=True, chapter=True)

    assert reordered is not None
    assert 0.50 <= reordered < 0.85


def test_row5_a_near_spelling_without_a_district_is_no_evidence():
    assert score("Lunch at Sultans Dinr today", "sultans dine", district=False) is None


def test_row6_a_name_inside_a_longer_word_stays_pending():
    assert score("Mamtazs food tour", "mamtaz", district=True) == 0.60


def test_row6_a_short_name_inside_a_longer_word_is_no_evidence():
    assert score("Superstar food tour", "stars", district=True) is None


def test_row6_a_name_inside_a_longer_word_without_a_district_is_no_evidence():
    assert score("Mamtazs food tour", "mamtaz", district=False) is None


def test_row7_a_weak_resemblance_is_no_evidence():
    assert score("Lunch at Sultan Bhai today", "sultans dine", district=True) is None


@pytest.mark.parametrize(
    "key", ["heaven", "street", "biryani", "kacchi", "burger", "bakery", "hotplate", "dhaka"]
)
def test_a_generic_name_is_never_evidence(key):
    # Nothing but a common word, a dish or a kind of place: hundreds of unrelated videos hold it.
    assert score(f"Lunch at {key} in Old Dhaka", key, district=True, chapter=True) is None


def test_a_name_of_only_common_words_and_an_area_is_never_evidence():
    assert score("Lunch at Hakka Dhaka today", "hakka dhaka", district=True) is None


def test_a_name_with_one_distinctive_word_still_matches():
    assert score("Lunch at Nanna Biryani House", "nanna biryani", district=True) == 0.90


def test_a_short_name_in_a_description_line_is_no_evidence():
    matches = match_segment(
        "Follow nanna for more",
        [{"id": "p1", "name_norm": "nanna", "name_roman": ""}],
        district_detected=True,
        chapter_line=False,
        in_title=False,
    )

    assert matches == []


def test_the_fuzzy_match_needs_more_than_the_common_words_of_the_name():
    # "dhaka" and "hotel" alone resemble every Dhaka title; they are no part of the evidence.
    assert score("Lunch in Dhaka Hotel today", "dhaka hotal", district=True) is None
