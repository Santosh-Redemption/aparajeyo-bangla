"""Migration 0027 (v0.8, ADR-F15): menu sources, menu items and the links from places to menus."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import urlsplit, urlunsplit

import psycopg
import pytest

SEEN = datetime(2026, 12, 21, 6, 0, tzinfo=UTC)
KEY = "a" * 40


@pytest.fixture
def menu_db(food_db):
    food_db.migrate()
    food_db.seed_geo()
    return food_db


def add_source(db, source_id: str = "kacchi_bhai", **overrides) -> None:
    row = {
        "id": source_id,
        "feed": source_id.split(":")[0],
        "brand": "Kacchi Bhai",
        "scope": "brand",
        "host": "www.kacchibhai.com",
        "menu_url": "https://www.kacchibhai.com/menu",
        "prices_may_vary": True,
        "status": "ok",
    } | overrides
    db._insert("menu_sources", row)


def add_item(db, source_id: str = "kacchi_bhai", **overrides) -> dict:
    row = {
        "menu_source_id": source_id,
        "item_key": KEY,
        "dish_name_bn": "বাসমতি কাচ্চি",
        "dish_name_norm": "বাসমতি কাচ্চি",
        "option": "1 person",
        "servings": 1,
        "price_bdt": 330,
        "position": 0,
        "source_url": "https://www.kacchibhai.com/menu",
        "first_seen_at": SEEN,
        "observed_at": SEEN,
    } | overrides
    return db._insert("menu_items", row, returning="*")


def test_menu_tables_accept_a_valid_menu(menu_db):
    place = menu_db.insert_place(name_en="Kacchi Bhai Dhanmondi")
    add_source(menu_db)
    add_item(menu_db)
    menu_db._insert(
        "place_menu_links",
        {"place_id": place, "menu_source_id": "kacchi_bhai", "linked_by": "chain_feed"},
    )

    row = menu_db.conn.execute(
        "SELECT s.brand, s.source_license, i.dish_name_bn, i.option, i.servings, i.price_bdt,"
        "       i.is_active, i.missed_runs, l.linked_by"
        " FROM place_menu_links l"
        " JOIN menu_sources s ON s.id = l.menu_source_id"
        " JOIN menu_items i ON i.menu_source_id = s.id"
        " WHERE l.place_id = %s",
        (place,),
    ).fetchone()

    assert row == {
        "brand": "Kacchi Bhai",
        "source_license": "first-party-facts",
        "dish_name_bn": "বাসমতি কাচ্চি",
        "option": "1 person",
        "servings": 1,
        "price_bdt": 330,
        "is_active": True,
        "missed_runs": 0,
        "linked_by": "chain_feed",
    }


@pytest.mark.parametrize(
    "bad",
    [
        {"price_bdt": 9},
        {"price_bdt": 50001},
        {"dish_name_bn": None},
        {"servings": 0},
        {"servings": 51},
        {"option": "x" * 41},
        {"source_url": "http://www.kacchibhai.com/menu"},
        {"item_key": "not-a-sha1"},
        {"observed_at": SEEN - timedelta(days=1)},
        {"position": -1},
    ],
)
def test_menu_items_refuse_bad_rows(menu_db, bad):
    add_source(menu_db)
    with pytest.raises(psycopg.errors.CheckViolation):
        add_item(menu_db, **bad)


@pytest.mark.parametrize(
    "bad",
    [
        {"scope": "branch"},
        {"status": "stale"},
        {"source_license": "ODbL-1.0"},
        {"menu_url": "http://www.kacchibhai.com/menu"},
        {"scope": "outlet"},
        {"id": "Kacchi Bhai"},
    ],
)
def test_menu_sources_refuse_bad_rows(menu_db, bad):
    with pytest.raises(psycopg.errors.CheckViolation):
        add_source(menu_db, **bad)


def test_place_menu_links_refuse_an_unknown_rule(menu_db):
    place = menu_db.insert_place()
    add_source(menu_db)
    with pytest.raises(psycopg.errors.CheckViolation):
        menu_db._insert(
            "place_menu_links",
            {"place_id": place, "menu_source_id": "kacchi_bhai", "linked_by": "name"},
        )


def test_menu_rows_go_with_their_place_and_source(menu_db):
    place = menu_db.insert_place()
    add_source(menu_db)
    add_item(menu_db)
    menu_db._insert(
        "place_menu_links",
        {"place_id": place, "menu_source_id": "kacchi_bhai", "linked_by": "chain_feed"},
    )
    with pytest.raises(psycopg.errors.UniqueViolation):
        add_item(menu_db)

    menu_db.conn.execute("DELETE FROM menu_sources WHERE id = 'kacchi_bhai'")

    counts = menu_db.conn.execute(
        "SELECT (SELECT count(*) FROM menu_items) AS items,"
        "       (SELECT count(*) FROM place_menu_links) AS links"
    ).fetchone()
    assert counts == {"items": 0, "links": 0}


@pytest.fixture
def as_role(menu_db):
    """Connections through throwaway logins that hold only one application role's grants."""
    made: list[tuple[str, psycopg.Connection]] = []

    def connect(role: str) -> psycopg.Connection:
        name = f"food_pytest_{role}_{uuid.uuid4().hex[:10]}"
        password = uuid.uuid4().hex
        menu_db.conn.execute(f"CREATE ROLE {name} LOGIN PASSWORD '{password}' IN ROLE {role}")
        parts = urlsplit(menu_db.url)
        host = parts.netloc.rsplit("@", 1)[-1]
        url = urlunsplit(parts._replace(netloc=f"{name}:{password}@{host}"))
        conn = psycopg.connect(url, autocommit=True)
        made.append((name, conn))
        return conn

    yield connect
    for name, conn in made:
        conn.close()
        menu_db.conn.execute(f"DROP OWNED BY {name}")
        menu_db.conn.execute(f"DROP ROLE {name}")


def test_menu_grants_are_least_privilege(menu_db, as_role):
    place = menu_db.insert_place()
    api = as_role("food_api")
    worker = as_role("food_worker")

    run = worker.execute(
        "INSERT INTO menu_sync_runs (status, started_at) VALUES ('running', now()) RETURNING id"
    ).fetchone()
    worker.execute(
        "INSERT INTO menu_sources (id, feed, brand, scope, host, menu_url, prices_may_vary, status,"
        " last_ok_run_id) VALUES ('herfy', 'herfy', 'Herfy', 'brand', 'herfybd.com',"
        " 'https://herfybd.com/menu.ashx', false, 'ok', %s)",
        (run[0] if run else None,),
    )
    worker.execute(
        "INSERT INTO menu_items (menu_source_id, item_key, dish_name_en, dish_name_norm, price_bdt,"
        " position, source_url, first_seen_at, observed_at) VALUES ('herfy', %s, 'Big Herfy',"
        " 'big herfy', 399, 0, 'https://herfybd.com/menu/beefburger.ashx', now(), now())",
        (KEY,),
    )
    worker.execute("UPDATE menu_items SET price_bdt = 409")
    worker.execute("INSERT INTO place_menu_links VALUES (%s, 'herfy', 'website_hosts')", (place,))
    worker.execute("DELETE FROM place_menu_links")

    assert api.execute("SELECT count(*) FROM menu_items").fetchone() == (1,)
    assert api.execute("SELECT count(*) FROM menu_sources").fetchone() == (1,)
    assert api.execute("SELECT count(*) FROM place_menu_links").fetchone() == (0,)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        api.execute("INSERT INTO menu_sync_runs (status, started_at) VALUES ('running', now())")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        api.execute("UPDATE menu_items SET price_bdt = 1000")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        worker.execute("DELETE FROM menu_items")
