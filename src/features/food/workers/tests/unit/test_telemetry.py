"""Slice 4.8: what leaves a worker for SigNoz and Sentry. Only those two servers are substituted."""

from collections.abc import Iterator

import pytest
import sentry_sdk
from signals import Collector

from food_shared import telemetry


@pytest.fixture
def collector() -> Iterator[Collector]:
    with Collector() as collector:
        try:
            yield collector
        finally:
            telemetry.use([])
            sentry_sdk.init(dsn="")


def fail_holding(api_key: str) -> None:
    raise RuntimeError("the step failed")


def test_metrics_go_over_otlp_and_exceptions_to_sentry_without_local_values(collector):
    telemetry.configure_from_env(
        {
            "OTEL_EXPORTER_OTLP_ENDPOINT": f"http://{collector.address}/",
            "SENTRY_DSN": f"http://public@{collector.address}/42",
        }
    )
    telemetry.youtube_unit_used("videos.list")
    try:
        fail_holding("a-secret-api-key")
    except RuntimeError as error:
        sentry_sdk.capture_exception(error)

    sentry_sdk.flush(timeout=5)
    telemetry.use([])  # what a process does as it exits

    assert sorted(collector.received) == ["/api/42/envelope/", "/v1/metrics"]
    assert collector.latest("food_youtube_units_used_total") == {(("call", "videos.list"),): 1}
    report = collector.body("/api/42/envelope/")
    assert b"the step failed" in report
    # The frame is reported without the values it held.
    assert b"fail_holding" in report
    assert b'"vars"' not in report


def test_without_the_variables_nothing_is_sent(collector):
    telemetry.configure_from_env({})
    telemetry.youtube_unit_used("videos.list")

    telemetry.use([])

    assert collector.received == {}
    assert not sentry_sdk.get_client().options.get("dsn")
