"""The workers' signals (Guide §10.3), recorded with the OpenTelemetry SDK.

`configure_from_env`, called by every entry point, sends them over OTLP to SigNoz and exceptions to
Sentry. Without a reader they are recorded and never sent.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable, Mapping, Sequence
from typing import TYPE_CHECKING, Literal

import sentry_sdk
from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
from opentelemetry.metrics import CallbackOptions, Observation
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import MetricReader, PeriodicExportingMetricReader
from opentelemetry.sdk.resources import Resource

if TYPE_CHECKING:
    from sentry_sdk._types import DataCollectionUserOptions, KeyValueCollectionBehaviour

log = logging.getLogger(__name__)


class _Signals:
    def __init__(self, readers: Sequence[MetricReader]) -> None:
        self.provider = MeterProvider(
            resource=Resource.create({"service.name": "food-workers"}), metric_readers=readers
        )
        meter = self.provider.get_meter("food-workers")
        self.youtube_units = meter.create_counter("food_youtube_units_used_total")
        self.worker_runs = meter.create_counter("food_worker_runs_total")
        self.dead_letters: int | None = None  # unknown until a step reports it
        meter.create_observable_gauge("food_dead_letters_open", callbacks=[self._open_letters])
        meter.create_observable_gauge(
            "food_video_verification_age_days_max",
            callbacks=[_probe_callback(lambda: _video_age_days)],
        )
        meter.create_observable_gauge(
            "food_import_reject_ratio", callbacks=[_probe_callback(lambda: _reject_ratio)]
        )

    def _open_letters(self, _: CallbackOptions) -> Iterable[Observation]:
        if _count_dead_letters:
            try:
                return [Observation(_count_dead_letters())]
            except Exception:  # nothing is better than a stale count
                log.warning("cannot count the open dead letters", exc_info=True)
                return []
        return [] if self.dead_letters is None else [Observation(self.dead_letters)]


def _probe_callback(
    probe: Callable[[], Callable[[], float | None] | None],
) -> Callable[[CallbackOptions], Iterable[Observation]]:
    """A gauge callback for a database probe. `probe` is read at every export, because the probe is
    set after the signals exist. A failing or empty probe reports nothing, so it raises no alert."""

    def observe(_: CallbackOptions) -> Iterable[Observation]:
        read = probe()
        if read is None:
            return []
        try:
            value = read()
        except Exception:
            log.warning("cannot read a database probe", exc_info=True)
            return []
        return [] if value is None else [Observation(value)]

    return observe


# Set by `watch_dead_letters`. Kept apart from the signals, so that `use` does not drop it.
_count_dead_letters: Callable[[], int] | None = None
# Set by `watch_database_probes`.
_video_age_days: Callable[[], float | None] | None = None
_reject_ratio: Callable[[], float | None] | None = None
_signals = _Signals([])


def use(readers: Sequence[MetricReader]) -> None:
    """Sends the signals to `readers` from now on. The previous readers send what they hold."""
    global _signals
    _signals.provider.shutdown()
    _signals = _Signals(readers)


def configure_from_env(env: Mapping[str, str]) -> None:
    """Reads OTEL_EXPORTER_OTLP_ENDPOINT and SENTRY_DSN. Either may be unset: nothing is sent
    there then."""
    if endpoint := env.get("OTEL_EXPORTER_OTLP_ENDPOINT"):
        exporter = OTLPMetricExporter(endpoint=f"{endpoint.rstrip('/')}/v1/metrics")
        use([PeriodicExportingMetricReader(exporter)])
    if dsn := env.get("SENTRY_DSN"):
        off: KeyValueCollectionBehaviour = {"mode": "off"}
        # The SDK collects everything unless told otherwise. A report needs the error and where it
        # was thrown: no local variables (they hold keys), no requests and no breadcrumbs.
        collected: DataCollectionUserOptions = {
            "user_info": False,
            "cookies": off,
            "http_headers": {"request": off},
            "http_bodies": [],
            "url_query_params": off,
            "database_query_data": False,
            "stack_frame_variables": False,
        }
        sentry_sdk.init(dsn=dsn, max_breadcrumbs=0, data_collection=collected)


def youtube_unit_used(call: str) -> None:
    _signals.youtube_units.add(1, {"call": call})


def dead_letters_open(count: int) -> None:
    _signals.dead_letters = count


def watch_dead_letters(count: Callable[[], int]) -> None:
    """Asks `count` at every export, for a process that outlives the rows: an operator resolves them
    elsewhere."""
    global _count_dead_letters
    _count_dead_letters = count


def watch_database_probes(
    video_age_days: Callable[[], float | None], reject_ratio: Callable[[], float | None]
) -> None:
    """Asks the probes of Guide §10.3 at every export: the stalest video verification, in days, and
    the share of candidates that the last import rejected."""
    global _video_age_days, _reject_ratio
    _video_age_days = video_age_days
    _reject_ratio = reject_ratio


def worker_run(workflow: str, status: Literal["succeeded", "failed"]) -> None:
    _signals.worker_runs.add(1, {"workflow": workflow, "status": status})
