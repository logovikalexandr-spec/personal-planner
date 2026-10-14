// Облик AURA (редизайн 14.10): Planner — в одной семье с приложением AURA. Три варианта «Задач» до выбора
// Александра: ?skin=1|2|3 на стенде (preview-app-mock); без параметра — прежний облик, прод не меняется.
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
