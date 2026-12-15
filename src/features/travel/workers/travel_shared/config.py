"""Fail-fast configuration loader for Travel workers."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

TRAVEL_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = TRAVEL_ROOT / "data"
GEO_CODES_PATH = DATA_DIR / "geo_codes.v03.json"
GEO_CODES_CHECKSUM_PATH = DATA_DIR / "geo_codes.v03.json.sha256"


class ConfigError(RuntimeError):
    """Raised when required worker configuration is missing or invalid."""


def require_env(env: Mapping[str, str], *names: str) -> list[str]:
    """Return values for `names` or raise `ConfigError` naming missing keys only."""
    missing = [name for name in names if not env.get(name, "").strip()]
    if missing:
        raise ConfigError(f"Missing required environment variables: {', '.join(missing)}")
    return [env[name].strip() for name in names]


def _validate_url_scheme(raw_url: str, *, var_name: str, schemes: tuple[str, ...]) -> str:
    parsed = urlparse(raw_url)
    if parsed.scheme not in schemes or not parsed.netloc:
        raise ConfigError(f"{var_name} must be a valid URL with scheme {', '.join(schemes)}")
    return raw_url


@dataclass(frozen=True)
class TravelWorkerConfig:
    database_url: str
    valkey_url: str


def load_travel_worker_config(env: Mapping[str, str] | None = None) -> TravelWorkerConfig:
    """Load core Travel worker configuration fail-fast from environment variables."""
    source = os.environ if env is None else env
    database_url, valkey_url = require_env(source, "DATABASE_URL", "VALKEY_URL")
    return TravelWorkerConfig(
        database_url=_validate_url_scheme(
            database_url, var_name="DATABASE_URL", schemes=("postgresql", "postgres")
        ),
        valkey_url=_validate_url_scheme(
            valkey_url, var_name="VALKEY_URL", schemes=("valkey", "valkeys")
        ),
    )
