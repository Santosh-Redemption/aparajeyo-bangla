"""The Food workflows (Guide §9.1), declared only: each task calls one step function.

`food-hatchet-worker` runs them. HATCHET_CLIENT_TOKEN is read when this module is imported.
"""

from __future__ import annotations

import functools
import logging
import os
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

from hatchet_sdk import (
    ConcurrencyExpression,
    ConcurrencyLimitStrategy,
    Context,
    EmptyModel,
    Hatchet,
    NonRetryableException,
)
from pydantic import BaseModel

from food_cache_warm.warm import warm
from food_photo_sync.sync import run_configured_sync
from food_poi_import.run import run_configured_import
from food_shared.clock import SystemClock, bst_date
from food_shared.config import (
    load_env_files,
    load_geo_codes,
    load_photo_sync_config,
    load_worker_config,
    load_youtube_config,
    require,
)
from food_video_match.areas import load_gazetteer
from food_video_match.match import match_incremental
from food_video_match.run import run_configured_match
from food_youtube_index import daily, errors
from food_youtube_index.dead_letters import record_dead_letter
from food_youtube_index.index import index_channel
from food_youtube_index.revalidate import revalidate_videos

DAILY = "food_youtube_daily"
RETRIES = 3
BACKOFF_FACTOR = 2.0
BACKOFF_MAX_SECONDS = 60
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


def _classified[**P, R](step: Callable[P, R]) -> Callable[P, R]:
    """Tells Hatchet which failures a retry cannot help, keeping the failure's class name."""

    @functools.wraps(step)
    def run(*args: P.args, **kwargs: P.kwargs) -> R:
        try:
            return step(*args, **kwargs)
        except errors.NonRetryableException as error:
            permanent: type[Exception] = type(type(error).__name__, (NonRetryableException,), {})
            raise permanent(str(error)) from error

    return run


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
    name="index_channel",
    retries=RETRIES,
    backoff_factor=BACKOFF_FACTOR,
    backoff_max_seconds=BACKOFF_MAX_SECONDS,
    schedule_timeout=QUEUED,
    execution_timeout=LONG,
)
@_classified
def index_one(run: ChannelRun, ctx: Context) -> None:
    config = load_youtube_config(os.environ)
    with daily.open_services(config) as services:
        index_channel(
            services.conn,
            services.youtube,
            SystemClock(),
            run.channel_id,
            daily_budget=config.daily_budget,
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
        errors=ctx.task_run_errors,
    )


# --- food_youtube_daily ---------------------------------------------------------------------

youtube_daily = hatchet.workflow(
    name=DAILY,
    on_crons=["0 21 * * *"],  # 03:00 BST
    concurrency=_at_most(DAILY, 1),
)


@youtube_daily.task(name="plan_run", schedule_timeout=QUEUED, execution_timeout=QUICK)
def plan(_: EmptyModel, ctx: Context) -> Plan:
    config = load_youtube_config(os.environ)
    with daily.open_services(config) as services:
        planned = daily.plan_run(services.conn, SystemClock(), daily_budget=config.daily_budget)
    return Plan(bst_date=planned.bst_date, channel_ids=planned.channel_ids)


@youtube_daily.task(name="index_channels", parents=[plan], execution_timeout=QUEUED)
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
    name="revalidate_videos",
    parents=[index_channels],
    retries=RETRIES,
    backoff_factor=BACKOFF_FACTOR,
    backoff_max_seconds=BACKOFF_MAX_SECONDS,
    execution_timeout=LONG,
)
@_classified
def revalidate(_: EmptyModel, ctx: Context) -> Changed:
    config = load_youtube_config(os.environ)
    with daily.open_services(config) as services:
        rows = revalidate_videos(
            services.conn,
            services.valkey,
            services.youtube,
            SystemClock(),
            daily_budget=config.daily_budget,
            day=ctx.task_output(plan).bst_date,
        )
    return Changed(rows=rows)


@youtube_daily.task(
    name="match_incremental",
    parents=[revalidate],
    retries=RETRIES,
    backoff_factor=BACKOFF_FACTOR,
    backoff_max_seconds=BACKOFF_MAX_SECONDS,
    execution_timeout=LONG,
)
def match(_: EmptyModel, ctx: Context) -> Changed:
    config = load_youtube_config(os.environ)
    with daily.open_services(config) as services:
        outcome = match_incremental(
            services.conn, services.valkey, SystemClock(), load_gazetteer(config.geo_codes)
        )
    return Changed(rows=outcome.rows_changed)


@youtube_daily.task(
    name="bump_and_warm",
    parents=[revalidate, match],
    retries=RETRIES,
    backoff_factor=BACKOFF_FACTOR,
    backoff_max_seconds=BACKOFF_MAX_SECONDS,
    execution_timeout=QUICK,
)
def publish(_: EmptyModel, ctx: Context) -> None:
    config = load_youtube_config(os.environ)
    changed = ctx.task_output(revalidate).rows + ctx.task_output(match).rows
    with daily.open_services(config) as services:
        daily.bump_and_warm(
            services.valkey,
            config.api_base_url,
            [district["id"] for district in config.geo_codes["districts"]],
            changed=changed > 0,
        )


@youtube_daily.on_failure_task(name="dead_letter", retries=RETRIES)
def daily_failed(_: EmptyModel, ctx: Context) -> None:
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
            errors={step: error},
        )


# --- food_poi_import ------------------------------------------------------------------------

poi_import = hatchet.workflow(
    name="food_poi_import",
    on_crons=["0 18 1 * *"],  # monthly: 00:00 BST on the 2nd
    concurrency=_at_most("food_poi_import", 1),
)


@poi_import.task(name="import_pois", schedule_timeout=QUEUED, execution_timeout=timedelta(hours=3))
def import_pois(_: EmptyModel, ctx: Context) -> dict[str, Any]:
    return run_configured_import(load_worker_config(os.environ))


@poi_import.task(
    name="match_videos", parents=[import_pois], retries=RETRIES, execution_timeout=LONG
)
def match_all(_: EmptyModel, ctx: Context) -> Changed:
    outcome = run_configured_match(load_worker_config(os.environ), full=True)
    return Changed(rows=outcome.rows_changed)


@poi_import.task(name="warm_cache", parents=[match_all], retries=RETRIES, execution_timeout=QUICK)
def warm_after_import(_: EmptyModel, ctx: Context) -> dict[str, Any]:
    (api_base_url,) = require(os.environ, "FOOD_API_BASE_URL")
    geo_codes = load_geo_codes(os.environ)
    return warm(api_base_url, [district["id"] for district in geo_codes["districts"]])


# --- food_photo_sync ------------------------------------------------------------------------

photo_sync = hatchet.workflow(
    name="food_photo_sync",
    on_crons=["0 18 3 * *"],  # monthly, after the import: 00:00 BST on the 4th
    concurrency=_at_most("food_photo_sync", 1),
)


@photo_sync.task(name="sync_photos", schedule_timeout=QUEUED, execution_timeout=timedelta(hours=1))
def sync_due_photos(_: EmptyModel, ctx: Context) -> dict[str, int]:
    return run_configured_sync(load_photo_sync_config(os.environ))


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    hatchet.worker(
        "food-worker", workflows=[youtube_daily, index_workflow, poi_import, photo_sync]
    ).start()


if __name__ == "__main__":
    main()
