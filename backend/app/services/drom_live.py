"""Цена авто с auto.drom.ru прямо в запросе, без базы.

Для марки, модели и года берётся одна страница списка объявлений (около 20 штук), из неё считаются
медианы по корзинам пробега. Если для нужного года и корзины данных мало (меньше 3 объявлений),
спрашиваем соседние годы: сначала год-1 и год+1, потом год-2 и год+2.

Правила те же, что были у скрипта сбора: честный User-Agent, robots.txt, пауза не меньше 3 секунд
между запросами к сайту (общая для всех пользователей), остановка при капче или отказе без обхода.

Чтобы не нагружать сайт и не ждать зря:
  * результат по каждому (марка, модель, год) хранится в памяти сервера 3 часа, в том числе
    «данных нет»; в базу ничего не пишется, после перезапуска сервера память пустая;
  * запросы к Дрому идут по одному (общий замок), долго ждать очереди не будем;
  * если сайт отказал или недоступен, живые запросы приостанавливаются на 30 минут (сеть: 1 минута).
"""

import logging
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from urllib.robotparser import RobotFileParser

import requests

from app.services.drom_client import (
    MIN_DELAY,
    USER_AGENT,
    Stopped,
    fetch,
    load_robots,
)
from app.services.drom_parser import CarSlug, build_url, looks_like_captcha, parse_listings
from app.services.market_prices import MAX_YEAR_GAP, aggregate, pick_price

log = logging.getLogger(__name__)

REQUEST_TIMEOUT = 8  # секунд на один ответ сайта
LOCK_WAIT = 10  # секунд ждём своей очереди, потом отвечаем «данных нет»
CACHE_TTL = 3 * 3600  # как долго помним ответ Дрома (и «данных нет»)
MAX_CACHE = 1000  # записей в памяти
TOTAL_BUDGET = 25  # секунд на все страницы одного запроса
SOURCE = "drom"
BLOCKED_TTL = 30 * 60
NETWORK_ERROR_TTL = 60
ROBOTS_TTL = 3600

# Названия в справочнике и в адресах Дрома не всегда совпадают. Остальное — по правилу
# «строчные буквы, пробел → подчёркивание» (Land Cruiser Prado → land_cruiser_prado).
# Слаги составлены по правилам адресов Дрома и не проверялись на каждой модели: если адрес
# не найдётся (404), цены просто не будет.
BRAND_SLUGS = {"Lada (ВАЗ)": "lada"}
MODEL_SLUGS = {
    ("Mazda", "3"): "mazda3",
    ("Mazda", "6"): "mazda6",
    ("BMW", "3 Series"): "3-series",
    ("BMW", "5 Series"): "5-series",
}


def _slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9_-]", "", text.lower().replace(" ", "_"))


def make_slug(brand: str, model: str) -> CarSlug | None:
    """Слаг для адреса Дрома или None, если по названию его не составить (например, кириллица)."""
    brand_slug = BRAND_SLUGS.get(brand) or _slugify(brand)
    model_slug = MODEL_SLUGS.get((brand, model)) or _slugify(model)
    if not brand_slug or not model_slug:
        return None
    return CarSlug(brand, model, brand_slug, model_slug)


@dataclass(frozen=True)
class LivePrice:
    """Медианная цена по году и корзине пробега, полученная с Дрома."""

    year: int
    mileage_band: int
    price: int
    samples: int
    collected_at: datetime


def year_candidates(year: int) -> list[int]:
    """Года по порядку: нужный, потом соседние (год-1, год+1, год-2, год+2), не из будущего."""
    years = [year]
    for gap in range(1, MAX_YEAR_GAP + 1):
        years += [year - gap, year + gap]
    last = date.today().year + 1
    return [y for y in years if 1950 <= y <= last]


class LiveFetcher:
    def __init__(
        self,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self._clock = clock
        self._sleep = sleep
        self._lock = threading.Lock()  # к Дрому ходит один запрос за раз
        self._state = threading.Lock()  # защищает поля ниже
        self._last_request = float("-inf")
        self._blocked_until = float("-inf")
        self._cache: dict[tuple[str, str, int], tuple[float, list[LivePrice]]] = {}
        self._robots: RobotFileParser | None = None
        self._robots_until = float("-inf")

    def find_price(
        self, brand: str, model: str, year: int, mileage: int
    ) -> tuple[LivePrice, bool] | None:
        """Цена для авто и признак «год точный»; None, если цену получить не вышло."""
        started = self._clock()
        rows: list[LivePrice] = []
        for candidate in year_candidates(year):
            rows += self.fetch_year(brand, model, candidate)
            picked = pick_price(rows, year, mileage)
            if picked is not None:
                return picked
            if self._is_blocked() or self._clock() - started > TOTAL_BUDGET:
                break
        return None

    def fetch_year(self, brand: str, model: str, year: int) -> list[LivePrice]:
        """Строки цен (по корзинам пробега) для одного года; пустой список, если цен нет."""
        car = make_slug(brand, model)
        if car is None:
            return []
        key = (brand, model, year)
        cached = self._cached(key)
        if cached is not None:
            return cached
        if self._is_blocked():
            return []
        if not self._lock.acquire(timeout=LOCK_WAIT):
            log.warning("Дром: слишком длинная очередь, цена %s %s %s не запрошена", *key)
            return []
        try:
            # Пока ждали очередь, другой запрос мог уже получить эту страницу.
            cached = self._cached(key)
            if cached is not None:
                return cached
            if self._is_blocked():
                return []
            return self._fetch_locked(car, year, key)
        finally:
            self._lock.release()

    def _cached(self, key: tuple[str, str, int]) -> list[LivePrice] | None:
        with self._state:
            entry = self._cache.get(key)
            if entry is not None and self._clock() < entry[0]:
                return entry[1]
            return None

    def _remember(self, key: tuple[str, str, int], rows: list[LivePrice]) -> None:
        with self._state:
            now = self._clock()
            if len(self._cache) >= MAX_CACHE:
                for old in [k for k, (until, _) in self._cache.items() if until <= now]:
                    del self._cache[old]
            if len(self._cache) >= MAX_CACHE:
                del self._cache[next(iter(self._cache))]  # самая старая запись
            self._cache[key] = (now + CACHE_TTL, rows)

    def _is_blocked(self) -> bool:
        with self._state:
            return self._clock() < self._blocked_until

    def _block(self, seconds: float) -> None:
        with self._state:
            self._blocked_until = self._clock() + seconds

    def _throttle(self) -> None:
        """Пауза до 3 секунд после предыдущего запроса к сайту (от любого пользователя)."""
        wait = self._last_request + MIN_DELAY - self._clock()
        if wait > 0:
            self._sleep(wait)
        self._last_request = self._clock()

    def _get_robots(self, session: requests.Session) -> RobotFileParser:
        if self._robots is None or self._clock() >= self._robots_until:
            self._throttle()
            self._robots = load_robots(session, timeout=REQUEST_TIMEOUT)
            self._robots_until = self._clock() + ROBOTS_TTL
        return self._robots

    def _fetch_locked(self, car: CarSlug, year: int, key: tuple[str, str, int]) -> list[LivePrice]:
        session = requests.Session()
        session.headers["User-Agent"] = USER_AGENT
        try:
            robots = self._get_robots(session)
            url = build_url(car, year)
            if not robots.can_fetch(USER_AGENT, url):
                raise Stopped(f"robots.txt не разрешает заходить на {url}")
            self._throttle()
            html = fetch(session, url, timeout=REQUEST_TIMEOUT)
            listings = [] if html is None else parse_listings(html)
            if html is not None and not listings and looks_like_captcha(html):
                raise Stopped("сайт показал капчу")
        except Stopped as stop:
            log.warning("Дром: живой запрос остановлен: %s. Обход защиты не выполняется.", stop)
            self._block(BLOCKED_TTL)
            return []
        except requests.RequestException as error:
            log.warning("Дром: ошибка сети: %s", error)
            self._block(NETWORK_ERROR_TTL)
            return []

        collected_at = datetime.now(UTC)
        rows = [
            LivePrice(a.year, a.mileage_band, a.price, a.samples, collected_at)
            for a in aggregate(item for item in listings if item.year == year)
        ]
        self._remember(key, rows)
        return rows


fetcher = LiveFetcher()
