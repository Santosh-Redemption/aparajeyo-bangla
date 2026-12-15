"""Garage S3 object storage client and deterministic key builder for Travel photos."""

from __future__ import annotations

import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Protocol

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from travel_shared.config import ConfigError

SAFE_S3_KEY_RE = re.compile(r"^[A-Za-z0-9._/-]+$")


def validate_travel_s3_key(s3_key: str) -> str:
    """Validate that `s3_key` is safe for Garage S3 and HMAC-signed `imgproxy` URLs."""
    if not s3_key or s3_key.startswith("/") or s3_key.endswith("/") or "//" in s3_key:
        raise ValueError(f"Invalid S3 object key: {s3_key!r}")
    if ".." in s3_key.split("/"):
        raise ValueError(f"S3 key contains path traversal: {s3_key!r}")
    if not SAFE_S3_KEY_RE.fullmatch(s3_key):
        raise ValueError(f"S3 key contains disallowed characters: {s3_key!r}")
    return s3_key


def build_travel_photo_s3_key(place_id: str, sha256_hex: str, ext: str) -> str:
    """Build deterministic safe object key `places/{place_id}/{sha256_hex[:16]}.{ext}`."""
    clean_ext = ext.lstrip(".").lower()
    if clean_ext not in {"jpg", "jpeg", "png", "webp"}:
        raise ValueError(f"Unsupported image extension: {ext!r}")
    return validate_travel_s3_key(f"places/{place_id}/{sha256_hex[:16]}.{clean_ext}")


@dataclass(frozen=True)
class S3Config:
    endpoint: str
    region: str
    bucket: str
    access_key_id: str
    secret_access_key: str


def load_s3_config(env: Mapping[str, str] | None = None) -> S3Config:
    """Load Garage S3 configuration fail-fast from environment variables."""
    source = os.environ if env is None else env
    endpoint = (source.get("TRAVEL_S3_ENDPOINT") or source.get("S3_ENDPOINT") or "").strip()
    bucket = (source.get("TRAVEL_S3_BUCKET") or source.get("S3_BUCKET") or "").strip()
    access_key = (
        source.get("TRAVEL_S3_ACCESS_KEY_ID")
        or source.get("AWS_ACCESS_KEY_ID")
        or source.get("S3_ACCESS_KEY_ID")
        or ""
    ).strip()
    secret_key = (
        source.get("TRAVEL_S3_SECRET_ACCESS_KEY")
        or source.get("AWS_SECRET_ACCESS_KEY")
        or source.get("S3_SECRET_ACCESS_KEY")
        or ""
    ).strip()
    region = (
        source.get("TRAVEL_S3_REGION") or source.get("AWS_DEFAULT_REGION") or "garage"
    ).strip()

    missing: list[str] = []
    if not endpoint:
        missing.append("TRAVEL_S3_ENDPOINT")
    if not bucket:
        missing.append("TRAVEL_S3_BUCKET")
    if not access_key:
        missing.append("TRAVEL_S3_ACCESS_KEY_ID")
    if not secret_key:
        missing.append("TRAVEL_S3_SECRET_ACCESS_KEY")
    if missing:
        raise ConfigError(f"Missing required S3 environment variables: {', '.join(missing)}")

    return S3Config(
        endpoint=endpoint,
        region=region,
        bucket=bucket,
        access_key_id=access_key,
        secret_access_key=secret_key,
    )


class S3Store(Protocol):
    def object_exists(self, s3_key: str) -> bool:
        """Return True if `s3_key` exists in the configured bucket."""
        ...

    def put_if_absent(self, s3_key: str, data: bytes, content_type: str) -> bool:
        """Upload `data` to `s3_key` only if not already stored; return True when uploaded."""
        ...

    def delete_object(self, s3_key: str) -> None:
        """Delete `s3_key` if present (idempotent if already absent)."""
        ...


class GaragePhotoStore:
    """boto3-backed Garage S3 store using path-style addressing."""

    def __init__(self, config: S3Config) -> None:
        self._bucket = config.bucket
        self._client = boto3.client(
            "s3",
            endpoint_url=config.endpoint,
            region_name=config.region,
            aws_access_key_id=config.access_key_id,
            aws_secret_access_key=config.secret_access_key,
            config=Config(
                s3={"addressing_style": "path"},
                connect_timeout=5,
                read_timeout=15,
                retries={"max_attempts": 2, "mode": "standard"},
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )

    def object_exists(self, s3_key: str) -> bool:
        key = validate_travel_s3_key(s3_key)
        try:
            self._client.head_object(Bucket=self._bucket, Key=key)
            return True
        except ClientError as exc:
            code = str(exc.response.get("Error", {}).get("Code", ""))
            status = exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
            if code in {"404", "NoSuchKey", "NotFound"} or status == 404:
                return False
            raise

    def put_if_absent(self, s3_key: str, data: bytes, content_type: str) -> bool:
        key = validate_travel_s3_key(s3_key)
        if self.object_exists(key):
            return False
        self._client.put_object(
            Bucket=self._bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
        )
        return True

    def delete_object(self, s3_key: str) -> None:
        key = validate_travel_s3_key(s3_key)
        self._client.delete_object(Bucket=self._bucket, Key=key)
