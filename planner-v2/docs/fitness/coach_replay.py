"""Прогон тренера на копии prod (локальный PG, не prod). Пишет JSON с результатами в stdout.

Запуск: `DATABASE_URL=postgresql+asyncpg://…копия… uv run python docs/fitness/coach_replay.py`.
Отчёт — `coach-replay.md` рядом.

1) состояние: apply_program(23), next_workout 19.10 (закрытие брошенных, план A) — сверка
   с программой;
2) история: настоящие рабочие подходы 22.06–28.08 по 18 упражнениям, общим с новыми шаблонами, —
   через program.progress как в блоке 1 «База»; каждое решение сверяется с независимой проверкой
   правила программы (oracle ниже написан по тексту программы, не вызывает progress);
3) перерыв: break_factor на его настоящих датах;
4) первая неделя на его шаблонах: 19.10 A, 21.10 B, 23.10 C по назначенному, 26.10 A — веса.
"""
import asyncio
import json
import math
from datetime import date

from sqlalchemy import select, text

from planner.db.models import Exercise, TemplateExercise
from planner.db.session import session_scope
from planner.services import program as prog
from planner.services import workouts as svc

P = 23
BLOCKS = [prog.Block(*r) for r in prog.BLOCKS_2026]
B1 = prog.block_on(BLOCKS, date(2026, 10, 19))


def oracle(role, step, plan, sets, misses, drops, rir_min):
    """Правило программы словами → (dir, weight, misses, drops). Не вызывает program.progress."""
    top = max(s["weight"] for s in sets)
    at = [s for s in sets if s["weight"] == top]
    lo, hi, need = plan["lo"], plan["hi"], plan["sets"]
    if role == "power":
        ok = len(at) >= need and all(s["reps"] >= lo for s in at)
        return ("up", top + step, 0, 0) if ok else ("hold", top, 0, drops)
    below = [s for s in at if s["reps"] < lo]
    if below:
        if role != "strength":
            return ("hold", top, 0, drops)
        misses += 1
        if drops < 2 and (misses >= 2 or drops >= 1) and top > 0:
            five = math.floor(top * 0.95 / step + 1e-9) * step
            return ("down", round(min(five, top - step), 2), 0, drops + 1)
        return ("hold", top, misses, drops)
    if len(at) < need:
        return ("hold", top, 0, drops)
    rir = [None if s["rpe"] is None else max(0, round(10 - s["rpe"])) for s in at]
    reserve = all(r is None or r >= rir_min for r in rir)
    if lo == hi:
        return ("up", top + step, 0, 0) if reserve else ("hold", top, 0, drops)
    if all(s["reps"] >= hi for s in at) and reserve:
        return ("up", top + step, 0, 0)
    return ("hold", top, 0, drops)


async def main():
    out = {}
    async with session_scope() as db:
        out["apply"] = await svc.apply_program(db, P)
        await db.commit()

        stale_before = [r for r in (await db.execute(text(
            "select id, date, template_id from workout_session"
            " where project_id=23 and not completed order by date"))).all()]
        nxt = await svc.next_workout(db, P, date(2026, 10, 19))
        await db.commit()
        closed = (await db.execute(text(
            "select id, date, template_id, auto_closed, changes::text from workout_session"
            " where project_id=23 and auto_closed"))).all()
        still = (await db.execute(text(
            "select id, date from workout_session where project_id=23 and not completed"))).all()
        out["stale"] = {"open_before": [[r[0], str(r[1]), r[2]] for r in stale_before],
                        "closed": [[r[0], str(r[1]), r[2], r[4]] for r in closed],
                        "still_open": [[r[0], str(r[1])] for r in still]}
        out["next_19_10"] = {k: nxt[k] for k in ("template", "block", "factor", "factor_why",
                                                  "too_soon", "warmup", "session_id")}
        keys = ("code", "name", "role", "sets", "lo", "hi", "weight", "rest_s", "note")
        out["next_19_10"]["exercises"] = [{k: e[k] for k in keys} for e in nxt["exercises"]]

        # 2) история через правила
        tes = {}
        for tpl in await svc.list_templates(db, P):
            for te in tpl.exercises:
                tes.setdefault(te.exercise_id, (tpl.name, te))
        names = {e.id: e.name for e in (await db.execute(select(Exercise))).scalars()}
        rows = (await db.execute(text(
            "select ws.date, sl.exercise_id, sl.weight, sl.reps, sl.rpe from set_log sl"
            " join workout_session ws on ws.id = sl.session_id"
            " where ws.project_id = 23 and sl.done and not sl.is_warmup"
            " order by ws.date, ws.id, sl.set_index"))).all()
        hist = {}
        for d, ex, w, r, rpe in rows:
            if ex in tes:
                hist.setdefault(ex, {}).setdefault(str(d), []).append(
                    {"weight": w, "reps": r, "rpe": rpe, "speed": None})
        replay, mism = [], 0
        for ex, by_date in hist.items():
            tname, te = tes[ex]
            # копия состояния: в базе ничего не меняем
            st = TemplateExercise(id=te.id, exercise_id=ex, code=te.code, role=te.role,
                                  load=te.load, step=te.step, by_block=te.by_block,
                                  target_sets=te.target_sets, rep_low=te.rep_low,
                                  rep_high=te.rep_high, coach_target_weight=None, misses=0, drops=0)
            plan = prog.prescribe(st, B1)
            role, step = prog.role_of(st), st.step if st.step is not None else 2.5
            rir_min = (B1.rir_min or 2) if role == "strength" else 0
            steps = []
            for d, sets in by_date.items():
                v = prog.progress(st, plan, sets, B1)
                o = None
                if v.dir != "none":
                    o = oracle(role, step, plan, sets, st.misses or 0, st.drops or 0, rir_min)
                    same = (o[0] == v.dir and abs((o[1] or 0) - (v.weight or 0)) < 1e-6
                            and o[2] == v.misses and o[3] == v.drops)
                    mism += 0 if same else 1
                shown = " ".join(
                    f"{s['weight']:g}×{s['reps']}" + ("" if s["rpe"] is None else f"@{s['rpe']:g}")
                    for s in sets)
                steps.append({"date": d, "sets": shown, "dir": v.dir, "to": v.weight, "why": v.why,
                    "oracle": o and list(o[:2]), "ok": o is None or o[0] == v.dir})
                st.coach_target_weight, st.misses, st.drops = v.weight, v.misses, v.drops
            replay.append({"exercise": names[ex], "template": tname, "code": st.code, "role": role,
                           "load": st.load, "step": step, "plan": f"{plan['sets']}×{plan['lo']}"
                           + ("" if plan["lo"] == plan["hi"] else f"–{plan['hi']}"),
                           "steps": steps})
        out["replay"] = sorted(replay, key=lambda r: (r["template"], r["code"] or ""))
        out["replay_mismatch"] = mism
        out["replay_decisions"] = sum(1 for r in replay for s in r["steps"] if s["dir"] != "none")

        # 3) перерыв на настоящих датах
        dates = sorted({date.fromisoformat(d) for b in hist.values() for d in b})
        out["breaks"] = [[str(d), *prog.break_factor(dates, d)] for d in dates]

        # 4) первая неделя на его шаблонах (копия базы)
        week = []
        for on, letter in ((date(2026, 10, 19), "A"), (date(2026, 10, 21), "B"),
                           (date(2026, 10, 23), "C")):
            ws = await svc.start_workout(db, P, on)
            sets = []
            for e in ws.plan["exercises"]:
                if e["role"] == "warmup" or e["load"] in ("none",):
                    continue
                w = e["weight"]
                if w is None and e["load"] in ("body", "added"):
                    w = 0
                if w is None:
                    continue  # нет веса — калибровка на тренировке
                reps = e["hi"] if e["role"] == "mass" else e["lo"]
                for i in range(e["sets"]):
                    sets.append({"exercise_id": e["exercise_id"], "set_index": i, "weight": w,
                                 "reps": reps, "rpe": 8, "done": True,
                                 "speed": "fast" if e["role"] == "power" else None})
            await svc.replace_sets(db, ws.id, sets)
            rest = svc.rest_state(await svc.get_session(db, ws.id))
            await svc.complete_session(db, ws.id, None, 70)
            await db.commit()
            ws = await svc.get_session(db, ws.id)
            week.append({"date": str(on), "template": ws.plan["template"]["name"],
                         "expected": letter, "factor": ws.factor,
                         "rest_last": rest and rest["rest_s"],
                         "changes": [[i["code"], i["name"], i["from"], i["to"], i["dir"], i["why"]]
                                     for i in ws.changes["items"]],
                         "records": ws.changes["records"]})
        nxt = await svc.next_workout(db, P, date(2026, 10, 26))
        week.append({"date": "2026-10-26", "next": nxt["template"]["name"], "factor": nxt["factor"],
                     "squat": next((e["weight"] for e in nxt["exercises"]
                                    if e["name"] == "Приседания со штангой"), None)})
        q = await svc.letter_queue(db, date(2026, 10, 24))
        week.append({"letter_queue_24_10": [[i["id"], str(i["date"]), i["template"],
                                              len(i["changes"])] for i in q]})
        out["week"] = week
        await db.rollback()
    print(json.dumps(out, ensure_ascii=False, default=str, indent=1))


if __name__ == "__main__":
    asyncio.run(main())
