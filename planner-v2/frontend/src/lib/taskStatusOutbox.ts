const STORAGE_KEY = "planner.task-status-outbox.v1";

export interface OutboxStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PendingTaskStatus {
  taskId: number;
  status: string;
}

type StatusSender = (taskId: number, status: string) => Promise<unknown>;

function browserStorage(): OutboxStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export class TaskStatusOutbox {
  private fallback: PendingTaskStatus[] = [];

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
          typeof (item as PendingTaskStatus).status === "string",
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

  async flush(sender: StatusSender): Promise<number> {
    let sent = 0;
    for (const item of this.pending()) {
      try {
        await sender(item.taskId, item.status);
        this.acknowledge(item.taskId, item.status);
        sent += 1;
      } catch {
        // Keep the mutation durable; the next app start retries it.
      }
    }
    return sent;
  }
}

export const taskStatusOutbox = new TaskStatusOutbox();
