"""Тренер кодом по программе (services/program.py + services/workouts.py), без ИИ.

Числа — из тренер/программа.md и решения 18.10 (согласие Александра): шаг +5 / +2,5 / +2,
снижение −5 % дважды, запас в основном по блоку, разгрузка, новый блок 82 / 85 %, перерывы.
"""
from datetime import date
from types import SimpleNamespace

import pytest

from planner.db.models import TemplateExercise, WorkoutTemplate
from planner.services import program as prog
from planner.services import workouts as svc

P = 1
BLOCKS = [prog.Block(*row) for row in prog.BLOCKS_2026]
B1 = prog.block_on(BLOCKS, date(2026, 10, 19))
B2 = prog.block_on(BLOCKS, date(2026, 11, 16))


def te(role="strength", load="kg", step=5.0, sets=4, lo=6, hi=6, w=80.0, by_block=None,
       misses=0, drops=0):
    return SimpleNamespace(id=1, exercise_id=1, code="B1", role=role, load=load, step=step,
                           by_block=by_block, target_sets=sets, rep_low=lo, rep_high=hi,
                           coach_target_weight=w, misses=misses, drops=drops, target_block=1)


def sets(w, reps, rpe=8, n=None, speed=None):
    reps = reps if isinstance(reps, list) else [reps] * (n or 4)
    return [{"weight": w, "reps": r, "rpe": rpe, "speed": speed} for r in reps]


def plan(t, block=B1):
    return prog.prescribe(t, block)


# ── блоки, назначение ───────────────────────────────────────────────────────

def test_blocks_by_date():
    assert prog.block_on(BLOCKS, date(2026, 10, 18)) is None
    assert B1.name == "База" and B1.label(date(2026, 10, 27)) == "Блок 1 «База» · неделя 2"
    assert prog.block_on(BLOCKS, date(2026, 11, 9)).kind == "deload"
    assert B2.num == 2 and B2.rir_min == 1
    assert prog.block_on(BLOCKS, date(2026, 12, 28)).label(date(2026, 12, 28)) == "Тест силы"


def test_scheme_by_block_and_rest():
    squat = te(by_block=prog.LAYOUT["Низ · Сила (A)"]["Приседания со штангой"][4])
    p1, p2 = prog.prescribe(squat, B1), prog.prescribe(squat, B2)
    assert (p1["sets"], p1["lo"], p1["rest_s"]) == (4, 6, 180)
    assert (p2["sets"], p2["lo"]) == (5, 4)
    b3 = prog.block_on(BLOCKS, date(2026, 12, 14))
    assert "броска медбола" in prog.prescribe(squat, b3)["note"]
    assert prog.prescribe(te(role="mass", lo=8, hi=12, sets=3), B1)["rest_s"] == 90


def test_deload_halves_sets_and_takes_10_percent():
    deload = prog.block_on(BLOCKS, date(2026, 11, 10))
    p = prog.prescribe(te(w=80, sets=4), deload)
    assert p["sets"] == 2 and p["weight"] == 70  # 80 × 0,9 = 72 → вниз к шагу 5
    assert prog.prescribe(te(w=100, step=2.5, sets=3), deload)["weight"] == 90
    test = prog.block_on(BLOCKS, date(2026, 12, 29))
    assert "тест" in prog.prescribe(te(), test)["note"]


def test_break_factor():
    on = date(2026, 11, 30)
    assert prog.break_factor([], on) == (1.0, "")
    assert prog.break_factor([date(2026, 11, 25)], on)[0] == 1.0
    assert prog.break_factor([date(2026, 11, 20)], on)[0] == 0.95  # 10 дней
    assert prog.break_factor([date(2026, 11, 10)], on)[0] == 0.90  # 20 дней
    assert prog.break_factor([date(2026, 10, 20)], on)[0] == 0.65  # 41 день
    long = [date(2026, 9, 1), date(2026, 11, 20)]
    assert prog.break_factor(long, date(2026, 11, 22))[0] == 0.80  # 1-я после перерыва сделана
    assert prog.break_factor([*long, date(2026, 11, 22)], date(2026, 11, 24))[0] == 0.90
    done3 = [*long, date(2026, 11, 22), date(2026, 11, 24)]
    assert prog.break_factor(done3, date(2026, 11, 26))[0] == 1.0


def test_break_factor_scales_weight_to_step():
    assert prog.prescribe(te(w=80), B1, factor=0.95)["weight"] == 75  # 76 → вниз к 5
    assert prog.prescribe(te(w=80, load="body"), B1, factor=0.65)["weight"] == 80


def test_new_block_weight_and_e1rm():
    assert round(prog.e1rm(120, 6, 3), 1) == 156.0
    assert prog.new_block_weight(156, 2, 5) == 130  # 82 % = 127,9 → 130
    assert prog.new_block_weight(100, 3, 2.5) == 85
    assert prog.new_block_weight(0, 2, 5) is None


# ── прогрессия ──────────────────────────────────────────────────────────────

def test_steps_up():
    squat = te(step=5)
    assert prog.progress(squat, plan(squat), sets(80, 6, rpe=8), B1).weight == 85
    bench = te(step=2.5)
    assert prog.progress(bench, plan(bench), sets(80, 6, rpe=8), B1).weight == 82.5
    db = te(role="mass", step=2, sets=3, lo=8, hi=12, w=24)
    v = prog.progress(db, plan(db), sets(24, 12, rpe=9, n=3), B1)
    assert (v.dir, v.weight) == ("up", 26)


def test_reserve_by_block_in_strength_only():
    squat = te()
    v = prog.progress(squat, plan(squat), sets(80, 6, rpe=9), B1)  # запас 1, в базе нужно 2
    assert (v.dir, v.weight, v.why) == ("hold", 80, "запаса не осталось")
    p2 = prog.prescribe(te(by_block={"2": {"sets": 4, "lo": 6, "hi": 6}}), B2)
    assert prog.progress(squat, p2, sets(80, 6, rpe=9), B2).dir == "up"  # в «Силе» хватает 1
    mass = te(role="mass", sets=3, lo=8, hi=12)
    assert prog.progress(mass, plan(mass), sets(40, 12, rpe=10, n=3), B1).dir == "up"
    up = prog.progress(squat, plan(squat), sets(80, 6, rpe=8), B1)
    assert up.why == "все 4 подхода с запасом 2+"
    v = prog.progress(mass, plan(mass), sets(40, [12, 10, 12], rpe=8), B1)
    assert v.dir == "hold" and "до 12 не дошёл" in v.why


def test_drop_5_percent_twice_then_deload_note():
    t = te(w=80, step=5)
    v = prog.progress(t, plan(t), sets(80, [6, 5, 5, 4]), B1)
    assert (v.dir, v.weight, v.misses, v.drops) == ("hold", 80, 1, 0)
    t.misses = v.misses
    v = prog.progress(t, plan(t), sets(80, [6, 5, 5, 4]), B1)
    assert (v.dir, v.weight, v.drops) == ("down", 75, 1)
    t.coach_target_weight, t.misses, t.drops = v.weight, v.misses, v.drops
    v = prog.progress(t, plan(t), sets(75, [6, 5, 5, 5]), B1)
    assert (v.dir, v.weight, v.drops) == ("down", 70, 2)  # 71,25 → 70
    t.coach_target_weight, t.misses, t.drops = v.weight, v.misses, v.drops
    v = prog.progress(t, plan(t), sets(70, [6, 5, 5, 5]), B1)
    assert v.dir == "hold" and "разгрузка" in v.why
    # рост сбрасывает счётчики
    v = prog.progress(t, plan(t), sets(70, 6, rpe=7), B1)
    assert (v.dir, v.weight, v.misses, v.drops) == ("up", 75, 0, 0)


def test_mass_miss_holds_without_drop():
    t = te(role="mass", sets=3, lo=8, hi=12, misses=3)
    v = prog.progress(t, plan(t), sets(40, [8, 7, 6]), B1)
    assert (v.dir, v.weight, v.drops) == ("hold", 40, 0)


def test_partial_sets_is_calibration():
    t = te(w=None)
    v = prog.progress(t, plan(t), [*sets(60, 6, n=1), *sets(80, 6, n=3)], B1)
    assert (v.dir, v.weight) == ("hold", 80) and "3 из 4" in v.why


def test_power_by_speed_and_clean_holds_in_block1():
    box = te(role="power", load="cm", step=5, sets=3, lo=3, hi=3, w=60)
    assert prog.progress(box, plan(box), sets(60, 3, n=3, speed="fast"), B1).weight == 65
    slow = [*sets(60, 3, n=2, speed="fast"), *sets(60, 3, n=1, speed="slow")]
    v = prog.progress(box, plan(box), slow, B1)
    assert (v.dir, v.weight) == ("hold", 60)
    clean = te(role="power", step=2.5, sets=5, lo=3, hi=3, w=40,
               by_block=prog.LAYOUT["Мощность (C)"]["Взятие на грудь с виса"][4])
    p = prog.prescribe(clean, B1)
    assert p["hold"] is True
    v = prog.progress(clean, p, sets(40, 3, n=5, speed="fast"), B1)
    assert (v.dir, v.weight) == ("hold", 40) and "техника" in v.why


def test_bodyweight_and_added_load():
    legs = te(role="core", load="body", step=0)
    assert prog.progress(legs, plan(legs), sets(0, 12, n=3), B1).dir == "none"
    pull = te(load="added", step=2.5, w=0, by_block={"1": {"sets": 4, "lo": 6, "hi": 6}})
    assert prog.progress(pull, plan(pull), sets(0, 6, rpe=7), B1).weight == 2.5


def test_plain_strips_markdown():
    text = "## Итог\n**Жим** +2,5 кг\n* присед держался\n- тяга `ровно`"
    assert prog.plain(text) == "Итог\nЖим +2,5 кг\n• присед держался\n• тяга ровно"


# ── база: шаблоны цели, очередь, «Завершить» ────────────────────────────────

SPEC = {
    "Низ · Сила (A)": [("Дыхание 90/90 (разминка)", 1, 1, 1, None),
                       ("Броски медбола вверх", 3, 3, 3, 5),
                       ("Приседания со штангой", 4, 6, 6, 100),
                       ("Румынская тяга", 3, 8, 10, 70),
                       ("Подъём ног в висе", 3, 10, 12, None)],
    "Верх · Сила (B)": [("Наружная ротация плеча (блок)", 2, 15, 15, None),
                        ("Жим штанги лёжа", 4, 6, 6, 80),
                        ("Подтягивания с весом", 4, 6, 6, 0),
                        ("Жим гантелей сидя", 3, 8, 12, 22)],
    "Мощность (C)": [("Взятие на грудь с виса", 5, 3, 3, 40),
                     ("Становая тяга с трап-грифом", 4, 5, 5, 120),
                     ("Жим ногами", 3, 10, 12, 150)],
}


async def build(db):
    ex = {}
    for name in {r[0] for rows in SPEC.values() for r in rows}:
        ex[name] = await svc.create_exercise(db, {"name": name, "muscle_group": "x"})
    tpls = {}
    for i, (tname, rows) in enumerate(SPEC.items()):
        tpl = WorkoutTemplate(project_id=P, name=tname, order_index=i, exercises=[
            TemplateExercise(exercise_id=ex[n].id, order_index=j, target_sets=s, rep_low=lo,
                             rep_high=hi, coach_target_weight=w)
            for j, (n, s, lo, hi, w) in enumerate(rows)])
        db.add(tpl)
        tpls[tname[-2]] = tpl
    await db.flush()
    report = await svc.apply_program(db, P)
    await db.commit()
    return ex, tpls, report


def te_of(tpl, ex):
    return next(t for t in tpl.exercises if t.exercise_id == ex.id)


async def train(db, on, tpl=None, done=None, complete=True):
    ws = await svc.start_workout(db, P, on, tpl.id if tpl else None)
    rows = []
    for ex, (w, reps, rpe, *speed) in (done or {}).items():
        for i, r in enumerate(reps):
            rows.append({"exercise_id": ex.id, "set_index": i, "weight": w, "reps": r,
                         "rpe": rpe, "done": True, "speed": speed[0] if speed else None})
    await svc.replace_sets(db, ws.id, rows)
    if complete:
        await svc.complete_session(db, ws.id, None, 60)
    await db.commit()
    return await svc.get_session(db, ws.id)


@pytest.mark.asyncio
async def test_apply_program_idempotent(db_session):
    ex, tpls, report = await build(db_session)
    assert report == {"blocks_added": 6, "set": 12, "missing": []}
    squat = te_of(tpls["A"], ex["Приседания со штангой"])
    got = (squat.code, squat.role, squat.step, squat.coach_target_weight)
    assert got == ("B1", "strength", 5, 100)
    again = await svc.apply_program(db_session, P)
    assert again["blocks_added"] == 0 and again["set"] == 12
    assert len(await svc.blocks_of(db_session, P)) == 6


@pytest.mark.asyncio
async def test_rotation_a_b_c_from_where_stopped(db_session):
    await build(db_session)
    nxt = await svc.next_workout(db_session, P, date(2026, 10, 19))
    assert nxt["template"]["name"] == "Низ · Сила (A)" and nxt["session_id"] is None
    assert nxt["block"]["label"] == "Блок 1 «База» · неделя 1" and nxt["factor"] == 1.0
    warm = [w["name"] for w in nxt["warmup"]]
    assert warm[:2] == ["Дыхание 90/90", "Ходьба в подъём или велотренажёр"]
    assert not any("рыж" in w or "какалк" in w for w in warm)  # прыжков нет (решение 18.10)
    assert all(e["role"] != "warmup" for e in nxt["exercises"])
    await train(db_session, date(2026, 10, 19))
    nxt = await svc.next_workout(db_session, P, date(2026, 10, 20))
    assert nxt["template"]["name"] == "Верх · Сила (B)" and nxt["too_soon"] is True
    b = await train(db_session, date(2026, 10, 21))
    assert any(w["name"] == "Наружная ротация плеча (блок)" for w in b.plan["warmup"])
    await train(db_session, date(2026, 10, 23))
    nxt = await svc.next_workout(db_session, P, date(2026, 10, 26))
    assert nxt["template"]["name"] == "Низ · Сила (A)" and nxt["too_soon"] is False


@pytest.mark.asyncio
async def test_start_is_idempotent_and_next_returns_its_plan(db_session):
    _, tpls, _ = await build(db_session)
    a = await svc.start_workout(db_session, P, date(2026, 10, 19))
    b = await svc.start_workout(db_session, P, date(2026, 10, 19))
    assert a.id == b.id and a.plan["template"]["id"] == tpls["A"].id
    nxt = await svc.next_workout(db_session, P, date(2026, 10, 19))
    assert nxt["session_id"] == a.id


@pytest.mark.asyncio
async def test_next_takes_template_chosen_on_main_page(db_session):
    _, tpls, _ = await build(db_session)
    c = await svc.next_workout(db_session, P, date(2026, 10, 19), tpls["C"].id)
    assert c["template"]["id"] == tpls["C"].id and c["session_id"] is None
    a = await svc.start_workout(db_session, P, date(2026, 10, 19))
    same = await svc.next_workout(db_session, P, date(2026, 10, 19), tpls["A"].id)
    assert same["session_id"] == a.id
    b = await svc.next_workout(db_session, P, date(2026, 10, 19), tpls["B"].id)
    assert b["template"]["id"] == tpls["B"].id and b["session_id"] is None


@pytest.mark.asyncio
async def test_finish_moves_weights_and_records(db_session):
    ex, tpls, _ = await build(db_session)
    ws = await train(db_session, date(2026, 10, 19), done={
        ex["Приседания со штангой"]: (100, [6, 6, 6, 6], 8),
        ex["Румынская тяга"]: (70, [10, 9, 8], 8),
        ex["Броски медбола вверх"]: (5, [3, 3, 3], None, "fast"),
        ex["Подъём ног в висе"]: (0, [12, 12, 12], None),
    })
    by = {i["name"]: i for i in ws.changes["items"]}
    assert (by["Приседания со штангой"]["to"], by["Приседания со штангой"]["dir"]) == (105, "up")
    assert by["Румынская тяга"]["dir"] == "hold"
    assert by["Броски медбола вверх"]["to"] == 6 and by["Броски медбола вверх"]["unit"] == "кг"
    assert "Подъём ног в висе" not in by
    assert ws.changes["records"] == [] and ws.completed_at is not None
    assert te_of(tpls["A"], ex["Приседания со штангой"]).coach_target_weight == 105
    # повтор «Завершить» не пересчитывает
    await svc.complete_session(db_session, ws.id, None, None)
    assert te_of(tpls["A"], ex["Приседания со штангой"]).coach_target_weight == 105
    ws2 = await train(db_session, date(2026, 10, 26), tpls["A"], done={
        ex["Приседания со штангой"]: (105, [6, 6, 6, 6], 8)})
    assert ws2.changes["records"][0]["weight"] == 105 and ws2.changes["records"][0]["prev"] == 100


@pytest.mark.asyncio
async def test_first_weight_counts_from_working_weight(db_session):
    """Цели ещё нет (подтягивания с весом на prod) — «Итог» считает от рабочего веса: 0 → 2,5."""
    ex, tpls, _ = await build(db_session)
    pull = ex["Подтягивания с весом"]
    te_of(tpls["B"], pull).coach_target_weight = None
    await db_session.commit()
    ws = await train(db_session, date(2026, 10, 21), tpls["B"], done={pull: (0, [6] * 4, 7)})
    item = ws.changes["items"][0]
    assert (item["from"], item["to"], item["dir"]) == (0, 2.5, "up")


@pytest.mark.asyncio
async def test_clean_holds_in_block1_from_snapshot(db_session):
    ex, tpls, _ = await build(db_session)
    ws = await train(db_session, date(2026, 10, 23), tpls["C"], done={
        ex["Взятие на грудь с виса"]: (40, [3] * 5, None, "fast")})
    item = ws.changes["items"][0]
    assert (item["to"], item["dir"]) == (40, "hold") and "техника" in item["why"]


@pytest.mark.asyncio
async def test_deload_freezes_weights(db_session):
    ex, tpls, _ = await build(db_session)
    await train(db_session, date(2026, 11, 5), tpls["B"], done={
        ex["Жим штанги лёжа"]: (80, [6] * 4, 9)})
    ws = await svc.start_workout(db_session, P, date(2026, 11, 10), tpls["B"].id)
    bench = next(e for e in ws.plan["exercises"] if e["name"] == "Жим штанги лёжа")
    assert (bench["sets"], bench["weight"]) == (2, 70)  # 80 × 0,9 = 72 → вниз к шагу 2,5
    ws = await train(db_session, date(2026, 11, 10), tpls["B"], done={
        ex["Жим штанги лёжа"]: (70, [6, 6], 7)})
    assert ws.changes["items"][0]["why"].startswith("разгрузка")
    assert te_of(tpls["B"], ex["Жим штанги лёжа"]).coach_target_weight == 80


@pytest.mark.asyncio
async def test_new_block_starts_at_82_percent(db_session):
    ex, tpls, _ = await build(db_session)
    sq = ex["Приседания со штангой"]
    await train(db_session, date(2026, 11, 5), tpls["A"], done={sq: (120, [6] * 4, 7)})
    assert te_of(tpls["A"], sq).coach_target_weight == 125
    await train(db_session, date(2026, 11, 13), tpls["B"])  # разгрузка — без подходов
    nxt = await svc.next_workout(db_session, P, date(2026, 11, 16))
    assert nxt["factor"] == 1.0  # перерыв 3 дня
    ws = await svc.start_workout(db_session, P, date(2026, 11, 16), tpls["A"].id)
    p = next(e for e in ws.plan["exercises"] if e["exercise_id"] == sq.id)
    assert (p["sets"], p["lo"], p["weight"]) == (5, 4, 130)  # e1RM 156 × 0,82
    assert "82 %" in p["why"]
    t = te_of(tpls["A"], sq)
    assert (t.coach_target_weight, t.target_block, t.misses, t.drops) == (130, 2, 0, 0)


@pytest.mark.asyncio
async def test_break_lowers_plan_and_freezes(db_session):
    ex, tpls, _ = await build(db_session)
    sq = ex["Приседания со штангой"]
    await train(db_session, date(2026, 10, 19), tpls["A"], done={sq: (100, [6] * 4, 8)})
    ws = await svc.start_workout(db_session, P, date(2026, 10, 29), tpls["A"].id)
    p = next(e for e in ws.plan["exercises"] if e["exercise_id"] == sq.id)
    assert ws.factor == 0.95 and p["weight"] == 95  # 105 × 0,95 = 99,75 → 95
    ws = await train(db_session, date(2026, 10, 29), tpls["A"], done={sq: (95, [6] * 4, 7)})
    assert "перерыва" in ws.changes["items"][0]["why"]
    assert te_of(tpls["A"], sq).coach_target_weight == 105


@pytest.mark.asyncio
async def test_close_stale_finishes_yesterday_by_done_sets(db_session):
    ex, tpls, _ = await build(db_session)
    sq = ex["Приседания со штангой"]
    left = await train(db_session, date(2026, 10, 19), done={sq: (100, [6] * 4, 8)},
                       complete=False)
    empty = await svc.create_session(db_session, {"project_id": P, "date": date(2026, 10, 20),
                                                   "template_id": tpls["B"].id})
    await db_session.commit()
    nxt = await svc.next_workout(db_session, P, date(2026, 10, 21))
    await db_session.commit()
    ws = await svc.get_session(db_session, left.id)
    assert ws.completed and ws.auto_closed and ws.changes["items"][0]["to"] == 105
    assert (await svc.get_session(db_session, empty.id)).completed is False
    assert nxt["template"]["name"] == "Верх · Сила (B)"


@pytest.mark.asyncio
async def test_done_at_survives_put_and_rest_from_press(db_session):
    ex, _, _ = await build(db_session)
    sq, rdl = ex["Приседания со штангой"], ex["Румынская тяга"]
    ws = await svc.start_workout(db_session, P, date(2026, 10, 19))
    assert svc.rest_state(ws) is None
    one = {"exercise_id": sq.id, "set_index": 0, "weight": 100, "reps": 6, "done": True}
    ws = await svc.replace_sets(db_session, ws.id, [one])
    t0 = ws.sets[0].done_at
    assert t0 is not None and svc.rest_state(ws)["rest_s"] == 180
    two = {"exercise_id": rdl.id, "set_index": 0, "weight": 70, "reps": 10, "done": True}
    ws = await svc.replace_sets(db_session, ws.id, [one, two])
    got = {s.exercise_id: s.done_at for s in ws.sets}
    assert got[sq.id] == t0 and got[rdl.id] >= t0
    rest = svc.rest_state(ws)
    assert rest["exercise_id"] == rdl.id and rest["rest_s"] == 90
    ws = await svc.replace_sets(db_session, ws.id, [{**one, "done": False}])
    assert ws.sets[0].done_at is None


@pytest.mark.asyncio
async def test_letter_queue_and_record(db_session):
    ex, _, _ = await build(db_session)
    ws = await train(db_session, date(2026, 10, 19), done={
        ex["Приседания со штангой"]: (100, [6] * 4, 8)})
    q = await svc.letter_queue(db_session, date(2026, 10, 20))
    assert [i["id"] for i in q] == [ws.id]
    assert q[0]["changes"][0]["to"] == 105 and q[0]["exercises"][0]["sets"][0]["rir"] == 2
    assert await svc.letter_queue(db_session, date(2026, 10, 23)) == []  # старше 2 дней
    out = await svc.record_letter(db_session, ws.id, "## Разбор\n**Присед** +5 кг")
    assert out.coach_note == "Разбор\nПрисед +5 кг" and out.noted_at is not None
    with pytest.raises(ValueError):
        await svc.record_letter(db_session, ws.id, "ещё")
    with pytest.raises(LookupError):
        await svc.record_letter(db_session, 999, "нет")
    assert await svc.letter_queue(db_session, date(2026, 10, 20)) == []
