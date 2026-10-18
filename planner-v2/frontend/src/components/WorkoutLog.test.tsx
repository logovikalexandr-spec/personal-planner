import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkoutLog, type WorkoutApi, type WTemplate } from "./WorkoutLog";

// Главная «Тренировок» (19.10, жалоба владельца 18.10: «нет главных страниц»): неделя, A/B/C со «следующая»,
// история. В облике AURA тренировка из неё идёт экраном тренера (onStart), без облика — прежняя сессия.
const tpls: WTemplate[] = [
  { id: 8, name: "Низ · Сила (A)", exercises: [] },
  { id: 9, name: "Верх · Сила (B)", exercises: [] },
  { id: 10, name: "Мощность (C)", exercises: [] },
];
const api = (): WorkoutApi => ({
  getTemplates: vi.fn(async () => tpls),
  getExercises: vi.fn(async () => []),
  getWorkouts: vi.fn(async () => [
    { id: 15, date: "2026-08-28", template_name: "День C · Объём", set_count: 12 },
  ]),
  getWorkoutSets: vi.fn(async () => []),
  getHistory: vi.fn(async () => []),
  lastSets: vi.fn(async () => []),
  completeSession: vi.fn(async () => ({ coach_note: "" })),
});

describe("главная «Тренировок»", () => {
  it("A/B/C, «следующая» и история; тап по тренировке — экран тренера с этой тренировкой", async () => {
    const onStart = vi.fn();
    render(<WorkoutLog goalId={23} goalName="Набор массы" onBack={() => undefined} api={api()} onStart={onStart} />);
    expect(await screen.findByText("Верх · Сила (B)")).toBeTruthy();
    expect(screen.getByText("Начать тренировку")).toBeTruthy();
    expect(screen.getByText("следующая")).toBeTruthy();
    expect(screen.getByText("История")).toBeTruthy();
    fireEvent.click(screen.getByText("Верх · Сила (B)"));
    expect(onStart).toHaveBeenCalledWith(tpls[1]);
  });

  it("без облика — прежняя сессия внутри страницы", async () => {
    const a = api();
    render(<WorkoutLog goalId={23} goalName="Набор массы" onBack={() => undefined} api={a} />);
    fireEvent.click(await screen.findByText("Низ · Сила (A)"));
    expect(screen.queryByText("Начать тренировку")).toBeNull();
  });

  it("stamp — перечитать после экрана тренера", async () => {
    const a = api();
    const { rerender } = render(<WorkoutLog goalId={23} goalName="Набор массы" onBack={() => undefined} api={a} stamp={0} />);
    await screen.findByText("Низ · Сила (A)");
    rerender(<WorkoutLog goalId={23} goalName="Набор массы" onBack={() => undefined} api={a} stamp={1} />);
    await vi.waitFor(() => expect(a.getWorkouts).toHaveBeenCalledTimes(2));
  });
});
