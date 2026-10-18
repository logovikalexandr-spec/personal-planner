"""Локальный стенд «Тренер и питание» для сценариев в WebKit (check.md рядом).

Только локальная база, не prod. Пустая база после `alembic upgrade head` → цель «Набор массы →
88,5 кг» с вехой «84 кг к 31.12», программа (шаблоны A/B/C по program.LAYOUT; блоки 2026 сдвинуты
так, что блок 1 начался в понедельник этой недели), одна закрытая тренировка A позавчера, вес тела
за неделю, норма питания и план дня (как тренер/питание).

Запуск: `DATABASE_URL=postgresql+asyncpg://…локальная… uv run python docs/fitness/stand.py`
→ id цели в stdout.
"""
import asyncio
from datetime import date, timedelta

from planner.db.models import (
    MealTemplateItem,
    Metric,
    MetricEntry,
    Project,
    TemplateExercise,
    TrainingBlock,
    WorkoutTemplate,
)
from planner.db.session import session_scope
from planner.services import nutrition
from planner.services import program as prog
from planner.services import workouts as svc

# место упражнения → (подходы, повторы от, до, вес); вес у «kg», у «added» — довесок ADDED
DEFAULT = {"power": (4, 3, 3, 6), "strength": (5, 4, 4, 80), "mass": (3, 8, 10, 30),
           "core": (3, 10, 12, None), "warmup": (1, 1, 1, None)}
ADDED = 10
PLAN = [  # слот · блюдо, ккал, Б, Ж, У (тренер/питание, день 3250 / 185 / 80 / 445)
    ("08:30", "Завтрак · Овсянка на ночь", 830, 44, 24, 112),
    ("12:30", "Обед · Дал из красной чечевицы", 745, 31, 18, 110),
    ("16:00", "Коктейль · Молоко, овсянка, банан, протеин", 625, 41, 12, 70),
    ("19:30", "Ужин · Чили с говядиной и рисом", 845, 45, 22, 120),
    ("22:30", "Перед сном · Скир с ягодами", 275, 24, 2, 28),
]


async def main() -> None:
    today = svc.today_local()
    shift = (today - timedelta(days=today.weekday())) - prog.BLOCKS_2026[0][3]
    async with session_scope() as db:
        root = Project(name="Набор массы → 88,5 кг", slug="mass-gain", icon="💪",
                       success_probability=60, target_date=date(2027, 10, 1))
        db.add(root)
        await db.flush()
        pid = root.id
        db.add(Project(name="Веха: 84 кг к 31.12", slug="mass-84", parent_id=pid,
                       target_date=date(2026, 12, 31)))
        for num, name, kind, start, end, rir in prog.BLOCKS_2026:
            db.add(TrainingBlock(project_id=pid, num=num, name=name, kind=kind,
                                 start_date=start + shift, end_date=end + shift, rir_min=rir))
        for i, (tname, rows) in enumerate(prog.LAYOUT.items()):
            tes = []
            for j, (ename, (_, role, load, *_rest)) in enumerate(rows.items()):
                ex = await svc.create_exercise(db, {"name": ename, "muscle_group": role})
                sets, lo, hi, w = DEFAULT[role]
                w = ADDED if load == "added" else w if load == "kg" else None
                tes.append(TemplateExercise(exercise_id=ex.id, order_index=j, target_sets=sets,
                                            rep_low=lo, rep_high=hi, coach_target_weight=w))
            db.add(WorkoutTemplate(project_id=pid, name=tname, order_index=i, exercises=tes))
        await db.flush()
        report = await svc.apply_program(db, pid)

        # позавчера — тренировка A по плану (все подходы с запасом 2): сегодня по кругу B
        on = today - timedelta(days=2)
        plan = await svc.next_workout(db, pid, on)
        ws = await svc.start_workout(db, pid, on, plan["template"]["id"])
        rows = [{"exercise_id": e["exercise_id"], "set_index": k, "weight": e["weight"] or 0,
                 "reps": e["lo"], "done": True,
                 "rpe": None if e["role"] == "power" else 8,
                 "speed": "fast" if e["role"] == "power" else None}
                for e in plan["exercises"] for k in range(e["sets"])]
        await svc.replace_sets(db, ws.id, rows)
        await svc.complete_session(db, ws.id, None, 70)

        metric = Metric(name="Вес тела", unit="кг", good_direction="up")
        db.add(metric)
        await db.flush()
        for k, kg in enumerate((79.0, 79.1, 79.0, 79.3, 79.4)):
            db.add(MetricEntry(metric_id=metric.id, entry_date=today - timedelta(days=6 - k),
                               value=kg))
        await nutrition.set_target(db, pid, {"kcal": 3250, "protein": 185, "fat": 80, "carb": 445})
        for k, (t, name, kcal, p, f, c) in enumerate(PLAN):
            db.add(MealTemplateItem(project_id=pid, order_index=k, time=t, name=name, kcal=kcal,
                                    protein=p, fat=f, carb=c, items=[]))
        await db.commit()
    print({"project_id": pid, "today": str(today), "block_shift_days": shift.days,
           "program": report})


if __name__ == "__main__":
    asyncio.run(main())
