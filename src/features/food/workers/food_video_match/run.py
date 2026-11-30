"""`food-video-match`: matches new and changed videos, or with `--full` every video."""

from __future__ import annotations

import argparse
import json
import logging
import os
from dataclasses import asdict

from valkey import Valkey

from food_shared import telemetry
from food_shared.clock import SystemClock
from food_shared.config import WorkerConfig, load_env_files, load_worker_config
from food_shared.db import get_pg_connection
from food_video_match.areas import load_gazetteer
from food_video_match.match import MatchOutcome, match_incremental


def run_configured_match(config: WorkerConfig, *, full: bool) -> MatchOutcome:
    with (
        get_pg_connection(config.database_url, autocommit=True) as conn,
        Valkey.from_url(config.valkey_url) as valkey,
    ):
        gazetteer = load_gazetteer(config.geo_codes)
        return match_incremental(conn, valkey, SystemClock(), gazetteer, full=full)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full", action="store_true", help="as after a POI import")
    args = parser.parse_args()
    load_env_files()
    telemetry.configure_from_env(os.environ)
    outcome = run_configured_match(load_worker_config(os.environ), full=args.full)
    print(json.dumps(asdict(outcome)))


if __name__ == "__main__":
    main()
