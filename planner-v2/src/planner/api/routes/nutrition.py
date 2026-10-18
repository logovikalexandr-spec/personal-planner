from __future__ import annotations

from datetime import date as date_cls
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from planner.api.auth import TelegramUser, require_owner
from planner.api.deps import get_db
from planner.api.schemas import (
    DayOut,
    DaySummaryOut,
    DayTotalsOut,
    MealCreateIn,
    MealGramsIn,
    MealManualIn,
    MealOut,
    MealParseIn,
    MealParseOut,
    MealQueueOut,
    MealSeenIn,
    MealStatusIn,
    MealTieIn,
    MealUpdateIn,
    NutritionTargetIn,
    NutritionTargetOut,
)
from planner.config import Settings, get_settings
from planner.services import aura
from planner.services import nutrition as svc

router = APIRouter(prefix="/api")
Owner = Annotated[TelegramUser, Depends(require_owner)]
Db = Annotated[AsyncSession, Depends(get_db)]
Conf = Annotated[Settings, Depends(get_settings)]

_ZERO_TARGET = NutritionTargetOut(kcal=0, protein=0, fat=0, carb=0)


@router.get("/projects/{project_id}/nutrition/target", response_model=NutritionTargetOut)
async def get_target(project_id: int, _: Owner, db: Db):
    t = await svc.get_target(db, project_id)
    return t if t is not None else _ZERO_TARGET


@router.get("/projects/{project_id}/nutrition/day/{day}", response_model=DayOut)
async def get_day(project_id: int, day: date_cls, _: Owner, db: Db):
    meals = await svc.get_day_meals(db, project_id, day)
    await db.commit()
    t = await svc.get_target(db, project_id)
    closed = svc.closed_plan_ids(meals)
    totals = svc.day_totals(meals)
    return DayOut(
        date=day,
        target=t if t is not None else _ZERO_TARGET,
        meals=[_meal_out(m, m.id in closed) for m in meals],
        totals=DayTotalsOut(**totals),
        in_norm=svc.day_in_norm(totals, t),
        aura_at=aura.last(),
    )


@router.get("/projects/{project_id}/nutrition/week/{monday}", response_model=list[DaySummaryOut])
async def get_week(project_id: int, monday: date_cls, _: Owner, db: Db):
    return await svc.week_summary(db, project_id, monday)


@router.put("/projects/{project_id}/nutrition/target", response_model=NutritionTargetOut)
async def set_target(project_id: int, payload: NutritionTargetIn, _: Owner, db: Db):
    t = await svc.set_target(db, project_id, payload.model_dump())
    await db.commit()
    return t


@router.post("/projects/{project_id}/nutrition/day/{day}/meals", response_model=MealOut,
             status_code=status.HTTP_201_CREATED)
async def add_meal(project_id: int, day: date_cls, payload: MealCreateIn, _: Owner, db: Db):
    m = await svc.add_meal(db, project_id, day, payload.model_dump())
    await db.commit()
    return m


@router.post("/nutrition/parse", response_model=MealParseOut)
async def parse_food(payload: MealParseIn, _: Owner):
    return await svc.parse_food(payload.text)


@router.patch("/meals/{meal_id}/status", response_model=MealOut)
async def set_status(meal_id: int, payload: MealStatusIn, _: Owner, db: Db):
    m = await svc.set_meal_status(db, meal_id, payload.status)
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "meal not found")
    await db.commit()
    return m


@router.patch("/meals/{meal_id}", response_model=MealOut)
async def update_meal(meal_id: int, payload: MealUpdateIn, _: Owner, db: Db):
    m = await svc.update_meal(db, meal_id, payload.model_dump(exclude_unset=True))
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "meal not found")
    await db.commit()
    return m


@router.delete("/meals/{meal_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_meal(meal_id: int, _: Owner, db: Db, settings: Conf):
    """Удалить приём; у снимка — и файл фото (плановое место снова в плане дня)."""
    await _run(svc.remove_meal(db, settings, meal_id))
    await db.commit()


# ── Фото еды и разбор AURA (18.10) ───────────────────────────────────────────
_HTTP = {"not_found": 404, "conflict": 409, "invalid": 422, "too_large": 413, "bad_type": 415}
_MEDIA = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}


async def _run(coro):
    try:
        return await coro
    except svc.FoodError as e:
        raise HTTPException(_HTTP[e.code], str(e)) from e


def _meal_out(m, closed: bool = False) -> MealOut:
    out = MealOut.model_validate(m)
    out.slot, out.dish = svc.split_name(m.name) if m.source == "plan" else (m.name, "")
    out.has_photo = bool(m.photo)
    out.closed = closed
    return out


@router.post("/projects/{project_id}/nutrition/day/{day}/photo", response_model=MealOut,
             status_code=status.HTTP_201_CREATED)
async def add_photo(project_id: int, day: date_cls, _: Owner, db: Db, settings: Conf,
                    file: UploadFile = File(...),
                    taken_at: Annotated[datetime | None, Form()] = None,
                    plan_id: Annotated[int | None, Form()] = None):
    """Снимок тарелки → «ждёт AURA».

    К плановому месту — по времени (±90 мин) или камерой места (plan_id)."""
    content = await file.read(svc.MAX_PHOTO_BYTES + 1)
    m = await _run(svc.add_photo(db, settings, project_id, day, content=content,
                                 taken_at=taken_at, plan_id=plan_id))
    await db.commit()
    return _meal_out(m)


@router.get("/meals/{meal_id}/photo")
async def get_photo(meal_id: int, _: Owner, db: Db, settings: Conf):
    """Файл снимка под заголовками API (ключ в адрес не кладётся — урок F043)."""
    m = await _run(svc.get_meal(db, meal_id))
    path = svc.photo_file(settings, m)
    if path is None or not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "photo not found")
    return Response(
        content=path.read_bytes(),
        media_type=_MEDIA.get(path.suffix, "application/octet-stream"),
        headers={"Cache-Control": "private, max-age=86400"},
    )


@router.patch("/meals/{meal_id}/tie", response_model=MealOut)
async def set_tie(meal_id: int, payload: MealTieIn, _: Owner, db: Db):
    m = await _run(svc.set_tie(db, meal_id, payload.extra))
    await db.commit()
    return _meal_out(m)


@router.patch("/meals/{meal_id}/grams", response_model=MealOut)
async def set_grams(meal_id: int, payload: MealGramsIn, _: Owner, db: Db):
    grams = [i.model_dump() for i in payload.items]
    m = await _run(svc.set_grams(db, meal_id, grams, payload.checked))
    await db.commit()
    return _meal_out(m)


@router.post("/meals/{meal_id}/manual", response_model=MealOut)
async def record_manual(meal_id: int, payload: MealManualIn, _: Owner, db: Db):
    m = await _run(svc.record_manual(db, meal_id, payload.model_dump()))
    await db.commit()
    return _meal_out(m)


@router.get("/nutrition/queue", response_model=list[MealQueueOut])
async def photo_queue(_: Owner, db: Db):
    """Снимки, которые ждут AURA, — забирает Mac (такт планировщика ALEX, подписка)."""
    aura.ping()
    return await svc.photo_queue(db)


@router.post("/meals/{meal_id}/seen", response_model=MealOut)
async def record_seen(meal_id: int, payload: MealSeenIn, _: Owner, db: Db):
    """Разбор AURA с Mac → «проверь граммы». Строка уже не ждёт — 409, Mac отбрасывает."""
    m = await _run(svc.record_seen(db, meal_id, payload.model_dump()))
    await db.commit()
    return _meal_out(m)
