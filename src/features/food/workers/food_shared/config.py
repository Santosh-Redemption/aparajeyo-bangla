"""Worker configuration. Errors name variables, never their values.

Nothing has a default except PHOTO_MAX_BYTES (PHOTO_MAX_BYTES_DEFAULT) and
YOUTUBE_DAILY_UNIT_BUDGET (YOUTUBE_DAILY_UNIT_BUDGET_DEFAULT).
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

FOOD_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = FOOD_ROOT / "data"
# Whatever GEO_CODES_PATH points at must match the checksum committed beside the vendored file.
# The API checks the same one.
GEO_CODES_CHECKSUM = DATA_DIR / "geo_codes.v03.json.sha256"
# The largest photo the workers mirror; IMGPROXY_MAX_SRC_FILE_SIZE in docker-compose.yml matches.
PHOTO_MAX_BYTES_DEFAULT = 10 * 1024 * 1024
# 5 % of the 10,000 units a project gets each day.
YOUTUBE_DAILY_UNIT_BUDGET_DEFAULT = 500

log = logging.getLogger(__name__)


class ConfigError(RuntimeError):
    pass


def load_env_files() -> None:
    """Fills unset environment variables from the local env files. The first value wins:
    workers/.env.local (the food_worker DATABASE_URL), then the files shared with the rest of the
    stack. scripts/dev-up.sh generates both .env.local files."""
    for path in (
        FOOD_ROOT / "workers" / ".env.local",
        FOOD_ROOT / ".env.local",
        FOOD_ROOT / ".env",
    ):
        if not path.exists():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip())


def require(env: Mapping[str, str], *names: str) -> list[str]:
    """The values of `names`, or a ConfigError listing every one that is unset or empty."""
    missing = [name for name in names if not env.get(name)]
    if missing:
        raise ConfigError(f"missing required environment variables: {', '.join(missing)}")
    return [env[name] for name in names]


def load_geo_codes(env: Mapping[str, str]) -> dict[str, Any]:
    """The checksum-verified geo codes. A relative GEO_CODES_PATH starts at the feature root."""
    (raw_path,) = require(env, "GEO_CODES_PATH")
    path = FOOD_ROOT / raw_path
    try:
        content = path.read_bytes()
        expected = GEO_CODES_CHECKSUM.read_text(encoding="utf-8").split()[0]
    except OSError as cause:
        raise ConfigError(f"GEO_CODES_PATH: cannot read {cause.filename}") from cause
    if hashlib.sha256(content).hexdigest() != expected:
        raise ConfigError(f"GEO_CODES_PATH: sha256 differs from data/{GEO_CODES_CHECKSUM.name}")
    geo_codes: dict[str, Any] = json.loads(content)
    return geo_codes


def district_ids(geo_codes: Mapping[str, Any]) -> list[str]:
    """The 64 district ids, in the order of the geo codes."""
    return [district["id"] for district in geo_codes["districts"]]


@dataclass(frozen=True)
class WorkerConfig:
    database_url: str
    valkey_url: str
    geo_codes: dict[str, Any]


def load_worker_config(env: Mapping[str, str]) -> WorkerConfig:
    database_url, valkey_url, _ = require(env, "DATABASE_URL", "VALKEY_URL", "GEO_CODES_PATH")
    return WorkerConfig(
        database_url=database_url, valkey_url=valkey_url, geo_codes=load_geo_codes(env)
    )


@dataclass(frozen=True)
class S3Settings:
    endpoint: str
    region: str
    bucket: str
    access_key: str
    secret_key: str


def load_s3_settings(env: Mapping[str, str]) -> S3Settings:
    endpoint, region, bucket, access_key, secret_key = require(
        env, "S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY"
    )
    return S3Settings(
        endpoint=endpoint,
        region=region,
        bucket=bucket,
        access_key=access_key,
        secret_key=secret_key,
    )


def _photo_max_bytes(env: Mapping[str, str]) -> int:
    value = env.get("PHOTO_MAX_BYTES")
    if not value:
        return PHOTO_MAX_BYTES_DEFAULT
    try:
        return int(value)
    except ValueError:
        # `from None`: the cause would quote the value.
        raise ConfigError("PHOTO_MAX_BYTES must be a whole number of bytes") from None


@dataclass(frozen=True)
class PhotoSyncConfig:
    database_url: str
    valkey_url: str
    s3: S3Settings
    user_agent: str
    max_bytes: int


def load_photo_sync_config(env: Mapping[str, str]) -> PhotoSyncConfig:
    database_url, valkey_url, user_agent = require(
        env, "DATABASE_URL", "VALKEY_URL", "WIKIMEDIA_USER_AGENT"
    )
    return PhotoSyncConfig(
        database_url=database_url,
        valkey_url=valkey_url,
        s3=load_s3_settings(env),
        user_agent=user_agent,
        max_bytes=_photo_max_bytes(env),
    )


def _daily_unit_budget(env: Mapping[str, str]) -> int:
    value = env.get("YOUTUBE_DAILY_UNIT_BUDGET")
    if not value:
        log.info('food_config_defaults_total{name="YOUTUBE_DAILY_UNIT_BUDGET"} +1')
        return YOUTUBE_DAILY_UNIT_BUDGET_DEFAULT
    if not value.isdecimal() or int(value) == 0:
        raise ConfigError("YOUTUBE_DAILY_UNIT_BUDGET must be a whole number of units above 0")
    return int(value)


@dataclass(frozen=True)
class YouTubeConfig:
    database_url: str
    valkey_url: str
    api_key: str
    daily_budget: int
    api_base_url: str
    geo_codes: dict[str, Any]


def load_youtube_config(env: Mapping[str, str]) -> YouTubeConfig:
    database_url, valkey_url, api_key, api_base_url, _ = require(
        env,
        "DATABASE_URL",
        "VALKEY_URL",
        "YOUTUBE_API_KEY",
        "FOOD_API_BASE_URL",
        "GEO_CODES_PATH",
    )
    return YouTubeConfig(
        database_url=database_url,
        valkey_url=valkey_url,
        api_key=api_key,
        daily_budget=_daily_unit_budget(env),
        api_base_url=api_base_url,
        geo_codes=load_geo_codes(env),
    )
