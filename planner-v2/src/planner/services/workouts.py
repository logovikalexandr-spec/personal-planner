"""Workout-лог: CRUD, 1ПМ/рекорд и программа тренера на базе.
Правила программы — чистые функции services/program.py (без БД, без ИИ); здесь — чтение и запись.
"""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from datetime import date as date_cls

from sqlalchemy import select

from planner.config import get_settings
from planner.db.models import (
    Exercise,
    SetLog,
    Stage,
    TemplateExercise,
    TrainingBlock,
    WorkoutSession,
    WorkoutTemplate,
)
from planner.services import program as prog

# ── чистые функции ──────────────────────────────────────────────────────────

def epley_1rm(weight: float, reps: int) -> float:
    if reps <= 1:
        return float(weight)
    return weight * (1 + reps / 30)


def is_pr(candidate_1rm: float, prev_best_1rm: float | None) -> bool:
    if prev_best_1rm is None:
        return candidate_1rm > 0
    return candidate_1rm > prev_best_1rm


# ── CRUD ────────────────────────────────────────────────────────────────────

_EX_FIELDS = {"name", "muscle_group", "equipment", "is_custom", "default_rep_low",
              "default_rep_high", "notes", "order_index", "archived"}
_SESSION_FIELDS = {"project_id", "template_id", "stage_id", "date", "review_note",
                   "coach_note", "duration_minutes", "completed"}


async def list_exercises(session, include_archived: bool = False) -> list[Exercise]:
    q = select(Exercise).order_by(Exercise.order_index, Exercise.id)
    if not include_archived:
        q = q.where(Exercise.archived.is_(False))
    return list((await session.execute(q)).scalars().all())


async def create_exercise(session, data: dict) -> Exercise:
    ex = Exercise(**{k: v for k, v in data.items() if k in _EX_FIELDS})
    session.add(ex)
    await session.flush()
    return ex


async def list_templates(session, project_id: int) -> list[WorkoutTemplate]:
    q = (select(WorkoutTemplate)
         .where(WorkoutTemplate.project_id == project_id)
         .order_by(WorkoutTemplate.order_index))
    return list((await session.execute(q)).scalars().all())


async def current_stage_id(session, project_id: int, on: date_cls) -> int | None:
    q = (select(Stage.id)
         .where(Stage.project_id == project_id, Stage.start_date <= on, Stage.end_date >= on)
         .order_by(Stage.order_index).limit(1))
    return (await session.execute(q)).scalar_one_or_none()


async def create_session(session, data: dict) -> WorkoutSession:
    fields = {k: v for k, v in data.items() if k in _SESSION_FIELDS}
    if fields.get("stage_id") is None and fields.get("project_id") and fields.get("date"):
        fields["stage_id"] = await current_stage_id(session, fields["project_id"], fields["date"])
    ws = WorkoutSession(**fields)
    session.add(ws)
    await session.flush()
    return ws


async def get_session(session, sid: int) -> WorkoutSession | None:
    # select (а не .get) → relationship sets грузится selectin'ом в async-контексте
    q = (
        select(WorkoutSession)
        .where(WorkoutSession.id == sid)
        .execution_options(populate_existing=True)
    )
    return (await session.execute(q)).scalar_one_or_none()


async def replace_sets(session, sid: int, sets: list[dict]) -> WorkoutSession:
    from sqlalchemy import delete as _delete
    exists = (await session.execute(
        select(WorkoutSession.id).where(WorkoutSession.id == sid))).scalar_one_or_none()
    if exists is None:
        raise ValueError("session not found")
    # время отметки подхода переживает перезапись списка: отдых считается от нажатия (18.10)
    old = {(sl.exercise_id, sl.set_index): sl.done_at for sl in (await session.execute(
        select(SetLog).where(SetLog.session_id == sid))).scalars() if sl.done_at is not None}
    now = datetime.now(UTC)
    await session.execute(_delete(SetLog).where(SetLog.session_id == sid))
    for i, s in enumerate(sets):
        idx, done = s.get("set_index", i), bool(s.get("done", False))
        session.add(SetLog(
            session_id=sid, exercise_id=s["exercise_id"], set_index=idx,
            weight=s.get("weight", 0), reps=s.get("reps", 0), rpe=s.get("rpe"),
            is_warmup=s.get("is_warmup", False), done=done, note=s.get("note"),
            speed=s.get("speed"),
            done_at=(old.get((s["exercise_id"], idx)) or now) if done else None,
        ))
    await session.flush()
    return await get_session(session, sid)


async def complete_session(session, sid: int, review_note: str | None,
                           duration_minutes: int | None) -> WorkoutSession:
    """«Завершить»: код считает веса на следующий раз по программе (без ИИ), пишет изменения."""
    ws = await get_session(session, sid)
    if ws is None:
        raise ValueError("session not found")
    if review_note is not None:
        ws.review_note = review_note
    if duration_minutes is not None:
        ws.duration_minutes = duration_minutes
    await finish(session, ws)
    return ws


async def cancel_session(session, sid: int) -> bool:
    ws = await session.get(WorkoutSession, sid)
    if ws is None:
        return False
    await session.delete(ws)
    await session.flush()
    return True


async def last_sets(session, exercise_id: int) -> list[dict]:
    """Рабочие подходы из последней завершённой сессии с этим упражнением (для авто-подстановки)."""
    q = (select(SetLog, WorkoutSession.date)
         .join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
         .where(SetLog.exercise_id == exercise_id, SetLog.is_warmup.is_(False))
         .order_by(WorkoutSession.date.desc(), SetLog.set_index))
    rows = (await session.execute(q)).all()
    if not rows:
        return []
    last_date = rows[0][1]
    return [{"weight": sl.weight, "reps": sl.reps, "rpe": sl.rpe}
            for sl, d in rows if d == last_date]


async def exercise_history(session, exercise_id: int, limit: int = 30) -> list[dict]:
    q = (select(SetLog, WorkoutSession.date)
         .join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
         .where(SetLog.exercise_id == exercise_id, SetLog.is_warmup.is_(False))
         .order_by(WorkoutSession.date.desc()))
    rows = (await session.execute(q)).all()
    by_date: dict = {}
    for sl, d in rows:
        b = by_date.setdefault(d, {"date": d, "top_1rm": 0.0,
                                   "best_set": {"weight": 0, "reps": 0}, "total_volume": 0.0})
        one = epley_1rm(sl.weight, sl.reps)
        if one > b["top_1rm"]:
            b["top_1rm"] = one
            b["best_set"] = {"weight": sl.weight, "reps": sl.reps}
        b["total_volume"] += sl.weight * sl.reps
    return list(by_date.values())[:limit]


async def list_sessions(session, project_id: int) -> list[WorkoutSession]:
    q = (select(WorkoutSession)
         .where(WorkoutSession.project_id == project_id)
         .order_by(WorkoutSession.date.desc()))
    return list((await session.execute(q)).scalars().all())


async def set_coach_target(session, template_exercise_id: int, weight: float | None) -> bool:
    te = await session.get(TemplateExercise, template_exercise_id)
    if te is None:
        return False
    te.coach_target_weight = weight
    await session.flush()
    return True


# ── программа тренера (18.10) → services/program.py, решения/2026-10-18-тренер-кодом.md ─────────

def today_local() -> date_cls:
    from zoneinfo import ZoneInfo
    return datetime.now(ZoneInfo(get_settings().app_timezone)).date()


async def blocks_of(session, project_id: int) -> list[prog.Block]:
    q = (select(TrainingBlock).where(TrainingBlock.project_id == project_id)
         .order_by(TrainingBlock.start_date))
    return [prog.Block(b.num, b.name, b.kind, b.start_date, b.end_date, b.rir_min)
            for b in (await session.execute(q)).scalars()]


async def apply_program(session, project_id: int) -> dict:
    """Блоки по датам и места упражнений (код, роль, шаг, схема) — в шаблоны цели.
    Повтор безвреден: блоки пишутся, только если их нет; поля упражнений ставятся заново,
    веса и счётчики не трогаются."""
    have = await blocks_of(session, project_id)
    if not have:
        for num, name, kind, start, end, rir in prog.BLOCKS_2026:
            session.add(TrainingBlock(project_id=project_id, num=num, name=name, kind=kind,
                                      start_date=start, end_date=end, rir_min=rir))
    names = {e.id: e.name for e in (await session.execute(select(Exercise))).scalars()}
    report = {"blocks_added": 0 if have else len(prog.BLOCKS_2026), "set": 0, "missing": []}
    for tpl in await list_templates(session, project_id):
        lay = prog.LAYOUT.get(tpl.name)
        if lay is None:
            report["missing"].append(tpl.name)
            continue
        for te in tpl.exercises:
            row = lay.get(names.get(te.exercise_id, ""))
            if row is None:
                report["missing"].append(f"{tpl.name}: {names.get(te.exercise_id)}")
                continue
            te.code, te.role, te.load, te.step, te.by_block = row
            report["set"] += 1
    await session.flush()
    return report


async def _program_sessions(session, project_id: int) -> tuple[list[WorkoutTemplate], list]:
    """Шаблоны цели и её закрытые тренировки по ним (старые — по шаблонам в архиве — не в счёт)."""
    tpls = await list_templates(session, project_id)
    ids = [t.id for t in tpls]
    if not ids:
        return tpls, []
    q = (select(WorkoutSession)
         .where(WorkoutSession.project_id == project_id, WorkoutSession.completed.is_(True),
                WorkoutSession.template_id.in_(ids))
         .order_by(WorkoutSession.date, WorkoutSession.id))
    return tpls, list((await session.execute(q)).scalars().all())


async def done_dates(session, project_id: int) -> list[date_cls]:
    """Дни сделанных тренировок программы — закрытых, с хоть одним рабочим подходом (для % цели)."""
    _, done = await _program_sessions(session, project_id)
    return [ws.date for ws in done if any(s.done and not s.is_warmup for s in ws.sets)]


def _work_sets(ws: WorkoutSession, exercise_id: int) -> list[dict]:
    return [{"weight": s.weight, "reps": s.reps, "rpe": s.rpe, "speed": s.speed}
            for s in ws.sets if s.exercise_id == exercise_id and s.done and not s.is_warmup]


async def _best_e1rm(session, project_id: int, exercise_id: int, start: date_cls,
                     end: date_cls) -> float:
    q = (select(SetLog).join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
         .where(WorkoutSession.project_id == project_id, SetLog.exercise_id == exercise_id,
                SetLog.done.is_(True), SetLog.is_warmup.is_(False),
                WorkoutSession.date >= start, WorkoutSession.date <= end))
    return max((prog.e1rm(s.weight, s.reps, prog.rir_of(s.rpe))
                for s in (await session.execute(q)).scalars()), default=0.0)


async def _target(session, project_id: int, te: TemplateExercise, block: prog.Block | None,
                  blocks: list[prog.Block], write: bool) -> tuple[float | None, str]:
    """Вес на день. Первая тренировка нового блока: основное (B) — 82 % / 85 % от расчётного
    максимума прошлого блока (решение 18.10); подтягивания с весом — без пересчёта."""
    w, why = te.coach_target_weight, ""
    if block is None or block.kind != "block":
        return w, why
    if (te.target_block or 0) < block.num and block.num in prog.NEW_BLOCK_PCT \
            and prog.role_of(te) == "strength" and te.by_block and te.load == "kg":
        prev = prog.prev_training_block(blocks, block.num)
        best = await _best_e1rm(session, project_id, te.exercise_id, prev.start, prev.end) \
            if prev else 0.0
        nw = prog.new_block_weight(best, block.num, te.step or 2.5)
        if nw is not None:
            pct = round(prog.NEW_BLOCK_PCT[block.num] * 100)
            why = f"новый блок: {pct} % от расчётного максимума {best:.0f}"
            w = nw
            if write:
                te.coach_target_weight, te.misses, te.drops = nw, 0, 0
    if write and (te.target_block or 0) < block.num:
        te.target_block = block.num
    return w, why


async def _plan(session, project_id: int, on: date_cls, template_id: int | None,
                write: bool) -> dict | None:
    tpls, done = await _program_sessions(session, project_id)
    if not tpls:
        return None
    by_id = {t.id: t for t in tpls}
    last = done[-1] if done else None
    if template_id is not None and template_id in by_id:
        tpl = by_id[template_id]
    elif last is not None and last.template_id in by_id:  # A → B → C с места остановки
        tpl = tpls[(tpls.index(by_id[last.template_id]) + 1) % len(tpls)]
    else:
        tpl = tpls[0]
    blocks = await blocks_of(session, project_id)
    block = prog.block_on(blocks, on)
    factor, factor_why = prog.break_factor([d.date for d in done], on)
    names = {e.id: e.name for e in (await session.execute(
        select(Exercise).where(Exercise.id.in_([te.exercise_id for te in tpl.exercises]))
    )).scalars()}
    exercises = []
    for te in tpl.exercises:
        w, why = await _target(session, project_id, te, block, blocks, write)
        p = prog.prescribe(te, block, factor, w)
        p.update(name=names.get(te.exercise_id, f"#{te.exercise_id}"), why=why)
        exercises.append(p)
    # разминка программы + упражнения разминки шаблона, кроме дыхания (оно уже первым в разминке)
    warm = [{"name": p["name"], "how": f"{p['sets']} × {p['lo']}", "min": None}
            for p in exercises if p["role"] == "warmup" and "Дыхание" not in p["name"]]
    return {
        "template": {"id": tpl.id, "name": tpl.name},
        "date": on.isoformat(),
        "block": None if block is None else {
            "num": block.num, "name": block.name, "kind": block.kind,
            "week": block.week(on), "label": block.label(on),
        },
        "factor": factor, "factor_why": factor_why,
        "last": None if last is None else {
            "date": last.date.isoformat(), "template_id": last.template_id,
        },
        "too_soon": bool(last and (on - last.date).days < 2),  # не два дня подряд
        "warmup": prog.WARMUP + warm,
        "exercises": [p for p in exercises if p["role"] != "warmup"],
    }


async def _open_session(session, project_id: int, on: date_cls) -> WorkoutSession | None:
    q = (select(WorkoutSession)
         .where(WorkoutSession.project_id == project_id, WorkoutSession.date == on,
                WorkoutSession.completed.is_(False))
         .order_by(WorkoutSession.id.desc()).limit(1))
    return (await session.execute(q)).scalar_one_or_none()


async def next_workout(session, project_id: int, on: date_cls | None = None,
                       template_id: int | None = None) -> dict | None:
    """Что сегодня: следующая по кругу A → B → C (или выбранная на главной «Тренировок»),
    блок, поправка на перерыв, веса и отдых по программе."""
    on = on or today_local()
    await close_stale(session, project_id, on)
    cur = await _open_session(session, project_id, on)
    if cur is not None and template_id is not None and cur.template_id != template_id:
        cur = None  # выбрана другая тренировка — начатая сегодня не подменяется
    if cur is not None and cur.plan:
        return {**cur.plan, "session_id": cur.id}
    tid = cur.template_id if cur is not None else template_id
    out = await _plan(session, project_id, on, tid, write=False)
    return out and {**out, "session_id": cur.id if cur is not None else None}


async def start_workout(session, project_id: int, on: date_cls | None = None,
                        template_id: int | None = None) -> WorkoutSession:
    """Начать тренировку: план дня — снимком в сессию (по нему считается «Завершить»).
    Уже начатая сегодня — та же сессия (повтор нажатия безвреден)."""
    on = on or today_local()
    await close_stale(session, project_id, on)
    cur = await _open_session(session, project_id, on)
    if cur is not None and (template_id is None or cur.template_id == template_id):
        if cur.plan is None:  # начата старым экраном — план дня дописывается
            plan = await _plan(session, project_id, on, cur.template_id, write=True)
            if plan is not None:
                cur.template_id = plan["template"]["id"]
                cur.plan, cur.factor = plan, plan["factor"]
                await session.flush()
        return cur
    plan = await _plan(session, project_id, on, template_id, write=True)
    if plan is None:
        raise ValueError("no workout templates")
    ws = await create_session(session, {"project_id": project_id, "date": on,
                                        "template_id": plan["template"]["id"]})
    ws.plan, ws.factor = plan, plan["factor"]
    await session.flush()
    return await get_session(session, ws.id)


async def finish(session, ws: WorkoutSession, auto: bool = False) -> dict:
    """Веса на следующий раз — по программе, по отмеченным подходам. Повтор — без пересчёта."""
    if ws.changes is not None:
        ws.completed = True
        await session.flush()
        return ws.changes
    tpl = await session.get(WorkoutTemplate, ws.template_id) if ws.template_id else None
    items, records = [], []
    # шаблон в архиве — история, без пересчёта
    if tpl is not None and tpl.project_id == ws.project_id:
        blocks = await blocks_of(session, ws.project_id)
        block = prog.block_on(blocks, ws.date)
        planned = {p["te_id"]: p for p in ((ws.plan or {}).get("exercises") or [])}
        frozen = ""
        if block is not None and block.kind in ("deload", "test"):
            frozen = "разгрузка: вес блока сохраняется" if block.kind == "deload" else "тест силы"
        elif (ws.factor or 1.0) < 1.0:
            frozen = "после перерыва: вес не меняется"
        names = {e.id: e.name for e in (await session.execute(select(Exercise))).scalars()}
        for te in tpl.exercises:
            sets = _work_sets(ws, te.exercise_id)
            plan = planned.get(te.id) or prog.prescribe(te, block)
            if not sets or prog.role_of(te) == "warmup" or (te.load or "kg") in ("none", "body"):
                continue
            top = max(s["weight"] for s in sets)
            before = te.coach_target_weight
            if frozen:
                v = prog.Verdict("hold", before, frozen, te.misses or 0, te.drops or 0)
            else:
                v = prog.progress(te, plan, sets, block)
                te.coach_target_weight, te.misses, te.drops = v.weight, v.misses, v.drops
            # веса ещё не было (калибровка) — отсчёт от рабочего веса тренировки
            base, to = (before if before is not None else top), v.weight
            d = "hold"
            if to is not None and to != base:
                d = "up" if to > base else "down"
            unit = "см" if te.load == "cm" else "кг"
            items.append({"te_id": te.id, "exercise_id": te.exercise_id, "code": te.code,
                          "name": names.get(te.exercise_id, ""), "from": base, "to": to,
                          "unit": unit, "dir": d, "why": v.why})
            prev = await _prev_best(session, ws, te.exercise_id)
            if prev is not None and top > prev:
                reps = max(s["reps"] for s in sets if s["weight"] == top)
                records.append({
                    "exercise_id": te.exercise_id, "name": names.get(te.exercise_id, ""),
                    "weight": top, "reps": reps, "prev": prev, "unit": unit,
                })
    ws.changes = {"items": items, "records": records}
    ws.completed, ws.completed_at, ws.auto_closed = True, datetime.now(UTC), auto
    await session.flush()
    return ws.changes


async def _prev_best(session, ws: WorkoutSession, exercise_id: int) -> float | None:
    q = (select(SetLog.weight).join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
         .where(WorkoutSession.project_id == ws.project_id, WorkoutSession.id != ws.id,
                WorkoutSession.date <= ws.date, SetLog.exercise_id == exercise_id,
                SetLog.done.is_(True), SetLog.is_warmup.is_(False)))
    vals = [w for (w,) in (await session.execute(q)).all()]
    return max(vals) if vals else None


async def close_stale(session, project_id: int, today: date_cls) -> list[int]:
    """Брошенная тренировка (не закрыта до следующего дня) закрывается по отмеченным подходам;
    без единого отмеченного подхода — остаётся как была (не тренировка)."""
    q = (select(WorkoutSession)
         .where(WorkoutSession.project_id == project_id, WorkoutSession.completed.is_(False),
                WorkoutSession.date < today)
         .order_by(WorkoutSession.date, WorkoutSession.id))
    closed = []
    for ws in (await session.execute(q)).scalars().all():
        if any(s.done and not s.is_warmup for s in ws.sets):
            await finish(session, ws, auto=True)
            closed.append(ws.id)
    return closed


def rest_state(ws: WorkoutSession) -> dict | None:
    """Отдых — от нажатия: время последнего отмеченного подхода (сервер)
    и нижняя граница по роли."""
    done = [s for s in ws.sets if s.done and s.done_at is not None]
    if not done:
        return None
    last = max(done, key=lambda s: s.done_at)
    rest = {p["exercise_id"]: p["rest_s"] for p in ((ws.plan or {}).get("exercises") or [])}
    return {"since": last.done_at, "rest_s": rest.get(last.exercise_id, prog.REST_S["mass"]),
            "exercise_id": last.exercise_id}


async def letter_queue(session, today: date_cls | None = None, days: int = 2) -> list[dict]:
    """Закрытые тренировки без письма AURA за последние дни — для Mac (подписка, Sonnet)."""
    today = today or today_local()
    q = (select(WorkoutSession)
         .where(WorkoutSession.completed.is_(True), WorkoutSession.coach_note.is_(None),
                WorkoutSession.completed_at.is_not(None),
                WorkoutSession.date >= today - timedelta(days=days))
         .order_by(WorkoutSession.date, WorkoutSession.id))
    out = []
    for ws in (await session.execute(q)).scalars().all():
        tpl = await session.get(WorkoutTemplate, ws.template_id) if ws.template_id else None
        ids = {s.exercise_id for s in ws.sets}
        names = {e.id: e.name for e in (await session.execute(
            select(Exercise).where(Exercise.id.in_(ids)))).scalars()} if ids else {}
        by_ex: dict[int, list] = {}
        for s in ws.sets:
            if s.done and not s.is_warmup:
                by_ex.setdefault(s.exercise_id, []).append(
                    {"w": s.weight, "r": s.reps, "rir": prog.rir_of(s.rpe), "speed": s.speed})
        plan = ws.plan or {}
        out.append({
            "id": ws.id, "project_id": ws.project_id, "date": ws.date,
            "template": tpl.name if tpl else None, "block": plan.get("block"),
            "factor_why": plan.get("factor_why") or "", "minutes": ws.duration_minutes,
            "review_note": ws.review_note, "auto_closed": ws.auto_closed,
            "exercises": [{"name": names.get(k, ""), "sets": v} for k, v in by_ex.items()],
            "changes": (ws.changes or {}).get("items", []),
            "records": (ws.changes or {}).get("records", []),
        })
    return out


async def record_letter(session, sid: int, text: str, by: str = "aura") -> WorkoutSession:
    """Письмо AURA после тренировки: объясняет, веса не меняет. Уже есть письмо — ValueError."""
    ws = await get_session(session, sid)
    if ws is None:
        raise LookupError("session not found")
    if ws.coach_note:
        raise ValueError("letter already written")
    ws.coach_note = prog.plain(text)[:4000]
    ws.noted_at = datetime.now(UTC)
    await session.flush()
    return ws
