import { useEffect, useState } from "react";
import { DONE_DELAY_MS, undoDone, useUndoBatch, type UndoBatch } from "../lib/doneUndo";

// «Выполнено · Отменить» — минута на передумать (lib/doneUndo, 12.10). Грамматика — .app-notice (Slate, hairline,
// над таб-баром) и Ghost-кнопка Ember из DESIGN.md §4; стоит над круглым [+], не перекрывает его. Вид — «Полоса»
// (выбор владельца 12.10 из трёх на стенде preview-undo-mock.html, его ответ: «2»): без чисел, полоса времени тает снизу.

const TASKS = ["задача", "задачи", "задач"] as const;
function plural(n: number): string {
  const m10 = n % 10, m100 = n % 100;
  return TASKS[m10 === 1 && m100 !== 11 ? 0 : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 1 : 2];
}

export function undoWords(b: UndoBatch): { head: string; sub: string } {
  const n = b.items.length;
  const titles = b.items.map((i) => i.title).filter(Boolean) as string[];
  if (n > 1) return { head: `Выполнено: ${n} ${plural(n)}`, sub: titles.join(", ") };
  return { head: "Выполнено", sub: titles[0] ?? "Задача" };
}

// Полоса берёт старт один раз на пачку (key): сколько минуты осталось и за сколько дотаять; перерисовка тоста её не
// трогает — смена animation-duration на ходу дёргала бы полосу.
function Bar({ until }: { until: number }) {
  const [start] = useState(() => Math.max(0, until - Date.now()));
  return <i className="undo-toast__bar" aria-hidden="true"
    style={{ animationDuration: `${start}ms`, ["--undo-from" as string]: String(start / DONE_DELAY_MS) }} />;
}

export function DoneUndoToast({ batch }: { batch?: UndoBatch | null }) {
  const live = useUndoBatch();
  const b = batch === undefined ? live : batch;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!b) return;
    setNow(Date.now());
    const t = window.setTimeout(() => setNow(Date.now()), Math.max(0, b.until - Date.now()));  // минута кончилась — уйти
    return () => window.clearTimeout(t);
  }, [b]);
  if (!b) return null;
  const left = Math.max(0, b.until - now);
  if (left <= 0) return null;
  const { head, sub } = undoWords(b);
  return (
    <div className="undo-toast" role="status" aria-live="polite" data-testid="undo-toast">
      <span className="undo-toast__txt">
        <b>{head}</b>
        <span>{sub}</span>
      </span>
      <button type="button" className="undo-toast__btn" onClick={undoDone}>Отменить</button>
      <Bar key={b.key} until={b.until} />
    </div>
  );
}
