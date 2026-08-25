// PWA service-worker управление.
// registerType:"prompt" (vite.config) → новый worker ждёт явного применения.
// Pull-to-refresh проверяет обновление, активирует waiting worker и только тогда reload'ит
// shell. Без этого iOS перечитывал данные старым JS и мог неделями не видеть hotfix.
import { registerSW } from "virtual:pwa-register";
import { REFRESH_EVENT } from "./refreshSignal";
import { PwaUpdateGate } from "./pwaUpdate";

let swReg: ServiceWorkerRegistration | undefined;
let applyUpdate: ((reloadPage?: boolean) => Promise<void>) | undefined;
const updateGate = new PwaUpdateGate();

export function initPwa(): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateGate.markReady();
    },
    onNeedReload() {
      window.location.reload();
    },
    onRegisteredSW(_url, reg) {
      swReg = reg;
    },
  });
  // Возврат из фона → перепроверить SW (iOS standalone-PWA не делает автоматом).
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") swReg?.update().catch(() => {});
  });
}

// Pull-to-refresh всегда перечитывает данные. Если найден новый shell, ждём завершения
// установки, активируем его и reload'им страницу через onNeedReload.
export async function refreshApp(): Promise<void> {
  window.dispatchEvent(new Event(REFRESH_EVENT));
  try {
    await swReg?.update();
    if (await updateGate.wait(2_500)) {
      await applyUpdate?.(true);
      return;
    }
  } catch {
    /* офлайн — не страшно */
  }
  await new Promise((r) => setTimeout(r, 450));
}
