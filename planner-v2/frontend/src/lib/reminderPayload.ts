import type { ReminderInput } from "../types";

export type ReminderPayloadSelection =
  | { allDay: false; offsetMinutes: number | null }
  | { allDay: true; atTime?: string | null; offsetMinutes?: number | null };

export function toReminderInputs(selection: ReminderPayloadSelection): ReminderInput[] {
  if (selection.allDay) {
    if (selection.offsetMinutes == null && !selection.atTime) return [];
    const atTime = selection.atTime ?? "09:00";
    return [{ kind: "absolute", at_time: atTime.length === 5 ? `${atTime}:00` : atTime }];
  }
  return selection.offsetMinutes == null
    ? []
    : [{ kind: "relative", offset_minutes: selection.offsetMinutes }];
}
