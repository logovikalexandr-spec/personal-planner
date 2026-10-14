import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../types";
import { Today } from "./Today";

// «Задачи» (12.10, идеи Александра п. 6, его ответ «Да, «Все · Мне · AURA»»): кнопки «Сейчас» нет — вместо неё
// сегменты; фильтр — на таймлайне, в «весь день», в счёте шапки и в виде «Список»; выбор общий со «Списками».
const api = vi.hoisted(() => ({ createTask: vi.fn(), getDayTasks: vi.fn(), getProjects: vi.fn(), getTasks: vi.fn(), patchTask: vi.fn() }));
vi.mock("../api", () => api);
vi.mock("../components/DayTimeline", () => ({
  priorityColor: () => null,
  DayTimeline: ({ tasks }: { tasks: Task[] }) => <ul>{tasks.map((t) => <li key={t.id} data-testid="tl-task">{t.title}</li>)}</ul>,
}));

const AURA = [{ id: 2, name: "AURA", color: "#2DD47A" }]; // hex-allowlist
const t = (id: number, title: string, x: Partial<Task> = {}): Task => ({
  id, title, project_id: null, priority: "none", status: "todo", due_date: "2026-10-12", due_time: null, end_date: null,
  end_time: null, has_reminders: false, attachments: [], created_at: "2026-10-12T08:00:00Z", tags: [], ...x,
});
const MINE = t(1, "Созвон с Линой", { due_time: "09:00:00", end_time: "10:00:00" });
const AURA_TIMED = t(2, "Разобрать входящие", { due_time: "11:00:00", end_time: "12:00:00", tags: AURA });
const AURA_ALLDAY = t(3, "Стратегия дохода", { tags: AURA });
const MINE_DONE = t(4, "Тренировка", { status: "done", due_time: "07:00:00", end_time: "08:00:00" });

const today = (view: "timeline" | "tasks" = "timeline") => render(
  <Today reloadKey={0} view={view} onViewChange={() => {}} onOpenInbox={() => {}} onQuickAdd={() => {}} inboxCount={0}
    onOpenDrawer={() => {}} />,
);
const titles = () => screen.queryAllByTestId("tl-task").map((x) => x.textContent);

describe("«Задачи»: Все · Мне · AURA вместо «Сейчас»", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    const box = new Map<string, string>(); // хранилище выбора — своё на тест
    vi.stubGlobal("localStorage", { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v) });
    api.getDayTasks.mockResolvedValue([MINE, AURA_TIMED, AURA_ALLDAY, MINE_DONE]);
    api.getProjects.mockResolvedValue([]);
    api.getTasks.mockResolvedValue([]);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("«Сейчас» нет; сегменты; AURA — только её задачи везде, выбор помнится", async () => {
    today();
    const tabs = await screen.findAllByRole("tab");
    expect(screen.queryByRole("button", { name: "Сейчас" })).toBeNull();
    expect(tabs.map((x) => x.textContent)).toEqual(["Все", "Мне", "AURA"]);
    expect(titles()).toEqual(["Созвон с Линой", "Разобрать входящие", "Тренировка"]);
    expect(screen.getByTestId("text-summary").textContent).toBe("4 задач · 1 закрыто");
    fireEvent.click(tabs[2]);
    expect(titles()).toEqual(["Разобрать входящие"]);
    expect(screen.getByTestId("allday").textContent).toContain("Стратегия дохода");
    expect(screen.getByTestId("text-summary").textContent).toBe("2 задач · 0 закрыто");
    expect(localStorage.getItem("planner.ownerFilter")).toBe("alex");
    fireEvent.click(screen.getAllByRole("tab")[1]);
    expect(titles()).toEqual(["Созвон с Линой", "Тренировка"]);
    expect(screen.queryByTestId("allday")).toBeNull(); // единственная «весь день» — AURA
  });

  it("день без задач AURA — сегменты на таймлайне всё равно стоят (14.10), выбор AURA — пусто", async () => {
    api.getDayTasks.mockResolvedValue([MINE]);
    const { unmount } = today();
    await screen.findByTestId("text-summary");
    expect(screen.getByTestId("owner-seg").parentElement?.className).toBe("t1-daterow");
    expect(screen.getAllByRole("tab").map((x) => x.textContent)).toEqual(["Все", "Мне", "AURA"]);
    unmount();
    localStorage.setItem("planner.ownerFilter", "alex");
    today();
    expect(await screen.findAllByRole("tab")).toHaveLength(3);
    expect(titles()).toEqual([]);
  });

  it("вид 2 (выбор «2»): узкие сегменты в строке даты, дата короче; вид «Список» — тот же фильтр", async () => {
    const { unmount } = today();
    const seg = await screen.findByTestId("owner-seg");
    expect(seg.className).toContain("compact");
    expect(seg.parentElement?.className).toBe("t1-daterow");
    expect(screen.getAllByRole("tab").map((x) => x.textContent)).toEqual(["Все", "Мне", "AURA"]); // без счёта
    expect(screen.getByTestId("btn-date").textContent).not.toMatch(/понедельник|вторник|среда|четверг|пятница|суббота|воскресенье/);
    unmount();
    today("tasks");
    fireEvent.click((await screen.findAllByRole("tab"))[2]);
    expect(screen.getByText("Без времени · 1")).not.toBeNull();
  });
});
