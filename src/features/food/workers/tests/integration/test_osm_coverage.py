"""v0.6 A1-4: OSM coverage, through food.lua and the classifier."""

import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
from importing import OSM_FIXTURE, import_sources, osm_variant, places

# A 0.002-degree square in Dhaka; its centroid is (90.401, 23.801).
SQUARE = ((90.400, 23.800), (90.402, 23.800), (90.402, 23.802), (90.400, 23.802))


def with_multipolygon(directory: Path, relation_id: int, tags: dict[str, str]) -> Path:
    """The OSM fixture plus a multipolygon relation over SQUARE, whose single untagged outer way
    carries no food tags."""
    tree = ET.parse(OSM_FIXTURE)  # noqa: S314  (the committed fixture)
    root = tree.getroot()
    node_ids = [900 + n for n in range(len(SQUARE))]
    # osm2pgsql needs nodes, then ways, then relations, each in ascending id order.
    position = len(root.findall("node"))
    for offset, (node_id, (lng, lat)) in enumerate(zip(node_ids, SQUARE, strict=True)):
        node = ET.Element("node", id=str(node_id), version="1", lat=f"{lat:.7f}", lon=f"{lng:.7f}")
        root.insert(position + offset, node)
    way = ET.SubElement(root, "way", id="9001", version="1")
    for node_id in [*node_ids, node_ids[0]]:
        ET.SubElement(way, "nd", ref=str(node_id))
    relation = ET.SubElement(root, "relation", id=str(relation_id), version="1")
    ET.SubElement(relation, "member", type="way", ref="9001", role="outer")
    for key, value in {"type": "multipolygon", **tags}.items():
        ET.SubElement(relation, "tag", k=key, v=value)
    path = directory / "multipolygon.osm"
    tree.write(path, encoding="utf-8", xml_declaration=True)
    return path


def position(db, source_id: str) -> tuple[float, float]:
    (row,) = db.conn.execute(
        "SELECT ST_X(geom) AS lng, ST_Y(geom) AS lat FROM places WHERE source_id = %s",
        (source_id,),
    ).fetchall()
    return row["lng"], row["lat"]


def test_a_multipolygon_restaurant_is_staged_at_its_centroid(import_db, tmp_path):
    osm = with_multipolygon(tmp_path, 9101, {"amenity": "restaurant", "name": "Courtyard Kitchen"})

    import_sources(import_db, osm=osm, overture=None)

    assert position(import_db, "relation/9101") == (
        pytest.approx(90.401, abs=1e-6),
        pytest.approx(23.801, abs=1e-6),
    )


def test_a_place_with_only_a_brand_or_an_official_name_gets_a_name(import_db, tmp_path):
    osm = osm_variant(
        tmp_path,
        add=(
            {
                "id": 61,
                "lng": 90.41,
                "lat": 23.79,
                "name": None,
                "tags": {"brand": "Kacchi Express"},
            },
            {
                "id": 62,
                "lng": 90.42,
                "lat": 23.79,
                "name": None,
                "tags": {"official_name": "Hotel Shapla Bhojonaloy"},
            },
        ),
    )

    import_sources(import_db, osm=osm, overture=None)

    rows = places(import_db)
    assert (rows["node/61"]["name_en"], rows["node/62"]["name_en"]) == (
        "Kacchi Express",
        "Hotel Shapla Bhojonaloy",
    )


def test_food_shops_are_classified_and_a_drinks_shop_needs_a_cuisine(import_db, tmp_path):
    shops = {
        63: {"shop": "coffee"},
        64: {"shop": "deli"},
        65: {"shop": "dairy"},
        66: {"shop": "beverages", "cuisine": "juice"},
        67: {"shop": "beverages"},
    }
    osm = osm_variant(
        tmp_path,
        add=tuple(
            {"id": n, "lng": 90.40 + (n - 60) * 0.002, "lat": 23.78, "amenity": None, "tags": t}
            for n, t in shops.items()
        ),
    )

    import_sources(import_db, osm=osm, overture=None)

    rows = places(import_db)
    staged = {n: rows[f"node/{n}"]["category"] for n in shops if f"node/{n}" in rows}
    assert staged == {63: "cafe", 64: "fast_food", 65: "sweets_bakery", 66: "other"}


def test_a_street_vendor_named_for_street_food_is_classified_as_street_food(import_db, tmp_path):
    vendors = {
        70: "মামার ফুচকা",
        71: "চটপটি কর্নার",
        72: "ঝালমুড়ি মামা",
        73: "রহিমের চা",
        74: "খাবার ঘর",
        75: "মামার দোকান",  # no street-food word: not food
    }
    osm = osm_variant(
        tmp_path,
        add=tuple(
            {"id": n, "lng": 90.40 + (n - 70) * 0.002, "lat": 23.77, "amenity": "street_vendor",
             "name": name}
            for n, name in vendors.items()
        ),
    )  # fmt: skip

    import_sources(import_db, osm=osm, overture=None)

    rows = places(import_db)
    staged = {n: rows[f"node/{n}"]["category"] for n in vendors if f"node/{n}" in rows}
    assert staged == dict.fromkeys(range(70, 75), "street_food")


def test_tea_counts_only_as_a_whole_word_for_a_street_vendor(import_db, tmp_path):
    """Audit of A1-4: চা inside চাবি (key) or চাল (rice) is not tea."""
    vendors = {
        76: ("চাবি ওয়ালা", False),
        77: ("চালের দোকান", False),
        78: ("চা স্টল", True),
        79: ("মামার চা", True),
        80: ("চা-স্টল", True),
        81: ("চায়ের দোকান", True),
        82: ("মামার চাঘর", True),
    }
    osm = osm_variant(
        tmp_path,
        add=tuple(
            {"id": n, "lng": 90.40 + (n - 76) * 0.002, "lat": 23.76, "amenity": "street_vendor",
             "name": name}
            for n, (name, _) in vendors.items()
        ),
    )  # fmt: skip

    import_sources(import_db, osm=osm, overture=None)

    rows = places(import_db)
    staged = {n for n in vendors if f"node/{n}" in rows}
    assert staged == {n for n, (_, is_tea) in vendors.items() if is_tea}
