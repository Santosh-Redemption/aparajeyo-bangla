"""Slice 4.8: the two database probes behind the alerts of Guide §10.3."""

import json

import pytest
from youtube_api import add_channel, channel_id

from food_shared.probes import import_reject_ratio, oldest_video_verification_days

CHANNEL = channel_id("a")


@pytest.fixture
def db(food_db):
    food_db.migrate()
    add_channel(food_db, CHANNEL)
    return food_db


def add_video(db, video_id: str, age: str, *, available: bool = True) -> None:
    db.conn.execute(
        "INSERT INTO youtube_videos (video_id, channel_id, title, published_at, duration_seconds,"
        " is_available, last_verified_at) VALUES (%s, %s, 'A food vlog', now(), 600, %s,"
        " now() - %s::interval)",
        (video_id, CHANNEL, available, age),
    )


def add_import(
    db,
    *,
    candidates: dict[str, int],
    rejected: int,
    status: str = "succeeded",
    reason: str = "outside_admin_polygons",
) -> int:
    run = db.conn.execute(
        "INSERT INTO sync_runs (source, dataset_version, imported_count, status, started_at,"
        " finished_at, notes) VALUES ('food_poi_import', '', 0, %s, now(), now(), %s::jsonb)"
        " RETURNING id",
        (status, json.dumps({"candidates": candidates})),
    ).fetchone()["id"]
    for n in range(rejected):
        db.conn.execute(
            "INSERT INTO food_import_rejects (run_id, source, source_id, reason)"
            " VALUES (%s, 'osm', %s, %s)",
            (run, f"node/{run}-{n}", reason),
        )
    return run


def test_no_videos_means_nothing_to_measure(db):
    assert oldest_video_verification_days(db.conn) is None


def test_the_stalest_available_video_sets_the_age(db):
    add_video(db, "video000001", "2 days")
    add_video(db, "video000002", "29 days")
    add_video(db, "video000003", "90 days", available=False)

    assert oldest_video_verification_days(db.conn) == pytest.approx(29, abs=0.01)


def test_no_import_means_nothing_to_measure(db):
    assert import_reject_ratio(db.conn) is None


def test_the_ratio_is_rejects_over_the_candidates_of_both_sources(db):
    add_import(db, candidates={"osm": 150, "overture": 50}, rejected=6)

    assert import_reject_ratio(db.conn) == pytest.approx(0.03)


def test_only_the_latest_succeeded_import_counts(db):
    add_import(db, candidates={"osm": 100}, rejected=50)
    add_import(db, candidates={"osm": 100}, rejected=1)
    add_import(db, candidates={"osm": 100}, rejected=90, status="failed")

    assert import_reject_ratio(db.conn) == pytest.approx(0.01)


@pytest.mark.parametrize(
    "reason", ["no_name", "unmapped_category", "low_confidence", "closed", "temporarily_closed"]
)
def test_a_row_the_source_itself_rules_out_is_not_a_location_reject(db, reason):
    """v0.6 A1-5 logs every dropped candidate; the alert watches only places that fell outside
    Bangladesh, as a sign of a broken boundary or a truncated extract."""
    add_import(db, candidates={"osm": 100}, rejected=50, reason=reason)

    assert import_reject_ratio(db.conn) == 0
