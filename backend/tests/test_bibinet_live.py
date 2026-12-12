import pytest
import requests

from app.services import bibinet_live as live


def mock_site(monkeypatch, *replies):
    calls = []
    responses = iter(replies)

    def get(session, url, *, timeout, allow_redirects):
        assert timeout and not allow_redirects
        assert session.headers["User-Agent"] == live.USER_AGENT
        calls.append(url)
        status, body = next(responses)
        response = requests.Response()
        response.status_code = status
        response._content = body.encode()
        if status == 302:
            response.headers["Location"] = body
        return response

    monkeypatch.setattr(requests.Session, "get", get)
    monkeypatch.setattr(live, "MIN_DELAY", 0)
    return calls


def test_only_site_rules_are_cached(monkeypatch):
    empty = (
        200,
        'window.page_data={"search":{"params":{"desc":"abc"}},"result_search":{"count":0}}',
    )
    calls = mock_site(monkeypatch, (404, ""), empty, empty)
    client = live.Bibinet()
    query = live.Search(text="abc")
    for _ in range(2):
        assert client.search(query).offers == []
    assert calls == [live.BASE_URL + "/robots.txt", query.url, query.url]


def test_robots_refusal_stops_before_search(monkeypatch):
    calls = mock_site(monkeypatch, (200, "User-agent: *\nDisallow: /part/"))
    with pytest.raises(live.Unavailable):
        live.Bibinet().search(live.Search(text="abc"))
    assert len(calls) == 1


@pytest.mark.parametrize("reply", [(403, ""), (429, ""), (302, "https://example.org/")])
def test_refusal_or_redirect_is_not_followed(monkeypatch, reply):
    calls = mock_site(monkeypatch, (404, ""), reply)
    with pytest.raises(live.Unavailable):
        live.Bibinet().search(live.Search(text="abc"))
    assert len(calls) == 2


def test_redirect_to_catalog_is_empty(monkeypatch):
    mock_site(monkeypatch, (404, ""), (302, "/part/"))
    assert not live.Bibinet().search(live.Search(oem="55555")).offers


def test_text_cannot_change_search_arguments():
    query = live.Search(text="фара &city=1 /? #")
    assert query.url == (
        "https://bibinet.ru/part/?desc=%D1%84%D0%B0%D1%80%D0%B0+%26city%3D1+%2F%3F+%23"
    )
