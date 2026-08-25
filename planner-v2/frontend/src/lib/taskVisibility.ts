import type { RecurrenceJson } from "../types";

interface AllListTask {
  due_date: string | null;
  recurrence_json?: RecurrenceJson | null;
}

export function visibleInAll(task: AllListTask, today: string): boolean {
  return !(
    task.recurrence_json &&
    task.due_date &&
    task.due_date > today
  );
}
