"""Slices 3.9 and 3.10: which areas a vlog's text is about."""

import pytest

from food_shared.bangla_norm import normalize_bangla
from food_video_match.areas import Areas, detect_areas, load_gazetteer

# Mymensingh, spelled with the single code point U+09DF and as U+09AF followed by a nukta.
PRECOMPOSED = "\u09ae\u09df\u09ae\u09a8\u09b8\u09bf\u0982\u09b9"
DECOMPOSED = "\u09ae\u09af\u09bc\u09ae\u09a8\u09b8\u09bf\u0982\u09b9"

GEO_CODES = {
    "districts": [{"id": "BD4561", "name_en": "Mymensingh", "name_bn": PRECOMPOSED}],
    "upazilas": [],
}


def test_a_decomposed_spelling_of_a_district_name_is_detected():
    areas = detect_areas(normalize_bangla(f"{DECOMPOSED} food tour"), load_gazetteer(GEO_CODES))

    assert areas.districts == {"BD4561"}


@pytest.mark.parametrize(
    "text",
    ["Old Dhaka Food Tour", "পুরান ঢাকার সেরা কাচ্চি"],
    ids=["c1-english", "c2-bangla-genitive"],
)
def test_an_area_alias_gives_its_district_and_upazila(text):
    areas = detect_areas(text, load_gazetteer({"districts": [], "upazilas": []}))

    assert areas == Areas(districts=frozenset({"BD3026"}), upazilas=frozenset({"BD30262000"}))
