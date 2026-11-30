"""Slice 4.7: no response of the performance dataset holds an unsigned or hotlinked photo URL
(Rule R4).

Needs what sweep.py names, bun, and the IMGPROXY_BASE_URL, IMGPROXY_KEY, IMGPROXY_SALT and
S3_BUCKET of the running API.
"""

import json
import os
import subprocess

import psycopg
from sweep import active_places, all_details, all_pins

from food_shared.config import FOOD_ROOT, require

VERIFIER = FOOD_ROOT / "scripts" / "verify-imgproxy-urls.ts"


def refused_by_the_signer(bun: str, urls: list[str]) -> list[str]:
    """The URLs that the API's own signer does not verify."""
    done = subprocess.run(  # noqa: S603  (a committed script)
        [bun, str(VERIFIER)],
        input="\n".join(urls),
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=120,
    )
    assert done.returncode == 0, done.stderr
    verdict = json.loads(done.stdout)
    assert verdict["checked"] == len(urls)
    return verdict["refused"]


def photo_rows(database_url: str) -> int:
    with psycopg.connect(database_url) as conn:
        row = conn.execute(
            "SELECT count(*) FROM place_photos ph JOIN places p ON p.id = ph.place_id"
            " WHERE p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden"
        ).fetchone()
    assert row is not None
    return int(row[0])


def test_every_photo_url_is_signed_and_none_is_hotlinked(perf_api, perf_database_url, bun):
    (base_url, _, _) = require(os.environ, "IMGPROXY_BASE_URL", "IMGPROXY_KEY", "IMGPROXY_SALT")
    thumbnails: list[str] = []
    detail_urls: list[str] = []
    hotlinked: list[str] = []

    for query, response in all_pins(perf_api):
        if "upload.wikimedia.org" in response.text:
            hotlinked.append(str(query))
        thumbnails += [
            url
            for feature in response.json()["features"]
            if (url := feature["properties"]["thumbnail_url"]) is not None
        ]
    for place, response in all_details(perf_api, active_places(perf_database_url)):
        if "upload.wikimedia.org" in response.text:
            hotlinked.append(place["id"])
        detail_urls += [
            photo[name] for photo in response.json()["photos"] for name in ("thumb_url", "url")
        ]

    # Nothing to check would pass: every stored photo has two URLs, and some pins have a thumbnail.
    assert thumbnails
    assert len(detail_urls) == 2 * photo_rows(perf_database_url) > 0
    urls = thumbnails + detail_urls
    assert [url for url in urls if not url.startswith(f"{base_url.rstrip('/')}/")][:5] == []
    assert refused_by_the_signer(bun, urls)[:5] == []
    assert hotlinked[:5] == []
