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

/** Наложение задач в ленте дня («Шапка и полоса», выбор владельца 14.10) — в облике AURA; без облика — прежние
 *  колонки (на них эталоны e2e). */
export function overlapOn(): boolean {
  return currentSkin() != null;
}

/** «Внахлёст» вместо «Шапки и полосы» (владелец 15.10: «сделаем карточки внахлёст… сам дизайн карточки не меняем») —
 *  три варианта на стенде (?ov=1|2|3, помнит на вкладку; ?ov=0 — снять): нижняя — целая карточка, верхняя лежит на
 *  ней со сдвигом вправо: 1 «Сдвиг» — 16 px (как «Внахлёст» 14.10), 2 «Колода» — 8, 3 «Ступень» — 28. Тень не
 *  берём: в тёмной ленте её не видно (замер 15.10). Без выбора — null. */
export function overlapLook(): { step: number; v: string } | null {
  try {
    const q = new URLSearchParams(location.search).get("ov");
    if (q === "0") sessionStorage.removeItem("planner.ov");
    else if (q && SKINS.includes(q)) sessionStorage.setItem("planner.ov", q);
    const s = sessionStorage.getItem("planner.ov");
    if (!s || !SKINS.includes(s)) return null;
    return { step: s === "2" ? 8 : s === "3" ? 28 : 16, v: s };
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
