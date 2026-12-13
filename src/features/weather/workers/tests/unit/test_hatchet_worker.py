"""Unit tests for the Weather Hatchet 3-hour cron worker (mocked Hatchet runtime)."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from typing import Any, cast
from unittest.mock import MagicMock, patch

import pytest
from hatchet_sdk import ConcurrencyLimitStrategy, EmptyModel, Hatchet

import hatchet_worker
from tests.builders import make_forecast
from weather_sync import (
    BST,
    District,
    PostgresStore,
    SyncResult,
    ValkeyCache,
    build_overlay,
    encode_overlay,
    summarize,
)


class _FakeWorkflow:
    def __init__(self, **kwargs: Any) -> None:
        self.kwargs = kwargs
        self.tasks: list[dict[str, Any]] = []

    def task(self, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        def _decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
            self.tasks.append({"fn": fn, "kwargs": kwargs})
            return fn

        return _decorator


class _FakeHatchet:
    def __init__(self) -> None:
        self.workflows_created: list[_FakeWorkflow] = []
        self.worker_calls: list[dict[str, Any]] = []
        self.started = False

    def workflow(self, **kwargs: Any) -> _FakeWorkflow:
        wf = _FakeWorkflow(**kwargs)
        self.workflows_created.append(wf)
        return wf

    def worker(self, name: str, *, workflows: list[Any]) -> Any:
        self.worker_calls.append({"name": name, "workflows": workflows})
        outer = self

        class _Runner:
            def start(self) -> None:
                outer.started = True

        return _Runner()


@pytest.mark.unit
def test_hatchet_workflow_registers_3h_cron_concurrency_and_retries() -> None:
    fake = _FakeHatchet()
    wf: Any = hatchet_worker.register_weather_workflow(cast(Hatchet, fake))

    assert len(fake.workflows_created) == 1
    assert wf.kwargs["name"] == "weather_forecast_sync"
    assert wf.kwargs["on_crons"] == ["0 */3 * * *"]

    concurrency = wf.kwargs["concurrency"]
    assert concurrency.max_runs == 1
    assert concurrency.limit_strategy == ConcurrencyLimitStrategy.CANCEL_IN_PROGRESS

    assert len(wf.tasks) == 1
    task_meta = wf.tasks[0]["kwargs"]
    assert task_meta["name"] == "sync_weather_forecast"
    assert task_meta["retries"] == 3
    assert task_meta["backoff_factor"] == 2.0
    assert task_meta["backoff_max_seconds"] == 60


@pytest.mark.unit
def test_hatchet_task_invokes_run_sync_with_postgis_and_valkey(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = _FakeHatchet()
    wf: Any = hatchet_worker.register_weather_workflow(cast(Hatchet, fake))
    task_fn = wf.tasks[0]["fn"]

    issued = datetime(2026, 12, 13, 18, 0, tzinfo=BST)
    districts = [
        District(
            district_id=f"BD30{i:02d}",
            name_en=f"District {i}",
            name_bn=f"জেলা {i}",
            lon=90.41,
            lat=23.81,
        )
        for i in range(64)
    ]
    forecasts = [make_forecast(issued, precipitation=0.0, probability=0) for _ in range(64)]
    summaries = [summarize(d, f, issued) for d, f in zip(districts, forecasts, strict=True)]
    overlay = build_overlay(summaries, issued_at=issued, hourly_start=issued)
    payload = encode_overlay(overlay)
    fake_result = SyncResult(
        overlay=overlay,
        hourly_row_count=64 * 48,
        payload_bytes=len(payload),
        epoch=42,
    )

    monkeypatch.setenv("DATABASE_URL", "postgresql://weather:pass@127.0.0.1:5433/aparajeyo_weather")
    monkeypatch.setenv("VALKEY_URL", "redis://127.0.0.1:6382/0")

    mock_conn = MagicMock()
    mock_conn.__enter__.return_value = mock_conn
    mock_conn.__exit__.return_value = False
    mock_ctx = MagicMock()
    mock_ctx.workflow_run_id = "run-123"

    with (
        patch("psycopg.connect", return_value=mock_conn),
        patch("valkey.from_url", return_value=MagicMock()),
        patch.object(hatchet_worker, "_open_meteo_client", return_value=MagicMock()),
        patch.object(hatchet_worker, "run_sync", return_value=fake_result) as mock_run_sync,
    ):
        output = task_fn(EmptyModel(), mock_ctx)

    mock_run_sync.assert_called_once()
    call_kwargs = mock_run_sync.call_args.kwargs
    assert isinstance(call_kwargs["store"], PostgresStore)
    assert isinstance(call_kwargs["cache"], ValkeyCache)
    assert output == {
        "issued_at": overlay.issued_at,
        "hourly_start": overlay.hourly_start,
        "districts": 64,
        "hourly_rows": 64 * 48,
        "payload_bytes": len(payload),
        "epoch": 42,
    }


@pytest.mark.unit
def test_hatchet_worker_main_starts_worker() -> None:
    fake = _FakeHatchet()
    with patch.object(hatchet_worker, "Hatchet", return_value=fake):
        rc = hatchet_worker.main()

    assert rc == 0
    assert fake.started is True
    assert len(fake.worker_calls) == 1
    assert fake.worker_calls[0]["name"] == "weather-worker"
