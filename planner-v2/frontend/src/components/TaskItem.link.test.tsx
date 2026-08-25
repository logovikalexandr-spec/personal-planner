import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Task } from "../types";
import { TaskItem } from "./TaskItem";

const linkTask: Task = {
  id: 229,
  title: "Посмотреть Instagram reel",
  project_id: 1,
  priority: "none",
  status: "todo",
  due_date: null,
  due_time: null,
  end_date: null,
  end_time: null,
  has_reminders: false,
  attachments: [{ id: 15, kind: "link" }],
};

describe("TaskItem link attachment", () => {
  it("показывает emoji ссылки и не пытается загрузить её как картинку", () => {
    const { container } = render(<TaskItem task={linkTask} onToggle={() => {}} />);

    expect(screen.getByText("🔗")).not.toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });
});
