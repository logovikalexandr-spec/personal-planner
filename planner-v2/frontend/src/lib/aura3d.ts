// 3D-предметы AURA в Planner: та же библиотека и тот же словарь смыслов, что в приложении AURA (решения Александра
// 12.10 и 13.10: «один смысл — один предмет на всё приложение»). Three.js грузится лениво, отдельным куском, и только
// когда на экране есть слот [data-obj3d]; без WebGL2 слот остаётся CSS-градиентом.
import { useEffect, type RefObject } from "react";
import { SENSE } from "@aura/obj3d/sense.js";

type Objects = { mount(root: Element): void };
let objects: Promise<Objects | null> | null = null;

function load(): Promise<Objects | null> {
  objects ??= import("@aura/obj3d/index.js").then((m) => m.createObjects()).catch(() => null);
  return objects;
}

/** Атрибуты слота по смыслу AURA: sense("day") → { "data-obj3d": "sun", "data-hue": "warm" }. */
export function sense(meaning: keyof typeof SENSE): Record<string, string> {
  const [kind, hue] = SENSE[meaning];
  return { "data-obj3d": kind, "data-hue": hue };
}

/** Оживить слоты внутри root после каждой отрисовки (новые слоты подхватываются, старые не трогаются). */
export function useObj3d(root: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    if (!active || !root.current?.querySelector("[data-obj3d]")) return;
    let off = false;
    load().then((o) => { if (!off && o && root.current) o.mount(root.current); });
    return () => { off = true; };
  });
}
