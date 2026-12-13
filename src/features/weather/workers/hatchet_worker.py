"""Hatchet 3-hour cron worker for Weather overlay sync (Phase 4).

Wraps the pure `weather_sync.run_sync()` function in a Hatchet workflow (`weather_forecast_sync`)
scheduled on UTC `0 */3 * * *` (aligned to global NWP 3-hourly cycles: 00, 03, 06, 09, 12, 15,
18, 21 UTC = 06, 09, 12, 15, 18, 21, 00, 03 BST Asia/Dhaka).

Run via `uv run weather-hatchet-worker`. For manual/local one-shot sync without a Hatchet server,
`uv run weather-sync` remains available.
"""

from __future__ import annotations

import logging
import os
from collections.abc import Mapping
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Final, cast

from hatchet_sdk import (
    ConcurrencyExpression,
    ConcurrencyLimitStrategy,
    Context,
    EmptyModel,
    Hatchet,
)
from hatchet_sdk.runnables.workflow import BaseWorkflow, Workflow

from weather_sync import (
    BST,
    DEFAULT_API_BASE_URL,
    DEFAULT_GEOJSON,
    PostgresStore,
    SyncResult,
    ValkeyCache,
    _open_meteo_client,
    _require_env,
    run_sync,
)

log = logging.getLogger("weather_hatchet")

WORKFLOW_NAME: Final = "weather_forecast_sync"
WORKER_NAME: Final = "weather-worker"

# UTC cron: runs at 00, 03, 06, 09, 12, 15, 18, 21 UTC -> 06, 09, 12, 15, 18, 21, 00, 03 BST.
CRON_EXPRESSION: Final = "0 */3 * * *"
MAX_CONCURRENT_RUNS: Final = 1
TASK_RETRIES: Final = 3
RETRY_BACKOFF_FACTOR: Final = 2.0
RETRY_BACKOFF_MAX_SECONDS: Final = 60
SCHEDULE_TIMEOUT: Final = timedelta(minutes=15)
EXECUTION_TIMEOUT: Final = timedelta(minutes=10)


def run_configured_sync(env: Mapping[str, str] | None = None) -> dict[str, Any]:
    """Execute one 64-district weather sync using environment configuration."""
    cfg = os.environ if env is None else env
    database_url = cfg.get("DATABASE_URL", "").strip() or _require_env("DATABASE_URL")
    valkey_url = cfg.get("VALKEY_URL", "").strip() or _require_env("VALKEY_URL")
    base_url = cfg.get("OPEN_METEO_API_BASE_URL", "").strip() or DEFAULT_API_BASE_URL
    api_key = cfg.get("OPEN_METEO_API_KEY", "").strip() or None
    geojson_env = cfg.get("WEATHER_DISTRICTS_GEOJSON", "").strip()
    geojson_path = Path(geojson_env) if geojson_env else DEFAULT_GEOJSON

    import psycopg
    import valkey

    now = datetime.now(tz=BST)
    client = _open_meteo_client()
    cache_client = valkey.from_url(valkey_url)
    with psycopg.connect(database_url) as conn:
        result: SyncResult = run_sync(
            now=now,
            client=client,
            store=PostgresStore(conn),
            cache=ValkeyCache(cache_client),
            geojson_path=geojson_path,
            base_url=base_url,
            api_key=api_key,
        )

    return {
        "issued_at": result.overlay.issued_at,
        "hourly_start": result.overlay.hourly_start,
        "districts": len(result.overlay.districts),
        "hourly_rows": result.hourly_row_count,
        "payload_bytes": result.payload_bytes,
        "epoch": result.epoch,
    }


def register_weather_workflow(hatchet_client: Hatchet) -> Workflow[EmptyModel]:
    """Declare and register `weather_forecast_sync` on the provided Hatchet client."""
    concurrency = ConcurrencyExpression(
        expression=f"'{WORKFLOW_NAME}'",
        max_runs=MAX_CONCURRENT_RUNS,
        limit_strategy=ConcurrencyLimitStrategy.CANCEL_IN_PROGRESS,
    )
    workflow = hatchet_client.workflow(
        name=WORKFLOW_NAME,
        on_crons=[CRON_EXPRESSION],
        concurrency=concurrency,
    )

    @workflow.task(
        name="sync_weather_forecast",
        schedule_timeout=SCHEDULE_TIMEOUT,
        execution_timeout=EXECUTION_TIMEOUT,
        retries=TASK_RETRIES,
        backoff_factor=RETRY_BACKOFF_FACTOR,
        backoff_max_seconds=RETRY_BACKOFF_MAX_SECONDS,
    )
    def sync_weather_forecast(_: EmptyModel, ctx: Context) -> dict[str, Any]:
        log.info("Starting scheduled weather forecast sync (run_id=%s)", ctx.workflow_run_id)
        summary = run_configured_sync(os.environ)
        log.info(
            "Completed weather forecast sync: districts=%s epoch=%s",
            summary["districts"],
            summary["epoch"],
        )
        return summary

    return workflow


def main() -> int:
    """Start the Hatchet worker process for `weather_forecast_sync`."""
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    hatchet_client = Hatchet()
    workflow = register_weather_workflow(hatchet_client)
    hatchet_client.worker(WORKER_NAME, workflows=[cast(BaseWorkflow[Any], workflow)]).start()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
