from __future__ import annotations

import datetime as dt
from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, Field, model_validator


# Только эти значения (12.10, аудит ALEX F042): «open» и «med», записанные мимо списка, прятали задачу со всех экранов.
TaskStatus = Literal["todo", "in_progress", "done", "wont_do", "archived"]
TaskPriority = Literal["none", "low", "medium", "high"]


class TagOut(BaseModel):
    id: int
    name: str
    color: str | None = None

    model_config = {"from_attributes": True}


class TagCreate(BaseModel):
    name: str
    color: str | None = None


class ReminderIn(BaseModel):
    kind: Literal["relative", "absolute"]
    offset_minutes: int | None = Field(default=None, ge=0)
    at_time: time | None = None

    @model_validator(mode="after")
    def validate_shape(self):
        if self.kind == "relative" and (
            self.offset_minutes is None or self.at_time is not None
        ):
            raise ValueError("relative reminder requires offset_minutes only")
        if self.kind == "absolute" and (
            self.at_time is None or self.offset_minutes is not None
        ):
            raise ValueError("absolute reminder requires at_time only")
        return self


class TaskCreate(BaseModel):
    title: str
    project_id: int | None = None
    priority: TaskPriority = "none"
    due_date: date | None = None
    due_time: time | None = None
    end_date: date | None = None
    end_time: time | None = None
    description: str | None = None
    recurrence: str | None = None
    parent_task_id: int | None = None
    tag_ids: list[int] | None = None
    reminders: list[ReminderIn] = Field(default_factory=list)


class AttachmentOut(BaseModel):
    id: int
    kind: str
    # Байты — /api/attachments/{id}/file под заголовками авторизации; клиент показывает blob: (аудит ALEX 12.10 F043).

    model_config = {"from_attributes": True}


class TaskOut(BaseModel):
    id: int
    created_at: datetime
    title: str
    project_id: int | None
    inbox_origin: bool = False
    priority: str
    status: str
    due_date: date | None
    due_time: time | None
    end_date: date | None = None
    end_time: time | None = None
    recurrence: str | None = None
    # Нужен и в списках: клиент отличает будущий recurring-successor от обычной
    # будущей задачи и скрывает его из «Все» до наступления срока.
    recurrence_json: dict | None = None
    has_reminders: bool = False
    done_at: datetime | None = None     # момент закрытия (done/wont_do) — для секций/retention
    description: str | None = None
    parent_task_id: int | None = None
    progress: int = 0
    pinned: bool = False
    stage_id: int | None = None
    stage_label: str | None = None      # «этап N» (вычисляется из Stage.order_index)
    stage_status: str | None = None     # done|current|future|late — цвет метки
    impact: int | None = None
    tags: list[TagOut] = []
    attachments: list[AttachmentOut] = []

    model_config = {"from_attributes": True}


class TaskPatch(BaseModel):
    title: str | None = None
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    project_id: int | None = None
    due_date: date | None = None
    due_time: time | None = None
    end_date: date | None = None
    end_time: time | None = None
    description: str | None = None
    recurrence: str | None = None
    recurrence_json: RecurrenceJson | None = None
    progress: int | None = None
    pinned: bool | None = None
    parent_task_id: int | None = None
    stage_id: int | None = None
    impact: int | None = None
    tag_ids: list[int] | None = None
    reminders: list[ReminderIn] | None = None


class RecurrenceEnd(BaseModel):
    type: str = "never"  # never | date | count
    value: str | int | None = None


class RecurrenceJson(BaseModel):
    freq: str  # daily | weekly | monthly | yearly
    interval: int = 1
    weekdays: list[int] | None = None  # 0=Mon..6=Sun, for weekly
    monthday: int | None = None  # for monthly
    base: str = "due"  # due | completion | dates
    specific_dates: list[str] | None = None  # ISO dates, for base=dates
    end: RecurrenceEnd = RecurrenceEnd()


class CheckItemIn(BaseModel):
    title: str
    done: bool | None = None
    order_index: int | None = None


class CheckItemPatch(BaseModel):
    title: str | None = None
    done: bool | None = None
    order_index: int | None = None


class CheckItemOut(BaseModel):
    id: int
    task_id: int
    title: str
    done: bool
    order_index: int

    model_config = {"from_attributes": True}


class RemindersPut(BaseModel):
    reminders: list[ReminderIn] = []


class ReminderOut(BaseModel):
    id: int
    task_id: int
    kind: str
    offset_minutes: int | None = None
    at_time: time | None = None

    model_config = {"from_attributes": True}


class TaskDetailOut(TaskOut):
    progress: int = 0
    pinned: bool = False
    recurrence_json: RecurrenceJson | None = None
    checkitems: list[CheckItemOut] = []
    reminders: list[ReminderOut] = []
    subtasks: list[TaskOut] = []


class TaskPatchResult(BaseModel):
    task: TaskDetailOut
    next_task: TaskDetailOut | None = None


class ProjectOut(BaseModel):
    id: int
    name: str
    slug: str
    is_inbox: bool
    parent_id: int | None = None
    color: str | None = None
    icon: str | None = None
    pinned: bool = False
    order_index: int = 0
    open_count: int = 0
    # AI-слой (заполняет human-in-loop Claude, бэк LLM не зовёт)
    success_probability: int | None = None
    success_probability_prev: int | None = None  # для тренда ▲/▼ шанса
    target_date: date | None = None
    ai_notes: list[AiNote] | None = None
    weeks_left: int | None = None  # computed из target_date

    model_config = {"from_attributes": True}


class AiNote(BaseModel):
    date: date
    type: str  # accelerate | risk | info
    text: str


class ProjectAiUpdate(BaseModel):
    """Write-API human-in-loop: PUT /api/projects/{id}/ai."""

    success_probability: int | None = None
    target_date: date | None = None
    ai_notes: list[AiNote] | None = None


class StageCreate(BaseModel):
    project_id: int
    name: str
    order_index: int | None = None
    start_date: date | None = None
    end_date: date | None = None
    status: str = "future"  # done | current | future | late
    progress: int = 0
    is_milestone: bool = False
    milestone_date: date | None = None
    depends_on_ids: list[int] | None = None


class StagePatch(BaseModel):
    name: str | None = None
    order_index: int | None = None
    start_date: date | None = None
    end_date: date | None = None
    status: str | None = None
    progress: int | None = None
    is_milestone: bool | None = None
    milestone_date: date | None = None
    depends_on_ids: list[int] | None = None


class StageOut(BaseModel):
    id: int
    project_id: int
    name: str
    order_index: int
    start_date: date | None = None
    end_date: date | None = None
    status: str
    progress: int
    is_milestone: bool
    milestone_date: date | None = None
    depends_on_ids: list[int] = []

    model_config = {"from_attributes": True}


class MilestoneOut(BaseModel):
    """Веха для календаря: лёгкая проекция Stage (флажок цвета проекта)."""
    id: int
    project_id: int
    name: str
    milestone_date: date
    status: str

    model_config = {"from_attributes": True}


class ProjectPatch(BaseModel):
    name: str | None = None
    parent_id: int | None = None
    color: str | None = None
    icon: str | None = None
    pinned: bool | None = None
    order_index: int | None = None


class ProjectOrderItem(BaseModel):
    id: int
    parent_id: int | None = None
    order_index: int


class CountsOut(BaseModel):
    all: int
    today: int
    overdue: int
    tomorrow: int
    next7: int
    inbox: int


class ProjectCreate(BaseModel):
    name: str
    parent_id: int | None = None
    color: str | None = None
    icon: str | None = None
    slug: str | None = None


class InboxOut(BaseModel):
    id: int
    kind: str
    source: str
    raw_content: str
    status: str
    created_at: datetime
    attachments: list[AttachmentOut] = []

    model_config = {"from_attributes": True}


class TriageIn(BaseModel):
    project_id: int
    title: str
    priority: str = "none"
    due_date: date | None = None


class ResolveIn(BaseModel):
    # id созданной из входящего задачи — чтобы перенести вложения (фото) на неё.
    task_id: int | None = None


# ── Форк E: привычки + метрики ─────────────────────────────────────────────── #
class HabitCreate(BaseModel):
    name: str
    color: str = "#5B8DEF"
    mark_type: str = "check"
    target: float | None = None
    unit: str | None = None
    step: float | None = None
    schedule_kind: str = "daily"
    schedule_n: int | None = None
    schedule_days: list[int] | None = None
    goal_date: date | None = None
    goal_total: int | None = None
    purpose: str | None = None


class HabitPatch(BaseModel):
    name: str | None = None
    color: str | None = None
    mark_type: str | None = None
    target: float | None = None
    unit: str | None = None
    step: float | None = None
    schedule_kind: str | None = None
    schedule_n: int | None = None
    schedule_days: list[int] | None = None
    goal_date: date | None = None
    goal_total: int | None = None
    archived: bool | None = None
    order_index: int | None = None
    purpose: str | None = None


class HabitOut(BaseModel):
    id: int
    name: str
    color: str
    mark_type: str
    target: float | None = None
    unit: str | None = None
    step: float | None = None
    schedule_kind: str
    schedule_n: int | None = None
    schedule_days: list[int] | None = None
    goal_date: date | None = None
    goal_total: int | None = None
    purpose: str | None = None
    record_streak: int
    archived: bool
    order_index: int
    # computed (на дату запроса)
    today_value: float = 0
    done_today: bool = False
    streak: int = 0
    week: list[bool] = []       # 7 дней по зачёту (пн..вс окна)
    heat7: list[int] = []       # градиент-уровни 0-4 за 7 дней


class HabitEntryIn(BaseModel):
    date: date
    delta: float | None = None   # для add (count)
    value: float | None = None   # для backfill (абсолютное)


class MetricCreate(BaseModel):
    name: str
    unit: str | None = None
    good_direction: str = "up"
    color: str = "#3FB68B"


class MetricPatch(BaseModel):
    name: str | None = None
    unit: str | None = None
    good_direction: str | None = None
    color: str | None = None
    archived: bool | None = None
    order_index: int | None = None


class MetricEntryOut(BaseModel):
    entry_date: date
    value: float
    model_config = {"from_attributes": True}


class HabitDayLevel(BaseModel):
    date: date
    level: int


class HabitHistoryOut(BaseModel):
    month: str
    pct30: float
    days: list[HabitDayLevel] = []


# История привычек: недельная тепловая карта (привычки × Пн–Вс) за прошлые недели.
class HabitWeekRowOut(BaseModel):
    habit_id: int
    name: str
    color: str
    levels: list[int]  # 7 уровней 0-4, Пн..Вс


class WeekHeatOut(BaseModel):
    week_start: date
    week_end: date
    marks: int  # сколько ячеек с зачётом (level>0) за неделю
    rows: list[HabitWeekRowOut] = []


class MetricOut(BaseModel):
    id: int
    name: str
    unit: str | None = None
    good_direction: str
    color: str
    archived: bool
    order_index: int
    latest: float | None = None
    delta: float | None = None       # latest - предыдущий
    entries: list[MetricEntryOut] = []


class MetricMeasureIn(BaseModel):
    date: date
    value: float


# ─── Workout-лог ────────────────────────────────────────────────────────────

class ExerciseCreate(BaseModel):
    name: str
    muscle_group: str = "other"
    equipment: str | None = None
    is_custom: bool = True
    default_rep_low: int | None = None
    default_rep_high: int | None = None


class ExerciseOut(BaseModel):
    id: int
    name: str
    muscle_group: str
    equipment: str | None = None
    is_custom: bool
    default_rep_low: int | None = None
    default_rep_high: int | None = None
    order_index: int
    model_config = {"from_attributes": True}


class TemplateExerciseOut(BaseModel):
    id: int
    exercise_id: int
    order_index: int
    target_sets: int
    rep_low: int
    rep_high: int
    coach_target_weight: float | None = None
    code: str | None = None
    role: str | None = None
    load: str | None = None
    step: float | None = None
    by_block: dict | None = None
    misses: int = 0
    drops: int = 0
    model_config = {"from_attributes": True}


class TemplateOut(BaseModel):
    id: int
    project_id: int
    name: str
    order_index: int
    exercises: list[TemplateExerciseOut] = []
    model_config = {"from_attributes": True}


class SetIn(BaseModel):
    exercise_id: int
    set_index: int = 0
    weight: float = 0
    reps: int = 0
    rpe: float | None = None
    is_warmup: bool = False
    done: bool = False
    note: str | None = None
    speed: Literal["fast", "slow"] | None = None  # взрыв: «быстро / просела»


class SetOut(SetIn):
    id: int
    done_at: datetime | None = None
    model_config = {"from_attributes": True}


class WorkoutSessionCreate(BaseModel):
    project_id: int
    template_id: int | None = None
    date: date


class WorkoutSessionOut(BaseModel):
    id: int
    project_id: int
    template_id: int | None = None
    stage_id: int | None = None
    date: date
    review_note: str | None = None
    coach_note: str | None = None
    duration_minutes: int | None = None
    completed: bool
    sets: list[SetOut] = []
    # программа 18.10: план дня, изменения от кода по «Завершить», отдых от нажатия
    plan: dict | None = None
    changes: dict | None = None
    factor: float | None = None
    completed_at: datetime | None = None
    auto_closed: bool = False
    noted_at: datetime | None = None
    rest: dict | None = None
    server_now: datetime | None = None
    created_at: datetime | None = None
    aura_at: datetime | None = None  # когда Mac последний раз забирал очередь (services/aura.py)
    model_config = {"from_attributes": True}


class WorkoutStartIn(BaseModel):
    date: dt.date | None = None  # по умолчанию — сегодня по Праге
    template_id: int | None = None  # по умолчанию — следующая по кругу A → B → C


class WorkoutLetterIn(BaseModel):
    """Письмо AURA после тренировки (Mac, подписка)."""
    text: str = Field(min_length=1, max_length=6000)
    by: str = "aura"


class WorkoutCompleteIn(BaseModel):
    review_note: str | None = None
    duration_minutes: int | None = None


class SetsReplaceIn(BaseModel):
    sets: list[SetIn]


class ExerciseHistoryPoint(BaseModel):
    date: date
    top_1rm: float
    best_set: dict
    total_volume: float


class CoachTargetIn(BaseModel):
    weight: float | None = None


# ── Питание ──────────────────────────────────────────────────────────────────
class NutritionTargetOut(BaseModel):
    kcal: int
    protein: int
    fat: int
    carb: int
    model_config = {"from_attributes": True}


class MealOut(BaseModel):
    id: int
    order_index: int
    time: str | None = None
    name: str
    status: str
    kcal: int
    protein: int
    fat: int
    carb: int
    items: list = []
    # фото и разбор AURA (18.10, решения/2026-10-18-питание-фото-aura.md)
    source: str = "plan"
    has_photo: bool = False
    taken_at: datetime | None = None
    plan_id: int | None = None
    extra: bool = False
    checked: bool = False
    seen_at: datetime | None = None
    seen_by: str | None = None
    slot: str = ""
    dish: str = ""
    closed: bool = False  # плановое место, вместо которого снимок
    # когда снимок пришёл: экран различает «AURA разбирает» и «не разобрала»
    created_at: datetime | None = None
    model_config = {"from_attributes": True}


class DayTotalsOut(BaseModel):
    kcal: int = 0
    protein: int = 0
    fat: int = 0
    carb: int = 0


class DayOut(BaseModel):
    date: date
    target: NutritionTargetOut
    meals: list[MealOut] = []
    totals: DayTotalsOut = DayTotalsOut()
    in_norm: bool = False
    aura_at: datetime | None = None  # когда Mac последний раз забирал очередь (services/aura.py)


class MealTieIn(BaseModel):
    extra: bool


class MealGramIn(BaseModel):
    n: str
    g: float


class MealGramsIn(BaseModel):
    items: list[MealGramIn]
    checked: bool = True


class MealManualIn(BaseModel):
    """«Записать вручную», пока фото ждёт AURA: как в плане (as_plan) или свои числа."""
    as_plan: bool = False
    name: str | None = None
    kcal: int = 0
    protein: int = 0
    fat: int = 0
    carb: int = 0


class MealSeenItemIn(BaseModel):
    n: str
    g: float
    kcal: float
    p: float = 0
    f: float = 0
    c: float = 0


class MealSeenIn(BaseModel):
    """Разбор фото от AURA на Mac."""
    name: str = ""
    items: list[MealSeenItemIn]
    by: str = "aura"


class MealQueuePlanOut(BaseModel):
    slot: str
    name: str
    kcal: int
    protein: int
    items: list = []


class MealQueueOut(BaseModel):
    id: int
    project_id: int
    date: date
    time: str | None = None
    taken_at: datetime | None = None
    plan: MealQueuePlanOut | None = None


class DaySummaryOut(BaseModel):
    date: date
    kcal: int
    protein: int
    fat: int
    carb: int
    done: int
    total: int


class MealStatusIn(BaseModel):
    status: str


class MealUpdateIn(BaseModel):
    name: str | None = None
    kcal: int | None = None
    protein: int | None = None
    fat: int | None = None
    carb: int | None = None
    items: list | None = None


class MealCreateIn(BaseModel):
    """Добавить произвольный приём в день. По умолчанию сразу done (съел)."""
    name: str
    kcal: int = 0
    protein: int = 0
    fat: int = 0
    carb: int = 0
    time: str | None = None
    items: list = []
    status: str = "done"


class NutritionTargetIn(BaseModel):
    kcal: int = 0
    protein: int = 0
    fat: int = 0
    carb: int = 0


class MealParseIn(BaseModel):
    """Свободный текст «200г курицы + рис» → оценка БЖУ."""
    text: str


class MealParseOut(BaseModel):
    name: str
    kcal: int
    protein: int
    fat: int
    carb: int
    items: list = []
    estimated: bool  # True = оценил LLM; False = фолбэк (ключа нет), заполни руками
