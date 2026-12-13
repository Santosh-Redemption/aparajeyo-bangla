"""Regenerates fsq_small.parquet: `uv run python tests/fixtures/foursquare/make_fsq_small.py`.

A slice of the Foursquare OS Places schema (release dt=2026-11-17). 5 rows: 3 food places in
Bangladesh are staged; fsq-pharmacy is not food and fsq-kolkata is not in Bangladesh, so neither is
a candidate.
"""

from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
from shapely.geometry import Point

SCHEMA = pa.schema(
    [
        ("fsq_place_id", pa.string()),
        ("name", pa.string()),
        ("latitude", pa.float64()),
        ("longitude", pa.float64()),
        ("address", pa.string()),
        ("locality", pa.string()),
        ("region", pa.string()),
        ("postcode", pa.string()),
        ("country", pa.string()),
        ("date_created", pa.string()),
        ("date_refreshed", pa.string()),
        ("date_closed", pa.string()),
        ("tel", pa.string()),
        ("website", pa.string()),
        ("email", pa.string()),
        ("facebook_id", pa.string()),
        ("instagram", pa.string()),
        ("twitter", pa.string()),
        ("fsq_category_ids", pa.list_(pa.string())),
        ("fsq_category_labels", pa.list_(pa.string())),
        ("unresolved_flags", pa.list_(pa.string())),
        ("geom", pa.binary()),
    ]
)

RESTAURANT = "Dining and Drinking > Restaurant"
CAFE = "Dining and Drinking > Cafe, Coffee, and Tea House > Café"
BAKERY = "Dining and Drinking > Bakery"


def row(place_id, lng, lat, name, label, *, country="BD", refreshed="2026-06-01", **extra):
    return {
        "fsq_place_id": place_id,
        "name": name,
        "latitude": lat,
        "longitude": lng,
        "address": None,
        "locality": "Dhaka",
        "region": "Dhaka Division",
        "postcode": None,
        "country": country,
        "date_created": "2019-02-11",
        "date_refreshed": refreshed,
        "date_closed": None,
        "tel": None,
        "website": None,
        "email": None,
        "facebook_id": None,
        "instagram": None,
        "twitter": None,
        "fsq_category_ids": ["4bf58dd8d48988d1c4941735"],
        "fsq_category_labels": [label],
        "unresolved_flags": [],
        "geom": Point(lng, lat).wkb,
        **extra,
    }


ROWS = [
    row("fsq-haji", 90.3900, 23.7600, "Haji Biryani", RESTAURANT, tel="01711-000002"),
    row("fsq-coffee", 90.3800, 23.7460, "Dhanmondi Coffee House", CAFE),
    row("fsq-mishti", 89.3800, 24.8500, "Bogura Mishti Bhandar", BAKERY),
    row("fsq-pharmacy", 90.3810, 23.7470, "Lazz Pharma", "Health and Medicine > Pharmacy"),
    row("fsq-kolkata", 88.3639, 22.5726, "Arsalan", RESTAURANT, country="IN"),
]

if __name__ == "__main__":
    pq.write_table(
        pa.Table.from_pylist(ROWS, schema=SCHEMA), Path(__file__).with_name("fsq_small.parquet")
    )
