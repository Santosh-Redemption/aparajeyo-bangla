"""The Food workflows (Guide §9.1), declared only: each task calls one step function.

`food-hatchet-worker` runs them. HATCHET_CLIENT_TOKEN is read when this module is imported.
"""

from __future__ import annotations

import logging
import os
from datetime import date, timedelta
from functools import partial
from typing import Any, TypedDict

from hatchet_sdk import (
    ConcurrencyExpression,
    ConcurrencyLimitStrategy,
    Context,
    EmptyModel,
    Hatchet,
)
from pydantic import BaseModel

from food_cache_warm.warm import run_configured_warm
from food_hatchet.wiring import (
    classified,
    concludes,
    open_dead_letters,
    record_dead_letter,
    reported,
    watch_database_probes,
    youtube_services,
)
from food_menu_sync.community_keys import run_configured_backfill
from food_menu_sync.sync import run_scheduled_sync as run_scheduled_menu_sync
from food_photo_sync.sync import run_configured_sync
from food_poi_import.run import run_configured_import, run_configured_review_queue
from food_shared import telemetry
from food_shared.clock import SystemClock, bst_date
from food_shared.config import (
    district_ids,
    load_env_files,
    load_photo_sync_config,
    load_worker_config,
    require,
)
from food_video_match.run import run_configured_match
from food_youtube_index import daily
from food_youtube_index.daily import DAILY
from food_youtube_index.index import index_channel
from food_youtube_index.revalidate import revalidate_videos

POI_IMPORT = "food_poi_import"
REVIEW_QUEUE = "food_review_queue"
PHOTO_SYNC = "food_photo_sync"
MENU_SYNC = "food_menu_sync"
DISH_KEYS = "food_dish_keys_backfill"
RETRIES = 3


class _Retrying(TypedDict):
    retries: int
    backoff_factor: float
    backoff_max_seconds: int


RETRYING = _Retrying(retries=RETRIES, backoff_factor=2.0, backoff_max_seconds=60)
QUICK = timedelta(minutes=5)
LONG = timedelta(minutes=30)  # a backfill, a full match or an import
QUEUED = timedelta(hours=2)  # how long a run may wait for its turn

load_env_files()
hatchet = Hatchet()


def _at_most(name: str, runs: int) -> ConcurrencyExpression:
    """At most `runs` runs of the workflow at a time; the others wait."""
    return ConcurrencyExpression(
        expression=f"'{name}'",
        max_runs=runs,
        limit_strategy=ConcurrencyLimitStrategy.GROUP_ROUND_ROBIN,
    )


class ChannelRun(BaseModel):
    channel_id: str
    bst_date: date


class Plan(BaseModel):
    bst_date: date
    channel_ids: list[str]


class Indexed(BaseModel):
    channels: int
    failed: int


class Changed(BaseModel):
    rows: int


# --- food_index_channel ---------------------------------------------------------------------

index_workflow = hatchet.workflow(
    name="food_index_channel",
    input_validator=ChannelRun,
    concurrency=_at_most("food_index_channel", 4),
)


@index_workflow.task(
    name="index_channel", schedule_timeout=QUEUED, execution_timeout=LONG, **RETRYING
)
@reported
@classified
def index_one(run: ChannelRun, ctx: Context) -> None:
    with youtube_services() as services:
        index_channel(
            services.conn,
            services.youtube,
            SystemClock(),
            run.channel_id,
            daily_budget=services.config.daily_budget,
            day=run.bst_date,
        )


@index_workflow.on_failure_task(name="dead_letter", retries=RETRIES)
def index_failed(run: ChannelRun, ctx: Context) -> None:
    (database_url,) = require(os.environ, "DATABASE_URL")
    record_dead_letter(
        database_url,
        SystemClock(),
        workflow=DAILY,
        step="index_channel",
        idempotency_key=f"{run.channel_id}:{run.bst_date}",
        payload=run.model_dump(mode="json"),
        error="\n".join(ctx.task_run_errors.values()),
    )


# --- food_youtube_daily ---------------------------------------------------------------------

youtube_daily = hatchet.workflow(
    name=DAILY,
    on_crons=["0 21 * * *"],  # 03:00 BST
    concurrency=_at_most(DAILY, 1),
)


@youtube_daily.task(name="plan_run", schedule_timeout=QUEUED, execution_timeout=QUICK)
@reported
def plan(_: EmptyModel, ctx: Context) -> Plan:
    with youtube_services() as services:
        planned = daily.plan_run(
            services.conn, SystemClock(), daily_budget=services.config.daily_budget
        )
    return Plan(bst_date=planned.bst_date, channel_ids=planned.channel_ids)


@youtube_daily.task(name="index_channels", parents=[plan], execution_timeout=QUEUED)
@reported
def index_channels(_: EmptyModel, ctx: Context) -> Indexed:
    planned = ctx.task_output(plan)
    children = [
        index_workflow.create_bulk_run_item(
            input=ChannelRun(channel_id=channel, bst_date=planned.bst_date), child_key=channel
        )
        for channel in planned.channel_ids
    ]
    # A channel that fails is dead-lettered by its own run and does not stop the others.
    results = index_workflow.run_many(children, return_exceptions=True) if children else []
    failed = sum(isinstance(result, BaseException) for result in results)
    return Indexed(channels=len(results), failed=failed)


@youtube_daily.task(
    name="revalidate_videos", parents=[index_channels], execution_timeout=LONG, **RETRYING
)
@reported
@classified
def revalidate(_: EmptyModel, ctx: Context) -> Changed:
    with youtube_services() as services:
        rows = revalidate_videos(
            services.conn,
            services.valkey,
            services.youtube,
            SystemClock(),
            daily_budget=services.config.daily_budget,
            day=ctx.task_output(plan).bst_date,
        )
    return Changed(rows=rows)


@youtube_daily.task(
    name="match_incremental", parents=[revalidate], execution_timeout=LONG, **RETRYING
)
@reported
def match(_: EmptyModel, ctx: Context) -> Changed:
    outcome = run_configured_match(load_worker_config(os.environ), full=False)
    return Changed(rows=outcome.rows_changed)


@youtube_daily.task(
    name="bump_and_warm", parents=[revalidate, match], execution_timeout=QUICK, **RETRYING
)
@reported
@concludes(DAILY)
def publish(_: EmptyModel, ctx: Context) -> None:
    changed = ctx.task_output(revalidate).rows + ctx.task_output(match).rows
    with youtube_services() as services:
        daily.publish_changes(
            services.conn,
            services.valkey,
            services.config.api_base_url,
            district_ids(services.config.geo_codes),
            changed=changed > 0,
        )


@youtube_daily.on_failure_task(name="dead_letter", retries=RETRIES)
def daily_failed(_: EmptyModel, ctx: Context) -> None:
    telemetry.worker_run(DAILY, "failed")
    (database_url,) = require(os.environ, "DATABASE_URL")
    day = str(bst_date(SystemClock()))
    for step, error in ctx.task_run_errors.items():
        record_dead_letter(
            database_url,
            SystemClock(),
            workflow=DAILY,
            step=step,
            idempotency_key=day,
            payload={"bst_date": day, "workflow_run_id": ctx.workflow_run_id},
            error=error,
        )


# --- food_poi_import ------------------------------------------------------------------------

poi_import = hatchet.workflow(
    name=POI_IMPORT,
    on_crons=["0 18 1 * *"],  # monthly: 00:00 BST on the 2nd
    concurrency=_at_most(POI_IMPORT, 1),
)


@poi_import.task(name="import_pois", schedule_timeout=QUEUED, execution_timeout=timedelta(hours=3))
@reported
def import_pois(_: EmptyModel, ctx: Context) -> dict[str, Any]:
    return run_configured_import(load_worker_config(os.environ))


@poi_import.task(
    name="match_videos", parents=[import_pois], retries=RETRIES, execution_timeout=LONG
)
@reported
def match_all(_: EmptyModel, ctx: Context) -> Changed:
    outcome = run_configured_match(load_worker_config(os.environ), full=True)
    return Changed(rows=outcome.rows_changed)


@poi_import.task(name="warm_cache", parents=[match_all], retries=RETRIES, execution_timeout=QUICK)
@reported
@concludes(POI_IMPORT)
def warm_after_import(_: EmptyModel, ctx: Context) -> dict[str, Any]:
    return run_configured_warm(os.environ)


@poi_import.on_failure_task(name="report_failure")
def import_failed(_: EmptyModel, ctx: Context) -> None:
    telemetry.worker_run(POI_IMPORT, "failed")


# --- food_review_queue ----------------------------------------------------------------------

review_queue = hatchet.workflow(
    name=REVIEW_QUEUE,
    on_crons=["0 22 * * *"],  # daily: 04:00 BST, after the YouTube run
    concurrency=_at_most(REVIEW_QUEUE, 1),
)


@review_queue.task(
    name="apply_review_queue", schedule_timeout=QUEUED, execution_timeout=LONG, **RETRYING
)
@reported
def apply_queue(_: EmptyModel, ctx: Context) -> dict[str, int]:
    """Merges the conflation pairs approved in Directus (v0.6 A1-8)."""
    return run_configured_review_queue(load_worker_config(os.environ))


# --- food_photo_sync ------------------------------------------------------------------------

photo_sync = hatchet.workflow(
    name=PHOTO_SYNC,
    on_crons=["0 18 3 * *"],  # monthly, after the import: 00:00 BST on the 4th
    concurrency=_at_most(PHOTO_SYNC, 1),
)


@photo_sync.task(name="sync_photos", schedule_timeout=QUEUED, execution_timeout=timedelta(hours=1))
@reported
@concludes(PHOTO_SYNC)
def sync_due_photos(_: EmptyModel, ctx: Context) -> dict[str, int]:
    return run_configured_sync(load_photo_sync_config(os.environ))


@photo_sync.on_failure_task(name="report_failure")
def sync_failed(_: EmptyModel, ctx: Context) -> None:
    telemetry.worker_run(PHOTO_SYNC, "failed")


# --- food_menu_sync (v0.8, ADR-F15) -----------------------------------------------------------

menu_sync = hatchet.workflow(
    name=MENU_SYNC,
    on_crons=["0 20 * * 0"],  # weekly: 02:00 BST on Monday
    concurrency=_at_most(MENU_SYNC, 1),
)


@menu_sync.task(name="sync_menus", schedule_timeout=QUEUED, execution_timeout=timedelta(hours=2))
@reported
@concludes(MENU_SYNC)
def sync_approved_menus(_: EmptyModel, ctx: Context) -> dict[str, Any]:
    return run_scheduled_menu_sync(os.environ)


@menu_sync.on_failure_task(name="report_failure")
def menu_sync_failed(_: EmptyModel, ctx: Context) -> None:
    telemetry.worker_run(MENU_SYNC, "failed")


# --- food_dish_keys_backfill (v0.9, ADR-F16, D2) ----------------------------------------------
# Its own workflow, so that a failed menu feed or v0.8's three-failed-runs alert never blocks it.

dish_keys = hatchet.workflow(
    name=DISH_KEYS,
    on_crons=["0 21 * * *"],  # daily: 03:00 BST
    concurrency=_at_most(DISH_KEYS, 1),
)


@dish_keys.task(
    name="backfill_dish_keys", schedule_timeout=QUEUED, execution_timeout=timedelta(minutes=10)
)
@reported
@concludes(DISH_KEYS)
def backfill_dish_keys(_: EmptyModel, ctx: Context) -> dict[str, int]:
    return run_configured_backfill(os.environ)


@dish_keys.on_failure_task(name="report_failure")
def dish_keys_failed(_: EmptyModel, ctx: Context) -> None:
    telemetry.worker_run(DISH_KEYS, "failed")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    (database_url,) = require(os.environ, "DATABASE_URL")
    telemetry.configure_from_env(os.environ)
    telemetry.watch_dead_letters(partial(open_dead_letters, database_url))
    watch_database_probes(database_url)
    hatchet.worker(
        "food-worker",
        workflows=[youtube_daily, index_workflow, poi_import, photo_sync, menu_sync, dish_keys],
    ).start()


if __name__ == "__main__":
    main()
