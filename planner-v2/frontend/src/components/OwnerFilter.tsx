import type { OwnerFilter as F } from "../lib/owner";

// «Все · Мои · ALEX» над списком (11.10, выбор владельца — вариант 2: сегменты во всю ширину, счёт открытых).
// Нет задач ALEX в списке — переключателя нет.
const LABEL: Record<F, string> = { all: "Все", mine: "Мои", alex: "ALEX" };
const ORDER: F[] = ["all", "mine", "alex"];

export function OwnerFilter({ value, onChange, counts }: {
  value: F; onChange: (f: F) => void; counts: Record<F, number>;
}) {
  if (counts.alex === 0 && value === "all") return null;
  return (
    <div className="owner-seg" role="tablist" aria-label="Чьи задачи">
      {ORDER.map((f) => (
        <button key={f} role="tab" aria-selected={value === f}
          className={`owner-seg-btn ${value === f ? "active" : ""}`} onClick={() => onChange(f)}>
          {LABEL[f]}<span className="mono owner-cnt">{counts[f]}</span>
        </button>
      ))}
    </div>
  );
}
