"""GET /api/market-prices: на Дром не ходим, вместо него подставляется заготовленный ответ."""

from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

from app.api.routes import market_prices as route
from app.services.drom_live import LivePrice

URL = "/api/market-prices"
COLLECTED = datetime(2026, 12, 8, 12, 0, tzinfo=UTC)


class FakeFetcher:
    """Вместо LiveFetcher: отдаёт заготовленную цену и запоминает вопросы."""

    def __init__(self, answer):
        self.answer, self.calls = answer, []

    def find_price(self, brand, model, year, mileage):
        self.calls.append((brand, model, year, mileage))
        return self.answer


def price(year=2018, band=50_000, value=800_000, samples=12):
    return LivePrice(year, band, value, samples, COLLECTED)


@pytest.fixture()
def drom(monkeypatch):
    """drom(answer) подменяет Дром ответом (цена и признак «год точный») или None."""

    def install(answer, enabled=True):
        fetcher = FakeFetcher(answer)
        monkeypatch.setattr(route.drom_live, "fetcher", fetcher)
        monkeypatch.setattr(
            route, "get_settings", lambda: SimpleNamespace(drom_live_enabled=enabled)
        )
        return fetcher

    return install


def ask(client, headers, brand="Hyundai", model="Solaris", year=2018, mileage=85_000):
    params = {"brand": brand, "model": model, "year": year, "mileage": mileage}
    return client.get(URL, params=params, headers=headers)


def test_exact_match(client, auth_headers, drom):
    fetcher = drom((price(), True))
    response = ask(client, auth_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["price"] == 800_000
    assert body["samples"] == 12
    assert body["year"] == 2018
    assert body["exact_year"] is True
    assert (body["mileage_from"], body["mileage_to"]) == (50_000, 99_999)
    assert body["source"] == "drom"
    assert body["collected_at"].startswith("2026-12-08T12:00:00")
    assert fetcher.calls == [("Hyundai", "Solaris", 2018, 85_000)]


def test_nearest_year_is_marked_as_approximate(client, auth_headers, drom):
    drom((price(year=2017, value=700_000), False))
    body = ask(client, auth_headers).json()
    assert (body["year"], body["exact_year"], body["price"]) == (2017, False, 700_000)


def test_open_ended_last_band(client, auth_headers, drom):
    drom((price(band=250_000), True))
    body = ask(client, auth_headers, mileage=400_000).json()
    assert (body["mileage_from"], body["mileage_to"]) == (250_000, None)


def test_no_data_is_404(client, auth_headers, drom):
    drom(None)
    response = ask(client, auth_headers)
    assert response.status_code == 404
    assert response.json()["detail"] == "No market price for this car"


def test_live_fetch_only_for_cars_from_reference(client, auth_headers, drom):
    fetcher = drom((price(), True))
    assert ask(client, auth_headers, model="Не существует").status_code == 404
    assert ask(client, auth_headers, brand="Не существует").status_code == 404
    assert fetcher.calls == []


def test_can_be_switched_off(client, auth_headers, drom):
    fetcher = drom((price(), True), enabled=False)
    assert ask(client, auth_headers).status_code == 404
    assert fetcher.calls == []


def test_cyrillic_brand_name(client, auth_headers, drom):
    fetcher = drom((price(year=2020), True))
    response = ask(
        client, auth_headers, brand="Lada (ВАЗ)", model="Granta", year=2020, mileage=10_000
    )
    assert response.status_code == 200
    assert fetcher.calls == [("Lada (ВАЗ)", "Granta", 2020, 10_000)]


def test_requires_token(client):
    response = client.get(URL, params={"brand": "Kia", "model": "Rio", "year": 2018, "mileage": 1})
    assert response.status_code == 401


@pytest.mark.parametrize(
    "params",
    [
        {"brand": "Kia", "model": "Rio", "year": 2018},  # нет пробега
        {"brand": "Kia", "model": "Rio", "year": 2018, "mileage": -1},
        {"brand": "Kia", "model": "Rio", "year": 1900, "mileage": 1},
        {"brand": "", "model": "Rio", "year": 2018, "mileage": 1},
    ],
)
def test_invalid_query_is_rejected(client, auth_headers, drom, params):
    fetcher = drom((price(), True))
    assert client.get(URL, params=params, headers=auth_headers).status_code == 422
    assert fetcher.calls == []
