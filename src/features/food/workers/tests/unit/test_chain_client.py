"""v0.6 B-6: the chain scrapers' polite client (ADR-F08) and the Google rule (ADR-F07)."""

from itertools import pairwise
from pathlib import Path

import httpx
import pytest

from food_poi_import.chain_scraper import (
    USER_AGENT,
    ChainTimeout,
    FixtureTransport,
    PoliteClient,
    RobotsDisallowed,
    first_party_geo,
    jsonld_nodes,
    locate_chains,
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "chains"


class Site(httpx.BaseTransport):
    """Answers every request with `pages[path]`, or 404, and records (time, path, User-Agent)."""

    def __init__(self, clock, pages: dict[str, tuple[int, str]]) -> None:
        self.clock = clock
        self.pages = pages
        self.seen: list[tuple[float, str, str]] = []

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        self.seen.append((self.clock.now, request.url.path, request.headers["user-agent"]))
        status, body = self.pages.get(request.url.path, (404, ""))
        return httpx.Response(status, text=body, request=request)


class Clock:
    """A monotonic clock that only `sleep` moves."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


def client(site_pages: dict[str, tuple[int, str]], **kwargs) -> tuple[PoliteClient, Site]:
    clock = Clock()
    site = Site(clock, site_pages)
    return PoliteClient(site, sleep=clock.sleep, clock=clock, **kwargs), site


def test_robots_txt_is_read_first_and_requests_to_a_host_are_5_s_apart_with_an_honest_agent():
    polite, site = client({"/robots.txt": (200, "User-agent: *\nAllow: /\n"), "/a": (200, "A"),
                           "/b": (200, "B")})  # fmt: skip

    assert (polite.get("https://chain.test/a"), polite.get("https://chain.test/b")) == ("A", "B")

    assert [path for _, path, _ in site.seen] == ["/robots.txt", "/a", "/b"]
    times = [t for t, _, _ in site.seen]
    assert all(later - earlier >= 5 for earlier, later in pairwise(times))
    assert {agent for _, _, agent in site.seen} == {USER_AGENT}
    assert USER_AGENT == "AparajeyoFoodSync/0.6 (+https://aparajeyo.com)"


def test_a_missing_robots_txt_allows_and_an_unreachable_one_disallows():
    open_site, _ = client({"/a": (200, "A")})
    down_site, _ = client({"/robots.txt": (503, ""), "/a": (200, "A")})

    assert open_site.get("https://chain.test/a") == "A"
    with pytest.raises(RobotsDisallowed):
        down_site.get("https://chain.test/a")


def test_an_adapter_stops_when_its_60_s_budget_is_spent():
    pages = {"/robots.txt": (200, "")} | {f"/{n}": (200, str(n)) for n in range(20)}
    polite, site = client(pages)

    def read_all() -> None:
        for n in range(20):
            polite.get(f"https://chain.test/{n}")

    with pytest.raises(ChainTimeout):
        read_all()

    # robots.txt and 11 pages at 5 s apart fit in 60 s; the next one would not.
    assert len(site.seen) == 12


# A page whose only coordinates are Google's: an embed, links and a JSON-LD geo beside a Google map.
GOOGLE_EMBED_PAGE = (FIXTURES / "google_embed.html").read_text(encoding="utf-8")

FIRST_PARTY_PAGE = """
<script type="application/ld+json">
{"@graph": [{"@type": "Restaurant", "name": "Well Food Agrabad",
             "url": "https://wellfood.test/outlets/agrabad",
             "geo": {"@type": "GeoCoordinates", "latitude": "22.3256", "longitude": "91.8123"}}]}
</script>
"""


def test_a_google_embed_coordinate_is_never_read():
    assert [first_party_geo(node) for node in jsonld_nodes(GOOGLE_EMBED_PAGE)] == [None]


def test_a_first_party_json_ld_geo_is_read():
    nodes = [n for n in jsonld_nodes(FIRST_PARTY_PAGE) if n.get("@type") == "Restaurant"]

    assert [first_party_geo(node) for node in nodes] == [(91.8123, 22.3256)]


def test_without_recorded_pages_or_an_opt_in_the_chains_are_skipped(tmp_path):
    assert locate_chains({}, feeds_dir=tmp_path) is None
    assert locate_chains({"FOOD_CHAINS_LIVE": "0"}, feeds_dir=tmp_path) is None
    live = locate_chains({"FOOD_CHAINS_LIVE": "1", "FOOD_CHAINS": "mr_baker"}, feeds_dir=tmp_path)
    assert live is not None
    assert live.transport is None
    assert [a.feed for a in live.adapters] == ["mr_baker"]
    replay = locate_chains({"FOOD_CHAINS_FIXTURES": str(tmp_path)}, feeds_dir=tmp_path)
    assert replay is not None
    assert replay.transport is not None
    assert isinstance(replay.transport(), FixtureTransport)
    assert len(replay.adapters) == 5


# v0.8 (ADR-F15): what the menu sync needs of the same client.


def test_crawl_delay_longer_than_the_minimum_is_honoured():
    polite, site = client(
        {"/robots.txt": (200, "User-agent: *\nCrawl-delay: 10\n"), "/a": (200, "A"),
         "/b": (200, "B")}, budget_s=900.0)  # fmt: skip

    polite.get("https://menu.test/a")
    polite.get("https://menu.test/b")

    times = [t for t, _, _ in site.seen]
    assert [later - earlier for earlier, later in pairwise(times)] == [10.0, 10.0]


class Redirecting(httpx.BaseTransport):
    """`/menu` on menu.test moves to another host."""

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "menu.test" and request.url.path == "/menu":
            return httpx.Response(
                301, headers={"location": "https://other.test/x"}, request=request
            )
        return httpx.Response(200, text="moved here", request=request)


def test_fetch_reports_the_final_url_after_redirects():
    clock = Clock()
    polite = PoliteClient(Redirecting(), sleep=clock.sleep, clock=clock, budget_s=900.0)

    page = polite.fetch("https://menu.test/menu")

    assert (page.url, page.final_url, page.text) == (
        "https://menu.test/menu",
        "https://other.test/x",
        "moved here",
    )


def test_fixture_transport_serves_a_query_from_its_own_file(tmp_path):
    site = tmp_path / "shop.test"
    site.mkdir()
    (site / "wp-json__wc__store__v1__products@page%3D2%26per_page%3D100").write_text("page 2")
    (site / "wp-json__wc__store__v1__products").write_text("no query")
    http = httpx.Client(transport=FixtureTransport(tmp_path))

    paged = http.get("https://shop.test/wp-json/wc/store/v1/products?page=2&per_page=100")
    bare = http.get("https://shop.test/wp-json/wc/store/v1/products")

    assert (paged.text, bare.text) == ("page 2", "no query")


class Timeouts(httpx.BaseTransport):
    """Records the read timeout of every request."""

    def __init__(self) -> None:
        self.reads: list[float | None] = []

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        self.reads.append(request.extensions["timeout"]["read"])
        return httpx.Response(200, text="", request=request)


def test_one_request_never_waits_longer_than_the_request_cap():
    clock = Clock()
    seen = Timeouts()
    polite = PoliteClient(
        seen, sleep=clock.sleep, clock=clock, budget_s=900.0, request_timeout_s=30.0
    )

    polite.get("https://menu.test/a")

    assert seen.reads == [30.0, 30.0]
