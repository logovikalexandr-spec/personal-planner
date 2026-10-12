import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxItem, Project, Task } from "../types";
import { Inbox } from "./Inbox";

const api = vi.hoisted(() => ({
  createTask: vi.fn(),
  getInbox: vi.fn(),
  getTasks: vi.fn(),
  patchTask: vi.fn(),
  resolveInbox: vi.fn(),
}));

vi.mock("../api", () => ({
  attachmentUrl: (id: number) => Promise.resolve(`blob:/attachments/${id}`),
  createTask: api.createTask,
  getInbox: api.getInbox,
  getTasks: api.getTasks,
  patchTask: api.patchTask,
  resolveInbox: api.resolveInbox,
}));

const linkItem: InboxItem = {
  id: 28,
  kind: "link",
  source: "telegram",
  raw_content: "Посмотреть https://example.com/reel",
  status: "new",
  created_at: "2026-07-29T19:00:00Z",
  attachments: [{ id: 21, kind: "link" }],
};

const inboxTask: Task = {
  id: 230,
  title: "Уже задача Inbox",
  project_id: 1,
  priority: "none",
  status: "todo",
  due_date: null,
  due_time: null,
  end_date: null,
  end_time: null,
  has_reminders: false,
  attachments: [],
  created_at: "2026-07-29T18:00:00Z",
};

const newerInboxTask: Task = {
  ...inboxTask,
  id: 231,
  title: "Самая свежая задача Inbox",
  created_at: "2026-07-29T20:00:00Z",
};

function project(id: number, name: string, order: number, extra: Partial<Project> = {}): Project {
  return {
    id,
    name,
    slug: `project-${id}`,
    is_inbox: false,
    parent_id: null,
    open_count: 0,
    color: null,
    icon: null,
    pinned: false,
    order_index: order,
    ...extra,
  };
}

function task(id: number, title: string, extra: Partial<Task> = {}): Task {
  return {
    ...inboxTask,
    id,
    title,
    project_id: null,
    created_at: "2026-07-29T12:00:00Z",
    ...extra,
  };
}

function expectVisibleOrder(labels: string[]) {
  const nodes = labels.map((label) => screen.getByText(label));
  for (let i = 0; i < nodes.length - 1; i++) {
    expect(
      nodes[i].compareDocumentPosition(nodes[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  }
}

describe("Inbox routing", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.getInbox.mockResolvedValue([linkItem]);
    api.getTasks.mockResolvedValue([]);
    api.createTask.mockResolvedValue(inboxTask);
    api.resolveInbox.mockResolvedValue({ ...linkItem, status: "triaged" });
    api.patchTask.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("тап по всей сырой карточке создаёт задачу, открывает её и не показывает плюс", async () => {
    const onOpenTask = vi.fn();
    api.getInbox
      .mockResolvedValueOnce([linkItem])
      .mockResolvedValueOnce([]);
    api.getTasks
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([inboxTask]);
    render(<Inbox onChange={() => {}} onOpenTask={onOpenTask} />);

    expect(screen.queryByLabelText("Создать задачу из входящего")).toBeNull();
    fireEvent.click(await screen.findByText(linkItem.raw_content));

    await waitFor(() => expect(api.createTask).toHaveBeenCalledTimes(1));
    expect(api.resolveInbox).toHaveBeenCalledWith(linkItem.id, inboxTask.id);
    await waitFor(() => expect(onOpenTask).toHaveBeenCalledWith(inboxTask));
    expect(await screen.findByText(inboxTask.title)).not.toBeNull();
  });

  it("показывает ссылку как ссылку, а не как фото", async () => {
    render(<Inbox onChange={() => {}} />);

    expect(await screen.findByText("🔗")).not.toBeNull();
    expect(screen.getByText("ссылка")).not.toBeNull();
    expect(screen.queryByText("ссылка · из Telegram")).toBeNull();
  });

  it("показывает одну общую ленту по created_at, независимо от внутреннего типа", async () => {
    api.getTasks.mockResolvedValue([inboxTask, newerInboxTask]);
    render(<Inbox onChange={() => {}} />);

    const rawTitle = await screen.findByText(linkItem.raw_content);
    const olderTaskTitle = screen.getByText(inboxTask.title);
    const newerTaskTitle = screen.getByText(newerInboxTask.title);

    expect(screen.queryByText("Задачи Inbox")).toBeNull();
    expect(
      newerTaskTitle.compareDocumentPosition(rawTitle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(
      rawTitle.compareDocumentPosition(olderTaskTitle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  });

  it("архивирует raw capture кружком без создания задачи", async () => {
    api.getInbox
      .mockResolvedValueOnce([linkItem])
      .mockResolvedValueOnce([]);
    render(<Inbox onChange={() => {}} />);

    const row = (await screen.findByText(linkItem.raw_content)).closest<HTMLElement>(".task-row");
    if (!row) throw new Error("raw inbox row not found");
    fireEvent.click(within(row).getByRole("button", { name: "Архивировать входящее" }));

    await waitFor(() => expect(screen.queryByText(linkItem.raw_content)).toBeNull());
    expect(api.resolveInbox).toHaveBeenCalledWith(linkItem.id);
    expect(api.createTask).not.toHaveBeenCalled();
  });

  it("архивирует Inbox-задачу кружком и убирает её из активной ленты", async () => {
    api.getInbox.mockResolvedValue([]);
    api.getTasks
      .mockResolvedValueOnce([inboxTask])
      .mockResolvedValueOnce([]);
    render(<Inbox onChange={() => {}} />);

    const row = (await screen.findByText(inboxTask.title)).closest<HTMLElement>(".task-row");
    if (!row) throw new Error("task inbox row not found");
    fireEvent.click(within(row).getByRole("button", { name: "Архивировать входящее" }));

    await waitFor(() => expect(screen.queryByText(inboxTask.title)).toBeNull());
    expect(api.patchTask).toHaveBeenCalledWith(inboxTask.id, { status: "archived" });
  });

  it("перезагружает ленту после изменения задачи в открытой детали", async () => {
    api.getInbox.mockResolvedValue([]);
    api.getTasks
      .mockResolvedValueOnce([inboxTask])
      .mockResolvedValueOnce([]);
    const { rerender } = render(
      <Inbox reloadKey={0} onChange={() => {}} />,
    );
    expect(await screen.findByText(inboxTask.title)).not.toBeNull();

    rerender(<Inbox reloadKey={1} onChange={() => {}} />);

    await waitFor(() => expect(screen.queryByText(inboxTask.title)).toBeNull());
    expect(api.getTasks).toHaveBeenCalledTimes(2);
  });

  it("красит Inbox-задачу тем же фоном проекта, что и планнер дня", async () => {
    const coloredTask = { ...inboxTask, project_id: 42 };
    const project: Project = {
      id: 42,
      name: "Здоровье",
      slug: "health",
      is_inbox: false,
      parent_id: null,
      open_count: 1,
      color: "#3FB68B", // hex-allowlist — буквальный цвет проекта из API
      pinned: false,
      order_index: 0,
    };
    api.getInbox.mockResolvedValue([]);
    api.getTasks.mockResolvedValue([coloredTask]);

    render(
      <Inbox
        projectsById={new Map([[project.id, project]])}
        onChange={() => {}}
      />,
    );

    const row = (await screen.findByText(coloredTask.title)).closest<HTMLElement>(".task-row");
    if (!row) throw new Error("colored Inbox task row not found");
    expect(row.style.background).toContain("#3FB68B22"); // hex-allowlist — 13% tint TaskItem
    expect(row.style.background).toContain("var(--surface)");
  });

  it("сортирует: свежий день → без проекта → живой порядок проектов → приоритет внутри проекта", async () => {
    const inboxProject = project(1, "Входящие", 0, { is_inbox: true });
    const family = project(10, "Семья", 0);
    const health = project(20, "Здоровье", 1);
    api.getInbox.mockResolvedValue([{
      ...linkItem,
      raw_content: "Свежий сырой capture",
      created_at: "2026-07-29T18:00:00Z",
    }]);
    api.getTasks.mockResolvedValue([
      task(301, "Без проекта — задача", {
        project_id: inboxProject.id,
        created_at: "2026-07-29T09:00:00Z",
      }),
      task(302, "Семья — низкий", {
        project_id: family.id,
        priority: "low",
        created_at: "2026-07-29T17:00:00Z",
      }),
      task(303, "Семья — высокий", {
        project_id: family.id,
        priority: "high",
        created_at: "2026-07-29T08:00:00Z",
      }),
      task(304, "Здоровье — высокий", {
        project_id: health.id,
        priority: "high",
        created_at: "2026-07-29T17:30:00Z",
      }),
      task(305, "Старый день — высокий", {
        project_id: family.id,
        priority: "high",
        created_at: "2026-07-28T18:00:00Z",
      }),
    ]);

    render(
      <Inbox
        projectsById={new Map([
          [health.id, health],
          [inboxProject.id, inboxProject],
          [family.id, family],
        ])}
        onChange={() => {}}
      />,
    );

    await screen.findByText("Свежий сырой capture");
    expectVisibleOrder([
      "Свежий сырой capture",
      "Без проекта — задача",
      "Семья — высокий",
      "Семья — низкий",
      "Здоровье — высокий",
      "Старый день — высокий",
    ]);
  });

  it("сразу подхватывает новый порядок проектов из шторки", async () => {
    const first = project(10, "Первый", 0);
    const second = project(20, "Второй", 1);
    api.getInbox.mockResolvedValue([]);
    api.getTasks.mockResolvedValue([
      task(401, "Задача первого", { project_id: first.id }),
      task(402, "Задача второго", { project_id: second.id }),
    ]);
    const { rerender } = render(
      <Inbox
        projectsById={new Map([[first.id, first], [second.id, second]])}
        onChange={() => {}}
      />,
    );
    await screen.findByText("Задача первого");
    expectVisibleOrder(["Задача первого", "Задача второго"]);

    rerender(
      <Inbox
        projectsById={new Map([
          [first.id, { ...first, order_index: 1 }],
          [second.id, { ...second, order_index: 0 }],
        ])}
        onChange={() => {}}
      />,
    );

    expectVisibleOrder(["Задача второго", "Задача первого"]);
  });

  it("меняет приоритет тем же long-press действием, что во «Все», и сразу переставляет карточку", async () => {
    const family = project(10, "Семья", 0);
    const low = task(501, "Низкий сейчас", { project_id: family.id, priority: "low" });
    const none = task(502, "Без приоритета сейчас", { project_id: family.id, priority: "none" });
    api.getInbox.mockResolvedValue([]);
    api.getTasks.mockResolvedValue([low, none]);

    render(
      <Inbox
        projectsById={new Map([[family.id, family]])}
        onChange={() => {}}
      />,
    );

    const row = (await screen.findByText("Без приоритета сейчас")).closest<HTMLElement>(".task-row");
    if (!row) throw new Error("Inbox task row not found");
    vi.useFakeTimers();
    fireEvent.touchStart(row, { touches: [{ clientX: 100, clientY: 100 }] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    fireEvent.touchEnd(row);

    fireEvent.click(screen.getByRole("button", { name: "Приоритет" }));
    fireEvent.click(screen.getByRole("button", { name: "Высокий приоритет" }));

    expect(api.patchTask).toHaveBeenCalledWith(none.id, { priority: "high" });
    expectVisibleOrder(["Без приоритета сейчас", "Низкий сейчас"]);
  });
});
