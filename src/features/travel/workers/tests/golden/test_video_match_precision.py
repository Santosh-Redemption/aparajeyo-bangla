"""Golden precision & recall benchmark (>= 0.90 precision, >= 0.85 recall) for video matcher."""

from __future__ import annotations

from dataclasses import dataclass

import pytest

from travel_video_match.scoring import (
    TravelPlaceInput,
    TravelVideoInput,
    score_video_against_place,
)

pytestmark = pytest.mark.golden

PRECISION_GATE = 0.90
RECALL_GATE = 0.85

GOLDEN_DISTRICTS: dict[str, tuple[str, str]] = {
    "BD3026": ("Dhaka", "ঢাকা"),
    "BD2084": ("Rangamati", "রাঙ্গামাটি"),
    "BD6090": ("Sunamganj", "সুনামগঞ্জ"),
    "BD2022": ("Cox's Bazar", "কক্সবাজার"),
    "BD6091": ("Sylhet", "সিলেট"),
    "BD4001": ("Bagerhat", "বাগেরহাট"),
    "BD1078": ("Patuakhali", "পটুয়াখালী"),
    "BD5064": ("Naogaon", "নওগাঁ"),
    "BD2003": ("Bandarban", "বান্দরবান"),
    "BD6058": ("Moulvibazar", "মৌলভীবাজার"),
    "BD2015": ("Chattogram", "চট্টগ্রাম"),
    "BD5010": ("Bogura", "বগুড়া"),
    "BD3067": ("Narayanganj", "নারায়ণগঞ্জ"),
}

GOLDEN_PLACES: tuple[TravelPlaceInput, ...] = (
    TravelPlaceInput("p-lalbagh", "BD3026", "Lalbagh Fort", "লালবাগ কেল্লা"),
    TravelPlaceInput("p-ahsan", "BD3026", "Ahsan Manzil", "আহসান মঞ্জিল"),
    TravelPlaceInput("p-sajek", "BD2084", "Sajek Valley", "সাজেক ভ্যালি"),
    TravelPlaceInput("p-kaptai", "BD2084", "Kaptai Lake", "কাপ্তাই হ্রদ"),
    TravelPlaceInput("p-tanguar", "BD6090", "Tanguar Haor", "টাঙ্গুয়ার হাওর"),
    TravelPlaceInput("p-saintmartin", "BD2022", "Saint Martin's Island", "সেন্টমার্টিন দ্বীপ"),
    TravelPlaceInput("p-ratargul", "BD6091", "Ratargul Swamp Forest", "রাতারগুল জলাবন"),
    TravelPlaceInput("p-sixtydome", "BD4001", "Sixty Dome Mosque", "ষাট গম্বুজ মসজিদ"),
    TravelPlaceInput("p-sonargaon", "BD3067", "Sonargaon Folk Museum", "সোনারগাঁও জাদুঘর"),
    TravelPlaceInput("p-jaflong", "BD6091", "Jaflong Zero Point", "জাফলং জিরো পয়েন্ট"),
    TravelPlaceInput("p-bichnakandi", "BD6091", "Bichnakandi Waterfall", "বিছনাকান্দি"),
    TravelPlaceInput("p-kuakata", "BD1078", "Kuakata Sea Beach", "কুয়াকাটা সমুদ্র সৈকত"),
    TravelPlaceInput("p-paharpur", "BD5064", "Paharpur Buddhist Vihara", "পাহাড়পুর বৌদ্ধ বিহার"),
    TravelPlaceInput("p-nilgiri", "BD2003", "Nilgiri Hills", "নীলগিরি পাহাড়"),
    TravelPlaceInput("p-srimangal", "BD6058", "Srimangal Tea Garden", "শ্রীমঙ্গল চা বাগান"),
    TravelPlaceInput("p-patenga", "BD2015", "Patenga Sea Beach", "পতেঙ্গা সমুদ্র সৈকত"),
    TravelPlaceInput("p-mahasthangarh", "BD5010", "Mahasthangarh", "মহাস্থানগড়"),
    TravelPlaceInput("p-victoria", "BD3026", "Victoria Park", "ভিক্টোরিয়া পার্ক"),
)


@dataclass(frozen=True)
class GoldenVideoCase:
    video: TravelVideoInput
    expected_place_ids: frozenset[str]
    expected_chapters: dict[str, int] | None = None


GOLDEN_CASES: tuple[GoldenVideoCase, ...] = (
    # Single-destination English & Bangla vlogs
    GoldenVideoCase(
        TravelVideoInput("g-01", "Lalbagh Fort Dhaka Complete Tour", "Mughal heritage fort"),
        frozenset({"p-lalbagh"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-02", "সাজেক ভ্যালি ভ্রমণ গাইড", "রাঙ্গামাটি মেঘের রাজ্য"),
        frozenset({"p-sajek"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-03", "Tanguar Haor Houseboat Trip Sunamganj", "Monsoon boat guide"),
        frozenset({"p-tanguar"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-04", "Saint Martin Island Cox's Bazar Travel Guide", "Coral island"),
        frozenset({"p-saintmartin"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-05", "Ratargul Swamp Forest Sylhet Boat Tour", "Freshwater swamp"),
        frozenset({"p-ratargul"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-06", "Sixty Dome Mosque Bagerhat Documentary", "UNESCO heritage site"),
        frozenset({"p-sixtydome"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-07", "Kaptai Lake Rangamati Kayaking Vlog", "Hill lake tour"),
        frozenset({"p-kaptai"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-08", "আহসান মঞ্জিল পুরান ঢাকা ইতিহাস", "ঢাকা ভ্রমণ"),
        frozenset({"p-ahsan"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-09", "Jaflong Zero Point Sylhet Day Trip", "River stones & hills"),
        frozenset({"p-jaflong"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-10", "Bichnakandi Sylhet Monsoon Trip", "Scenic waterfall & border"),
        frozenset({"p-bichnakandi"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-11", "Kuakata Sea Beach Patuakhali Sunrise Sunset", "Southern coast"),
        frozenset({"p-kuakata"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-12", "Paharpur Buddhist Vihara Naogaon Tour", "Somapura Mahavihara"),
        frozenset({"p-paharpur"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-13", "Nilgiri Bandarban Cloud Peak Adventure", "Highland clouds"),
        frozenset({"p-nilgiri"}),
    ),
    GoldenVideoCase(
        TravelVideoInput(
            "g-14",
            "Srimangal Tea Garden Moulvibazar Resort Guide",
            "Green tea estates",
        ),
        frozenset({"p-srimangal"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-15", "পতেঙ্গা সমুদ্র সৈকত চট্টগ্রাম সন্ধ্যা", "সমুদ্রের পাড় ভ্রমণ"),
        frozenset({"p-patenga"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-16", "মহাস্থানগড় বগুড়া প্রত্নতাত্ত্বিক ভ্রমণ", "পুন্ড্রনগর"),
        frozenset({"p-mahasthangarh"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-17", "সোনারগাঁও জাদুঘর নারায়ণগঞ্জ ভ্রমণ", "Panam city"),
        frozenset({"p-sonargaon"}),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-18", "Saint Martin's Island এবং কক্সবাজার ট্যুর", "সেন্টমার্টিন দ্বীপ"),
        frozenset({"p-saintmartin"}),
    ),
    # Multi-destination chaptered vlog matching 3 distinct POIs with exact start_seconds
    GoldenVideoCase(
        TravelVideoInput(
            "g-19",
            "Dhaka & Narayanganj Heritage One Day Tour",
            (
                "0:00 - Lalbagh Fort Dhaka\n"
                "04:05 - Ahsan Manzil Old Dhaka\n"
                "10:10 - Sonargaon Folk Museum Narayanganj\n"
            ),
        ),
        frozenset({"p-lalbagh", "p-ahsan", "p-sonargaon"}),
        expected_chapters={"p-lalbagh": 0, "p-ahsan": 245, "p-sonargaon": 610},
    ),
    # Hard negatives (must produce ZERO auto_approved matches)
    GoldenVideoCase(
        TravelVideoInput("g-20", "Old Dhaka Kacchi Biryani Tour", "Best kacchi & kebabs in Dhaka"),
        frozenset(),
    ),
    GoldenVideoCase(
        TravelVideoInput(
            "g-21",
            "Top 10 Places in Bangladesh Travel Vlog",
            "Beautiful country montage",
        ),
        frozenset(),
    ),
    GoldenVideoCase(
        TravelVideoInput("g-22", "Darjeeling Hill Tour India", "Toy train and Himalayan tea hills"),
        frozenset(),
    ),
    GoldenVideoCase(
        TravelVideoInput(
            "g-23",
            "Victoria Park Sylhet Morning Walk",
            "Coffee and walk in Sylhet town",
        ),
        frozenset(),
    ),
    GoldenVideoCase(
        TravelVideoInput(
            "g-24",
            "বাংলাদেশ পার্ক ও রিসোর্ট গাইড ২০২৬",
            "ঢাকা ও চট্টগ্রাম ভ্রমণ ব্লগ",
        ),
        frozenset(),
    ),
)


def test_golden_video_match_precision_and_recall() -> None:
    assert len(GOLDEN_CASES) >= 20

    labelled: set[tuple[str, str]] = set()
    auto_approved: set[tuple[str, str]] = set()
    multi_chapters_seen: dict[str, tuple[str, int | None]] = {}

    for case in GOLDEN_CASES:
        for pid in case.expected_place_ids:
            labelled.add((case.video.video_id, pid))

        for place in GOLDEN_PLACES:
            d_en, d_bn = GOLDEN_DISTRICTS[place.district_id]
            score = score_video_against_place(
                case.video,
                place,
                d_en,
                d_bn,
                all_districts=GOLDEN_DISTRICTS,
            )
            if score.status == "auto_approved":
                auto_approved.add((case.video.video_id, place.place_id))
                if case.expected_chapters is not None and place.place_id in case.expected_chapters:
                    multi_chapters_seen[place.place_id] = (score.method, score.start_seconds)

    true_positives = auto_approved & labelled
    false_positives = auto_approved - labelled
    false_negatives = labelled - auto_approved

    assert len(auto_approved) > 0
    precision = len(true_positives) / len(auto_approved)
    recall = len(true_positives) / len(labelled)

    assert not false_positives, f"Unexpected false positives: {sorted(false_positives)}"
    assert not false_negatives, f"Unexpected false negatives: {sorted(false_negatives)}"
    assert precision >= PRECISION_GATE
    assert recall >= RECALL_GATE

    assert multi_chapters_seen == {
        "p-lalbagh": ("chapter", 0),
        "p-ahsan": ("chapter", 245),
        "p-sonargaon": ("chapter", 610),
    }
