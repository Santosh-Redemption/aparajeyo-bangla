"""Shared helpers for importer tests (seam S7): fixture sources, variants of them, and one
import."""

from __future__ import annotations

import json
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from pathlib import Path

import psycopg
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
from shapely.geometry import Point

from food_poi_import.alltheplaces_ingest import AllThePlacesInput
from food_poi_import.chain_scraper import ChainInput
from food_poi_import.foursquare_ingest import FoursquareInput
from food_poi_import.run import run_import

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"
OSM_FIXTURE = FIXTURES / "osm" / "food_small.osm"
OVERTURE_FIXTURE = FIXTURES / "overture" / "food_small.parquet"
GEO_FIXTURE = FIXTURES / "geo" / "geo_fixture.sql"
FSQ_FIXTURE = FIXTURES / "foursquare" / "fsq_small.parquet"


class FixedClock:
    def now(self) -> datetime:
        return datetime(2026, 11, 27, 20, 0, tzinfo=UTC)  # 28 November in Dhaka


def import_sources(
    db,
    osm: Path = OSM_FIXTURE,
    overture: Path | None = OVERTURE_FIXTURE,
    *,
    foursquare: Path | None = None,
    foursquare_notice: str | None = None,
    alltheplaces: Path | None = None,
    feeds_dir: Path | None = None,
    allowlist: frozenset[str] = frozenset(),
    chains: ChainInput | None = None,
) -> dict:
    """`foursquare` is a Foursquare OS Places parquet (FSQ_FIXTURE or a variant); None skips it.
    `alltheplaces` is a folder of spider outputs (alltheplaces_dir), with the `feeds_dir` that
    keeps each spider's last good snapshot across the test's imports and the audited `allowlist`.
    `chains` are chain adapters with their snapshot folder; None skips them."""
    fsq = (
        None
        if foursquare is None
        else FoursquareInput(foursquare, release="2026-11-17", notice=foursquare_notice)
    )
    atp = None
    if alltheplaces is not None:
        assert feeds_dir is not None, "AllThePlaces needs a feeds_dir for its snapshots"
        atp = AllThePlacesInput(alltheplaces, "2026-11-29-13-32-27", feeds_dir, allowlist)
    with psycopg.connect(db.url) as conn:
        return run_import(
            osm,
            overture,
            conn,
            FixedClock(),
            valkey=db.valkey,
            foursquare=fsq,
            alltheplaces=atp,
            chains=chains,
        )


def places(db) -> dict[str, dict]:
    """Every places row, keyed by source_id."""
    rows = db.conn.execute(
        "SELECT *, id::text AS id, merged_into::text AS merged_into FROM places"
    ).fetchall()
    return {row["source_id"]: row for row in rows}


def osm_variant(directory: Path, *, drop: tuple[str, ...] = (), add: tuple[dict, ...] = ()) -> Path:
    """The OSM fixture without the `drop` elements ("node/4") and with extra restaurant nodes,
    each with optional extra `tags`. `"name": None` and `"amenity": None` leave those tags out."""
    tree = ET.parse(OSM_FIXTURE)  # noqa: S314  (the committed fixture)
    root = tree.getroot()
    for element in list(root):
        if f"{element.tag}/{element.get('id')}" in drop:
            root.remove(element)
    for node in add:
        element = ET.Element(
            "node",
            id=str(node["id"]),
            version="1",
            lat=f"{node['lat']:.7f}",
            lon=f"{node['lng']:.7f}",
        )
        amenity = node.get("amenity", "restaurant")
        if amenity is not None:
            ET.SubElement(element, "tag", k="amenity", v=amenity)
        name = node.get("name", f"Test Kitchen {node['id']}")
        if name is not None:
            ET.SubElement(element, "tag", k="name", v=name)
        for key, value in node.get("tags", {}).items():
            ET.SubElement(element, "tag", k=key, v=value)
        # osm2pgsql needs nodes before ways, in ascending id order.
        root.insert(len(root.findall("node")), element)
    path = directory / "variant.osm"
    tree.write(path, encoding="utf-8", xml_declaration=True)
    return path


def overture_variant(
    directory: Path, *, drop: tuple[str, ...] = (), add: tuple[dict, ...] = ()
) -> Path:
    """The Overture fixture without the `drop` ids and with extra restaurant rows, each with an
    optional operating `status` (default "open"), `confidence` (default 0.9), `name` (default
    the id; None for a row without names), `category` (default "restaurant"), `phone`, and the
    `address` (a freeform string), `websites` and `socials` that the home-kitchen check reads,
    and `sources` ([{"dataset", "license", "record_id"}])."""
    table = pq.read_table(OVERTURE_FIXTURE)
    table = table.filter(pc.invert(pc.is_in(table["id"], pa.array(list(drop), pa.string()))))
    extra = [
        {
            "id": row["id"],
            "geometry": Point(row["lng"], row["lat"]).wkb,
            "confidence": row.get("confidence", 0.9),
            "names": (
                None
                if row.get("name", row["id"]) is None
                else {"primary": row.get("name", row["id"]), "common": []}
            ),
            "basic_category": row.get("category", "restaurant"),
            "operating_status": row.get("status", "open"),
            "phones": [row["phone"]] if "phone" in row else [],
            "addresses": [{"freeform": row["address"], "country": "BD"}]
            if "address" in row
            else [],
            "websites": row.get("websites", []),
            "socials": row.get("socials", []),
            "sources": row.get("sources"),
        }
        for row in add
    ]
    if extra:
        table = pa.concat_tables([table, pa.Table.from_pylist(extra, schema=table.schema)])
    path = directory / "variant.parquet"
    pq.write_table(table, path)
    return path


def foursquare_variant(
    directory: Path, *, drop: tuple[str, ...] = (), add: tuple[dict, ...] = ()
) -> Path:
    """The Foursquare fixture without the `drop` ids and with extra rows. Each row has `id`, `lng`
    and `lat`, and may set any Foursquare column: `name` (default the id), `label` (one category
    label, default a restaurant), `country` (default BD), `date_refreshed` (default 2026-06-01),
    `date_closed`, `unresolved_flags`, `tel`, `website`, `facebook_id`, `instagram`, `address`."""
    table = pq.read_table(FSQ_FIXTURE)
    table = table.filter(
        pc.invert(pc.is_in(table["fsq_place_id"], pa.array(list(drop), pa.string())))
    )
    columns = {"name", "country", "date_refreshed", "date_closed", "unresolved_flags", "tel",
               "website", "facebook_id", "instagram", "address"}  # fmt: skip
    extra = [
        {
            **dict.fromkeys(table.schema.names),
            "fsq_place_id": row["id"],
            "name": row["id"],
            "latitude": row["lat"],
            "longitude": row["lng"],
            "country": "BD",
            "date_created": "2019-02-11",
            "date_refreshed": "2026-06-01",
            "fsq_category_ids": ["4bf58dd8d48988d1c4941735"],
            "fsq_category_labels": [row.get("label", "Dining and Drinking > Restaurant")],
            "unresolved_flags": [],
            "geom": Point(row["lng"], row["lat"]).wkb,
            **{k: v for k, v in row.items() if k in columns},
        }
        for row in add
    ]
    if extra:
        table = pa.concat_tables([table, pa.Table.from_pylist(extra, schema=table.schema)])
    path = directory / "variant_fsq.parquet"
    pq.write_table(table, path)
    return path


def atp_feature(ref: str, lng: float, lat: float, name: str, **tags: str) -> dict:
    """An AllThePlaces GeoJSON feature: a restaurant unless `amenity` or `shop` says otherwise."""
    return {
        "type": "Feature",
        "id": f"hash-{ref}",
        "properties": {"ref": ref, "name": name, "amenity": "restaurant", "addr:country": "BD",
                       **tags},
        "geometry": {"type": "Point", "coordinates": [lng, lat]},
    }  # fmt: skip


def alltheplaces_dir(directory: Path, feeds: dict[str, list[dict] | str]) -> Path:
    """A run output folder with one <spider>.geojson per feed: its features, or raw file text."""
    folder = directory / "alltheplaces"
    folder.mkdir(exist_ok=True)
    for old in folder.glob("*.geojson"):
        old.unlink()
    for spider, features in feeds.items():
        for feature in [] if isinstance(features, str) else features:
            feature["properties"]["@spider"] = spider
        text = (
            features
            if isinstance(features, str)
            else json.dumps({"type": "FeatureCollection", "features": features})
        )
        (folder / f"{spider}.geojson").write_text(text, encoding="utf-8")
    return folder
