import react from "@vitejs/plugin-react";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig, searchForWorkspaceRoot } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// 3D-предметы AURA (облик-семья, редизайн 14.10): та же библиотека, что в приложении AURA, без копии —
// ~/alex-brain/runtime/mobile/src/lib/obj3d (Three.js берём свой, r186 — как у AURA).
const AURA_LIB = join(homedir(), "alex-brain/runtime/mobile/src/lib");

export default defineConfig({
  base: "/app/",
  resolve: { alias: { "@aura": AURA_LIB }, dedupe: ["three"] },
  optimizeDeps: { include: ["three"] },
  plugins: [
    react(),
    VitePWA({
      // prompt + ручной registerSW (lib/pwa) — без тихого авто-reload.
      // Обновление применяет pull-to-refresh-жест (потянул вниз → reload свежего шелла).
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["apple-touch-icon-180.png"],
      manifest: {
        name: "Planner",
        short_name: "Planner",
        id: "/app/",
        start_url: "/app/",
        scope: "/app/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#0F0F11",
        theme_color: "#0F0F11",
        icons: [
          { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "pwa-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // index.html — НЕ из precache: маршрут precache (с directoryIndex: /app/ → index.html) и NavigationRoute(index.html)
        // плагина стоят раньше NetworkFirst ниже и отдавали навигацию из кэша — iPhone открывал старый index.html и
        // старый бандл, новое было видно только после pull-to-refresh (12.10: «нет никаких изменений в planner»).
        navigateFallback: null,
        globPatterns: ["**/*.{js,css,woff2,png,svg}"],
        // Навигация = NetworkFirst: онлайн всегда тянет свежий index.html → свежие хэши
        // бандла (новый деплой грузится без ручной чистки SW-кэша). Офлайн → кэш-фолбэк.
        runtimeCaching: [
          {
            urlPattern: ({ request }: { request: Request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: {
              cacheName: "app-shell",
              networkTimeoutSeconds: 3,
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), AURA_LIB] },
    proxy: { "/api": { target: "http://localhost:8000", changeOrigin: true } },
  },
  build: { target: "es2022", sourcemap: true },
});
