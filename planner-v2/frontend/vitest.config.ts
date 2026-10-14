import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";
// @aura — как в vite.config.ts: библиотека 3D-предметов AURA (облик AURA, редизайн 14.10)
export default defineConfig({
  resolve: { alias: { "@aura": join(homedir(), "alex-brain/runtime/mobile/src/lib") }, dedupe: ["three"] },
  test: { environment: "jsdom", globals: true, include: ["src/**/*.test.{ts,tsx}"] },
});
