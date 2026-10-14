import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Task } from "../types";
import { TaskItem } from "./TaskItem";
import { OwnerFilter } from "./OwnerFilter";
import { DayTimeline } from "./DayTimeline";
import { isAlexTask, loadOwnerFilter, ownerCounts, ownerMatch, saveOwnerFilter } from "../lib/owner";

// Чьи задачи (11.10, вариант 2): метка «ALEX» — делает ALEX; пилюля в строке, сегменты «Все · Мне · AURA» (12.10 — «Мне»).
const base: Task = {
  id: 1, title: "Задача", project_id: 25, priority: "none", status: "todo",
  due_date: null, due_time: null, end_date: null, end_time: null, has_reminders: false,
};
const alex: Task = { ...base, id: 2, title: "Задача ALEX", tags: [{ id: 2, name: "ALEX", color: "#2DD47A" }] }; // hex-allowlist
const other: Task = { ...base, id: 3, tags: [{ id: 1, name: "убеждения" }] };

describe("владелец задачи", () => {
  it("ALEX — по метке без регистра и пробелов; чужая метка — твоя задача", () => {
    expect(isAlexTask(alex)).toBe(true);
    expect(isAlexTask({ ...alex, tags: [{ id: 9, name: " alex " }] })).toBe(true);
    expect(isAlexTask({ ...alex, tags: [{ id: 2, name: "AURA" }] })).toBe(true);  // видимое имя (12.10)
    expect(isAlexTask(other)).toBe(false);
    expect(isAlexTask(base)).toBe(false);
  });

  it("фильтр: все / мои / ALEX", () => {
    const ts = [base, alex, other];
    expect(ts.filter((t) => ownerMatch(t, "all")).map((t) => t.id)).toEqual([1, 2, 3]);
    expect(ts.filter((t) => ownerMatch(t, "mine")).map((t) => t.id)).toEqual([1, 3]);
    expect(ts.filter((t) => ownerMatch(t, "alex")).map((t) => t.id)).toEqual([2]);
  });

  it("выбор фильтра помнится; мусор в хранилище — «Все»", () => {
    const box = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v) });
    saveOwnerFilter("alex");
    expect(loadOwnerFilter()).toBe("alex");
    localStorage.setItem("planner.ownerFilter", "кто-то");
    expect(loadOwnerFilter()).toBe("all");
    vi.unstubAllGlobals();
    expect(loadOwnerFilter()).toBe("all"); // хранилища нет (приватный режим) — «Все», без падения
  });
});

describe("пилюля «ALEX» в строке", () => {
  it("у задачи ALEX есть, у твоей — нет", () => {
    render(<TaskItem task={alex} onToggle={() => {}} />);
    expect(screen.getByLabelText("Делает AURA").textContent).toBe("AURA");
  });
  it("у твоей задачи и у «не буду делать» — нет", () => {
    const { container, rerender } = render(<TaskItem task={other} onToggle={() => {}} />);
    expect(container.querySelector(".own-pill")).toBeNull();
    rerender(<TaskItem task={{ ...alex, status: "wont_do" }} onToggle={() => {}} />);
    expect(container.querySelector(".own-pill")).toBeNull();
  });
});

describe("сегменты «Все · Мне · AURA»", () => {
  it("счёт и выбор", () => {
    const pick = vi.fn();
    render(<OwnerFilter value="all" onChange={pick} counts={{ all: 6, mine: 4, alex: 2 }} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Все6", "Мне4", "AURA2"]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    fireEvent.click(tabs[2]);
    expect(pick).toHaveBeenCalledWith("alex");
  });
  it("задач ALEX в списке нет — переключателя нет; выбран не «Все» — остаётся, чтобы вернуться", () => {
    const { container, rerender } = render(<OwnerFilter value="all" onChange={() => {}} counts={{ all: 3, mine: 3, alex: 0 }} />);
    expect(container.firstChild).toBeNull();
    rerender(<OwnerFilter value="alex" onChange={() => {}} counts={{ all: 3, mine: 3, alex: 0 }} />);
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    rerender(<OwnerFilter value="all" onChange={() => {}} counts={{ all: 3, mine: 3, alex: 0 }} always />); // таймлайн «Задач»
    expect(screen.getAllByRole("tab")).toHaveLength(3);
  });
});

describe("«Задачи» (12.10): узкие сегменты, счёт, пилюля на таймлайне", () => {
  it("узкие без счёта — только слова; счёт — по открытым, закрытые и «не буду делать» не считаются", () => {
    const { container } = render(<OwnerFilter value="mine" onChange={() => {}} counts={{ all: 3, mine: 1, alex: 2 }} compact showCounts={false} />);
    expect(container.querySelector(".owner-seg.compact")).not.toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Все", "Мне", "AURA"]);
    expect(ownerCounts([base, alex, { ...alex, id: 4, status: "done" }, { ...base, id: 5, status: "wont_do" }]))
      .toEqual({ all: 2, mine: 1, alex: 1 });
  });
  it("блок таймлайна: у задачи AURA пилюля, у твоей — нет", () => {
    const timed = (t: Task, h: string): Task => ({ ...t, due_date: "2026-10-12", due_time: `${h}:00:00`, end_time: `${h}:45:00` });
    const { container } = render(<DayTimeline tasks={[timed(base, "09"), timed(alex, "11")]} byId={new Map()} isToday={false} onToggle={() => {}} />);
    const blocks = [...container.querySelectorAll(".cal-block")];
    expect(blocks).toHaveLength(2);
    const pillOf = (title: string) => blocks.find((b) => b.querySelector(".bt")?.textContent === title)?.querySelector(".own-pill");
    expect(pillOf("Задача ALEX")?.textContent).toBe("AURA");
    expect(pillOf("Задача")).toBeNull();
  });
});
