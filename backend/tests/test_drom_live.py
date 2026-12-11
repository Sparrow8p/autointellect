"""Живой запрос цены на Дроме: сеть и время в тестах не используются."""

import pytest

from app.services import drom_live
from app.services.drom_live import LiveFetcher, make_slug

ROBOTS_OK = "User-agent: *\nAllow: /\n"


class FakeResponse:
    def __init__(self, text="", status_code=200, url="https://auto.drom.ru/x"):
        self.text, self.status_code, self.url = text, status_code, url


class FakeSession:
    pages = None  # функция url -> FakeResponse
    robots = ROBOTS_OK
    requested: list[str] = []

    def __init__(self):
        self.headers = {}

    def get(self, url, timeout=None):
        FakeSession.requested.append(url)
        if url.endswith("/robots.txt"):
            return FakeResponse(FakeSession.robots)
        return FakeSession.pages(url)


class Clock:
    """Время, которое идёт только когда fetcher «спит»."""

    def __init__(self):
        self.now = 1000.0
        self.sleeps = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


def card(year, mileage, price):
    return (
        f'<a><span data-ftid="bull_title">Toyota Camry, {year}</span><div>{mileage} км</div>'
        f'<span data-ftid="bull_price">{price}</span></a>'
    )


def good_page(year=2018):
    cards = [card(year, 80_000 + i * 1000, 1_500_000 + i * 10_000) for i in range(4)]
    return f"<html><body>{''.join(cards)}</body></html>"


@pytest.fixture()
def clock():
    return Clock()


@pytest.fixture()
def fetcher(clock, monkeypatch):
    FakeSession.requested = []
    FakeSession.robots = ROBOTS_OK
    FakeSession.pages = lambda url: FakeResponse(good_page())
    monkeypatch.setattr(drom_live.requests, "Session", FakeSession)
    return LiveFetcher(clock=clock, sleep=clock.sleep)


def page_requests():
    return [u for u in FakeSession.requested if not u.endswith("/robots.txt")]


def test_returns_median_rows(fetcher):
    [row] = fetcher.fetch_year("Toyota", "Camry", 2018)
    assert (row.year, row.mileage_band, row.samples) == (2018, 50_000, 4)
    assert row.price == 1_515_000  # медиана 1 500 000, 1 510 000, 1 520 000, 1 530 000
    assert page_requests() == ["https://auto.drom.ru/toyota/camry/?minyear=2018&maxyear=2018"]


def test_other_years_in_the_page_are_ignored(fetcher):
    FakeSession.pages = lambda url: FakeResponse(good_page(2015))
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []


def test_pause_between_requests_to_the_site(fetcher, clock):
    fetcher.fetch_year("Toyota", "Camry", 2018)
    # robots.txt и страница: между ними не меньше 3 секунд
    assert clock.sleeps and min(clock.sleeps) > 0
    assert sum(clock.sleeps) >= drom_live.MIN_DELAY
    clock.sleeps.clear()
    fetcher.fetch_year("Toyota", "Camry", 2017)  # ещё один запрос сразу следом
    assert sum(clock.sleeps) >= drom_live.MIN_DELAY - 0.001


def test_robots_txt_is_read_once_per_hour(fetcher, clock):
    fetcher.fetch_year("Toyota", "Camry", 2018)
    fetcher.fetch_year("Toyota", "Camry", 2017)
    robots_requests = [u for u in FakeSession.requested if u.endswith("/robots.txt")]
    assert len(robots_requests) == 1
    clock.now += drom_live.ROBOTS_TTL + 1
    fetcher.fetch_year("Toyota", "Camry", 2016)
    robots_requests = [u for u in FakeSession.requested if u.endswith("/robots.txt")]
    assert len(robots_requests) == 2


@pytest.mark.parametrize("status", [403, 429, 503, 500])
def test_refusal_stops_live_requests_for_a_while(fetcher, clock, status):
    FakeSession.pages = lambda url: FakeResponse("", status_code=status)
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []
    assert len(page_requests()) == 1
    # Пока действует пауза после отказа, на сайт больше не ходим — ни за этим авто, ни за другим.
    assert fetcher.fetch_year("Toyota", "Camry", 2017) == []
    assert fetcher.fetch_year("Kia", "Rio", 2018) == []
    assert len(page_requests()) == 1
    clock.now += drom_live.BLOCKED_TTL + 1
    FakeSession.pages = lambda url: FakeResponse(good_page())
    assert fetcher.fetch_year("Toyota", "Camry", 2018) != []


def test_captcha_page_stops_without_trying_to_bypass(fetcher):
    FakeSession.pages = lambda url: FakeResponse("<html>Подтвердите, что вы не робот</html>")
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []
    assert fetcher.fetch_year("Kia", "Rio", 2018) == []
    assert len(page_requests()) == 1


def test_redirect_to_another_site_stops(fetcher):
    FakeSession.pages = lambda url: FakeResponse("ok", url="https://example.com/check")
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []
    assert fetcher.fetch_year("Kia", "Rio", 2018) == []
    assert len(page_requests()) == 1


def test_robots_txt_forbids(fetcher):
    FakeSession.robots = "User-agent: *\nDisallow: /\n"
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []
    assert page_requests() == []


def test_network_error_is_not_raised(fetcher, monkeypatch):
    def boom(url):
        raise drom_live.requests.ConnectionError("нет сети")

    FakeSession.pages = boom
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []


def test_answer_is_remembered_in_memory_for_three_hours(fetcher, clock):
    assert fetcher.fetch_year("Toyota", "Camry", 2018) != []
    assert fetcher.fetch_year("Toyota", "Camry", 2018) != []
    assert len(page_requests()) == 1  # второй раз сайт не спрашивали
    fetcher.fetch_year("Toyota", "Camry", 2017)  # другой год — отдельная страница
    assert len(page_requests()) == 2
    clock.now += drom_live.CACHE_TTL + 1
    fetcher.fetch_year("Toyota", "Camry", 2018)  # срок вышел — цены обновились
    assert len(page_requests()) == 3


def test_no_data_is_remembered_too(fetcher):
    FakeSession.pages = lambda url: FakeResponse("<html>нет объявлений</html>")
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []
    assert len(page_requests()) == 1


def test_refusal_is_not_remembered_as_no_data(fetcher, clock):
    FakeSession.pages = lambda url: FakeResponse("", status_code=429)
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []
    clock.now += drom_live.BLOCKED_TTL + 1
    FakeSession.pages = lambda url: FakeResponse(good_page())
    assert fetcher.fetch_year("Toyota", "Camry", 2018) != []


def test_cache_does_not_grow_without_limit(fetcher, monkeypatch):
    monkeypatch.setattr(drom_live, "MAX_CACHE", 3)
    for year in range(2010, 2016):
        fetcher.fetch_year("Toyota", "Camry", year)
    assert len(fetcher._cache) == 3


def test_404_is_no_data_not_a_block(fetcher):
    FakeSession.pages = lambda url: FakeResponse("", status_code=404)
    assert fetcher.fetch_year("Toyota", "Camry", 2018) == []
    FakeSession.pages = lambda url: FakeResponse(good_page())
    assert fetcher.fetch_year("Toyota", "Corolla", 2018) != []  # 404 не блокирует остальные запросы
    assert len(page_requests()) == 2


def test_name_that_cannot_be_a_slug_is_not_sent_to_the_site(fetcher):
    assert fetcher.fetch_year("Лада", "Гранта", 2018) == []
    assert FakeSession.requested == []


@pytest.mark.parametrize(
    ("brand", "model", "brand_slug", "model_slug"),
    [
        ("Toyota", "Land Cruiser Prado", "toyota", "land_cruiser_prado"),
        ("Lada (ВАЗ)", "Granta", "lada", "granta"),
        ("Nissan", "X-Trail", "nissan", "x-trail"),
        ("Mazda", "3", "mazda", "mazda3"),
        ("BMW", "3 Series", "bmw", "3-series"),
        ("Mercedes-Benz", "C-Class", "mercedes-benz", "c-class"),
        ("Chery", "Tiggo 7 Pro", "chery", "tiggo_7_pro"),
    ],
)
def test_slugs(brand, model, brand_slug, model_slug):
    car = make_slug(brand, model)
    assert (car.brand_slug, car.model_slug) == (brand_slug, model_slug)
    assert (car.brand, car.model) == (brand, model)


def test_cyrillic_only_name_has_no_slug():
    assert make_slug("Лада", "Гранта") is None


# --- find_price: нужный год, потом соседние ---


def pages_by_year(pages):
    """Дром отдаёт для каждого года свою страницу; для остальных лет — пустую."""

    def respond(url):
        year = int(url.split("minyear=")[1].split("&")[0])
        return FakeResponse(pages.get(year, "<html>нет объявлений</html>"))

    return respond


def test_find_price_exact_year(fetcher):
    price, exact = fetcher.find_price("Toyota", "Camry", 2018, 85_000)
    assert (price.year, price.price, exact) == (2018, 1_515_000, True)
    assert len(page_requests()) == 1  # соседние годы не запрашивались


def test_find_price_takes_nearest_year_and_marks_it(fetcher):
    FakeSession.pages = pages_by_year({2017: good_page(2017)})
    price, exact = fetcher.find_price("Toyota", "Camry", 2018, 85_000)
    assert (price.year, exact) == (2017, False)
    assert [u.split("minyear=")[1][:4] for u in page_requests()] == ["2018", "2017"]


def test_find_price_looks_up_to_two_years_away(fetcher):
    FakeSession.pages = pages_by_year({2020: good_page(2020)})
    price, exact = fetcher.find_price("Toyota", "Camry", 2018, 85_000)
    assert (price.year, exact) == (2020, False)
    assert [u.split("minyear=")[1][:4] for u in page_requests()] == [
        "2018",
        "2017",
        "2019",
        "2016",
        "2020",
    ]


def test_find_price_gives_up_beyond_two_years(fetcher):
    FakeSession.pages = pages_by_year({2021: good_page(2021)})
    assert fetcher.find_price("Toyota", "Camry", 2018, 85_000) is None
    assert len(page_requests()) == 5  # 2018, 2017, 2019, 2016, 2020


def test_find_price_needs_the_same_mileage_band(fetcher):
    # В странице есть цены только для корзины 50 000–99 999; для пробега 10 000 цены нет.
    assert fetcher.find_price("Toyota", "Camry", 2018, 10_000) is None


def test_find_price_stops_when_site_refuses(fetcher):
    FakeSession.pages = lambda url: FakeResponse("", status_code=429)
    assert fetcher.find_price("Toyota", "Camry", 2018, 85_000) is None
    assert len(page_requests()) == 1  # на соседние годы после отказа не идём


def test_find_price_stops_when_time_budget_is_spent(fetcher, clock, monkeypatch):
    monkeypatch.setattr(drom_live, "TOTAL_BUDGET", 5)
    FakeSession.pages = pages_by_year({})
    assert fetcher.find_price("Toyota", "Camry", 2018, 85_000) is None
    assert len(page_requests()) < 5  # каждая страница тянет за собой паузу 3 секунды


def test_find_price_second_call_uses_memory(fetcher):
    fetcher.find_price("Toyota", "Camry", 2018, 85_000)
    fetcher.find_price("Toyota", "Camry", 2018, 85_000)
    assert len(page_requests()) == 1


def test_year_candidates_skip_future_years():
    from datetime import date

    next_year = date.today().year + 1
    assert drom_live.year_candidates(next_year) == [next_year, next_year - 1, next_year - 2]
