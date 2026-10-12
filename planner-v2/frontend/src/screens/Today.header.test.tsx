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
  DayTimeline: () => <div />,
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

// Шапка «Задач» больше не сворачивается (владелец 12.10: «при скролле вниз задачи исчезают… нихера неудобно»).
describe("Today timeline header", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.getDayTasks.mockResolvedValue([allDayTask]);
    api.getProjects.mockResolvedValue([]);
    api.getTasks.mockResolvedValue([]);
  });

  it("заголовок, счёт и «весь день» остаются на месте при скролле вниз", async () => {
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
    const summary = await screen.findByTestId("text-summary");
    const allDay = screen.getByTestId("allday");

    fireEvent.touchStart(window, { touches: [{ clientY: 400 }] });
    fireEvent.touchMove(window, { touches: [{ clientY: 200 }] });
    Object.defineProperty(document.documentElement, "scrollTop", { configurable: true, value: 200 });
    fireEvent.scroll(window);
    fireEvent.touchEnd(window, { touches: [] });

    expect(screen.getByRole("heading", { name: "Задачи" })).not.toBeNull();
    expect(screen.getByText("Задача на весь день")).not.toBeNull();
    expect(document.querySelector(".today-head.is-collapsed")).toBeNull();
    expect(summary.getAttribute("aria-hidden")).toBeNull();
    expect(allDay.getAttribute("aria-hidden")).toBeNull();
  });
});
