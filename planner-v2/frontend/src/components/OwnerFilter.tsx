import type { OwnerFilter as F } from "../lib/owner";

// «Все · Мне · AURA» (11.10, выбор владельца — вариант 2: сегменты во всю ширину, счёт открытых; 12.10 — «Мне», его
// слово). Нет задач AURA — переключателя нет. compact — узкие сегменты в строке шапки «Задач» (вместо «Сейчас», 12.10).
const LABEL: Record<F, string> = { all: "Все", mine: "Мне", alex: "AURA" };
const ORDER: F[] = ["all", "mine", "alex"];

export function OwnerFilter({ value, onChange, counts, compact = false, showCounts = true }: {
  value: F; onChange: (f: F) => void; counts: Record<F, number>; compact?: boolean; showCounts?: boolean;
}) {
  if (counts.alex === 0 && value === "all") return null;
  return (
    <div className={`owner-seg ${compact ? "compact" : ""}`} role="tablist" aria-label="Чьи задачи"
      data-testid="owner-seg">
      {ORDER.map((f) => (
        <button key={f} role="tab" aria-selected={value === f}
          className={`owner-seg-btn ${value === f ? "active" : ""}`} onClick={() => onChange(f)}>
          {LABEL[f]}{showCounts && <span className="mono owner-cnt">{counts[f]}</span>}
        </button>
      ))}
    </div>
  );
}
