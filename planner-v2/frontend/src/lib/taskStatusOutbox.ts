const STORAGE_KEY = "planner.task-status-outbox.v1";

export interface OutboxStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PendingTaskStatus {
  taskId: number;
  status: string;
  // Отложенная смена (12.10, «случайный клик — всё улетело?»): не отправлять раньше `at` (мс), до этого её можно
  // отменить; `prev` — статус до неё, к нему возвращает «Отменить».
  at?: number;
  prev?: string;
}

type StatusSender = (taskId: number, status: string) => Promise<unknown>;

function browserStorage(): OutboxStorage | null {
  try {
    // неполный localStorage (без getItem/setItem) — как нет: иначе pending() всегда пуст, а запись уходит в fallback
    const s = typeof localStorage === "undefined" ? null : localStorage;
    return s && typeof s.getItem === "function" && typeof s.setItem === "function" ? s : null;
  } catch {
    return null;
  }
}

export class TaskStatusOutbox {
  private fallback: PendingTaskStatus[] = [];
  private readonly inflight = new Set<number>(); // уже уходит на сервер — отменить нельзя

  constructor(private readonly storage: OutboxStorage | null = browserStorage()) {}

  pending(): PendingTaskStatus[] {
    if (!this.storage) return [...this.fallback];
    try {
      const parsed: unknown = JSON.parse(this.storage.getItem(STORAGE_KEY) ?? "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is PendingTaskStatus =>
          typeof item === "object" &&
          item !== null &&
          Number.isInteger((item as PendingTaskStatus).taskId) &&
          typeof (item as PendingTaskStatus).status === "string" &&
          ((item as PendingTaskStatus).at === undefined || Number.isFinite((item as PendingTaskStatus).at)),
      );
    } catch {
      return [];
    }
  }

  private write(items: PendingTaskStatus[]): void {
    if (!this.storage) {
      this.fallback = items;
      return;
    }
    try {
      if (items.length === 0) this.storage.removeItem(STORAGE_KEY);
      else this.storage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      this.fallback = items;
    }
  }

  enqueue(taskId: number, status: string): void {
    const next = this.pending().filter((item) => item.taskId !== taskId);
    next.push({ taskId, status });
    this.write(next);
  }

  // Смена ждёт до `at`: видна сразу (overlay), на сервер — не раньше `at` (flush), до этого — cancel.
  defer(taskId: number, status: string, at: number, prev?: string): void {
    const next = this.pending().filter((item) => item.taskId !== taskId);
    next.push({ taskId, status, at, ...(prev ? { prev } : {}) });
    this.write(next);
  }

  // Отменить ещё не ушедшую отложенную смену → она сама (с prev) или null (нет такой или уже уходит).
  cancel(taskId: number): PendingTaskStatus | null {
    if (this.inflight.has(taskId)) return null;
    const hit = this.pending().find((item) => item.taskId === taskId && item.at !== undefined);
    if (!hit) return null;
    this.write(this.pending().filter((item) => !(item.taskId === taskId && item.at !== undefined)));
    return hit;
  }

  nextAt(): number | null {
    const at = this.pending().map((item) => item.at).filter((x): x is number => x !== undefined);
    return at.length ? Math.min(...at) : null;
  }

  acknowledge(taskId: number, status: string): void {
    this.write(this.pending().filter(
      (item) => item.taskId !== taskId || item.status !== status,
    ));
  }

  overlay<T extends { id: number; status: string }>(tasks: T[]): T[] {
    const statuses = new Map(this.pending().map((item) => [item.taskId, item.status]));
    return tasks.map((task) => {
      const status = statuses.get(task.id);
      return status === undefined ? task : { ...task, status };
    });
  }

  async send<T>(
    taskId: number,
    status: string,
    sender: (taskId: number, status: string) => Promise<T>,
  ): Promise<T> {
    this.enqueue(taskId, status);
    const result = await sender(taskId, status);
    this.acknowledge(taskId, status);
    return result;
  }

  // Отправить ждущее: отложенное — когда пришло его время, или всё сразу (`all`: старт приложения, уход с экрана).
  async flush(sender: StatusSender, { now = Date.now(), all = false }: { now?: number; all?: boolean } = {}): Promise<number> {
    let sent = 0;
    for (const item of this.pending()) {
      if (!all && item.at !== undefined && item.at > now) continue;
      if (this.inflight.has(item.taskId)) continue;
      this.inflight.add(item.taskId);
      try {
        await sender(item.taskId, item.status);
        this.acknowledge(item.taskId, item.status);
        sent += 1;
      } catch {
        // Keep the mutation durable; the next app start retries it.
      } finally {
        this.inflight.delete(item.taskId);
      }
    }
    return sent;
  }
}

export const taskStatusOutbox = new TaskStatusOutbox();
