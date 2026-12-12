"""Поиск по публичным страницам Бибинета. Предложения существуют только во время запроса."""

import re
import threading
import time
from dataclasses import dataclass
from urllib.parse import urlencode, urljoin
from urllib.robotparser import RobotFileParser

import requests

from app.services.bibinet_parser import (
    BASE_URL,
    PageFormatError,
    build_url,
    extract_page_data,
    offers_from_result,
)
from app.services.parts import Offer, normalize_oem, normalize_text

USER_AGENT = "AutoIntellectStudentProject/1.0 (student project; parts search)"
MIN_DELAY = 3.0


class Unavailable(Exception):
    """Источник ограничил доступ или занят."""


@dataclass(frozen=True)
class Search:
    text: str = ""
    oem: str = ""
    brand: str = ""
    model: str = ""

    def __post_init__(self):
        if not any((self.text, self.oem, self.brand, self.model)):
            raise ValueError("Укажите деталь, артикул, марку или модель.")
        if self.oem and (
            not normalize_oem(self.oem) or not re.fullmatch(r"[a-zA-Z0-9./\s-]+", self.oem)
        ):
            raise ValueError("Проверьте артикул детали.")
        if self.oem and self.model and not self.brand:
            raise ValueError("Для поиска по артикулу и модели укажите марку.")
        for field in (self.text, self.brand, self.model, self.oem):
            if re.search(r"\b(?=[a-z0-9]*\d)[a-z0-9]{17}\b", field, re.I | re.ASCII):
                raise ValueError("Введите VIN отдельно от названия детали.")
            if field and not any(c.isalnum() for c in field):
                raise ValueError("Проверьте параметры поиска.")

    @property
    def description(self) -> str:
        # Полнотекстовый поиск принимает произвольные фразы, включая сторону и тип детали.
        brand = "Lada" if self.brand == "Lada (ВАЗ)" else self.brand
        return " ".join(filter(None, (self.text, brand, self.model)))

    @property
    def url(self) -> str:
        if not self.oem:
            return f"{BASE_URL}/part/?" + urlencode({"desc": self.description})
        brand = _slug(self.brand) if self.brand else "all"
        model = _slug(self.model) if self.model else "all"
        return build_url(self.oem, brand, model)

    def matches(self, params: dict) -> bool:
        if not self.oem:
            return normalize_text(str(params.get("desc", ""))) == normalize_text(self.description)
        return (
            normalize_oem(str(params.get("oem_code", ""))) == normalize_oem(self.oem)
            and (not self.brand or bool(params.get("mark")))
            and (not self.model or bool(params.get("model")))
        )


def _slug(value: str) -> str:
    name = {
        "lada (ваз)": "lada",
        "лада": "lada",
        "ваз": "lada",
        "тойота": "toyota",
        "киа": "kia",
        "хендай": "hyundai",
        "хундай": "hyundai",
        "камри": "camry",
        "солярис": "solaris",
        "рио": "rio",
    }.get(value.lower(), value.lower())
    slug = re.sub(r"[\s_-]+", "-", name)
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug) or slug == "all":
        raise ValueError("Для поиска по артикулу укажите марку и модель латиницей.")
    return slug


@dataclass(frozen=True)
class Results:
    offers: list[Offer]
    total: int
    url: str | None


class Bibinet:
    def __init__(self):
        self.lock = threading.Lock()
        self.next_request = 0.0
        self.robots = None
        self.expires = 0.0

    def _get(self, session: requests.Session, url: str) -> requests.Response:
        time.sleep(max(0, self.next_request - time.monotonic()))
        self.next_request = time.monotonic() + MIN_DELAY
        response = session.get(url, timeout=(4, 12), allow_redirects=False)
        if response.status_code in (401, 403, 429, 503):
            self.next_request = time.monotonic() + 60
            raise Unavailable
        return response

    def _fetch(self, session: requests.Session, url: str) -> str | None:
        if self.robots is None or self.expires <= time.monotonic():
            r = self._get(session, BASE_URL + "/robots.txt")
            if r.status_code not in (200, 404):
                raise Unavailable
            robots = RobotFileParser()
            robots.parse(r.text.splitlines() if r.status_code == 200 else [])
            self.robots = robots
            self.expires = time.monotonic() + 3600
        if not self.robots.can_fetch(USER_AGENT, url):
            raise Unavailable
        page = self._get(session, url)
        if page.status_code == 404:
            return None
        if page.is_redirect and urljoin(url, page.headers["Location"]) == BASE_URL + "/part/":
            return None
        if page.status_code != 200:
            raise Unavailable
        return page.text

    def search(self, query: Search) -> Results:
        url = query.url
        if not self.lock.acquire(timeout=6):
            raise Unavailable
        try:
            if self.next_request - time.monotonic() > MIN_DELAY:
                raise Unavailable
            with requests.Session() as session:
                session.headers["User-Agent"] = USER_AGENT
                html = self._fetch(session, url)
        finally:
            self.lock.release()
        if html is None:
            return Results([], 0, None)
        data = extract_page_data(html)
        search = data.get("search")
        params = search.get("params") if isinstance(search, dict) else None
        if not isinstance(params, dict):
            raise PageFormatError("нет параметров поиска")
        # Вместо ошибки Бибинет иногда возвращает общую витрину с HTTP 200.
        if not query.matches(params):
            return Results([], 0, None)
        result = data["result_search"]
        count = result.get("count")
        if not isinstance(count, int) or count < 0:
            raise PageFormatError("неизвестный формат количества предложений")
        return Results(offers_from_result(result), count, url)


client = Bibinet()
