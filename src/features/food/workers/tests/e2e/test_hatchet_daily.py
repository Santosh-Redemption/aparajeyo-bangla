"""Slice 3.16: the daily DAG runs through a real Hatchet-lite.

Needs docker-compose.hatchet-test.yml and docker-compose.test.yml, and HATCHET_CLIENT_TOKEN from
scripts/hatchet-test-token.sh with HATCHET_CLIENT_TLS_STRATEGY=none.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from hatchet_sdk import ClientConfig, Hatchet
from signals import Collector

from food_shared.clock import SystemClock
from food_shared.config import FOOD_ROOT, load_geo_codes
from food_video_match.areas import load_gazetteer
from food_video_match.match import match_incremental

WORKER = Path(__file__).with_name("hatchet_worker.py")
STEPS = {"plan_run", "index_channels", "revalidate_videos", "match_incremental", "bump_and_warm"}


def eventually[T](probe: Callable[[], T | None], worker: subprocess.Popen, seconds: int = 120) -> T:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if worker.poll() is not None:
            pytest.fail(f"the worker exited with code {worker.returncode}")
        if (found := probe()) is not None:
            return found
        time.sleep(1)
    pytest.fail("timed out waiting for Hatchet")


def registered(hatchet: Hatchet, namespace: str) -> dict[str, str] | None:
    """The ids of the six workflows, once they and an active worker are known to the engine."""
    rows = hatchet.workflows.list(limit=200).rows or []
    found = {row.name: row.metadata.id for row in rows if row.name.startswith(namespace)}
    active = [w for w in hatchet.workers.list().rows or [] if w.status == "ACTIVE"]
    return found if len(found) == 6 and active else None


def run_daily(hatchet: Hatchet, workflow: str, worker: subprocess.Popen):
    """Triggers the workflow by hand and returns the details of the finished run."""
    ref = hatchet.stubs.workflow(name=workflow).run(wait_for_result=False)

    def finished():
        details = hatchet.runs.get(ref.workflow_run_id)
        return details if details.run.status.value in ("COMPLETED", "FAILED") else None

    return eventually(finished, worker, seconds=240)


@pytest.fixture
def namespace() -> str:
    """Keeps this run's workflows apart from those of any other worker on the same engine."""
    return f"t{uuid.uuid4().hex[:8]}_"


@pytest.fixture
def seeded_db(food_db):
    food_db.migrate()
    food_db.seed_geo()
    for letter in "ab":
        food_db.conn.execute(
            "INSERT INTO youtube_channels (channel_id, title, overlay_type)"
            " VALUES (%s, 'Test Channel', 'food')",
            ("UC" + letter * 22,),
        )
    food_db.insert_place(name_en="Nanna Biryani", name_norm="nanna biryani")
    return food_db


@pytest.fixture
def collector() -> Iterator[Collector]:
    """Stands in for SigNoz and Sentry."""
    with Collector() as collector:
        yield collector


@pytest.fixture
def worker(
    hatchet_token, seeded_db, valkey_db, valkey_url, namespace, collector
) -> Iterator[subprocess.Popen]:
    env = os.environ | {
        "HATCHET_CLIENT_NAMESPACE": namespace,
        "DATABASE_URL": seeded_db.url,
        "VALKEY_URL": valkey_url,
        "YOUTUBE_API_KEY": "test-key",
        "YOUTUBE_DAILY_UNIT_BUDGET": "500",
        "FOOD_API_BASE_URL": "http://food-api.test",
        "GEO_CODES_PATH": "data/geo_codes.v03.json",
        "PYTHONPATH": str(FOOD_ROOT / "workers"),
        "OTEL_EXPORTER_OTLP_ENDPOINT": f"http://{collector.address}",
        "OTEL_METRIC_EXPORT_INTERVAL": "500",
        "SENTRY_DSN": f"http://public@{collector.address}/42",
        # Empty, so that no env file fills it: the photo sync cannot start.
        "WIKIMEDIA_USER_AGENT": "",
    }
    process = subprocess.Popen([sys.executable, str(WORKER)], env=env)  # noqa: S603
    try:
        yield process
    finally:
        process.terminate()
        try:
            process.wait(timeout=30)
        except subprocess.TimeoutExpired:
            process.kill()


def test_a_manual_run_succeeds_in_all_five_steps(worker, seeded_db, valkey_db, namespace):
    hatchet = Hatchet(config=ClientConfig(namespace=namespace))
    daily = f"{namespace}food_youtube_daily"

    workflows = eventually(lambda: registered(hatchet, namespace), worker)

    crons = hatchet.cron.list(workflow_id=workflows[daily]).rows or []
    assert [c.cron for c in crons] == ["0 21 * * *"]
    child = hatchet.workflows.get_version(workflows[f"{namespace}food_index_channel"])
    declared = child.workflow_config
    assert declared is not None
    retries = {task["ReadableId"]: task["Retries"] for task in declared["Tasks"]}
    assert retries["index_channel"] == 3

    details = run_daily(hatchet, daily, worker)

    statuses = {t.display_name.rsplit("-", 1)[0]: t.status.value for t in details.tasks}
    assert {step: statuses.get(step) for step in STEPS} == dict.fromkeys(STEPS, "COMPLETED")
    assert seeded_db.conn.execute("SELECT * FROM youtube_dead_letters").fetchall() == []
    assert seeded_db.conn.execute("SELECT youtube_video_ids AS ids FROM places").fetchone() == {
        "ids": ["video000001"]
    }
    runs = seeded_db.conn.execute("SELECT status FROM youtube_index_runs").fetchall()
    assert runs == [{"status": "succeeded"}] * 2
    assert int(valkey_db.get("food:epoch")) >= 1
    # The video's views, read by the same videos.list call, are shared out to the place it is on.
    shares = seeded_db.conn.execute("SELECT youtube_view_count FROM ugc.place_stats").fetchall()
    assert shares == [{"youtube_view_count": 1234}]


def test_a_channel_that_cannot_succeed_is_dead_lettered_at_once_and_alone(
    worker, seeded_db, namespace
):
    gone = "UC" + "c" * 22
    seeded_db.conn.execute(
        "INSERT INTO youtube_channels (channel_id, title, overlay_type)"
        " VALUES (%s, 'Gone Channel', 'food')",
        (gone,),
    )
    hatchet = Hatchet(config=ClientConfig(namespace=namespace))
    eventually(lambda: registered(hatchet, namespace), worker)

    details = run_daily(hatchet, f"{namespace}food_youtube_daily", worker)

    assert details.run.status.value == "COMPLETED"
    letters = seeded_db.conn.execute(
        "SELECT workflow, step, idempotency_key, error_class, error_message, attempts"
        " FROM youtube_dead_letters"
    ).fetchall()
    day = seeded_db.conn.execute("SELECT bst_date::text AS d FROM youtube_quota_ledger").fetchone()
    assert letters == [
        {
            "workflow": "food_youtube_daily",
            "step": "index_channel",
            "idempotency_key": f"{gone}:{day['d']}",
            "error_class": "YouTubeRejected",
            "error_message": "playlistItems: HTTP 404 playlistNotFound",
            "attempts": 1,
        }
    ]
    runs = seeded_db.conn.execute(
        "SELECT status, attempts FROM youtube_index_runs ORDER BY channel_id"
    ).fetchall()
    assert runs == [
        {"status": "succeeded", "attempts": 1},
        {"status": "succeeded", "attempts": 1},
        {"status": "failed", "attempts": 1},
    ]


def runs_counted(collector: Collector, workflow: str, status: str) -> int | None:
    labels = (("status", status), ("workflow", workflow))
    return collector.latest("food_worker_runs_total").get(labels)


def test_a_manual_poi_import_matches_every_video_again_and_warms(
    worker, seeded_db, valkey_db, namespace, collector
):
    seeded_db.conn.execute(
        "INSERT INTO youtube_videos (video_id, channel_id, title, description, published_at,"
        " duration_seconds, last_verified_at, content_hash, content_changed_at)"
        " VALUES ('video000009', %s, 'A food tour', '0:10 Kacchi Bhai, Old Dhaka', now(), 600,"
        " now(), 'hash', now())",
        ("UC" + "a" * 22,),
    )
    gazetteer = load_gazetteer(load_geo_codes({"GEO_CODES_PATH": "data/geo_codes.v03.json"}))
    # Already matched, before the place it names exists: only a full match looks at it again.
    match_incremental(seeded_db.conn, valkey_db, SystemClock(), gazetteer)
    place = seeded_db.insert_place(name_en="Kacchi Bhai", name_norm="kacchi bhai")
    hatchet = Hatchet(config=ClientConfig(namespace=namespace))
    eventually(lambda: registered(hatchet, namespace), worker)

    details = run_daily(hatchet, f"{namespace}food_poi_import", worker)

    statuses = {t.display_name.rsplit("-", 1)[0]: t.status.value for t in details.tasks}
    steps = ("import_pois", "match_videos", "warm_cache")
    assert {step: statuses.get(step) for step in steps} == dict.fromkeys(steps, "COMPLETED")
    matched = seeded_db.conn.execute(
        "SELECT place_id::text AS place_id FROM video_place_matches WHERE video_id = 'video000009'"
    ).fetchall()
    assert matched == [{"place_id": place}]
    eventually(lambda: runs_counted(collector, "food_poi_import", "succeeded"), worker, seconds=30)


def test_a_failed_workflow_is_counted_and_reported(worker, namespace, collector):
    hatchet = Hatchet(config=ClientConfig(namespace=namespace))
    eventually(lambda: registered(hatchet, namespace), worker)

    details = run_daily(hatchet, f"{namespace}food_photo_sync", worker)

    assert details.run.status.value == "FAILED"
    eventually(lambda: runs_counted(collector, "food_photo_sync", "failed"), worker, seconds=60)
    eventually(
        lambda: b"WIKIMEDIA_USER_AGENT" in collector.body("/api/42/envelope/") or None,
        worker,
        seconds=30,
    )


def test_the_worker_reports_the_open_dead_letters_until_they_are_resolved(
    worker, seeded_db, namespace, collector
):
    seeded_db.conn.execute(
        "INSERT INTO youtube_channels (channel_id, title, overlay_type)"
        " VALUES (%s, 'Gone Channel', 'food')",
        ("UC" + "c" * 22,),
    )
    hatchet = Hatchet(config=ClientConfig(namespace=namespace))
    eventually(lambda: registered(hatchet, namespace), worker)
    run_daily(hatchet, f"{namespace}food_youtube_daily", worker)

    def open_letters(expected: int) -> bool | None:
        return collector.latest("food_dead_letters_open").get(()) == expected or None

    eventually(lambda: open_letters(1), worker, seconds=30)
    eventually(
        lambda: runs_counted(collector, "food_youtube_daily", "succeeded"), worker, seconds=30
    )
    # Resolved by an operator, outside the worker.
    seeded_db.conn.execute("UPDATE youtube_dead_letters SET resolved_at = now()")
    eventually(lambda: open_letters(0), worker, seconds=30)


def test_menu_sync_is_registered_with_its_cron(worker, namespace):
    hatchet = Hatchet(config=ClientConfig(namespace=namespace))

    workflows = eventually(lambda: registered(hatchet, namespace), worker)

    menus = workflows[f"{namespace}food_menu_sync"]
    crons = hatchet.cron.list(workflow_id=menus).rows or []
    assert [c.cron for c in crons] == ["0 20 * * 0"]  # Sundays 20:00 UTC: 02:00 BST on Monday
    declared = hatchet.workflows.get_version(menus).workflow_config
    assert declared is not None
    assert {task["ReadableId"] for task in declared["Tasks"]} >= {"sync_menus"}


def test_dish_keys_backfill_is_registered_daily_and_apart_from_menu_sync(worker, namespace):
    hatchet = Hatchet(config=ClientConfig(namespace=namespace))

    workflows = eventually(lambda: registered(hatchet, namespace), worker)

    backfill = workflows[f"{namespace}food_dish_keys_backfill"]
    assert backfill != workflows[f"{namespace}food_menu_sync"]
    crons = hatchet.cron.list(workflow_id=backfill).rows or []
    assert [c.cron for c in crons] == ["0 21 * * *"]  # every day 21:00 UTC: 03:00 BST
    declared = hatchet.workflows.get_version(backfill).workflow_config
    assert declared is not None
    assert {task["ReadableId"] for task in declared["Tasks"]} >= {"backfill_dish_keys"}
