"""Unit tests for Wikimedia Commons license verification, parsing, sync, and purge."""

from __future__ import annotations

import hashlib
import struct
import zlib

import httpx
import pytest
import respx

from travel_photo_sync.commons import (
    COMMONS_API,
    WIKIDATA_API,
    HttpCommonsClient,
    canonical_file_page_url,
    extract_commons_titles,
    fetch_verified_commons_photo,
)
from travel_photo_sync.license import (
    PhotoRejected,
    canonicalize_free_license,
    credit_from_extmetadata,
    plain_text,
    verify_free_license,
)
from travel_photo_sync.s3_store import build_travel_photo_s3_key, load_s3_config
from travel_shared.config import ConfigError

pytestmark = pytest.mark.unit


def _make_png(width: int = 16, height: int = 16) -> bytes:
    """Create a valid minimal RGBA PNG image purely with stdlib zlib/struct."""

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", crc)

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)
    raw_rows = b"".join(b"\x00" + (b"\x22\x8b\x22\xff" * width) for _ in range(height))
    idat = zlib.compress(raw_rows)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


class FakeS3Store:
    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, str]] = {}

    def object_exists(self, s3_key: str) -> bool:
        return s3_key in self.objects

    def put_if_absent(self, s3_key: str, data: bytes, content_type: str) -> bool:
        if s3_key in self.objects:
            return False
        self.objects[s3_key] = (data, content_type)
        return True

    def delete_object(self, s3_key: str) -> None:
        self.objects.pop(s3_key, None)


@pytest.mark.parametrize(
    ("raw_license", "expected"),
    [
        ("CC0", "CC0"),
        ("CC0 1.0", "CC0 1.0"),
        ("Public domain", "Public domain"),
        ("PDM", "Public domain"),
        ("CC-PD-Mark", "Public domain"),
        ("PD-self", "PD-self"),
        ("PD-author", "PD-author"),
        ("PD-old-70", "PD-old-70"),
        ("CC BY 1.0", "CC BY 1.0"),
        ("CC BY 2.0", "CC BY 2.0"),
        ("CC BY 3.0", "CC BY 3.0"),
        ("CC BY 4.0", "CC BY 4.0"),
        ("CC BY-SA 2.5", "CC BY-SA 2.5"),
        ("CC BY-SA 4.0", "CC BY-SA 4.0"),
        ("CC BY-SA 3.0 de", "CC BY-SA 3.0 de"),
    ],
)
def test_free_license_allowlist_passes_and_canonicalizes(
    raw_license: str, expected: str
) -> None:
    assert canonicalize_free_license(raw_license) == expected
    decision = verify_free_license(raw_license, '<a href="/wiki/User:Test">Photographer</a>')
    assert decision.allowed is True
    assert decision.canonical_license == expected
    assert decision.author == "Photographer"
    assert decision.canonical_license_url is not None


@pytest.mark.parametrize(
    ("raw_license", "author", "non_free", "expected_reason"),
    [
        ("CC BY-NC 4.0", "Alice", None, "non_free_license"),
        ("CC BY-NC-SA 4.0", "Alice", None, "non_free_license"),
        ("CC BY-ND 3.0", "Alice", None, "non_free_license"),
        ("Fair use", "Alice", None, "non_free_license"),
        ("Copyrighted", "Alice", None, "non_free_license"),
        ("All rights reserved", "Alice", None, "non_free_license"),
        ("CC BY-SA 4.0", "Alice", "true", "non_free_license"),
        ("", "Alice", None, "missing_license"),
        (None, "Alice", None, "missing_license"),
        ("CC BY-SA 4.0", "", None, "missing_author"),
        ("CC BY-SA 4.0", "   ", None, "missing_author"),
    ],
)
def test_license_gate_rejects_nonfree_and_missing_credits(
    raw_license: str | None,
    author: str | None,
    non_free: str | None,
    expected_reason: str,
) -> None:
    decision = verify_free_license(raw_license, author, non_free=non_free)
    assert decision.allowed is False
    assert decision.reject_reason == expected_reason


def test_extmetadata_html_sanitization_and_reject_reasons() -> None:
    assert plain_text('<span>John <script>alert(1)</script><b>Doe</b></span>') == "John Doe"
    credit = credit_from_extmetadata(
        {
            "LicenseShortName": {"value": "CC BY-SA 4.0"},
            "LicenseUrl": {"value": "https://creativecommons.org/licenses/by-sa/4.0"},
            "Artist": {"value": '<a href="https://commons.wikimedia.org">Imam Photographer</a>'},
        },
        "https://commons.wikimedia.org/wiki/File:Lalbagh_Fort.jpg",
    )
    assert credit.author == "Imam Photographer"
    assert credit.license == "CC BY-SA 4.0"

    with pytest.raises(PhotoRejected, match="non_free_license"):
        credit_from_extmetadata(
            {
                "LicenseShortName": {"value": "CC BY-NC 4.0"},
                "Artist": {"value": "Someone"},
            },
            "https://commons.wikimedia.org/wiki/File:Restricted.jpg",
        )


@respx.mock
def test_commons_tag_extraction_and_verified_fetch() -> None:
    png_bytes = _make_png(320, 240)
    fake_media_url = "https://commons-test.example.test/thumb/Lalbagh_Fort.png"

    respx.get(COMMONS_API).mock(
        side_effect=[
            httpx.Response(
                200,
                json={
                    "query": {
                        "categorymembers": [{"title": "File:Saint Martin Coral.png"}]
                    }
                },
            ),
            httpx.Response(
                200,
                json={
                    "query": {
                        "pages": [
                            {
                                "title": "File:Lalbagh Fort.jpg",
                                "imageinfo": [
                                    {
                                        "thumburl": fake_media_url,
                                        "thumbwidth": 640,
                                        "thumbheight": 480,
                                        "mime": "image/png",
                                        "extmetadata": {
                                            "LicenseShortName": {"value": "CC BY-SA 4.0"},
                                            "LicenseUrl": {
                                                "value": "https://creativecommons.org/licenses/by-sa/4.0/"
                                            },
                                            "Artist": {"value": "Rahim Studio"},
                                        },
                                    }
                                ],
                            }
                        ]
                    }
                },
            ),
        ]
    )
    respx.get(WIKIDATA_API).mock(
        return_value=httpx.Response(
            200,
            json={
                "claims": {
                    "P18": [{"mainsnak": {"datavalue": {"value": "Lalbagh_Fort.jpg"}}}]
                }
            },
        )
    )
    respx.get(fake_media_url).mock(
        return_value=httpx.Response(200, content=png_bytes, headers={"Content-Type": "image/png"})
    )

    with HttpCommonsClient() as client:
        titles_from_cat = extract_commons_titles(
            {
                "wikimedia_commons": "Category:St_Martins_Island",
                "image": "https://commons.wikimedia.org/wiki/File:Saint_Martin_Beach.jpg",
                "wikidata": "Q12345",
            },
            client,
        )
        assert titles_from_cat == [
            "File:Saint Martin Coral.png",
            "File:Saint_Martin_Beach.jpg",
            "File:Lalbagh_Fort.jpg",
        ]

        photo = fetch_verified_commons_photo("File:Lalbagh_Fort.jpg", client)
        assert photo.sha256 == hashlib.sha256(png_bytes).hexdigest()
        assert photo.credit.source_page_url == canonical_file_page_url("File:Lalbagh Fort.jpg")
        assert photo.credit.source_page_url.startswith("https://commons.wikimedia.org/wiki/File:")
        assert photo.ext == "png"

        s3 = FakeS3Store()
        place_id = "7a7e1001-0000-4000-8000-000000000001"
        key = build_travel_photo_s3_key(place_id, photo.sha256, photo.ext)
        assert key.startswith(f"places/{place_id}/")
        assert s3.put_if_absent(key, photo.body, photo.mime) is True
        assert s3.put_if_absent(key, photo.body, photo.mime) is False
        assert s3.object_exists(key) is True
        s3.delete_object(key)
        assert s3.object_exists(key) is False


def test_s3_config_loader_fails_fast() -> None:
    with pytest.raises(ConfigError, match="TRAVEL_S3_ENDPOINT"):
        load_s3_config({})
