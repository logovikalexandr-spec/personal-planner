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

  it("deferred status waits for its time, can be cancelled, and leaves on app start (all)", async () => {
    const outbox = new TaskStatusOutbox(new MemoryStorage());
    outbox.defer(251, "done", 1_000, "todo");
    outbox.defer(252, "done", 1_000);
    const sent: number[] = [];
    const send = async (taskId: number) => { sent.push(taskId); };

    expect(await outbox.flush(send, { now: 999 })).toBe(0);
    expect(outbox.nextAt()).toBe(1_000);
    expect(outbox.cancel(251)).toMatchObject({ taskId: 251, prev: "todo" });
    expect(outbox.cancel(251)).toBeNull();
    expect(await outbox.flush(send, { now: 0, all: true })).toBe(1);
    expect(sent).toEqual([252]);
    expect(outbox.nextAt()).toBeNull();
  });

  it("does not cancel a status that is already on its way", async () => {
    const outbox = new TaskStatusOutbox(new MemoryStorage());
    outbox.defer(251, "done", 0);
    let release!: () => void;
    const flushing = outbox.flush(() => new Promise<void>((r) => { release = r; }));
    expect(outbox.cancel(251)).toBeNull();
    release();
    await flushing;
    expect(outbox.pending()).toEqual([]);
  });

  it("overlays pending status on freshly loaded tasks", () => {
    const outbox = new TaskStatusOutbox(new MemoryStorage());
    outbox.enqueue(251, "done");

    expect(outbox.overlay([{ id: 251, status: "todo" }, { id: 252, status: "todo" }]))
      .toEqual([{ id: 251, status: "done" }, { id: 252, status: "todo" }]);
  });
});
