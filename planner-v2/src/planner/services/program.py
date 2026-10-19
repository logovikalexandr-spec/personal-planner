"""Программа тренера «масса + сила + взрывная сила» 19.10–31.12.2026 — кодом.

Источник истины — тренер/программа.md; код её исполняет, не придумывает (Александр 18.10: «тренера
самого не меняй»). Здесь: блоки по датам, роль упражнения (A взрыв · B сила · C масса · D пресс),
назначение на день, прогрессия по «Завершить», разгрузка, перерывы, отдых. ИИ веса не меняет
(решение 18.10 coach-aura-head-planner-rules) → решения/2026-10-18-тренер-кодом.md.

Функции без БД; работа с базой — services/workouts.py.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date

# ── программа ─────────────────────────────────────────────────────────────────────────────────

ROLE = {"W": "warmup", "A": "power", "B": "strength", "C": "mass", "D": "core"}
# отдых — нижняя граница программы: A 2–3 мин, B 3–4, C 1,5–2;
# пресс — 1,5 (в программе нет, выбор ALEX 18.10)
REST_S = {"warmup": 0, "power": 120, "strength": 180, "mass": 90, "core": 90}
DROP = 0.05  # повторы падают 2 тренировки подряд → −5 %; повторится — ещё −5 % (всего −10 %)
MAX_DROPS = 2
NEW_BLOCK_PCT = {2: 0.82, 3: 0.85}  # основное (B) в новом блоке — от расчётного максимума
DELOAD_WEIGHT = 0.90  # разгрузка: подходов вдвое меньше, веса −10 %
COMEBACK = (0.65, 0.80, 0.90)  # перерыв больше 4 недель: 60–70 % и возврат за 2–3 тренировки
START_KG = 77.5  # тренер/программа.md «Цель: 77,5 → 84 кг к 31.12» — начало линии веса в % цели (вес 19.10, выбор Александра 19.10)

BLOCKS_2026 = [  # num, name, kind, start, end, rir_min (запас в основном B)
    (1, "База", "block", date(2026, 10, 19), date(2026, 11, 8), 2),
    (1, "Разгрузка", "deload", date(2026, 11, 9), date(2026, 11, 15), None),
    (2, "Сила", "block", date(2026, 11, 16), date(2026, 12, 6), 1),
    (2, "Разгрузка", "deload", date(2026, 12, 7), date(2026, 12, 13), None),
    (3, "Мощность", "block", date(2026, 12, 14), date(2026, 12, 27), 2),
    (3, "Тест", "test", date(2026, 12, 28), date(2026, 12, 31), None),
]


def _bb(*schemes) -> dict:
    """Схема основного по блокам 1–3: (подходы, повторы[, заметка])."""
    out = {}
    for i, sc in enumerate(schemes, start=1):
        sets, reps, *note = sc
        out[str(i)] = {"sets": sets, "lo": reps, "hi": reps, **({"note": note[0]} if note else {})}
    return out


_UP = "+ 3 броска медбола вверх после каждого подхода"
_THROWS = "+ 3 броска медбола после каждого подхода"
_BACK = "+ 3 броска медбола назад через голову после каждого подхода"
_NECK = ("C5", "mass", "kg", 2.5, None)

# шаблон → упражнение (имя в базе) → (код, роль, нагрузка, шаг, схема по блокам)
# шаг: штанга 2,5 (присед и тяга в B — 5), гантели 2, тренажёр — плитка 5 (малые блоки — 2,5)
LAYOUT: dict[str, dict[str, tuple]] = {
    "Низ · Сила (A)": {
        "Дыхание 90/90 (разминка)": ("W", "warmup", "none", 0, None),
        "Броски медбола вверх": ("A1", "power", "kg", 1, None),
        "Приседания со штангой": ("B1", "strength", "kg", 5, _bb((4, 6), (5, 4), (4, 3, _UP))),
        "Жим гантелей на наклонной 30°": ("B2", "strength", "kg", 2, None),
        "Румынская тяга": ("C1", "mass", "kg", 2.5, None),
        "Тяга гантели в наклоне": ("C2", "mass", "kg", 2, None),
        "Болгарские сплит-приседы": ("C3", "mass", "kg", 2, None),
        "Махи гантелями в стороны": ("C4", "mass", "kg", 2, None),
        "Разгибания на трицепс над головой (блок)": ("C4", "mass", "kg", 2.5, None),
        "Шея — сгибание с диском": _NECK,
        "Шея — разгибание с диском": _NECK,
        "Подъём ног в висе": ("D1", "core", "body", 0, None),
        "Пресс — упор Паллоф": ("D2", "core", "kg", 2.5, None),
    },
    "Верх · Сила (B)": {
        "Дыхание 90/90 (разминка)": ("W", "warmup", "none", 0, None),
        "Наружная ротация плеча (блок)": ("W", "warmup", "kg", 0, None),
        "Броски медбола от груди": ("A1", "power", "kg", 1, None),
        "Жим штанги лёжа": ("B1", "strength", "kg", 2.5, _bb((4, 6), (5, 4), (4, 3, _THROWS))),
        "Подтягивания с весом": ("B2", "strength", "added", 2.5, _bb((4, 6), (4, 5), (4, 4))),
        "Жим гантелей сидя": ("C1", "mass", "kg", 2, None),
        "Горизонтальная тяга блока сидя": ("C2", "mass", "kg", 5, None),
        "Брусья": ("C3", "mass", "added", 2.5, None),
        "Сгибания на бицепс штанга": ("C4", "mass", "kg", 2.5, None),
        "Разгибания на трицепс": ("C4", "mass", "kg", 2.5, None),
        "Подъём на носки стоя": ("C5", "mass", "kg", 5, None),
        "Скручивания на верхнем блоке": ("D1", "core", "kg", 5, None),
        "Ролик для пресса": ("D2", "core", "body", 0, None),
    },
    "Мощность (C)": {
        "Дыхание 90/90 (разминка)": ("W", "warmup", "none", 0, None),
        "Взятие на грудь с виса": ("A1", "power", "kg", 2.5,
                                   {"1": {"sets": 5, "lo": 3, "hi": 3, "hold": True,
                                          "note": "блок 1: техника с лёгким весом"}}),
        "Броски медбола назад": ("A2", "power", "kg", 1, None),
        "Становая тяга с трап-грифом": (
            "B1", "strength", "kg", 5, _bb((4, 5), (5, 3), (3, 3, _BACK))
        ),
        "Армейский жим": ("B2", "strength", "kg", 2.5, _bb((3, 8), (3, 6), (3, 5))),
        "Жим ногами": ("C1", "mass", "kg", 5, None),
        "Вертикальная тяга блока": ("C2", "mass", "kg", 5, None),
        "Сгибания ног лёжа": ("C3", "mass", "kg", 5, None),
        "Тяга к лицу (Face Pull)": ("C4", "mass", "kg", 2.5, None),
        "Молотки": ("C4", "mass", "kg", 2, None),
        "Подъём на носки сидя": ("C5", "mass", "kg", 5, None),
        "Шея — сгибание с диском": _NECK,
        "Шея — разгибание с диском": _NECK,
        "Подъём ног в висе": ("D1", "core", "body", 0, None),
        "Фермерская прогулка 30 м": ("D2", "core", "kg", 2, None),
    },
}

# разминка 10 мин (программа: «Устройство каждой тренировки»); дыхание 90/90 — первые 3 мин
WARMUP = [
    {"name": "Дыхание 90/90", "how": "лёжа, голени на скамье: вдох носом в живот и нижние рёбра, "
                                      "полный выдох ртом 6–8 с; 6–8 циклов", "min": 3},
    {"name": "Ходьба в подъём или велотренажёр", "how": "без усталости", "min": 5},
    {"name": "Мобилизация бёдер и грудного отдела", "how": "", "min": None},
    {"name": "Броски медбола с нарастанием", "how": "2 подхода", "min": None},
]


# ── блоки и перерывы ──────────────────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Block:
    num: int
    name: str
    kind: str  # block | deload | test
    start: date
    end: date
    rir_min: int | None = None

    def week(self, on: date) -> int:
        return (on - self.start).days // 7 + 1

    def label(self, on: date) -> str:
        if self.kind == "deload":
            return f"Разгрузка после блока {self.num}"
        if self.kind == "test":
            return "Тест силы"
        return f"Блок {self.num} «{self.name}» · неделя {self.week(on)}"


def block_on(blocks: list[Block], on: date) -> Block | None:
    return next((b for b in blocks if b.start <= on <= b.end), None)


def prev_training_block(blocks: list[Block], num: int) -> Block | None:
    return next((b for b in blocks if b.kind == "block" and b.num == num - 1), None)


def break_factor(done_dates: list[date], on: date) -> tuple[float, str]:
    """Поправка на перерыв по датам закрытых тренировок программы (18.10, согласие Александра):
    до 7 дней — без изменений; 8–14 — −5 %; 15–28 — −10 %; больше 4 недель — 65 %
    и возврат за 3 тренировки."""
    ds = sorted(d for d in done_dates if d < on)
    if not ds:
        return 1.0, ""
    gap = (on - ds[-1]).days
    if gap > 28:
        return COMEBACK[0], f"перерыв {gap} дн.: 65 %, возврат за 3 тренировки"
    # возврат после длинного перерыва идёт, пока не сделано 3 тренировки
    for i in range(len(ds) - 1, 0, -1):
        if (ds[i] - ds[i - 1]).days > 28:
            k = len(ds) - i
            if k < len(COMEBACK):
                return COMEBACK[k], f"возврат после перерыва: {round(COMEBACK[k] * 100)} %"
            break
    if gap > 14:
        return 0.90, f"перерыв {gap} дн.: −10 %"
    if gap > 7:
        return 0.95, f"перерыв {gap} дн.: −5 %"
    return 1.0, ""


# ── назначение на день ────────────────────────────────────────────────────────────────────────

def round_to(x: float, step: float) -> float:
    if not step:
        return round(x, 1)
    return round(round(x / step) * step, 2)


def floor_to(x: float, step: float) -> float:
    if not step:
        return round(x, 1)
    return round(math.floor(x / step + 1e-9) * step, 2)


def rir_of(rpe: float | None) -> int | None:
    """Экран пишет запас кнопкой «3+ / 2 / 1 / 0» как RPE 7 / 8 / 9 / 10."""
    return None if rpe is None else max(0, round(10 - rpe))


def e1rm(weight: float, reps: int, rir: int | None) -> float:
    """Расчётный максимум (Эпли) с учётом запаса: повторов «могло быть» reps + rir."""
    n = reps + (rir or 0)
    return float(weight) if n <= 1 else weight * (1 + n / 30)


def role_of(te) -> str:
    return te.role or "mass"


def scheme(te, block: Block | None) -> dict:
    """Подходы и повторы на день: схема блока (основное B), иначе шаблон."""
    bb = (te.by_block or {}).get(str(block.num)) if block else None
    if bb:
        return {"sets": bb["sets"], "lo": bb["lo"], "hi": bb["hi"], "note": bb.get("note"),
                "hold": bool(bb.get("hold"))}
    return {
        "sets": te.target_sets, "lo": te.rep_low, "hi": te.rep_high, "note": None, "hold": False
    }


def prescribe(te, block: Block | None, factor: float = 1.0, weight: float | None = None) -> dict:
    """Назначение упражнения на день: подходы, повторы, вес, отдых, заметка."""
    role = role_of(te)
    sc = scheme(te, block)
    w = te.coach_target_weight if weight is None else weight
    sets, note = sc["sets"], sc["note"]
    if block and block.kind == "deload" and role != "warmup":
        sets = max(1, math.ceil(sets / 2))
        factor *= DELOAD_WEIGHT
    if block and block.kind == "test" and role == "strength":
        note = "тест: подход на 3–5 повторов до 1 в запасе → расчётный максимум"
    if w is not None and factor != 1.0 and (te.load or "kg") in ("kg", "added"):
        w = floor_to(w * factor, te.step or 2.5)
    return {"te_id": te.id, "exercise_id": te.exercise_id, "code": te.code, "role": role,
            "load": te.load or "kg", "unit": "см" if te.load == "cm" else "кг",
            "sets": sets, "lo": sc["lo"], "hi": sc["hi"], "weight": w, "step": te.step or 2.5,
            "rest_s": REST_S[role], "note": note, "hold": sc["hold"]}


def new_block_weight(best_e1rm: float, num: int, step: float) -> float | None:
    pct = NEW_BLOCK_PCT.get(num)
    return round_to(best_e1rm * pct, step) if pct and best_e1rm > 0 else None


# ── прогрессия по «Завершить» ─────────────────────────────────────────────────────────────────

@dataclass
class Verdict:
    dir: str  # up | hold | down | none
    weight: float | None
    why: str
    misses: int
    drops: int


def _fmt(x: float) -> str:
    return f"{x:g}".replace(".", ",")


def _sets(n: int) -> str:
    """«все 3 подхода», «все 5 подходов»."""
    if n % 10 == 1 and n % 100 != 11:
        return f"{n} подход"
    if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14):
        return f"{n} подхода"
    return f"{n} подходов"


def _of(n: int) -> str:
    """«из 1 подхода», «из 4 подходов»."""
    return f"{n} подхода" if n % 10 == 1 and n % 100 != 11 else f"{n} подходов"


def progress(te, plan: dict, sets: list[dict], block: Block | None) -> Verdict:
    """Решение по упражнению после тренировки — правило программы, без ИИ.

    sets — отмеченные рабочие подходы: {"weight", "reps", "rpe", "speed"}. Опора — вес, на котором
    реально работал (первая неделя — калибровка: дошёл до рабочего веса — с него и дальше).
    """
    role, load, step = role_of(te), te.load or "kg", te.step if te.step is not None else 2.5
    misses, drops = te.misses or 0, te.drops or 0
    if role == "warmup" or load in ("none", "body") or not sets:
        return Verdict("none", te.coach_target_weight, "", misses, drops)
    top = max(s["weight"] for s in sets)
    if top <= 0 and load != "added":
        return Verdict("none", te.coach_target_weight, "", misses, drops)
    at_top = [s for s in sets if s["weight"] == top]
    lo, hi, need = plan["lo"], plan["hi"], plan["sets"]
    full = len(at_top) >= need
    missed = any(s["reps"] < lo for s in at_top)
    rir_min = 0
    if role == "strength":
        rir_min = block.rir_min if block and block.rir_min is not None else 2
    rirs = [rir_of(s.get("rpe")) for s in at_top]
    reserve_ok = all(r is None or r >= rir_min for r in rirs)
    up = Verdict("up", round(top + step, 2), "", 0, 0)

    if role == "power":
        if plan.get("hold"):
            return Verdict("hold", top, plan.get("note") or "техника", 0, drops)
        if any(s.get("speed") == "slow" for s in at_top):
            return Verdict("hold", top, "скорость упала", 0, drops)
        if full and not missed:
            up.why = "скорость держалась"
            return up
        return Verdict("hold", top, f"сделал {len(at_top)} из {_of(need)}", 0, drops)

    if missed:
        if role != "strength":
            return Verdict("hold", top, f"ниже {lo} повторов: вес тот же", 0, drops)
        misses += 1
        if drops < MAX_DROPS and (misses >= 2 or drops >= 1) and top > 0:
            w = max(0.0, min(floor_to(top * (1 - DROP), step), round(top - step, 2)))
            why = ("повторы падают 2 тренировки подряд: −5 %" if drops == 0
                   else "повторы снова упали: ещё −5 %")
            return Verdict("down", w, why, 0, drops + 1)
        if drops >= MAX_DROPS:
            why = "повторы падают и после −10 %: нужна разгрузка"
            return Verdict("hold", top, why, misses, drops)
        why = f"ниже {lo} повторов: вес тот же, повторится, будет −5 %"
        return Verdict("hold", top, why, misses, drops)
    if not full:
        return Verdict("hold", top, f"рабочий вес {_fmt(top)}: {len(at_top)} из {_of(need)}",
                       0, drops)
    if lo == hi:
        if reserve_ok:
            up.why = f"все {_sets(need)}" + (f" с запасом {rir_min}+" if rir_min else "")
            return up
        return Verdict("hold", top, "запаса не осталось", 0, drops)
    if all(s["reps"] >= hi for s in at_top) and reserve_ok:
        up.why = f"{hi} повторов во всех подходах"
        return up
    reps = ", ".join(str(s["reps"]) for s in at_top)
    why = f"{reps}: до {hi} не дошёл" if reserve_ok else "запаса не осталось"
    return Verdict("hold", top, why, 0, drops)


# ── Telegram без разметки ─────────────────────────────────────────────────────────────────────

def plain(text: str) -> str:
    """Telegram показывает сырую разметку (#, **, `) — снять её, списки — точками."""
    out = []
    for line in (text or "").replace("\r", "").split("\n"):
        s = line.strip()
        while s.startswith("#"):
            s = s[1:].lstrip()
        if s.startswith(("* ", "- ")):
            s = "• " + s[2:]
        for mark in ("**", "__", "`"):
            s = s.replace(mark, "")
        out.append(s)
    return "\n".join(out).strip()
