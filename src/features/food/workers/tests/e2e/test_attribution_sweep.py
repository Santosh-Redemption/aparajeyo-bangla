"""Slice 4.6: attribution is present and correct on every payload of the performance dataset.

v0.6 B-3 (ADR-F09): a collection credits every source present in it, and a detail lists one
attribution per source and license it carries, its own first."""

from sweep import active_places, all_details, all_pins

# Each source's credit in a collection's attribution_text (api/attribution.ts).
CREDITS = {
    "osm": "© OpenStreetMap contributors",
    "overture": "© Overture Maps Foundation",
    "foursquare": "© Foursquare Labs, Inc.",
    "alltheplaces": "Data from All the Places",
    "chain_scraper": "Branch data: chain websites",
}

OSM_ATTRIBUTION = {
    "text": "© OpenStreetMap contributors",
    "url": "https://www.openstreetmap.org/copyright",
    "license": "ODbL-1.0",
}


def test_every_pins_response_credits_every_source_present(perf_api):
    uncredited = []
    answered = 0
    for query, response in all_pins(perf_api):
        answered += 1
        body = response.json()
        text = body["metadata"]["attribution_text"]
        sources = {feature["properties"]["source"] for feature in body["features"]}
        # An ODbL row is credited to OpenStreetMap whatever its source; the perf dataset has none.
        if not text or any(CREDITS[source] not in text for source in sources):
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
        own = detail["attributions"][0]
        correct = correct and (own["source"], own["license"]) == (
            place["source"],
            place["source_license"],
        )
        if detail["source"] != place["source"] or not correct:
            wrong.append((place["id"], place["source"], attribution))

    assert wrong[:5] == []
