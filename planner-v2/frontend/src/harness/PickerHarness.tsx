import { useState } from "react";
import { ProjectPickerSheet } from "../components/pickers";
import type { Project } from "../types";

// Dev-harness для behavior-proof picker'а БЕЗ сети и tg-auth.
// Открывается по URL: ?harness=picker (&state=long — сразу длинный список). tg() вне Telegram возвращает undefined — безопасно.

type StateKey = "empty" | "loading" | "error" | "loaded" | "deep" | "long";

const STATES: { key: StateKey; label: string }[] = [
  { key: "empty", label: "Пусто" },
  { key: "loading", label: "Загрузка" },
  { key: "error", label: "Ошибка" },
  { key: "loaded", label: "Выбор" },
  { key: "deep", label: "Глубина" },
  { key: "long", label: "Много" },
];

function mk(id: number, name: string, parent_id: number | null, icon: string | null, extra: Partial<Project> = {}): Project {
  return {
    id, name, slug: `p${id}`, is_inbox: false, parent_id, open_count: 0,
    color: null, icon, pinned: false, order_index: id, ...extra,
  };
}

// плоский набор (decision A: всегда-развёрнуто), включает субкатегории
const LOADED: Project[] = [
  mk(1, "Работа", null, "💼"),
  mk(2, "Маркетинг", 1, "📣"),
  mk(3, "Лендинг новый", 2, "🚀"),
  mk(10, "Личное", null, "🏠"),
  mk(11, "Здоровье", 10, "💪"),
  mk(20, "Проект с очень длинным именем которое точно не влезет в одну строку и должно обрезаться", null, "📚"),
];

// край: глубина > 2, проверка clamp отступа
const DEEP: Project[] = [
  mk(1, "Уровень 0", null, "🧊"),
  mk(2, "Уровень 1", 1, "🧊"),
  mk(3, "Уровень 2", 2, "🧊"),
  mk(4, "Уровень 3 (clamp)", 3, "🧊"),
  mk(5, "Уровень 4 (clamp)", 4, "🧊"),
];

// длинный список — выше экрана, как у владельца (лист во всю высоту: ползунок ниже статус-бара, содержимое листается)
const LONG: Project[] = [
  mk(1, "Семья", null, "👨‍👩‍👧", { open_count: 1 }),
  mk(2, "Здоровье", null, "💚", { open_count: 8 }),
  mk(3, "Питание", 2, "🥗"),
  mk(4, "Глобальные цели", null, "🎯", { open_count: 5 }),
  mk(5, "Духовность", null, "🕉️"),
  mk(6, "Практики", 5, "🧘"),
  mk(7, "Интеллект", null, "🧠", { open_count: 1 }),
  mk(8, "Книги", 7, "📚"),
  mk(9, "Социум", null, "🎭"),
  mk(10, "Друзья", 9, "🤝"),
  mk(11, "Отдых", null, "💆"),
  mk(12, "Недвижимость", null, "🏛️", { open_count: 1 }),
  mk(13, "Финансы", null, "💰", { open_count: 9 }),
  mk(14, "EmployEx", null, "🌍", { open_count: 1 }),
  mk(15, "Gorilla Business", null, "🦍"),
  mk(16, "ZIMA", null, "🧊", { open_count: 8 }),
  mk(17, "Маркетинг", 16, "📣"),
  mk(18, "Ctok", null, "📦", { open_count: 1 }),
  mk(19, "Личный бренд", null, "⭐"),
];

const START = new URLSearchParams(typeof location !== "undefined" ? location.search : "").get("state");

export function PickerHarness() {
  const [state, setState] = useState<StateKey>(STATES.some((s) => s.key === START) ? (START as StateKey) : "loaded");
  const [value, setValue] = useState<number | null>(null);
  // key пересоздаёт picker при смене состояния, сбрасывая внутренний «picked»
  const [seq, setSeq] = useState(0);

  const projects =
    state === "empty" ? [] :
    state === "deep" ? DEEP :
    state === "long" ? LONG :
    LOADED;
  const loading = state === "loading";
  const error = state === "error";

  function pickState(k: StateKey) { setState(k); setSeq((s) => s + 1); }

  return (
    <div style={{ minHeight: "100dvh", background: "var(--bg)", color: "var(--text)", padding: 16 }}>
      <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 4 }}>Picker harness</div>
      <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
        ?harness=picker — мок-данные, без сети. Выбрано: {value == null ? "Входящие" : `#${value}`}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
        {STATES.map((s) => (
          <button
            key={s.key}
            className={state === s.key ? "btn-chip active" : "btn-chip"}
            onClick={() => pickState(s.key)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <ProjectPickerSheet
        key={`${state}-${seq}`}
        projects={projects}
        loading={loading}
        error={error}
        value={value}
        onPick={setValue}
        onProjectsChange={() => { /* в harness список локально не мутируем после create */ }}
        onRetry={() => pickState("loaded")}
        onClose={() => { /* в harness не закрываем — пересобираем для повторного прогона */ setSeq((s) => s + 1); }}
      />
    </div>
  );
}
