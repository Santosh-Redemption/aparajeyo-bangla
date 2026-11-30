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
from urllib.parse import urlsplit, urlunsplit

import pytest
from hatchet_sdk import ClientConfig, Hatchet

from food_shared.config import FOOD_ROOT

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
    """The ids of the four workflows, once they and an active worker are known to the engine."""
    rows = hatchet.workflows.list(limit=200).rows or []
    found = {row.name: row.metadata.id for row in rows if row.name.startswith(namespace)}
    active = [w for w in hatchet.workers.list().rows or [] if w.status == "ACTIVE"]
    return found if len(found) == 4 and active else None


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
def worker(hatchet_token, seeded_db, valkey_db, namespace) -> Iterator[subprocess.Popen]:
    valkey_url = urlunsplit(urlsplit(os.environ["VALKEY_URL"])._replace(path="/10"))
    env = os.environ | {
        "HATCHET_CLIENT_NAMESPACE": namespace,
        "DATABASE_URL": seeded_db.url,
        "VALKEY_URL": valkey_url,
        "YOUTUBE_API_KEY": "test-key",
        "YOUTUBE_DAILY_UNIT_BUDGET": "500",
        "FOOD_API_BASE_URL": "http://food-api.test",
        "GEO_CODES_PATH": "data/geo_codes.v03.json",
        "PYTHONPATH": str(FOOD_ROOT / "workers"),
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
