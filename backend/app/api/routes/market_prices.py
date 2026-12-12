import asyncio
from datetime import date
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.deps import CurrentUser, DbSession
from app.core.config import get_settings
from app.models import Brand, CarModel
from app.schemas.market_price import MarketPriceResponse
from app.services import drom_live
from app.services.market_prices import BAND_SIZE, MAX_BAND

router = APIRouter(prefix="/market-prices", tags=["market-prices"])


def _in_reference(db: Session, brand: str, model: str) -> bool:
    """Марка и модель есть в справочнике: на произвольные названия Дром не спрашиваем."""
    found = db.scalar(
        select(CarModel.id)
        .join(Brand, Brand.id == CarModel.brand_id)
        .where(Brand.name == brand, CarModel.name == model)
    )
    return found is not None


@router.get("", response_model=MarketPriceResponse)
async def market_price(
    _current_user: CurrentUser,
    db: DbSession,
    brand: Annotated[str, Query(min_length=1, max_length=100)],
    model: Annotated[str, Query(min_length=1, max_length=100)],
    year: Annotated[int, Query(ge=1950, le=date.today().year + 1)],
    mileage: Annotated[int, Query(ge=0, le=2_000_000)],
) -> MarketPriceResponse:
    """Рыночная цена для автозаполнения поля «цена авто», берётся с auto.drom.ru.

    Цена считается по свежим объявлениям Дрома: медиана по той же корзине пробега (по 50 000 км).
    Если для нужного года объявлений мало, берётся ближайший год, но не дальше 2 лет
    (тогда `exact_year=false`). Ответ Дрома 3 часа хранится в памяти сервера, поэтому повторный
    запрос по тому же авто мгновенный, а первый занимает несколько секунд (до ~30 в худшем случае).
    Запрос делается только для марок и моделей из справочника. В базу ничего не пишется.
    Если данных нет — 404, поле на фронте просто остаётся пустым.
    """
    picked = None
    if get_settings().drom_live_enabled and await run_in_threadpool(
        _in_reference, db, brand, model
    ):
        # Не держим соединение с БД во время ожидания Дрома. Медленный сетевой запрос
        # выполняется вне цикла событий и пула AnyIO, обслуживающего расчёты и авторизацию.
        await run_in_threadpool(db.close)
        picked = await asyncio.to_thread(drom_live.fetcher.find_price, brand, model, year, mileage)
    if picked is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="No market price for this car"
        )
    row, exact_year = picked
    return MarketPriceResponse(
        price=int(row.price),
        samples=row.samples,
        year=row.year,
        exact_year=exact_year,
        mileage_from=row.mileage_band,
        mileage_to=None if row.mileage_band >= MAX_BAND else row.mileage_band + BAND_SIZE - 1,
        source=drom_live.SOURCE,
        collected_at=row.collected_at,
    )
