import { authHeaders } from "./lib/auth";
import { clientToday } from "./lib/clientDate";
import { cancelDone, configureDone, doneLater, type DoneMeta } from "./lib/doneUndo";
import { taskStatusOutbox } from "./lib/taskStatusOutbox";
import type {
  AiNote, Attachment, CheckItem, Counts, HabitInput, HabitOut, InboxItem, MetricInput, MetricOut,
  Milestone, Priority, Project, RecurrenceJson,
  Reminder, ReminderInput, Stage, Tag, Task, TaskDetail, WeekHeat,
} from "./types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...authHeaders(), ...(init?.headers ?? {}) },
  });
  if (!r.ok) throw new ApiError(r.status, path);
  return r.json() as Promise<T>;
}

async function reqVoid(path: string, init?: RequestInit): Promise<void> {
  const r = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...authHeaders(), ...(init?.headers ?? {}) },
  });
  if (!r.ok) throw new ApiError(r.status, path);
}

export class ApiError extends Error {
  constructor(public readonly status: number, path: string) {
    super(`${path} -> ${status}`);
  }
}

export type ProjectInput = { parent_id?: number | null; color?: string | null; icon?: string | null };

export const getMe = () => req<{ id: number; first_name: string | null }>("/api/me");
export const getProjects = () => req<Project[]>("/api/projects");
export const createProject = (name: string, opts: ProjectInput = {}) =>
  req<Project>("/api/projects", { method: "POST", body: JSON.stringify({ name, ...opts }) });
export const patchProject = (
  id: number,
  patch: Partial<{ name: string; parent_id: number | null; color: string | null; icon: string | null; pinned: boolean; order_index: number }>,
) => req<Project>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
export const deleteProject = (id: number) => reqVoid(`/api/projects/${id}`, { method: "DELETE" });
export const reorderProjects = (items: { id: number; parent_id: number | null; order_index: number }[]) =>
  reqVoid("/api/projects/order", { method: "PUT", body: JSON.stringify(items) });
// Форк 0: AI-слой проекта-цели — пишет human-in-loop Claude (ZERO-AFK, бэк LLM не зовёт).
export type ProjectAiInput = {
  success_probability?: number | null;
  target_date?: string | null;
  ai_notes?: AiNote[] | null;
};
export const updateProjectAI = (id: number, ai: ProjectAiInput) =>
  req<Project>(`/api/projects/${id}/ai`, { method: "PUT", body: JSON.stringify(ai) });
// Форк 0: этапы проекта (T4 полоски, T4d этапы, Гант). status done|current|future|late.
export const getStages = (projectId: number) =>
  req<Stage[]>(`/api/stages?project_id=${projectId}`);
export const getCounts = () => req<Counts>(`/api/counts?today=${clientToday()}`);
export const getTasks = (scope = "all", projectId?: number, includeChildren = false) =>
  req<Task[]>(
    `/api/tasks?scope=${scope}&today=${clientToday()}` +
      (projectId ? `&project_id=${projectId}` : "") +
      (includeChildren ? `&include_children=true` : ""),
  ).then((tasks) => taskStatusOutbox.overlay(tasks));
export const getDayTasks = (date: string) =>
  req<Task[]>(`/api/tasks?on_date=${date}`).then((tasks) => taskStatusOutbox.overlay(tasks));
// T1·B датапикер: тепло-нагрузка дней окна {iso: 'g'|'y'|'r'} (heat B2).
export const getDensity = (from: string, to: string) =>
  req<Record<string, "g" | "y" | "r">>(`/api/tasks/density?from=${from}&to=${to}`);
// Форк B (календарь): задачи в окне дат [from,to] включительно (с done, без archived).
export const getTasksRange = (from: string, to: string) =>
  req<Task[]>(`/api/tasks?from=${from}&to=${to}`)
    .then((tasks) => taskStatusOutbox.overlay(tasks));
// Форк B: вехи (Stage.is_milestone) в окне по всем проектам — флажки календаря.
export const getMilestones = (from: string, to: string) =>
  req<Milestone[]>(`/api/milestones?from=${from}&to=${to}`);
export const getSubtasks = (parentId: number) => req<Task[]>(`/api/tasks?parent_task_id=${parentId}`);

export interface TaskInput {
  project_id?: number | null;
  priority?: Priority;
  due_date?: string | null;
  due_time?: string | null;
  end_date?: string | null;
  end_time?: string | null;
  description?: string | null;
  reminders?: ReminderInput[];
  recurrence?: string | null;
  parent_task_id?: number | null;
  tag_ids?: number[];
}

export const createTask = (title: string, opts: TaskInput = {}) =>
  req<Task>("/api/tasks", { method: "POST", body: JSON.stringify({ title, ...opts }) });

// Волна 2 §2: PATCH принимает любое подмножество, включая структурный повтор / pinned / progress / title.
export type TaskPatchInput = Partial<
  { status: string; title: string; pinned: boolean; progress: number; recurrence_json: RecurrenceJson | null } & TaskInput
>;
export type TaskPatchResult = {
  task: TaskDetail;
  next_task?: TaskDetail | null;
};
const patchTaskStatusRaw = (id: number, status: string) =>
  req<TaskPatchResult>(`/api/tasks/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
    keepalive: true,
  });

configureDone(patchTaskStatusRaw);

// Статус одной задачи. «Выполнено» уходит через минуту с «Отменить» (lib/doneUndo, 12.10) — ответа сервера нет (null);
// meta — название для «Отменить» и статус до галочки. Снял галочку до отправки — на сервер ничего не идёт.
export function patchTask(id: number, patch: { status: string }, meta?: DoneMeta): Promise<TaskPatchResult | null>;
export function patchTask(id: number, patch: TaskPatchInput): Promise<TaskPatchResult>;
export function patchTask(id: number, patch: TaskPatchInput, meta?: DoneMeta): Promise<TaskPatchResult | null> {
  const keys = Object.keys(patch);
  if (keys.length === 1 && keys[0] === "status" && typeof patch.status === "string") {
    if (patch.status === "done") return doneLater(id, meta);
    if (cancelDone(id) === patch.status) return Promise.resolve(null);
    return taskStatusOutbox.send(id, patch.status, patchTaskStatusRaw);
  }
  return req<TaskPatchResult>(`/api/tasks/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

// Старт приложения: всё недошедшее — сразу, и отложенное «выполнено» (приложение закрыли — значит, не передумал).
export const flushPendingTaskStatuses = () =>
  taskStatusOutbox.flush((id, status) => patchTaskStatusRaw(id, status), { all: true });

// Волна 2 §2: GET /tasks/{id} → TaskDetail (checkitems + reminders + subtasks + progress).
export const getTaskDetail = (id: number) => req<TaskDetail>(`/api/tasks/${id}`);

// Волна 2 §2: при status:'done' + recurrence_json сервис генерирует следующий экземпляр — после отправки «выполнено»
// (через минуту, lib/doneUndo).
export const completeTask = (id: number, meta?: DoneMeta) => doneLater(id, meta);

export const deleteTask = (id: number) => reqVoid(`/api/tasks/${id}`, { method: "DELETE" });

// Волна 2 §2: CheckItems CRUD.
export const createCheckItem = (taskId: number, title: string) =>
  req<CheckItem>(`/api/tasks/${taskId}/checkitems`, { method: "POST", body: JSON.stringify({ title }) });
export const patchCheckItem = (
  id: number,
  patch: Partial<{ title: string; done: boolean; order_index: number }>,
) => req<CheckItem>(`/api/checkitems/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
export const deleteCheckItem = (id: number) => reqVoid(`/api/checkitems/${id}`, { method: "DELETE" });

// Волна 2 §2: PUT заменяет весь набор напоминаний задачи, возвращает Reminder[].
export const putReminders = (taskId: number, reminders: ReminderInput[]) =>
  req<Reminder[]>(`/api/tasks/${taskId}/reminders`, {
    method: "PUT",
    body: JSON.stringify({ reminders }),
  });

export const getTags = () => req<Tag[]>("/api/tags");
export const createTag = (name: string, color?: string | null) =>
  req<Tag>("/api/tags", { method: "POST", body: JSON.stringify({ name, color }) });
export const getInbox = () => req<InboxItem[]>("/api/inbox");
export const triageInbox = (id: number, projectId: number, title: string, priority: Priority = "none") =>
  req<Task>(`/api/inbox/${id}/triage`, { method: "POST", body: JSON.stringify({ project_id: projectId, title, priority }) });
export const resolveInbox = (id: number, taskId?: number) =>
  req<InboxItem>(`/api/inbox/${id}/resolve`, { method: "POST", body: JSON.stringify({ task_id: taskId ?? null }) });

// ── Вложения (фото) ──
// Байты — запросом с заголовками авторизации (как весь API), показ — адресом из памяти браузера (blob:): ключ PWA и
// initData в адрес картинки не попадают (аудит ALEX 12.10 F043: был ?token= — вечный ключ владельца в адресе).
// Кэш на сессию страницы: превью и просмотр берут один и тот же адрес, байты качаются один раз.
const attachmentUrls = new Map<number, Promise<string>>();
export function attachmentUrl(id: number): Promise<string> {
  let p = attachmentUrls.get(id);
  if (!p) {
    p = fetch(`/api/attachments/${id}/file`, { headers: { ...authHeaders() } }).then(async (r) => {
      if (!r.ok) throw new Error(`attachment ${id} -> ${r.status}`);
      return URL.createObjectURL(await r.blob());
    });
    p.catch(() => attachmentUrls.delete(id)); // не вышло — следующий показ спросит снова
    attachmentUrls.set(id, p);
  }
  return p;
}
export async function addAttachment(taskId: number, file: File): Promise<Attachment> {
  const fd = new FormData();
  fd.append("file", file);
  const r = await fetch(`/api/tasks/${taskId}/attachments`, {
    method: "POST",
    headers: { ...authHeaders() }, // без Content-Type — браузер сам выставит multipart boundary
    body: fd,
  });
  if (!r.ok) throw new Error(`upload -> ${r.status}`);
  return r.json() as Promise<Attachment>;
}
export const deleteAttachment = (id: number) =>
  reqVoid(`/api/attachments/${id}`, { method: "DELETE" });

// ── Форк E: привычки + метрики ──
export const getHabits = (on?: string) =>
  req<HabitOut[]>(`/api/habits${on ? `?on=${on}` : ""}`);
export const getHabitHeatHistory = (weeks = 8) =>
  req<WeekHeat[]>(`/api/habits/heatmap-history?weeks=${weeks}&today=${clientToday()}`);
export const createHabit = (data: HabitInput) =>
  req<HabitOut>("/api/habits", { method: "POST", body: JSON.stringify(data) });
export const deleteHabit = (id: number) => reqVoid(`/api/habits/${id}`, { method: "DELETE" });
export const patchHabit = (id: number, patch: Partial<HabitInput> & { color?: string; archived?: boolean }) =>
  req<HabitOut>(`/api/habits/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
export const toggleHabit = (id: number, date: string) =>
  req<HabitOut>(`/api/habits/${id}/toggle`, { method: "POST", body: JSON.stringify({ date }) });
export const addHabit = (id: number, date: string, delta: number) =>
  req<HabitOut>(`/api/habits/${id}/add`, { method: "POST", body: JSON.stringify({ date, delta }) });
export const backfillHabit = (id: number, date: string, value: number) =>
  req<HabitOut>(`/api/habits/${id}/backfill`, { method: "POST", body: JSON.stringify({ date, value }) });

// История привычки для деталь-экрана: % за 30 дней + дни месяца с уровнем зачёта (0-4).
export interface HabitHistoryOut {
  month: string;                                   // YYYY-MM
  pct30: number;                                   // 0..1 — доля зачётов за 30 дней
  days: { date: string; level: number }[];         // дни месяца с зачётом (level 1-4)
}
export const getHabitHistory = (id: number, month: string) =>
  req<HabitHistoryOut>(`/api/habits/${id}/history?month=${month}`);

export const getMetrics = () => req<MetricOut[]>("/api/metrics");
export const createMetric = (data: MetricInput) =>
  req<MetricOut>("/api/metrics", { method: "POST", body: JSON.stringify(data) });
export const deleteMetric = (id: number) => reqVoid(`/api/metrics/${id}`, { method: "DELETE" });
export const measureMetric = (id: number, date: string, value: number) =>
  req<MetricOut>(`/api/metrics/${id}/measure`, { method: "POST", body: JSON.stringify({ date, value }) });
export const patchMetric = (id: number, patch: Partial<MetricInput>) =>
  req<MetricOut>(`/api/metrics/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
export const deleteMetricEntry = (id: number, date: string) =>
  req<MetricOut>(`/api/metrics/${id}/entries?date=${date}`, { method: "DELETE" });

export interface RetroProjectRow { project_id: number | null; name: string; color: string; done: number; total: number; }
export type RetroOverdue = Task & { project: string | null; color: string | null; days_late: number; };
export interface RetroHabitRow { id: number; name: string; color: string; week: boolean[]; week_done: number; streak: number; tag: string | null; }
export interface RetroOut {
  week_start: string; week_end: string;
  tasks: {
    done: number; planned: number; impact_sum: number;
    by_project: RetroProjectRow[]; overdue: RetroOverdue[];
    top_task: { title: string; impact: number; project: string | null } | null;
  };
  habits: { done_days: number; total_days: number; count: number; items: RetroHabitRow[]; };
}
export const getRetro = (weekStart?: string) =>
  req<RetroOut>(`/api/tracking/retro${weekStart ? `?week_start=${weekStart}` : ""}`);

// ── Workout-лог (Волна 1) ───────────────────────────────────────────────────
export type ApiTemplateEx = { id: number; exercise_id: number; order_index: number; target_sets: number; rep_low: number; rep_high: number; coach_target_weight: number | null };
export type ApiTemplate = { id: number; project_id: number; name: string; order_index: number; exercises: ApiTemplateEx[] };
export type ApiExercise = { id: number; name: string; muscle_group: string; default_rep_low: number | null; default_rep_high: number | null; order_index: number };
export type ApiSet = { id?: number; exercise_id: number; set_index: number; weight: number; reps: number; rpe: number | null; is_warmup: boolean; done: boolean; note: string | null };
export type ApiSession = { id: number; project_id: number; template_id: number | null; stage_id: number | null; date: string; review_note: string | null; coach_note: string | null; duration_minutes: number | null; completed: boolean; sets: ApiSet[] };
export type ApiHistPoint = { date: string; top_1rm: number; best_set: { weight: number; reps: number }; total_volume: number };

export const wGetExercises = () => req<ApiExercise[]>("/api/exercises");
export const wGetTemplates = (pid: number) => req<ApiTemplate[]>(`/api/projects/${pid}/workout-templates`);
export const wGetWorkouts = (pid: number) => req<ApiSession[]>(`/api/projects/${pid}/workouts`);
export const wGetWorkout = (sid: number) => req<ApiSession>(`/api/workouts/${sid}`);
export const wCreateWorkout = (pid: number, date: string, templateId?: number | null) =>
  req<ApiSession>("/api/workouts", { method: "POST", body: JSON.stringify({ project_id: pid, date, template_id: templateId ?? null }) });
export const wPutSets = (sid: number, sets: Partial<ApiSet>[]) =>
  req<ApiSession>(`/api/workouts/${sid}/sets`, { method: "PUT", body: JSON.stringify({ sets }) });
export const wComplete = (sid: number, reviewNote?: string, durationMinutes?: number) =>
  req<ApiSession>(`/api/workouts/${sid}/complete`, { method: "POST", body: JSON.stringify({ review_note: reviewNote ?? null, duration_minutes: durationMinutes ?? null }) });
export const wCancel = (sid: number) => reqVoid(`/api/workouts/${sid}`, { method: "DELETE" });
export const wHistory = (exId: number) => req<ApiHistPoint[]>(`/api/exercises/${exId}/history`);
export const wLastSets = (exId: number) => req<{ weight: number; reps: number; rpe: number | null }[]>(`/api/exercises/${exId}/last-sets`);

// ── Питание ──────────────────────────────────────────────────────────────────
export type NFood = { n: string; q: string; k: number };
export type NMeal = {
  id: number; order_index: number; time: string | null; name: string; status: string;
  kcal: number; protein: number; fat: number; carb: number; items: NFood[];
};
export type NTarget = { kcal: number; protein: number; fat: number; carb: number };
export type NDay = { date: string; target: NTarget; meals: NMeal[] };
export type NWeekDay = { date: string; kcal: number; protein: number; fat: number; carb: number; done: number; total: number };

export const nGetDay = (pid: number, day: string) => req<NDay>(`/api/projects/${pid}/nutrition/day/${day}`);
export const nGetWeek = (pid: number, monday: string) => req<NWeekDay[]>(`/api/projects/${pid}/nutrition/week/${monday}`);
export const nSetStatus = (mid: number, status: string) =>
  req<NMeal>(`/api/meals/${mid}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
export const nUpdateMeal = (mid: number, patch: Partial<NMeal>) =>
  req<NMeal>(`/api/meals/${mid}`, { method: "PATCH", body: JSON.stringify(patch) });

export type NMealCreate = {
  name: string; kcal?: number; protein?: number; fat?: number; carb?: number;
  time?: string | null; items?: NFood[]; status?: string;
};
export type NParse = {
  name: string; kcal: number; protein: number; fat: number; carb: number;
  items: NFood[]; estimated: boolean;
};

export const nAddMeal = (pid: number, day: string, body: NMealCreate) =>
  req<NMeal>(`/api/projects/${pid}/nutrition/day/${day}/meals`, { method: "POST", body: JSON.stringify(body) });
export const nDeleteMeal = (mid: number) =>
  reqVoid(`/api/meals/${mid}`, { method: "DELETE" });
export const nSetTarget = (pid: number, body: NTarget) =>
  req<NTarget>(`/api/projects/${pid}/nutrition/target`, { method: "PUT", body: JSON.stringify(body) });
export const nParseFood = (text: string) =>
  req<NParse>(`/api/nutrition/parse`, { method: "POST", body: JSON.stringify({ text }) });
