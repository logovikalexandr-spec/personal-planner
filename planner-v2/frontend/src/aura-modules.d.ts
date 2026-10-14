// Модули AURA (алиас @aura в vite.config.ts → ~/alex-brain/runtime/mobile/src/lib) — JS без типов.
declare module "@aura/obj3d/index.js" {
  export function createObjects(extra?: Record<string, unknown>): { mount(root: Element): void; photo(url: string): void } | null;
}
declare module "@aura/obj3d/sense.js" {
  export const SENSE: Record<string, [string, string]>;
}
