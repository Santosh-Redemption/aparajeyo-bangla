"""Unit tests for chapter parsing and bilingual Travel video-to-POI scoring."""

from __future__ import annotations

import pytest

from travel_video_match.chapters import VideoChapter, parse_video_chapters
from travel_video_match.scoring import (
    TravelPlaceInput,
    TravelVideoInput,
    score_video_against_place,
)

pytestmark = pytest.mark.unit


def test_parse_video_chapters_across_timestamp_formats() -> None:
    desc = """
    Explore Bangladesh with me!
    04:20 সাজেক ভ্যালি
    0:00 - Lalbagh Fort Intro
    1:05:30 - Kaptai Lake Sunset
    02:65 Invalid Minute Overflow Should Skip
    12:00: ---
    [01:15] Ahsan Manzil Pink Palace
    """
    chapters = parse_video_chapters(desc)
    assert chapters == [
        VideoChapter(start_seconds=0, title="Lalbagh Fort Intro"),
        VideoChapter(start_seconds=75, title="Ahsan Manzil Pink Palace"),
        VideoChapter(start_seconds=260, title="সাজেক ভ্যালি"),
        VideoChapter(start_seconds=3930, title="Kaptai Lake Sunset"),
    ]


def test_bilingual_chapter_district_boost_and_conflict_penalty() -> None:
    lalbagh = TravelPlaceInput(
        place_id="p-lalbagh",
        district_id="BD3026",
        name_en="Lalbagh Fort",
        name_bn="লালবাগ কেল্লা",
    )
    all_districts = {
        "BD3026": ("Dhaka", "ঢাকা"),
        "BD6091": ("Sylhet", "সিলেট"),
    }

    # Exact chapter match + district disambiguation -> auto_approved with exact start_seconds
    vid_chapter = TravelVideoInput(
        video_id="v1",
        title="Old Town Heritage Vlog Dhaka",
        description="0:00 Intro\n03:45 - Lalbagh Fort Tour\n08:10 Outro",
    )
    res_ch = score_video_against_place(
        vid_chapter, lalbagh, "Dhaka", "ঢাকা", all_districts=all_districts
    )
    assert res_ch.status == "auto_approved"
    assert res_ch.method == "chapter"
    assert res_ch.start_seconds == 225
    assert res_ch.confidence >= 0.90

    # Bangla title match
    vid_bn = TravelVideoInput(
        video_id="v2",
        title="লালবাগ কেল্লা ঢাকা ভ্রমণ গাইড",
        description="পুরান ঢাকা ঐতিহাসিক ভ্রমণ",
    )
    res_bn = score_video_against_place(
        vid_bn, lalbagh, "Dhaka", "ঢাকা", all_districts=all_districts
    )
    assert res_bn.status == "auto_approved"
    assert res_bn.method == "title_fuzzy"

    # Conflicting district penalty prevents false auto-approval
    short_place = TravelPlaceInput(
        place_id="p-park",
        district_id="BD3026",
        name_en="Baily Park",
        name_bn=None,
    )
    vid_conflict = TravelVideoInput(
        video_id="v3",
        title="Baily Park Sylhet Morning Walk",
        description="Visiting Sylhet city park",
    )
    res_conflict = score_video_against_place(
        vid_conflict, short_place, "Dhaka", "ঢাকা", all_districts=all_districts
    )
    assert res_conflict.conflicting_district is True
    assert res_conflict.status != "auto_approved"
    assert res_conflict.confidence < 0.70


def test_stopword_only_place_and_unrelated_video_are_rejected() -> None:
    generic = TravelPlaceInput(
        place_id="p-generic",
        district_id="BD3026",
        name_en="Bangladesh Park Resort",
        name_bn="বাংলাদেশ পার্ক",
    )
    video = TravelVideoInput(
        video_id="v4",
        title="Best Bangladesh Travel Resort Vlog",
        description="Lake and beach trip tour",
    )
    res = score_video_against_place(video, generic, "Dhaka", "ঢাকা")
    assert res.status == "rejected"
    assert res.confidence == 0.0
