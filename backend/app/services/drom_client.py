"""Общие правила обращения к auto.drom.ru: честный User-Agent, robots.txt, остановка при отказе.

Используется живым запросом цены из API (drom_live.py) и диагностикой (scripts/debug_drom.py).
"""

from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

import requests

from app.services.drom_parser import BASE_URL

# Название на ASCII: заголовки HTTP не принимают кириллицу.
USER_AGENT = "AutoIntellectStudentProject/1.0 (student project; average car prices)"
MIN_DELAY = 3.0  # секунд между запросами к сайту


class Stopped(Exception):
    """Сайт не хочет, чтобы мы продолжали: останавливаемся и ничего не обходим."""


def load_robots(session: requests.Session, timeout: float = 20) -> RobotFileParser:
    robots = RobotFileParser()
    response = session.get(f"{BASE_URL}/robots.txt", timeout=timeout)
    if response.status_code == 200:
        robots.parse(response.text.splitlines())
    elif response.status_code == 404:
        robots.parse([])  # robots.txt нет — ограничений нет
    else:
        raise Stopped(f"не удалось прочитать robots.txt (ответ {response.status_code})")
    return robots


def fetch(session: requests.Session, url: str, timeout: float = 20) -> str | None:
    """HTML страницы; None, если страницы нет (404)."""
    response = session.get(url, timeout=timeout)
    host = urlparse(response.url).hostname or ""
    if not host.endswith("drom.ru"):
        raise Stopped(f"сайт перенаправил на другой адрес ({host}) — похоже на проверку")
    if response.status_code == 404:
        return None
    if response.status_code in (403, 429, 503):
        raise Stopped(f"сайт отказал в доступе (ответ {response.status_code})")
    if response.status_code != 200:
        raise Stopped(f"неожиданный ответ сайта: {response.status_code}")
    return response.text
