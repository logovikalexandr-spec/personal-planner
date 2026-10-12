import { useEffect, useState } from "react";
import { DONE_DELAY_MS, undoDone, useUndoBatch, type UndoBatch } from "../lib/doneUndo";
import { IcoCheck } from "./icons";

// «Выполнено · Отменить» — минута на передумать (lib/doneUndo, 12.10). Грамматика — .app-notice (Slate, hairline,
// над таб-баром) и Ghost-кнопка Ember из DESIGN.md §4; стоит над круглым [+], не перекрывает его. Три вида на выбор
// Александра — стенд preview-undo-mock.html: 1 «Строка» — галочка, секунды числом; 2 «Полоса» — без чисел, полоса
// времени тает снизу; 3 «Кольцо» — кольцо таймера с секундами, «Отменить» чипом.
export type UndoLook = 1 | 2 | 3;
export const UNDO_LOOK: UndoLook = 1;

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

const R = 11, C = 2 * Math.PI * R;

export function DoneUndoToast({ look = UNDO_LOOK, batch }: { look?: UndoLook; batch?: UndoBatch | null }) {
  const live = useUndoBatch();
  const b = batch === undefined ? live : batch;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!b) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [b]);
  if (!b) return null;
  const left = Math.max(0, b.until - now);
  if (left <= 0) return null;
  const sec = Math.ceil(left / 1000);
  const { head, sub } = undoWords(b);
  const btn = (
    <button type="button" className={`undo-toast__btn${look === 3 ? " undo-toast__btn--chip" : ""}`} onClick={undoDone}>
      Отменить
    </button>
  );
  return (
    <div className="undo-toast" data-look={look} role="status" aria-live="polite" data-testid="undo-toast">
      {look === 1 && <span className="undo-toast__ok" aria-hidden="true"><IcoCheck /></span>}
      {look === 3 && (
        <span className="undo-toast__ring" aria-hidden="true">
          <svg viewBox="0 0 28 28">
            <circle cx="14" cy="14" r={R} className="undo-toast__ring-track" />
            <circle cx="14" cy="14" r={R} className="undo-toast__ring-left"
              strokeDasharray={C} strokeDashoffset={C * (1 - left / DONE_DELAY_MS)} />
          </svg>
          <em>{sec}</em>
        </span>
      )}
      <span className="undo-toast__txt">
        <b>{head}</b>
        <span>{sub}</span>
      </span>
      {look === 1 && <span className="undo-toast__sec" aria-label={`ещё ${sec} с`}>{sec >= 60 ? "1:00" : `0:${String(sec).padStart(2, "0")}`}</span>}
      {btn}
      {look === 2 && (
        <i className="undo-toast__bar" key={b.key} aria-hidden="true"
          style={{ animationDuration: `${left}ms`, ["--undo-from" as string]: String(left / DONE_DELAY_MS) }} />
      )}
    </div>
  );
}
