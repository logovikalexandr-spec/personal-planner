const MONTH_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

export function formatTaskDay(date: string, currentYear = new Date().getFullYear()): string | null {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  const suffix = year === currentYear ? "" : ` ${year}`;
  return `${d.getDate()} ${MONTH_SHORT[d.getMonth()]}${suffix}`;
}
