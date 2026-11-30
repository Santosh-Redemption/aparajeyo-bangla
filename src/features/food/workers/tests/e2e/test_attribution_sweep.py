"""Slice 4.6: attribution is present and correct on every payload of the performance dataset."""

from sweep import active_places, all_details, all_pins

OSM_ATTRIBUTION = {
    "text": "© OpenStreetMap contributors",
    "url": "https://www.openstreetmap.org/copyright",
    "license": "ODbL-1.0",
}


def test_every_pins_response_credits_both_sources(perf_api):
    uncredited = []
    answered = 0
    for query, response in all_pins(perf_api):
        answered += 1
        text = response.json()["metadata"]["attribution_text"]
        if "OpenStreetMap contributors" not in text or "Overture Maps Foundation" not in text:
            uncredited.append((query, text))

    assert answered == 65  # the featured set and 64 districts
    assert uncredited[:5] == []


def test_every_detail_credits_the_source_of_its_place(perf_api, perf_database_url):
    places = active_places(perf_database_url)
    # An empty or one-source dataset would pass without testing anything.
    assert {place["source"] for place in places} == {"osm", "overture"}

    wrong = []
    for place, response in all_details(perf_api, places):
        detail = response.json()
        attribution = detail["osm_attribution"]
        if place["source"] == "osm":
            correct = attribution == OSM_ATTRIBUTION
        else:
            correct = (
                attribution["license"] == place["source_license"]
                and "Overture Maps Foundation" in attribution["text"]
            )
        if detail["source"] != place["source"] or not correct:
            wrong.append((place["id"], place["source"], attribution))

    assert wrong[:5] == []
