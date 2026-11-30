"""Slice 3.17: the share of auto-approved matches that a labeller agrees with.

The labels in tests/fixtures/golden/video_matches.yaml are the standard: tune thresholds and alias
data, never the labels. Recall is reported, not gated.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest
import yaml

from food_shared.bangla_norm import normalize_match_key, transliterate_bn_for_matching
from food_shared.config import load_geo_codes
from food_video_match.areas import load_gazetteer
from food_video_match.match import match_video

GOLDEN = Path(__file__).resolve().parents[1] / "fixtures" / "golden" / "video_matches.yaml"
PRECISION_GATE = 0.90


@pytest.fixture(scope="module")
def golden() -> dict:
    return yaml.safe_load(GOLDEN.read_text(encoding="utf-8"))


def places_by_district(golden: dict) -> dict[str, list[dict]]:
    """The labelled places with the match keys the importer would store for them."""
    places: dict[str, list[dict]] = {}
    for place in golden["places"]:
        places.setdefault(place["district"], []).append(
            {
                "id": place["id"],
                "name_norm": normalize_match_key(place["name"]),
                "name_roman": transliterate_bn_for_matching(place["name"]),
            }
        )
    return places


def test_the_set_is_large_enough_and_holds_food_tours(golden):
    known = {place["id"] for place in golden["places"]}
    pairs = [(video["id"], place) for video in golden["videos"] for place in video["places"]]

    assert len(pairs) == len(set(pairs)) >= 100
    assert {place for _, place in pairs} <= known
    assert sum(len(video["places"]) > 1 for video in golden["videos"]) >= 15


def test_auto_approved_matches_are_precise(golden, capsys):
    geo_codes = load_geo_codes({"GEO_CODES_PATH": "data/geo_codes.v03.json"} | os.environ)
    gazetteer = load_gazetteer(geo_codes)
    places = places_by_district(golden)
    labelled: set[tuple[str, str]] = set()
    approved: set[tuple[str, str]] = set()
    for video in golden["videos"]:
        labelled |= {(video["id"], place) for place in video["places"]}
        approved |= {
            (video["id"], result.match.place_id)
            for result in match_video(
                video["title"], video.get("description", ""), places, gazetteer
            )
            if result.status == "auto_approved"
        }

    correct = approved & labelled
    precision = len(correct) / len(approved)
    recall = len(correct) / len(labelled)
    with capsys.disabled():
        print(
            f"\ngolden set ({golden['provenance']}): precision {precision:.3f}"
            f" ({len(correct)}/{len(approved)}), recall {recall:.3f}"
            f" ({len(correct)}/{len(labelled)})"
        )
        for video_id, place in sorted(approved - labelled):
            print(f"  wrongly approved: {video_id} -> {place}")

    assert precision >= PRECISION_GATE
