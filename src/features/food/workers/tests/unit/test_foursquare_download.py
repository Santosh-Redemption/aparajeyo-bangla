"""v0.6 B-4: the Foursquare release is about 100 global shards (11 GB). A connection that drops in
the middle of one (production: RemoteProtocolError on shard 54) must not lose the run."""

from collections.abc import Iterator
from pathlib import Path

import httpx
import pyarrow.parquet as pq
import pytest
import respx

from food_poi_import import foursquare_ingest
from food_poi_import.foursquare_ingest import (
    FSQ_RELEASE,
    HF_DATASET,
    HF_TREE_API,
    download_foursquare,
)

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "foursquare" / "fsq_small.parquet"
FOLDER = f"release/dt={FSQ_RELEASE}/places/parquet"
SHARDS = [f"{FOLDER}/places-00000.zstd.parquet", f"{FOLDER}/places-00001.zstd.parquet"]


@pytest.fixture
def data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(foursquare_ingest, "FSQ_CACHE_PATH", tmp_path / "bd_fsq_food.parquet")
    monkeypatch.setattr(foursquare_ingest, "FSQ_NOTICE_PATH", tmp_path / "fsq_NOTICE.txt")
    monkeypatch.setattr(foursquare_ingest, "FSQ_SHARD_DIR", tmp_path / "fsq_shards")
    return tmp_path


class DropsAfter(httpx.SyncByteStream):
    """A body that sends `size` bytes, then loses the connection."""

    def __init__(self, body: bytes, size: int) -> None:
        self.body, self.size = body, size

    def __iter__(self) -> Iterator[bytes]:
        yield self.body[: self.size]
        raise httpx.RemoteProtocolError("peer closed connection without sending complete body")


def mock_release(router: respx.Router) -> None:
    router.get(f"{HF_DATASET}/resolve/main/NOTICE.txt").respond(200, text="Foursquare notice\n")
    router.get(f"{HF_TREE_API}/{FOLDER}").respond(200, json=[{"path": p} for p in SHARDS])


def bangladesh_ids(path: Path) -> list[str]:
    return pq.read_table(path).column("fsq_place_id").to_pylist()


def test_a_shard_whose_connection_drops_is_resumed_where_it_stopped(data_dir: Path):
    body = FIXTURE.read_bytes()
    half = len(body) // 2
    ranges: list[str | None] = []

    def shard(request: httpx.Request) -> httpx.Response:
        ranges.append(request.headers.get("range"))
        if len(ranges) == 1:
            return httpx.Response(200, stream=DropsAfter(body, half))
        return httpx.Response(206, content=body[half:])

    with respx.mock(assert_all_called=True) as router:
        mock_release(router)
        router.get(f"{HF_DATASET}/resolve/main/{SHARDS[0]}").mock(side_effect=shard)
        router.get(f"{HF_DATASET}/resolve/main/{SHARDS[1]}").respond(200, content=body)

        found = download_foursquare("token", FSQ_RELEASE, sleep=lambda _: None)

    assert ranges == [None, f"bytes={half}-"]
    expected = pq.read_table(FIXTURE, filters=[("country", "=", "BD")])
    assert bangladesh_ids(found.path) == expected.column("fsq_place_id").to_pylist() * 2
    assert found.notice == "Foursquare notice\n"


def test_a_run_that_fails_part_way_resumes_at_the_shard_it_stopped_in(data_dir: Path):
    body = FIXTURE.read_bytes()
    with respx.mock() as router:
        mock_release(router)
        first = router.get(f"{HF_DATASET}/resolve/main/{SHARDS[0]}").respond(200, content=body)
        second = router.get(f"{HF_DATASET}/resolve/main/{SHARDS[1]}")
        second.respond(404)  # not retried: only a dropped connection or a busy server is
        with pytest.raises(httpx.HTTPStatusError):
            download_foursquare("token", FSQ_RELEASE, sleep=lambda _: None)

        second.respond(200, content=body)
        found = download_foursquare("token", FSQ_RELEASE, sleep=lambda _: None)

    assert (first.call_count, second.call_count) == (1, 2)
    assert len(bangladesh_ids(found.path)) == 8
    assert not (data_dir / "fsq_shards").exists()
