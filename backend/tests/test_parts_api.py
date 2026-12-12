import json
from urllib.parse import parse_qs, urlparse

import pytest
import requests

from app.db.base import Base
from app.services import bibinet_live as live

URL = "/api/parts"


def page(params, price=3500):
    item = {
        "part_class": "new_part",
        "part_title": "Генератор Toyota Camry",
        "url_part": "/new_part/moskva/invnn-1",
        "branch_id": 1,
        "price": price,
        "sp_name": "Denso",
        "oem_code": "AB-102",
    }
    second = dict(
        item,
        price=1500,
        part_class="used_part",
        url_part="/part/samara/invnn-2",
        branch_id=2,
        oem_code=None,
    )
    data = {
        "search": {"params": params},
        "result_search": {
            "count": 200,
            "data": [item, item, second, dict(item, price=0)],
            "company": {"1": {"city": {"name": "Москва"}}, "2": {"city": {"name": "Самара"}}},
        },
    }
    return "window.page_data=" + json.dumps(data)


@pytest.fixture()
def upstream(monkeypatch):
    urls = []

    def fetch(_session, url):
        urls.append(url)
        desc = parse_qs(urlparse(url).query).get("desc", [""])[0]
        if desc:
            return page({"desc": desc}, 3500 + len(urls))
        return page({"mark": 50, "model": 2274, "oem_code": "2630035505"})

    monkeypatch.setattr(live.client, "_fetch", fetch)
    return urls


def test_new_search_always_fetches_current_page(client, auth_headers, upstream):
    assert "parts" not in Base.metadata.tables
    params = {"q": "генератор", "brand": "Toyota", "model": "Camry", "sort": "relevance"}
    for price in (3501, 3502):
        response = client.get(URL, headers=auth_headers, params=params)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        data = response.json()
        assert data["total"] == 2 and data["source_total"] == 200
        assert data["items"][0]["price"] == price
        assert data["items"][0]["oem"] == "AB-102"
        assert data["items"][1]["oem"] == ""
        assert data["source_url"] == upstream[-1]
    assert len(upstream) == 2
    assert parse_qs(urlparse(upstream[0]).query) == {"desc": ["генератор Toyota Camry"]}


@pytest.mark.parametrize("key", ["q", "oem"])
def test_number_and_vehicle(client, auth_headers, upstream, key):
    params = {key: "26300-35505", "brand": "Hyundai", "model": "Solaris"}
    result = client.get(URL, params=params, headers=auth_headers).json()
    assert result["total"] == 2
    assert upstream == ["https://bibinet.ru/part/all/hyundai/solaris/all/oem/2630035505/"]


def test_vin_stays_local(client, auth_headers, upstream):
    vin = "JTDBT923171000000"
    data = client.get(URL, params={"vin": vin, "q": "левая фара"}, headers=auth_headers).json()
    assert data["vin"]["brand"] == "Toyota"
    assert parse_qs(urlparse(upstream[0]).query) == {"desc": ["левая фара Toyota"]}
    assert vin not in data["source_url"]


def test_filters_pagination_and_stable_ids(client, auth_headers, upstream):
    def search(**kwargs):
        return client.get(URL, headers=auth_headers, params={"q": "генератор", **kwargs}).json()

    data = search(offset=1, limit=1)
    assert data["total"] == 2 and len(data["items"]) == 1
    assert data["items"][0]["region"] == "Москва"
    assert search(sort="price_desc")["items"][0]["id"] == data["items"][0]["id"]
    result = search(
        min_price=1200, max_price=2000, region="самара", condition="used", manufacturer="denso"
    )
    assert result["total"] == 1
    assert result["items"][0]["price"] == 1500
    assert search(condition="new", region="Самара")["total"] == 0


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"q": "   "},
        {"region": "Москва"},
        {"oem": "---"},
        {"vin": "invalid"},
        {"vin": "Z94CT41DBGR123456"},
        {"q": "генератор JTDBT923171000000"},
        {"q": "фара", "min_price": 500, "max_price": 100},
        {"oem": "12345", "brand": "../"},
        {"q": "фара", "limit": 101},
        {"q": "фара", "condition": "bad"},
    ],
)
def test_invalid_search_does_not_contact_site(client, auth_headers, upstream, params):
    assert client.get(URL, params=params, headers=auth_headers).status_code == 422
    assert not upstream


def test_model_and_manufacturer_are_search_terms(client, auth_headers, upstream):
    params = {"model": "RAV4", "manufacturer": "Denso"}
    assert client.get(URL, headers=auth_headers, params=params).status_code == 200
    assert parse_qs(urlparse(upstream[0]).query) == {"desc": ["Denso RAV4"]}


def test_requires_auth(client, upstream):
    assert client.get(URL, params={"q": "генератор"}).status_code == 401
    assert not upstream


@pytest.mark.parametrize(
    "error,code",
    [
        (live.Unavailable(), 503),
        (requests.Timeout(), 504),
        (requests.ConnectionError(), 502),
        (live.PageFormatError(), 502),
    ],
)
def test_upstream_errors_are_not_empty_searches(client, auth_headers, monkeypatch, error, code):
    def fail(_query):
        raise error

    monkeypatch.setattr(live.client, "search", fail)
    assert client.get(URL, params={"q": "фара"}, headers=auth_headers).status_code == code


def test_no_hits_and_catalog_fallback(monkeypatch):
    query = live.Search(text="xyz")
    for html in (
        page({}),
        page({"desc": "другое"}),
        None,
        'window.page_data={"search":{"params":{"desc":"xyz"}},"result_search":{"count":0}}',
    ):
        monkeypatch.setattr(live.client, "_fetch", lambda *_, body=html: body)
        assert live.client.search(query).offers == []
