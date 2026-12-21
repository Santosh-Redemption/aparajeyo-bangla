"""What every reader shares: a client that keeps to the approved host, and the reader error."""

from __future__ import annotations

from food_menu_sync.hosts import normalise_host
from food_poi_import.chain_scraper import FetchedPage, PoliteClient


class MenuReadError(RuntimeError):
    """The source cannot be read this run: its last good menu stays (spec §6.3)."""


class OffHostRedirect(MenuReadError):
    """A page moved to a host other than the approved one: a taken-over or moved site."""


class ApprovedClient:
    """The source's PoliteClient, refusing any page that ends on another host."""

    def __init__(self, client: PoliteClient, host: str) -> None:
        self._client = client
        self._host = normalise_host(host)

    def fetch(self, url: str) -> FetchedPage:
        page = self._client.fetch(url)
        if normalise_host(page.final_url) != self._host:
            raise OffHostRedirect(f"{url} ended on {normalise_host(page.final_url)}")
        return page
