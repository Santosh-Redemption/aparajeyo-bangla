"""Slice 4.8: observability/alerts.yml holds one rule for each signal of Guide §10.3, and every
metric a rule reads is one that the API or a worker records."""

import re

import yaml

from food_shared.config import FOOD_ROOT
from food_youtube_index.daily import DAILY

SIGNALS = {
    "food_api_request_duration_seconds",
    "food_api_cache_requests_total",
    "food_api_valkey_errors_total",
    "food_api_responses_total",
    "food_youtube_units_used_total",
    "food_dead_letters_open",
    "food_worker_runs_total",
    "food_video_verification_age_days_max",
    "food_import_reject_ratio",
}

RULES = yaml.safe_load((FOOD_ROOT / "observability" / "alerts.yml").read_text(encoding="utf-8"))


def rules() -> list[dict]:
    return [rule for group in RULES["groups"] for rule in group["rules"]]


def test_every_signal_of_the_guide_has_a_rule():
    assert {rule["labels"]["signal"] for rule in rules()} == SIGNALS


def test_a_rule_reads_the_metric_it_names():
    for rule in rules():
        assert rule["labels"]["signal"] in rule["expr"], rule["alert"]


def test_every_metric_in_a_rule_is_recorded_by_the_code():
    source = "".join(
        path.read_text(encoding="utf-8")
        for path in (
            FOOD_ROOT / "api" / "metrics.ts",
            FOOD_ROOT / "workers" / "food_shared" / "telemetry.py",
        )
    )
    for rule in rules():
        expr = re.sub(r'"[^"]*"', "", rule["expr"])  # label values are not metrics
        for name in re.findall(r"\bfood_[a-z_]+", expr):
            recorded = re.sub(r"_(bucket|sum|count)$", "", name)
            assert f'"{recorded}"' in source, f"{rule['alert']}: {name}"


def test_the_failure_alert_names_the_five_workflows():
    (rule,) = [r for r in rules() if r["alert"] == "FoodWorkerRunFailed"]

    (names,) = re.findall(r'workflow=~"([^"]+)"', rule["expr"])

    assert {
        "food_poi_import",
        "food_photo_sync",
        "food_menu_sync",
        "food_dish_keys_backfill",
        DAILY,
    } == set(names.split("|"))


def test_the_thresholds_are_the_guides():
    expr = {rule["alert"]: rule["expr"] for rule in rules()}
    held = {rule["alert"]: rule.get("for") for rule in rules()}

    assert "> 0.4" in expr["FoodApiP95Slow"]
    assert "< 0.8" in expr["FoodApiCacheHitRatioLow"]
    assert "> 0.005" in expr["FoodApiServerErrors"]
    assert held["FoodApiP95Slow"] == "10m"
    assert held["FoodApiCacheHitRatioLow"] == "30m"
    assert held["FoodApiValkeyErrors"] == "5m"
    assert held["FoodApiServerErrors"] == "5m"
    assert held["FoodDeadLettersOpen"] == "24h"
    assert expr["FoodVideoVerificationStale"].endswith("> 28")
    assert expr["FoodImportRejectRateHigh"].endswith("> 0.02")
