// Облик AURA (редизайн 14.10): Planner — в одной семье с приложением AURA. Выбран вид 2 «Бенто» (варианты 1 и 3 — в git,
// 1eee71f); в проде он включён всегда (applyDefaultSkin). Стенды: ?skin=2 (preview-app-mock), без параметра — прежний
// облик, на нём эталоны e2e.
export type Skin = "1" | "2" | "3";

const KEY = "planner.skin";
const SKINS: readonly string[] = ["1", "2", "3"];

export function currentSkin(): Skin | null {
  const s = document.documentElement.dataset.skin;
  return s && SKINS.includes(s) ? (s as Skin) : null;
}

/** ?skin=N ставит облик (и помнит его на вкладку), ?skin=0 — снимает. */
export function applySkinFromUrl(): void {
  const q = new URLSearchParams(location.search).get("skin");
  if (q === "0") sessionStorage.removeItem(KEY);
  else if (q && SKINS.includes(q)) sessionStorage.setItem(KEY, q);
  const s = sessionStorage.getItem(KEY);
  if (s && SKINS.includes(s)) document.documentElement.dataset.skin = s;
  else delete document.documentElement.dataset.skin;
}

/** Карточка задачи в облике — три варианта на стенде (?detail=1|2|3, помнит на вкладку): 1 «Плитки», 2 «Цифры» (как
 *  карточка задачи AURA), 3 «Строки» (как шторка). Без облика или без выбора — null: разметка прежняя. */
export type DetailVariant = "1" | "2" | "3";
export function detailVariant(): DetailVariant | null {
  if (!currentSkin()) return null;
  try {
    const q = new URLSearchParams(location.search).get("detail");
    if (q && SKINS.includes(q)) sessionStorage.setItem("planner.detail", q);
    const s = sessionStorage.getItem("planner.detail");
    return s && SKINS.includes(s) ? (s as DetailVariant) : null;
  } catch { return null; }
}

/** Прод (main.tsx): облик AURA «Бенто» включён всегда (Александр 14.10: «все нравится, выкладывай»).
 *  ?skin=0 — прежний облик на эту вкладку (запасной выход), ?skin=2 — снова AURA. Стенды зовут applySkinFromUrl. */
export function applyDefaultSkin(): void {
  let off = false;
  try {
    const q = new URLSearchParams(location.search).get("skin");
    if (q === "0") sessionStorage.setItem(KEY, "0");
    else if (q) sessionStorage.removeItem(KEY);
    off = sessionStorage.getItem(KEY) === "0";
  } catch { /* private mode: облик включён */ }
  if (off) delete document.documentElement.dataset.skin;
  else document.documentElement.dataset.skin = "2";
}
