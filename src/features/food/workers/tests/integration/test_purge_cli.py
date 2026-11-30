"""Runbook (Guide §10.4): "a non-free photo was discovered" -> `food-photo-purge-nonfree`."""

import json

from media import store, stored_objects

from food_photo_sync.purge import main


def test_the_command_deletes_rows_and_objects_rebuilds_arrays_and_bumps_the_epoch(
    food_db, valkey_db, media_stack, monkeypatch, capsys
):
    food_db.migrate()
    food_db.seed_geo()
    # How such a row can exist today: written before the license allowlist was in the schema.
    (check,) = food_db.conn.execute(
        "SELECT conname FROM pg_constraint WHERE conrelid = 'place_photos'::regclass"
        " AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%license ~%'"
    ).fetchall()
    food_db.conn.execute(f"ALTER TABLE place_photos DROP CONSTRAINT {check['conname']}")
    place = food_db.insert_place()
    kept = food_db.insert_photo(place, "CC BY-SA 4.0", "1" * 64)
    removed = food_db.insert_photo(place, "CC BY-NC 4.0", "2" * 64)
    for key in (kept, removed):
        store(media_stack).put(key, b"photo", "image/jpeg")
    for name, value in media_stack.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setenv("VALKEY_URL", _database_of(valkey_db))
    monkeypatch.setattr("sys.argv", ["food-photo-purge-nonfree"])

    main()

    assert json.loads(capsys.readouterr().out) == {"rows_deleted": 1}
    assert list(stored_objects(media_stack, f"photos/food/{place}/")) == [kept]
    arrays = food_db.conn.execute("SELECT wikimedia_s3_keys AS keys FROM places").fetchone()
    assert arrays == {"keys": [kept]}
    assert valkey_db.get("food:epoch") == "1"

    main()  # nothing left to purge: the cache stays as it is

    assert valkey_db.get("food:epoch") == "1"


def _database_of(client) -> str:
    """The URL of the logical database the test client uses."""
    connection = client.connection_pool.connection_kwargs
    return f"redis://{connection['host']}:{connection['port']}/{connection['db']}"
