"""Питание: цель/шаблон-день/лог-день + ручной add/edit/delete + LLM-парс текста в БЖУ.
День засевается из шаблона приёмов при первом открытии даты.
"""
from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from datetime import date as date_cls

import httpx
from sqlalchemy import func, select

from planner.config import get_settings
from planner.db.models import MealLog, MealTemplateItem, NutritionTarget


async def get_target(session, project_id: int) -> NutritionTarget | None:
    q = select(NutritionTarget).where(NutritionTarget.project_id == project_id)
    return (await session.execute(q)).scalar_one_or_none()


async def list_template(session, project_id: int) -> list[MealTemplateItem]:
    q = (select(MealTemplateItem)
         .where(MealTemplateItem.project_id == project_id)
         .order_by(MealTemplateItem.order_index))
    return list((await session.execute(q)).scalars().all())


async def get_day_meals(session, project_id: int, day: date_cls) -> list[MealLog]:
    """Лог приёмов за день. Если пусто — засеять из шаблона (status=planned)."""
    q = (select(MealLog)
         .where(MealLog.project_id == project_id, MealLog.date == day)
         .order_by(MealLog.order_index))
    meals = list((await session.execute(q)).scalars().all())
    if meals:
        return meals
    tpl = await list_template(session, project_id)
    for t in tpl:
        session.add(MealLog(
            project_id=project_id, date=day, order_index=t.order_index, time=t.time,
            name=t.name, status="planned", kcal=t.kcal, protein=t.protein,
            fat=t.fat, carb=t.carb, items=list(t.items or []),
        ))
    if tpl:
        await session.flush()
        meals = list((await session.execute(q)).scalars().all())
    return meals


async def week_summary(session, project_id: int, monday: date_cls) -> list[dict]:
    """Сводка по 7 дням недели (только уже существующие логи; будущие = пусто).
    Суммы по приёмам со статусом done; total/done = счётчики приёмов.
    """
    end = monday + timedelta(days=6)
    q = (select(MealLog)
         .where(MealLog.project_id == project_id, MealLog.date >= monday, MealLog.date <= end)
         .order_by(MealLog.date, MealLog.order_index))
    rows = list((await session.execute(q)).scalars().all())
    closed = closed_plan_ids(rows)  # место, закрытое снимком «вместо», — не второй приём
    by_date: dict[date_cls, dict] = {}
    for m in rows:
        if m.id in closed:
            continue
        b = by_date.setdefault(m.date, {"date": m.date, "kcal": 0, "protein": 0,
                                        "fat": 0, "carb": 0, "done": 0, "total": 0})
        b["total"] += 1
        if m.status == "done":
            b["done"] += 1
            b["kcal"] += m.kcal
            b["protein"] += m.protein
            b["fat"] += m.fat
            b["carb"] += m.carb
    return [by_date[d] for d in sorted(by_date)]


async def set_meal_status(session, meal_id: int, status: str) -> MealLog | None:
    m = await session.get(MealLog, meal_id)
    if m is None:
        return None
    m.status = status
    await session.flush()
    return m


_MEAL_FIELDS = {"name", "kcal", "protein", "fat", "carb", "items"}


async def update_meal(session, meal_id: int, data: dict) -> MealLog | None:
    """Замена/правка приёма (ел не по плану). Проставляем done."""
    m = await session.get(MealLog, meal_id)
    if m is None:
        return None
    for k, v in data.items():
        if k in _MEAL_FIELDS and v is not None:
            setattr(m, k, v)
    m.status = "done"
    await session.flush()
    return m


async def add_meal(session, project_id: int, day: date_cls, data: dict) -> MealLog:
    """Добавить произвольный приём в конец дня (съел не из шаблона)."""
    q = (select(func.coalesce(func.max(MealLog.order_index), -1))
         .where(MealLog.project_id == project_id, MealLog.date == day))
    max_idx = (await session.execute(q)).scalar_one()
    m = MealLog(
        project_id=project_id, date=day, order_index=int(max_idx) + 1,
        time=data.get("time"), name=data["name"], status=data.get("status", "done"),
        source="plan" if data.get("status") == "planned" else "manual",
        kcal=data.get("kcal", 0), protein=data.get("protein", 0),
        fat=data.get("fat", 0), carb=data.get("carb", 0), items=list(data.get("items") or []),
    )
    session.add(m)
    await session.flush()
    return m


async def set_target(session, project_id: int, data: dict) -> NutritionTarget:
    """Upsert цели БЖУ/ккал по проекту."""
    t = await get_target(session, project_id)
    if t is None:
        t = NutritionTarget(project_id=project_id)
        session.add(t)
    for k in ("kcal", "protein", "fat", "carb"):
        if k in data and data[k] is not None:
            setattr(t, k, data[k])
    await session.flush()
    return t


_PARSE_PROMPT = (
    "Ты нутрициолог. Оцени пищевую ценность съеденного по описанию. "
    "Прикидывай по стандартным порциям, если граммы не заданы. Не занижай и не завышай нарочно.\n"
    "Ответь СТРОГО одним JSON-объектом без пояснений и без markdown-обёртки, ключи:\n"
    '{"name": "краткое имя приёма (напр. Курица с рисом)", "kcal": int, '
    '"protein": int, "fat": int, "carb": int, '
    '"items": [{"n": "продукт", "q": "кол-во (напр. 200 г)", "k": ккал_int}]}\n'
    "Все числа — целые, в граммах/ккал. items — разбивка по продуктам.\n\n"
    "Описание: "
)


def _empty_parse(text: str) -> dict:
    return {"name": text.strip()[:80] or "Приём", "kcal": 0, "protein": 0,
            "fat": 0, "carb": 0, "items": [], "estimated": False}


async def parse_food(text: str) -> dict:
    """Свободный текст → оценка БЖУ через Claude. Без ключа → фолбэк (estimated=False)."""
    settings = get_settings()
    if not settings.anthropic_api_key or not text.strip():
        return _empty_parse(text)
    try:
        async with httpx.AsyncClient(timeout=30) as cli:
            r = await cli.post(
                "https://api.anthropic.com/v1/messages",
                headers={"x-api-key": settings.anthropic_api_key,
                         "anthropic-version": "2023-06-01", "content-type": "application/json"},
                json={"model": settings.coach_model, "max_tokens": 500,
                      "messages": [{"role": "user", "content": _PARSE_PROMPT + text.strip()}]},
            )
            r.raise_for_status()
            raw = "".join(b.get("text", "") for b in r.json().get("content", []))
        parsed = _extract_json(raw)
    except (httpx.HTTPError, ValueError, KeyError, json.JSONDecodeError):
        return _empty_parse(text)
    if parsed is None:
        return _empty_parse(text)
    return {
        "name": str(parsed.get("name") or text.strip()[:80] or "Приём")[:80],
        "kcal": _to_int(parsed.get("kcal")),
        "protein": _to_int(parsed.get("protein")),
        "fat": _to_int(parsed.get("fat")),
        "carb": _to_int(parsed.get("carb")),
        "items": parsed.get("items") if isinstance(parsed.get("items"), list) else [],
        "estimated": True,
    }


def _to_int(v) -> int:
    try:
        return max(round(float(v)), 0)
    except (TypeError, ValueError):
        return 0


def _extract_json(raw: str) -> dict | None:
    """Достаём первый JSON-объект из ответа (на случай обёртки/текста вокруг)."""
    s = raw.strip()
    if s.startswith("```"):
        s = s.strip("`")
        s = s[s.find("{"):] if "{" in s else s
    start, end = s.find("{"), s.rfind("}")
    if start == -1 or end == -1 or end < start:
        return None
    obj = json.loads(s[start:end + 1])
    return obj if isinstance(obj, dict) else None


# ── Фото еды и разбор AURA (18.10) → решения/2026-10-18-питание-фото-aura.md ─────────────────
# Снимок — строка meal_log (source=photo): ждёт разбора AURA на Mac (status=waiting, в итог не
# входит), ставится к плановому месту дня по времени — «вместо» (plan_id, extra=false) или
# «сверх плана». Сервер ИИ не зовёт: Mac забирает очередь сам (подписка, решение 18.10
# nutrition-photo-via-aura-subscription).

TIE_WINDOW_MIN = 90                # снимок в ±90 мин от планового приёма — «вместо» него
NORM_KCAL = (0.90, 1.15)           # «день в норме» для % цели: ккал 90–115 % цели …
NORM_PROTEIN = 0.90                # … и белок не ниже 90 % цели
MAX_PHOTO_BYTES = 10 * 1024 * 1024
EATEN = ("photo", "manual")
_LIMITS = {"g": 3000, "kcal": 5000, "p": 500, "f": 500, "c": 800}


class FoodError(Exception):
    """Отказ с кодом для маршрута: not_found | conflict | invalid | too_large | bad_type."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def split_name(name: str) -> tuple[str, str]:
    """«Обед · Паста с тунцом — 15 мин» → («Обед», «Паста с тунцом»).

    «Завтрак + креатин» → («Завтрак», «»)."""
    head, _, rest = (name or "").partition(" · ")
    slot = head.split(" + ")[0].split(" (")[0].strip()
    dish = rest.split(" — ")[0].strip()
    return slot or (name or "").strip(), dish


def minutes(hhmm: str | None) -> int | None:
    try:
        h, m = (hhmm or "").split(":")[:2]
        return int(h) * 60 + int(m)
    except (ValueError, AttributeError):
        return None


def _tz():
    from zoneinfo import ZoneInfo
    return ZoneInfo(get_settings().app_timezone)


def _local(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=_tz())
    return dt.astimezone(_tz())


def closed_plan_ids(meals: list[MealLog]) -> set[int]:
    """Плановые места, закрытые снимком «вместо» (ждущим или записанным)."""
    return {m.plan_id for m in meals
            if m.source in EATEN and m.plan_id is not None and not m.extra
            and m.status in ("waiting", "done")}


def tie_candidate(meals: list[MealLog], at_min: int,
                  exclude_id: int | None = None) -> MealLog | None:
    """Ближайшее по времени незакрытое плановое место в пределах TIE_WINDOW_MIN."""
    closed = closed_plan_ids([m for m in meals if m.id != exclude_id])
    best, best_d = None, TIE_WINDOW_MIN + 1
    for m in meals:
        t = minutes(m.time)
        if m.source != "plan" or m.status != "planned" or m.id in closed or t is None:
            continue
        d = abs(t - at_min)
        if d < best_d:
            best, best_d = m, d
    return best


def day_totals(meals: list[MealLog]) -> dict:
    """Съедено за день: только status=done (ждущие фото и плановые места не входят)."""
    t = {"kcal": 0, "protein": 0, "fat": 0, "carb": 0}
    for m in meals:
        if m.status == "done":
            t["kcal"] += m.kcal
            t["protein"] += m.protein
            t["fat"] += m.fat
            t["carb"] += m.carb
    return t


def day_in_norm(totals: dict, target) -> bool:
    if target is None or not target.kcal or not totals.get("kcal"):
        return False
    k = totals["kcal"] / target.kcal
    p_ok = not target.protein or totals["protein"] >= NORM_PROTEIN * target.protein
    return NORM_KCAL[0] <= k <= NORM_KCAL[1] and p_ok


def _image_ext(content: bytes) -> str | None:
    """Только то, что Claude читает картинкой: JPEG, PNG, WebP.

    HEIC Mini App переводит в JPEG сама, при сжатии."""
    if content[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if content[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return ".webp"
    return None


def photo_file(settings, meal: MealLog):
    from pathlib import Path
    return Path(settings.media_dir) / meal.photo if meal.photo else None


async def get_meal(session, meal_id: int) -> MealLog:
    m = await session.get(MealLog, meal_id)
    if m is None:
        raise FoodError("not_found", "meal not found")
    return m


async def _day_rows(session, project_id: int, day: date_cls) -> list[MealLog]:
    q = (select(MealLog)
         .where(MealLog.project_id == project_id, MealLog.date == day)
         .order_by(MealLog.order_index, MealLog.id))
    return list((await session.execute(q)).scalars().all())


async def add_photo(session, settings, project_id: int, day: date_cls, *, content: bytes,
                    taken_at: datetime | None = None, plan_id: int | None = None) -> MealLog:
    """Снимок еды → строка waiting + файл; связка с плановым местом — сразу, кодом."""
    import uuid
    from pathlib import Path

    if len(content) > MAX_PHOTO_BYTES:
        raise FoodError("too_large", "photo larger than 10 MB")
    ext = _image_ext(content)
    if ext is None:
        raise FoodError("bad_type", "photo must be JPEG, PNG or WebP")
    meals = await get_day_meals(session, project_id, day)  # день засевается из шаблона, если пуст
    at = _local(taken_at or datetime.now(UTC))
    hhmm = at.strftime("%H:%M")
    if plan_id is not None:
        plan = next((m for m in meals if m.id == plan_id and m.source == "plan"), None)
        if plan is None:
            raise FoodError("invalid", "plan_id is not a planned meal of this day")
    else:
        plan = tie_candidate(meals, at.hour * 60 + at.minute)
    rel = f"food/{uuid.uuid4().hex}{ext}"
    dst = Path(settings.media_dir) / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(content)
    order = max((m.order_index for m in meals), default=-1) + 1
    m = MealLog(project_id=project_id, date=day, order_index=order, time=hhmm, name="Фото",
                status="waiting", source="photo", photo=rel, taken_at=at.astimezone(UTC),
                plan_id=plan.id if plan else None, extra=plan is None, items=[])
    session.add(m)
    await session.flush()
    return m


async def set_tie(session, meal_id: int, extra: bool) -> MealLog:
    """«Вместо / Сверх плана» — одним нажатием.

    Вернуть «вместо» без кандидата — ищем его снова по времени."""
    m = await get_meal(session, meal_id)
    if m.source not in EATEN:
        raise FoodError("invalid", "only eaten meals tie to the plan")
    if not extra and m.plan_id is None:
        at = minutes(m.time)
        cand = tie_candidate(await _day_rows(session, m.project_id, m.date), at, exclude_id=m.id) \
            if at is not None else None
        if cand is None:
            raise FoodError("conflict", "no planned meal near this time")
        m.plan_id = cand.id
    m.extra = extra
    await session.flush()
    return m


def _num(v, cap: int) -> int:
    try:
        x = round(float(v))
    except (TypeError, ValueError):
        raise FoodError("invalid", "number expected") from None
    if x < 0 or x > cap:
        raise FoodError("invalid", "number out of range")
    return x


def _sum_items(m: MealLog, items: list[dict]) -> None:
    m.items = items
    m.kcal = sum(i["kcal"] for i in items)
    m.protein = sum(i["p"] for i in items)
    m.fat = sum(i["f"] for i in items)
    m.carb = sum(i["c"] for i in items)


async def record_seen(session, meal_id: int, data: dict) -> MealLog:
    """Разбор AURA с Mac: продукты с граммами → строка done, «проверь граммы».

    Только из waiting: записанное вручную или удалённое не перезаписывается (409/404 — Mac
    отбрасывает)."""
    m = await get_meal(session, meal_id)
    if m.status != "waiting":
        raise FoodError("conflict", "meal is not waiting for AURA")
    raw = data.get("items")
    if not isinstance(raw, list) or not 1 <= len(raw) <= 20:
        raise FoodError("invalid", "items: 1..20 products")
    items = []
    for it in raw:
        if not isinstance(it, dict) or not str(it.get("n") or "").strip():
            raise FoodError("invalid", "product without name")
        row = {"n": str(it["n"]).strip()[:60]}
        row.update({k: _num(it.get(k, 0), cap) for k, cap in _LIMITS.items()})
        # разбор AURA — база пересчёта граммов
        row["b"] = [row["g"], row["kcal"], row["p"], row["f"], row["c"]]
        items.append(row)
    _sum_items(m, items)
    m.name = (str(data.get("name") or "").strip() or ", ".join(i["n"] for i in items))[:80]
    m.status, m.checked = "done", False
    m.seen_at, m.seen_by = datetime.now(UTC), (str(data.get("by") or "aura")[:40])
    await session.flush()
    return m


async def set_grams(session, meal_id: int, grams: list[dict], checked: bool = True) -> MealLog:
    """Граммы с ползунков → вклад продукта пропорционально разбору AURA.

    «Верно, записать» — checked."""
    m = await get_meal(session, meal_id)
    cur = list(m.items or [])
    if m.status != "done" or not cur or any("b" not in i for i in cur):
        raise FoodError("conflict", "no AURA breakdown to edit")
    if len(grams) != len(cur):
        raise FoodError("invalid", "grams must match products")
    out = []
    for it, gi in zip(cur, grams, strict=True):
        if str(gi.get("n", it["n"])) != it["n"]:
            raise FoodError("invalid", "products out of order")
        g = _num(gi.get("g"), _LIMITS["g"])
        g0, k0, p0, f0, c0 = it["b"]
        r = g / g0 if g0 else 0
        out.append({**it, "g": g, "kcal": round(k0 * r), "p": round(p0 * r),
                    "f": round(f0 * r), "c": round(c0 * r)})
    _sum_items(m, out)
    m.checked = bool(checked)
    await session.flush()
    return m


async def record_manual(session, meal_id: int, data: dict) -> MealLog:
    """«Записать вручную», пока фото ждёт AURA: как в плане (as_plan) или числа.

    Разбор AURA позже не перезапишет."""
    m = await get_meal(session, meal_id)
    if m.source not in EATEN:
        raise FoodError("invalid", "only eaten meals")
    if data.get("as_plan"):
        plan = await session.get(MealLog, m.plan_id) if m.plan_id else None
        if plan is None:
            raise FoodError("conflict", "no planned meal to copy")
        m.kcal, m.protein, m.fat, m.carb = plan.kcal, plan.protein, plan.fat, plan.carb
        m.items = list(plan.items or [])
        m.name = (split_name(plan.name)[1] or plan.name)[:80]
    else:
        m.kcal = _num(data.get("kcal"), _LIMITS["kcal"])
        m.protein, m.fat = _num(data.get("protein", 0), 500), _num(data.get("fat", 0), 500)
        m.carb = _num(data.get("carb", 0), 800)
        m.items = []
        m.name = (str(data.get("name") or "").strip() or "Записано вручную")[:80]
    m.status, m.checked, m.seen_by = "done", True, "manual"
    await session.flush()
    return m


async def remove_meal(session, settings, meal_id: int) -> None:
    """Удалить приём; у снимка — и файл.

    Плановое место, которое он закрывал, снова в плане дня (plan_id SET NULL)."""
    m = await get_meal(session, meal_id)
    path = photo_file(settings, m)
    for other in (await session.execute(select(MealLog).where(MealLog.plan_id == m.id))).scalars():
        other.plan_id = None  # sqlite без PRAGMA не исполняет ON DELETE SET NULL — сами
    await session.delete(m)
    await session.flush()
    if path is not None:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass


async def photo_queue(session, limit: int = 20) -> list[dict]:
    """Снимки, которые ждут AURA, — для Mac; с подсказкой, что было в плане на это время."""
    q = (select(MealLog)
         .where(MealLog.status == "waiting", MealLog.source == "photo", MealLog.photo.is_not(None))
         .order_by(MealLog.taken_at, MealLog.id).limit(limit))
    out = []
    for m in (await session.execute(q)).scalars():
        plan = await session.get(MealLog, m.plan_id) if m.plan_id and not m.extra else None
        out.append({
            "id": m.id, "project_id": m.project_id, "date": m.date, "time": m.time,
            "taken_at": m.taken_at,
            "plan": None if plan is None else {
                "slot": split_name(plan.name)[0], "name": plan.name, "kcal": plan.kcal,
                "protein": plan.protein, "items": list(plan.items or []),
            },
        })
    return out
