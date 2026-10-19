"""% цели кодом (решение 18.10 planner-goal-percent-from-actions, services/goal.py).

Вес 40 — средний за 7 дней против линии 78,8 → 84 к 31.12; тренировки 30 — из 12 за 4 недели;
питание 30 — дни в норме за 14 дней. Не взвешивался неделю — вес гаснет. Пример из предложения
Александру: план +2,0, факт +1,5 → 75 % → 30 очков."""

from __future__ import annotations

from datetime import date, timedelta

import pytest
import pytest_asyncio
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker

from planner.api.app import create_app
from planner.api.deps import get_db
from planner.db.models import (
    MealLog,
    Metric,
    MetricEntry,
    NutritionTarget,
    Project,
    SetLog,
    WorkoutSession,
)
from planner.services import goal as g
from tests.test_auth_initdata import make_init_data

HDR = {"X-Telegram-Init-Data": make_init_data()}
START = g.Mark(78.8, date(2026, 10, 19))
MS = g.Mark(84.0, date(2026, 12, 31))
D = date(2026, 11, 16)


def _days(a: date, b: date) -> list[date]:
    return [a + timedelta(days=i) for i in range((b - a).days + 1)]


# ── чистые функции ───────────────────────────────────────────────────────────────────────────

def test_plural_and_kg():
    assert [g.plural(n, g._DAYS) for n in (1, 2, 5, 11, 21, 22, 14)] == [
        "день", "дня", "дней", "дней", "день", "дня", "дней"]
    assert (g.kg(80.26), g.kg(84.0), g.kg(88.5)) == ("80,3", "84", "88,5")


def test_milestones_from_names_with_kg_and_date():
    rows = [Project(name="Набор массы → 88,5 кг", target_date=date(2027, 10, 1)),
            Project(name="Веха: 84 кг к 31.12", target_date=date(2026, 12, 31)),
            Project(name="Питание", target_date=date(2026, 12, 1)),
            Project(name="Веха 90 кг", target_date=None)]
    assert g.milestones(rows) == [g.Mark(84.0, date(2026, 12, 31)), g.Mark(88.5, date(2027, 10, 1))]


def test_weight_part_example_plan_2_fact_1_5_is_75():
    start, ms = g.Mark(78.0, date(2026, 10, 1)), g.Mark(80.0, date(2026, 10, 21))
    d = date(2026, 10, 21)  # по линии положено +2,0
    w = {x: 79.5 for x in _days(d - timedelta(days=6), d)}  # факт +1,5
    p = g.weight_part(w, start, ms, d)
    assert round(p["value"]) == 75 and p["why"] == "79,5 кг при плане 80 · взвешивался 7 из 7 дней"
    ahead = g.weight_part({d: 80.4}, start, ms, d)
    assert ahead["value"] == 100 and "1 из 7" in ahead["why"]


def test_weight_dark_without_weighing_for_a_week():
    p = g.weight_part({D - timedelta(days=7): 80.0}, START, MS, D)
    assert p["value"] is None and p["why"].startswith("не взвешивался 7 дней")
    assert g.score({"weight": p, "train": {"value": 100}, "food": {"value": 100}}) == 60


def test_weight_loss_goal_counts_the_other_way():
    start, ms = g.Mark(90.0, date(2026, 10, 1)), g.Mark(86.0, date(2026, 10, 29))
    d = date(2026, 10, 15)  # положено −2,0, факт −1,0
    assert round(g.weight_part({d: 89.0}, start, ms, d)["value"]) == 50


def test_train_part_window_and_due():
    dates = [START.on + timedelta(days=k) for k in (0, 2, 4)]
    p = g.train_part(dates, START, START.on + timedelta(days=6))  # неделя: положено 3
    assert p["value"] == 100 and p["why"] == "3 из 3 с 19.10"
    before = g.train_part([], START, START.on - timedelta(days=1))
    assert before["why"] == "пока ничего не пропущено"
    full = [D - timedelta(days=k) for k in range(1, 23, 2)]  # 11 за 4 недели
    p = g.train_part([*full, D - timedelta(days=28)], START, D)
    assert round(p["value"]) == 92 and p["why"] == "11 из 12 за 4 недели"


def test_food_part_today_counts_only_when_in_norm():
    days = {x: (True, False) for x in _days(D - timedelta(days=13), D - timedelta(days=4))}
    days[D - timedelta(days=3)] = (False, True)
    p = g.food_part(days, True, START, D)  # 10 из 13: сегодня ещё не в норме — не в счёт
    assert round(p["value"]) == 77 and p["why"] == "10 дней в норме из 13 · белок недобран 1 день"
    days[D] = (True, False)
    assert g.food_part(days, True, START, D)["why"].startswith("11 дней в норме из 14")
    assert g.food_part({}, False, START, D) == {"value": 0.0, "why": "нет цели по питанию"}
    assert g.food_part({}, True, START, START.on)["value"] == 100


def test_forecast_late_on_time_and_flat():
    w = {x: 80.3 for x in _days(D - timedelta(days=6), D)}
    f = g.forecast(w, START, MS, D)  # +1,5 за 4 недели от старта → 84 к 24.01
    late = (date(2027, 1, 24), 24, "на 3 недели позже вехи")
    assert (f["date"], f["late_days"], f["text"]) == late
    on_time = {D: g.plan_on(START, MS, D)}
    assert g.forecast(on_time, START, MS, D)["text"] == "в срок"
    flat = g.forecast({D: 78.5}, START, MS, D)["text"]
    assert flat == "вес не растёт: при таком ходе веху не взять"
    assert g.forecast({}, START, MS, D)["date"] is None
    assert g.forecast({D: 84.2}, START, MS, D)["text"] == "веха взята"
    day3 = START.on + timedelta(days=3)
    early = g.forecast({day3: 79.5}, START, MS, day3)
    assert early["text"] == "прогноз после недели взвешиваний"


def test_chart_points_mondays_to_milestone():
    c = g.chart({START.on: 78.8, D: 80.3}, START, MS, D)
    assert c["weeks"][0] == START.on and c["weeks"][1] == date(2026, 10, 26)
    assert c["weeks"][-1] == MS.on and c["weeks"][-2] == date(2026, 12, 28)
    assert c["plan"][0] == 78.8 and c["plan"][-1] == 84.0 and c["plan"][4] == 80.8
    assert c["fact"] == [78.8, None, None, None, 80.3]


# ── эндпоинт на базе ─────────────────────────────────────────────────────────────────────────

@pytest_asyncio.fixture
async def ctx(db_engine, db_session):
    from tests.test_program import build

    _, tpls, _ = await build(db_session)  # шаблоны и блоки программы у проекта 1
    db_session.add_all([
        Project(id=1, name="Набор массы → 88,5 кг", slug="mass", target_date=date(2027, 10, 1)),
        Project(id=2, name="Веха: 84 кг к 31.12", slug="m84", parent_id=1,
                target_date=date(2026, 12, 31)),
        Project(id=3, name="Без вехи", slug="none"),
        NutritionTarget(project_id=1, kcal=3250, protein=185, fat=80, carb=445),
    ])
    weights = {date(2026, 10, 19): 78.8, date(2026, 11, 2): 79.7, date(2026, 11, 5): 79.9}
    weights |= {x: 80.3 for x in _days(date(2026, 11, 10), D)}
    db_session.add(Metric(name="Вес тела", unit="кг", entries=[
        MetricEntry(entry_date=x, value=v) for x, v in weights.items()]))
    tpl = tpls["A"]
    ex = tpl.exercises[2].exercise_id
    train = [date(2026, 10, 19)] + [date(2026, 10, d) for d in (21, 23, 26, 28, 30)] + [
        date(2026, 11, d) for d in (2, 4, 6, 9, 11, 13)]
    for x in train:
        db_session.add(WorkoutSession(project_id=1, template_id=tpl.id, date=x, completed=True,
                                      sets=[SetLog(exercise_id=ex, set_index=0, weight=100,
                                                   reps=6, done=True)]))
    db_session.add(WorkoutSession(project_id=1, template_id=tpl.id, date=date(2026, 11, 14),
                                  completed=True, sets=[SetLog(exercise_id=ex, set_index=0,
                                                               weight=20, reps=10, done=True,
                                                               is_warmup=True)]))
    db_session.add(WorkoutSession(project_id=1, template_id=tpl.id, date=D, completed=False,
                                  sets=[SetLog(exercise_id=ex, set_index=0, weight=100, reps=6,
                                               done=True)]))
    food = _days(date(2026, 11, 3), D)
    for i, x in enumerate(food):
        if i in (3, 8):
            continue  # ничего не записано
        k, p = (3000, 150) if i in (5, 10) else (3300, 190)
        db_session.add(MealLog(project_id=1, date=x, order_index=0, name="День", status="done",
                               source="manual", kcal=k, protein=p, fat=80, carb=400))
    await db_session.commit()
    app = create_app()
    maker = async_sessionmaker(db_engine, expire_on_commit=False)

    async def _db():
        async with maker() as s:
            yield s

    app.dependency_overrides[get_db] = _db
    return TestClient(app)


def _goal(c, on=D, pid=1):
    return c.get(f"/api/projects/{pid}/goal", params={"on": on.isoformat()}, headers=HDR)


def test_goal_endpoint_milestone_parts_and_forecast(ctx):
    r = _goal(ctx)
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["name"] == "Набор массы" and b["date"] == "2026-11-16"
    assert b["milestone"] == {"kg": 84.0, "date": "2026-12-31", "days": 45, "left": 3.7}
    assert b["next"] == {"kg": 88.5, "date": "2027-10-01"}
    assert b["start"] == {"kg": 77.5, "date": "2026-10-19"}  # program.START_KG — вес 19.10
    assert b["now"] == {"kg": 80.3, "plan": 80.0, "date": "2026-11-16", "weighed": 7}
    parts = {p["id"]: p for p in b["parts"]}
    w = parts["weight"]
    assert (w["value"], w["pts"], w["share"]) == (100, 40.0, 40)  # 77,5 + 6,5 × 28/73 = 80,0 ≤ 80,3
    assert parts["weight"]["why"] == "80,3 кг при плане 80 · взвешивался 7 из 7 дней"
    assert (parts["train"]["value"], parts["train"]["why"]) == (92, "11 из 12 за 4 недели")
    assert parts["food"]["why"] == "10 дней в норме из 14 · белок недобран 2 дня"
    assert parts["food"]["value"] == 71
    assert b["pct"] == round(40 + 27.5 + 21.43) == 89
    assert len(b["spark"]) == 7 and b["spark"][-1] == b["pct"] and isinstance(b["prev"], int)
    # 20–26.10 не взвешивался → ход от старта: (80,3 − 77,5) / 28 = 0,1 кг/день, 3,7 кг — 37 дней
    assert b["forecast"] == {"date": "2026-12-23", "late_days": -8,
                             "text": "раньше вехи на 8 дней"}
    assert b["week"] == {"done": 0, "total": 3}
    assert len(b["weeks"]) == len(b["plan"]) == 12 and b["fact"] == [78.8, None, 79.7, 79.9, 80.3]


def test_goal_dark_weight_and_next_milestone(ctx):
    dark = _goal(ctx, date(2026, 12, 1)).json()
    w = next(p for p in dark["parts"] if p["id"] == "weight")
    assert w["value"] is None and w["pts"] == 0 and dark["now"]["kg"] is None
    assert dark["milestone"]["left"] is None
    after = _goal(ctx, date(2027, 1, 5)).json()
    assert after["milestone"]["kg"] == 88.5 and after["start"] == {"kg": 84.0, "date": "2026-12-31"}
    assert after["next"] is None


def test_goal_404_without_milestone_or_program(ctx):
    assert _goal(ctx, pid=3).status_code == 404
    assert _goal(ctx, pid=99).status_code == 404


def test_aura_heartbeat_in_day_and_session(ctx):
    from planner.services import aura

    aura._last = None
    assert ctx.get(f"/api/projects/1/nutrition/day/{D}", headers=HDR).json()["aura_at"] is None
    assert ctx.get("/api/nutrition/queue", headers=HDR).status_code == 200
    assert ctx.get(f"/api/projects/1/nutrition/day/{D}", headers=HDR).json()["aura_at"]
    aura._last = None
    assert ctx.get("/api/workouts/queue", headers=HDR).status_code == 200
    listed = ctx.get("/api/projects/1/workouts", headers=HDR).json()[0]
    assert listed["aura_at"]  # итог из списка тоже знает, что Mac на связи
    s = ctx.get(f"/api/workouts/{listed['id']}", headers=HDR).json()
    assert s["aura_at"] and s["created_at"]


@pytest.mark.parametrize("name", ["Веха: 84кг", "84 КГ"])
def test_kg_regex_variants(name):
    assert g.milestones([Project(name=name, target_date=date(2026, 12, 31))])[0].kg == 84.0
