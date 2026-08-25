import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../types";
import { Today } from "./Today";

const api = vi.hoisted(() => ({
  createTask: vi.fn(),
  getDayTasks: vi.fn(),
  getProjects: vi.fn(),
  getTasks: vi.fn(),
  patchTask: vi.fn(),
}));

vi.mock("../api", () => api);

vi.mock("../components/DayTimeline", () => ({
  priorityColor: () => null,
  DayTimeline: ({
    onUserScroll,
  }: {
    onUserScroll?: (offset: number, delta: number) => void;
  }) => (
    <div>
      <button onClick={() => onUserScroll?.(30, 30)}>mock-scroll-down</button>
      <button onClick={() => onUserScroll?.(160, -40)}>mock-scroll-up</button>
    </div>
  ),
}));

const allDayTask: Task = {
  id: 701,
  title: "Задача на весь день",
  project_id: null,
  priority: "none",
  status: "todo",
  due_date: "2026-07-30",
  due_time: null,
  end_date: null,
  end_time: null,
  has_reminders: false,
  attachments: [],
  created_at: "2026-07-30T08:00:00Z",
};

describe("Today collapsible timeline header", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.getDayTasks.mockResolvedValue([allDayTask]);
    api.getProjects.mockResolvedValue([]);
    api.getTasks.mockResolvedValue([]);
  });

  it("сжимает сразу вниз, но раскрывает только после двух отдельных свайпов вверх", async () => {
    render(
      <Today
        reloadKey={0}
        view="timeline"
        onViewChange={() => {}}
        onOpenInbox={() => {}}
        onQuickAdd={() => {}}
        inboxCount={0}
        onOpenDrawer={() => {}}
      />,
    );

    expect(screen.getByRole("heading", { name: "Задачи" })).not.toBeNull();
    const summary = await screen.findByTestId("text-summary");
    const allDay = screen.getByTestId("allday");
    fireEvent.click(screen.getByRole("button", { name: "mock-scroll-down" }));

    expect(screen.queryByRole("heading", { name: "Задачи" })).toBeNull();
    expect(screen.getByTestId("btn-date")).not.toBeNull();
    expect(summary.getAttribute("aria-hidden")).toBe("true");
    expect(allDay.getAttribute("aria-hidden")).toBe("true");

    const swipeUp = () => {
      fireEvent.touchStart(window, { touches: [{ clientY: 200 }] });
      fireEvent.click(screen.getByRole("button", { name: "mock-scroll-up" }));
      fireEvent.touchEnd(window, { touches: [] });
    };
    swipeUp();

    expect(screen.queryByRole("heading", { name: "Задачи" })).toBeNull();
    expect(summary.getAttribute("aria-hidden")).toBe("true");
    expect(allDay.getAttribute("aria-hidden")).toBe("true");

    swipeUp();

    expect(screen.getByRole("heading", { name: "Задачи" })).not.toBeNull();
    expect(summary.getAttribute("aria-hidden")).toBe("false");
    expect(allDay.getAttribute("aria-hidden")).toBe("false");
  });

  it("не сжимается от программного window-scroll без touch-жеста", async () => {
    render(
      <Today
        reloadKey={0}
        view="timeline"
        onViewChange={() => {}}
        onOpenInbox={() => {}}
        onQuickAdd={() => {}}
        inboxCount={0}
        onOpenDrawer={() => {}}
      />,
    );
    await screen.findByTestId("text-summary");
    Object.defineProperty(document.documentElement, "scrollTop", {
      configurable: true,
      value: 30,
    });

    fireEvent.scroll(window);

    expect(screen.getByRole("heading", { name: "Задачи" })).not.toBeNull();
  });
});
