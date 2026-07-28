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

export function toAllDayReminderInputs(reminders: ReminderInput[]): ReminderInput[] {
  if (reminders.length === 0) return [];
  // Relative rules have no valid all-day interpretation. One canonical morning
  // absolute rule is both valid for the API and representable in the sheet.
  return [{ kind: "absolute", at_time: "09:00:00" }];
}
