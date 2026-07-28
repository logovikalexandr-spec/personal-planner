export function taskIdFromSearch(search: string): number | null {
  const raw = new URLSearchParams(search).get("task");
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}
