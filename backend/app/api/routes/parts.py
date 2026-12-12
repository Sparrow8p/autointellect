import asyncio
import re
from dataclasses import asdict
from datetime import UTC, datetime
from hashlib import blake2b
from typing import Annotated, Literal

import requests
from fastapi import APIRouter, HTTPException, Query, Response
from starlette.concurrency import run_in_threadpool

from app.api.deps import CurrentUser, DbSession
from app.schemas.part import PartRead, PartSearchResponse, VinResult
from app.services import bibinet_live
from app.services.bibinet_parser import PageFormatError
from app.services.parts import MAX_PRICE, normalize_text, parse_vin

router = APIRouter(prefix="/parts", tags=["parts"])
TextParam = Annotated[str, Query(max_length=100)]


@router.get("", response_model=PartSearchResponse)
async def search_parts(
    _current_user: CurrentUser,
    db: DbSession,
    response: Response,
    q: TextParam = "",
    oem: Annotated[str, Query(max_length=50)] = "",
    vin: Annotated[str, Query(max_length=17)] = "",
    brand: TextParam = "",
    model: TextParam = "",
    min_price: Annotated[int | None, Query(ge=0, le=MAX_PRICE)] = None,
    max_price: Annotated[int | None, Query(ge=0, le=MAX_PRICE)] = None,
    condition: Literal["new", "used"] | None = None,
    region: TextParam = "",
    manufacturer: TextParam = "",
    sort: Literal["price_asc", "price_desc", "relevance"] = "price_asc",
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PartSearchResponse:
    """Живой поиск на Бибинете. Фильтры и пагинация применяются к первой странице."""
    response.headers["Cache-Control"] = "no-store"
    if min_price is not None and max_price is not None and min_price > max_price:
        raise HTTPException(422, "Цена «От» не должна превышать цену «До».")
    q, brand, model, oem = (s.strip() for s in (q, brand, model, oem))
    vin_result = None
    if not vin and re.fullmatch(r"(?=.*\d)[a-zA-Z0-9]{17}", q):
        vin, q = q, ""
    if vin:
        try:
            info = parse_vin(vin)
        except ValueError as exc:
            raise HTTPException(422, "Проверьте VIN. Нужны 17 символов без I, O и Q.") from exc
        vin_result = VinResult(vin=info.vin, brand=info.brand)
        if not info.brand and not brand:
            raise HTTPException(422, "Не удалось определить марку по VIN. Укажите её вручную.")
        if info.brand and brand and normalize_text(info.brand) != normalize_text(brand):
            raise HTTPException(422, "Марка автомобиля не совпадает с маркой по VIN.")
        brand = brand or info.brand
    if not oem and re.fullmatch(r"(?=.*\d.*\d.*\d)[a-zA-Z0-9./-]{3,50}", q):
        oem, q = q, ""

    if manufacturer.strip() and not oem:
        q, manufacturer = " ".join(filter(None, (q, manufacturer.strip()))), ""

    await run_in_threadpool(db.close)
    try:
        search = bibinet_live.Search(q, oem, brand, model)
        result = await asyncio.to_thread(bibinet_live.client.search, search)
    except requests.Timeout as exc:
        raise HTTPException(504, "Бибинет долго не отвечает. Повторите поиск позже.") from exc
    except bibinet_live.Unavailable as exc:
        raise HTTPException(503, "Бибинет временно недоступен. Повторите поиск позже.") from exc
    except (requests.RequestException, PageFormatError) as exc:
        raise HTTPException(502, "Не удалось получить предложения Бибинета.") from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    offers = [
        item
        for item in result.offers
        if (min_price is None or item.price >= min_price)
        and (max_price is None or item.price <= max_price)
        and (not condition or item.condition == condition)
        and (not region or normalize_text(item.region or "") == normalize_text(region))
        and normalize_text(manufacturer) in normalize_text(item.manufacturer or "")
        and (not oem or normalize_text(q) in normalize_text(item.name))
    ]
    if sort != "relevance":
        offers.sort(key=lambda item: item.price, reverse=sort == "price_desc")
    now = datetime.now(UTC)
    return PartSearchResponse(
        total=len(offers),
        source_total=result.total,
        source_url=result.url,
        items=[
            PartRead(
                id=int.from_bytes(blake2b(item.url.encode(), digest_size=6).digest()),
                **asdict(item),
                collected_at=now,
            )
            for item in offers[offset : offset + limit]
        ],
        vin=vin_result,
    )
