from __future__ import annotations

import pytest

import weather_sync as ws


@pytest.fixture(scope="session")
def districts() -> list[ws.District]:
    return ws.load_districts()


@pytest.fixture(scope="session")
def by_name(districts: list[ws.District]) -> dict[str, ws.District]:
    return {d.name_en: d for d in districts}
