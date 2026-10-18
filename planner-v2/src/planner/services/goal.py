"""% цели — кодом, не ИИ (решение Александра 18.10 planner-goal-percent-from-actions).

Считается к ближайшей вехе по весу (сейчас «84 кг к 31.12») из трёх частей:
вес 40 — средний за 7 дней против линии от старта к вехе («прибавил / сколько положено к этому
дню»); тренировки 30 — сделано из плана (3 в неделю) за 4 недели; питание 30 — дни в норме
(ккал и белок не ниже 90 % цели) за 14 дней. Не взвешивался 7 дней — часть «вес» гаснет (0),
пока не взвесится. Прогноз даты — по ходу веса за 3 недели. AURA процент объясняет, не меняет.
Вехи — сама цель и её подпроекты с «<число> кг» в названии и сроком.
→ решения/2026-10-18-процент-цели-кодом.md

Функции без БД; чтение — goal_view.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import or_, select

from planner.db.models import MealLog, Metric, Project
from planner.services import nutrition, workouts
from planner.services import program as prog

SHARES = {"weight": 40, "train": 30, "food": 30}
WORDS = {"weight": "Вес", "train": "Тренировки", "food": "Питание"}
PER_WEEK = 3            # тренировок в неделю по программе
AVG_DAYS = 7            # вес — средний за 7 дней
TRAIN_DAYS = 28         # тренировки — за 4 недели (12 по плану)
FOOD_DAYS = 14          # питание — за 14 дней
PACE_DAYS = 21          # прогноз — по ходу веса за 3 недели
MIN_DUE_KG = 1.0        # в первые дни «положено» меньше дневного колебания веса — считаем от 1 кг
ON_TIME_DAYS = 3        # прогноз в пределах 3 дней от вехи — «в срок»
MAX_DAYS = 730          # дальше двух лет прогноз не называем
_KG = re.compile(r"(\d+(?:[.,]\d+)?)\s*кг", re.IGNORECASE)
_DAYS = ("день", "дня", "дней")
_WEEKS = ("неделю", "недели", "недель")


@dataclass(frozen=True)
class Mark:
    kg: float
    on: date


def plural(n: int, forms: tuple[str, str, str]) -> str:
    n = abs(n)
    if n % 10 == 1 and n % 100 != 11:
        return forms[0]
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return forms[1]
    return forms[2]


def kg(x: float) -> str:
    """80.26 → «80,3», 84.0 → «84»."""
    return f"{x:.1f}".rstrip("0").rstrip(".").replace(".", ",")


def milestones(projects) -> list[Mark]:
    """Вехи по весу: название с «<число> кг» и срок; по дате."""
    out = set()
    for p in projects:
        m = _KG.search(p.name or "")
        if m and p.target_date:
            out.add(Mark(float(m.group(1).replace(",", ".")), p.target_date))
    return sorted(out, key=lambda x: x.on)


def plan_on(start: Mark, ms: Mark, d: date) -> float:
    """Вес по линии графика на день: прямая от старта к вехе, вне отрезка — концы."""
    span = (ms.on - start.on).days
    if span <= 0:
        return ms.kg
    t = min(1.0, max(0.0, (d - start.on).days / span))
    return start.kg + (ms.kg - start.kg) * t


def avg_on(weights: dict[date, float], d: date) -> tuple[float | None, int]:
    """Средний вес за 7 дней по d включительно и сколько дней взвешивался."""
    vals = [weights[x] for x in (d - timedelta(days=i) for i in range(AVG_DAYS)) if x in weights]
    return (sum(vals) / len(vals), len(vals)) if vals else (None, 0)


def _sign(start: Mark, ms: Mark) -> int:
    return 1 if ms.kg >= start.kg else -1


def weight_part(weights: dict[date, float], start: Mark, ms: Mark, d: date) -> dict:
    avg, n = avg_on(weights, d)
    if avg is None:
        return {"value": None,
                "why": f"не взвешивался {AVG_DAYS} дней — часть вернётся после взвешивания"}
    plan = plan_on(start, ms, d)
    behind = max(0.0, _sign(start, ms) * (plan - avg))
    due = max(abs(plan - start.kg), MIN_DUE_KG)
    return {"value": max(0.0, min(100.0, 100 * (1 - behind / due))),
            "why": f"{kg(avg)} кг при плане {kg(plan)} · взвешивался {n} из {AVG_DAYS} дней"}


def train_part(dates: list[date], start: Mark, d: date) -> dict:
    lo = max(start.on, d - timedelta(days=TRAIN_DAYS - 1))
    n = max(0, (d - lo).days + 1)
    due = min(PER_WEEK * TRAIN_DAYS // 7, int(PER_WEEK * n / 7 + 0.5))
    done = sum(1 for x in dates if lo <= x <= d)
    if due == 0:
        return {"value": 100.0, "why": "пока ничего не пропущено"}
    when = "за 4 недели" if n >= TRAIN_DAYS else f"с {lo:%d.%m}"
    return {"value": min(100.0, 100 * done / due), "why": f"{done} из {due} {when}"}


def food_part(days: dict[date, tuple[bool, bool]], has_target: bool, start: Mark, d: date) -> dict:
    """days: день → (в норме, белок недобран). Сегодня в счёт, только когда уже в норме."""
    if not has_target:
        return {"value": 0.0, "why": "нет цели по питанию"}
    lo = max(start.on, d - timedelta(days=FOOD_DAYS - 1))
    span = [lo + timedelta(days=i) for i in range(max(0, (d - lo).days + 1))]
    counted = [x for x in span if x < d or days.get(x, (False, False))[0]]
    if not counted:
        return {"value": 100.0, "why": "пока считать нечего — день идёт"}
    ok = sum(1 for x in counted if days.get(x, (False, False))[0])
    short = sum(1 for x in counted if days.get(x, (False, False))[1])
    why = f"{ok} {plural(ok, _DAYS)} в норме из {len(counted)}"
    if short:
        why += f" · белок недобран {short} {plural(short, _DAYS)}"
    return {"value": 100 * ok / len(counted), "why": why}


def score(parts: dict) -> float:
    return sum((p["value"] or 0.0) * SHARES[k] / 100 for k, p in parts.items())


def _span(days: int) -> str:
    if days >= 14:
        w = round(days / 7)
        return f"{w} {plural(w, _WEEKS)}"
    return f"{days} {plural(days, _DAYS)}"


def forecast(weights: dict[date, float], start: Mark, ms: Mark, d: date) -> dict:
    """Когда при нынешнем ходе веса будет веха: ход — средний сейчас против среднего
    3 недели назад (раньше старта — против старта)."""
    a, _ = avg_on(weights, d)
    sign = _sign(start, ms)
    if a is None:
        return {"date": None, "late_days": None, "text": "нет взвешиваний за 7 дней — прогноза нет"}
    if sign * (ms.kg - a) <= 0:
        return {"date": d, "late_days": 0, "text": "веха взята"}
    base = d - timedelta(days=PACE_DAYS)
    b = avg_on(weights, base)[0] if base >= start.on else None
    if b is None:
        b, base = start.kg, start.on
    span = (d - base).days
    if span < AVG_DAYS:
        return {"date": None, "late_days": None, "text": "прогноз — после недели взвешиваний"}
    pace = (a - b) / span
    if sign * pace <= 0:
        word = "не растёт" if sign > 0 else "не снижается"
        text = f"вес {word} — при таком ходе веху не взять"
        return {"date": None, "late_days": None, "text": text}
    need = (ms.kg - a) / pace
    if need > MAX_DAYS:
        return {"date": None, "late_days": None, "text": "при таком ходе — дольше двух лет"}
    eta = d + timedelta(days=round(need))
    late = (eta - ms.on).days
    if abs(late) <= ON_TIME_DAYS:
        text = "в срок"
    elif late > 0:
        text = f"на {_span(late)} позже вехи"
    else:
        text = f"раньше вехи на {_span(-late)}"
    return {"date": eta, "late_days": late, "text": text}


def chart(weights: dict[date, float], start: Mark, ms: Mark, d: date) -> dict:
    """Точки графика: старт, понедельники до вехи, веха; план — линия, факт — средний за 7 дней
    по точку (только прошедшие точки, без взвешиваний — пусто)."""
    pts = [start.on]
    x = start.on + timedelta(days=(7 - start.on.weekday()) % 7 or 7)
    while x < ms.on:
        pts.append(x)
        x += timedelta(days=7)
    if ms.on > start.on:
        pts.append(ms.on)
    fact = []
    for p in pts:
        if p > d:
            break
        a, _ = avg_on(weights, p)
        fact.append(None if a is None else round(a, 1))
    return {"weeks": pts, "plan": [round(plan_on(start, ms, p), 1) for p in pts], "fact": fact}


def _round(v: float | None) -> int | None:
    return None if v is None else round(v)


async def goal_view(session, project_id: int, today: date | None = None) -> dict | None:
    """% цели на день и всё для экрана «Цель». None — нет вехи по весу или блоков программы."""
    d = today or workouts.today_local()
    root = await session.get(Project, project_id)
    if root is None:
        return None
    q = select(Project).where(or_(Project.id == project_id, Project.parent_id == project_id),
                              Project.archived.is_(False))
    marks = milestones((await session.execute(q)).scalars())
    blocks = await workouts.blocks_of(session, project_id)
    if not marks or not blocks:
        return None
    i = next((k for k, m in enumerate(marks) if m.on >= d), len(marks) - 1)
    ms = marks[i]
    start = marks[i - 1] if i > 0 else Mark(prog.START_KG, blocks[0].start)
    nxt = marks[i + 1] if i + 1 < len(marks) else None

    metrics = (await session.execute(select(Metric).where(Metric.archived.is_(False))
                                     .order_by(Metric.order_index, Metric.id))).scalars()
    metric = next((m for m in metrics if "вес" in (m.name or "").lower()), None)
    weights = {e.entry_date: e.value for e in metric.entries} if metric else {}

    dates = await workouts.done_dates(session, project_id)

    target = await nutrition.get_target(session, project_id)
    rows = (await session.execute(select(MealLog).where(
        MealLog.project_id == project_id, MealLog.date <= d,
        MealLog.date >= d - timedelta(days=FOOD_DAYS + AVG_DAYS)))).scalars()
    by_day: dict[date, list] = {}
    for m in rows:
        by_day.setdefault(m.date, []).append(m)
    food: dict[date, tuple[bool, bool]] = {}
    for day, meals in by_day.items():
        t = nutrition.day_totals(meals)
        short = bool(t["kcal"] and target and target.protein
                     and t["protein"] < nutrition.NORM_PROTEIN * target.protein)
        food[day] = (nutrition.day_in_norm(t, target), short)
    has_target = bool(target and target.kcal)

    def parts_on(x: date) -> dict:
        return {"weight": weight_part(weights, start, ms, x),
                "train": train_part(dates, start, x),
                "food": food_part(food, has_target, start, x)}

    now, prev = parts_on(d), parts_on(d - timedelta(days=1))
    avg, weighed = avg_on(weights, d)
    monday = d - timedelta(days=d.weekday())
    return {
        "project_id": project_id,
        "name": (root.name or "").split("→")[0].strip(),
        "date": d,
        "pct": round(score(now)),
        "prev": round(score(prev)),
        "spark": [round(score(parts_on(d - timedelta(days=k))))
                  for k in range(AVG_DAYS - 1, -1, -1)],
        "milestone": {"kg": ms.kg, "date": ms.on, "days": (ms.on - d).days,
                      "left": None if avg is None else round(ms.kg - avg, 1)},
        "next": None if nxt is None else {"kg": nxt.kg, "date": nxt.on},
        "start": {"kg": start.kg, "date": start.on},
        "now": {"kg": None if avg is None else round(avg, 1),
                "plan": round(plan_on(start, ms, d), 1), "date": d, "weighed": weighed},
        "forecast": forecast(weights, start, ms, d),
        "parts": [{"id": k, "word": WORDS[k], "share": SHARES[k],
                   "value": _round(now[k]["value"]), "prev": _round(prev[k]["value"]),
                   "pts": round((now[k]["value"] or 0.0) * SHARES[k] / 100, 1),
                   "why": now[k]["why"]} for k in SHARES],
        "week": {"done": sum(1 for x in dates if monday <= x <= d), "total": PER_WEEK},
        **chart(weights, start, ms, d),
    }
