"""Slice 3.11: the scoring table of Guide §9.2, in table order."""

import pytest

from food_video_match.scoring import match_segment


def score(segment: str, key: str, *, district: bool, chapter: bool = False) -> float | None:
    """The score of one place with `key` for one segment, or None when nothing was found."""
    matches = match_segment(
        segment,
        [{"id": "p1", "name_norm": key, "name_roman": ""}],
        district_detected=district,
        chapter_line=chapter,
    )
    return matches[0].confidence if matches else None


@pytest.mark.parametrize("district", [True, False])
def test_row1_a_whole_name_on_a_chapter_line(district):
    assert score("Nanna Biryani", "nanna biryani", district=district, chapter=True) == 0.95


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
    # One wrong letter: 11 of the 15 trigrams of the two are shared.
    near = score("Lunch at Sultans Dinr today", "sultans dine", district=True)

    assert near == round(0.50 + 0.85 * (11 / 15 - 0.6), 2) == 0.61


def test_row5_similarity_never_auto_approves():
    assert score("biryani nanna", "nanna biryani", district=True, chapter=True) == 0.84


def test_row5_a_near_spelling_without_a_district_is_no_evidence():
    assert score("Lunch at Sultans Dinr today", "sultans dine", district=False) is None


def test_row6_a_name_inside_a_longer_word_stays_pending():
    assert score("Superstar food tour", "star", district=True) == 0.60


def test_row7_a_weak_resemblance_scores_below_the_threshold():
    weak = score("Lunch at Sultan Bhai today", "sultans dine", district=True)

    assert weak is not None
    assert weak < 0.50
