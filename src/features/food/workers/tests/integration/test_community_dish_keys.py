"""v0.9 Task 13 (spec §8.3, D2): the daily roman backfill of community dish names. It runs as the
least-privilege food_worker role, needs no FOOD_MENUS_LIVE, and never touches `food:epoch`."""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from urllib.parse import urlsplit, urlunsplit

import psycopg
import pytest
from psycopg.rows import dict_row

from food_menu_sync.community_keys import backfill_community_dish_keys, run_configured_backfill


@pytest.fixture
def db(food_db):
    food_db.migrate()
    food_db.seed_geo()
    return food_db


@pytest.fixture
def worker(db) -> Iterator[psycopg.Connection]:
    """A connection through a throwaway login that only holds food_worker's grants."""
    name = f"food_pytest_worker_{uuid.uuid4().hex[:12]}"
    password = uuid.uuid4().hex
    db.conn.execute(f"CREATE ROLE {name} LOGIN PASSWORD '{password}' IN ROLE food_worker")
    parts = urlsplit(db.url)
    host = parts.netloc.rsplit("@", 1)[-1]
    url = urlunsplit(parts._replace(netloc=f"{name}:{password}@{host}"))
    try:
        with psycopg.connect(url, row_factory=dict_row, autocommit=True) as conn:
            yield conn
    finally:
        db.conn.execute(f"DROP OWNED BY {name}")
        db.conn.execute(f"DROP ROLE {name}")


def add_price(
    db, place: str, name_bn: str | None = None, name_en: str | None = None, **more
) -> str:
    """A published price whose keys are those the API writes at create: a light norm, no roman."""
    name = name_bn or name_en or ""
    (row,) = db.conn.execute(
        "INSERT INTO ugc.community_dish_prices (client_id, place_id, category, dish_name_en,"
        " dish_name_bn, dish_key, dish_name_norm, option, price_bdt, observed_on,"
        " author_token_hash, moderation_status)"
        " VALUES (gen_random_uuid(), %s, 'biryani_polao', %s, %s, %s, %s, 'Full', 300,"
        " current_date, %s, 'approved') RETURNING id::text AS id",
        (place, name_en, name_bn, f"{name.lower()}|full", name.lower(), f"guest-{uuid.uuid4()}"),
    ).fetchall()
    if more:
        sets = ", ".join(f"{column} = %s" for column in more)
        db.conn.execute(
            f"UPDATE ugc.community_dish_prices SET {sets} WHERE id = %s",  # noqa: S608
            [*more.values(), row["id"]],
        )
    return row["id"]


def keys(db, price: str) -> dict:
    return db.conn.execute(
        "SELECT dish_name_norm, dish_name_roman FROM ugc.community_dish_prices WHERE id = %s",
        (price,),
    ).fetchone()


def test_a_bangla_dish_name_gets_its_roman_key(db, worker):
    place = db.insert_place()
    price = add_price(db, place, name_bn="কাচ্চি")

    assert backfill_community_dish_keys(worker) == 1

    assert keys(db, price) == {"dish_name_norm": "কাচ্চি", "dish_name_roman": "kachchi"}


def test_an_english_name_gets_the_worker_norm_and_its_own_roman_key(db, worker):
    place = db.insert_place()
    price = add_price(db, place, name_en="Chicken 65!")

    backfill_community_dish_keys(worker)

    assert keys(db, price) == {"dish_name_norm": "chicken 65", "dish_name_roman": "chicken 65"}


def test_it_writes_only_the_two_keys(db, worker):
    place = db.insert_place()
    price = add_price(db, place, name_bn="কাচ্চি বিরিয়ানি")
    before = db.conn.execute(
        "SELECT to_jsonb(d) - 'dish_name_norm' - 'dish_name_roman' AS rest"
        " FROM ugc.community_dish_prices d WHERE id = %s",
        (price,),
    ).fetchone()

    backfill_community_dish_keys(worker)

    after = db.conn.execute(
        "SELECT to_jsonb(d) - 'dish_name_norm' - 'dish_name_roman' AS rest"
        " FROM ugc.community_dish_prices d WHERE id = %s",
        (price,),
    ).fetchone()
    assert after == before


def test_a_second_run_changes_nothing_and_the_limit_is_honoured(db, worker):
    place = db.insert_place()
    prices = [add_price(db, place, name_en=f"Dish {n}") for n in range(5)]

    assert backfill_community_dish_keys(worker, limit=3) == 3
    assert backfill_community_dish_keys(worker, limit=3) == 2
    assert backfill_community_dish_keys(worker, limit=3) == 0

    assert all(keys(db, p)["dish_name_roman"] for p in prices)


def test_erased_rows_are_not_brought_back(db, worker):
    place = db.insert_place()
    erased = add_price(db, place, name_bn="কাচ্চি")
    db.conn.execute(
        "UPDATE ugc.community_dish_prices SET dish_name_bn = NULL, dish_key = NULL,"
        " dish_name_norm = NULL, deleted_at = now() WHERE id = %s",
        (erased,),
    )
    deleted_with_norm = add_price(db, place, name_bn="তেহারি")
    db.conn.execute(
        "UPDATE ugc.community_dish_prices SET deleted_at = now() WHERE id = %s",
        (deleted_with_norm,),
    )

    assert backfill_community_dish_keys(worker) == 0

    assert keys(db, erased) == {"dish_name_norm": None, "dish_name_roman": None}
    assert keys(db, deleted_with_norm)["dish_name_roman"] is None


def test_the_configured_run_needs_no_menu_switch_and_bumps_only_the_community_epoch(
    db, valkey_db, valkey_url, monkeypatch
):
    monkeypatch.delenv("FOOD_MENUS_LIVE", raising=False)
    monkeypatch.delenv("FOOD_MENUS_FIXTURES", raising=False)
    place = db.insert_place()
    add_price(db, place, name_bn="কাচ্চি")
    add_price(db, place, name_en="Tehari")
    env = {"DATABASE_URL": db.url, "VALKEY_URL": valkey_url}

    assert run_configured_backfill(env) == {"updated": 2}

    assert valkey_db.get("food:cmenu:epoch") == "1"
    assert valkey_db.get("food:epoch") is None
    assert run_configured_backfill(env) == {"updated": 0}
    assert valkey_db.get("food:cmenu:epoch") == "1"
    assert valkey_db.get("food:epoch") is None
