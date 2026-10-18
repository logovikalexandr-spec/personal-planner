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

/** Наложение задач в ленте дня («Внахлёст», вид «Колода» — выбор владельца 15.10) — в облике AURA; без облика —
 *  прежние колонки (на них эталоны e2e). */
export function overlapOn(): boolean {
  return currentSkin() != null;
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

/** Главные «Тренировок» и «Питания» в облике AURA (жалоба Александра 18.10: «нет главных страниц») — три варианта на
 *  выбор номером: ?main=1|2|3 (помнит на вкладку), ?main=0 — прежний вид. Без выбора — прежний вид. */
export type MainVariant = "1" | "2" | "3";
const MAIN_KEY = "planner.main";

export function mainVariant(): MainVariant | null {
  if (currentSkin() == null) return null;
  try {
    const q = new URLSearchParams(location.search).get("main");
    if (q === "0") sessionStorage.removeItem(MAIN_KEY);
    else if (q === "1" || q === "2" || q === "3") sessionStorage.setItem(MAIN_KEY, q);
    const s = sessionStorage.getItem(MAIN_KEY);
    return s === "1" || s === "2" || s === "3" ? s : null;
  } catch { return null; }
}
