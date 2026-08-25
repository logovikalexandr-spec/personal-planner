import { describe, expect, it } from "vitest";
import { TaskStatusOutbox, type OutboxStorage } from "./taskStatusOutbox";

class MemoryStorage implements OutboxStorage {
  private values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("TaskStatusOutbox", () => {
  it("survives reload and replays a pending status", async () => {
    const storage = new MemoryStorage();
    new TaskStatusOutbox(storage).enqueue(251, "done");

    const afterReload = new TaskStatusOutbox(storage);
    const sent: Array<[number, string]> = [];
    await afterReload.flush(async (taskId, status) => {
      sent.push([taskId, status]);
    });

    expect(sent).toEqual([[251, "done"]]);
    expect(afterReload.pending()).toEqual([]);
  });

  it("does not acknowledge a newer status after an older request resolves", async () => {
    const storage = new MemoryStorage();
    const outbox = new TaskStatusOutbox(storage);
    outbox.enqueue(251, "done");
    outbox.enqueue(251, "todo");

    outbox.acknowledge(251, "done");

    expect(outbox.pending()).toEqual([{ taskId: 251, status: "todo" }]);
  });

  it("overlays pending status on freshly loaded tasks", () => {
    const outbox = new TaskStatusOutbox(new MemoryStorage());
    outbox.enqueue(251, "done");

    expect(outbox.overlay([{ id: 251, status: "todo" }, { id: 252, status: "todo" }]))
      .toEqual([{ id: 251, status: "done" }, { id: 252, status: "todo" }]);
  });
});
