import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.ico", "robots.txt", "icons/*.png"],
      manifest: {
        name: "PRONÓSTICOS GO",
        short_name: "PRONÓSTICOS GO",
        description: "Análisis inteligente. Probabilidades reales. Pronósticos basados en datos.",
        theme_color: "#d4af37",
        background_color: "#0a0a0a",
        display: "standalone",
        orientation: "portrait-primary",
        start_url: "/",
        icons: [
          { src: "/icons/icon-72x72.png", sizes: "72x72", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-96x96.png", sizes: "96x96", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-128x128.png", sizes: "128x128", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-144x144.png", sizes: "144x144", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-152x152.png", sizes: "152x152", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-384x384.png", sizes: "384x384", type: "image/png", purpose: "any maskable" },
          { src: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
        ],
        shortcuts: [
          { name: "Mejores Pronósticos", short_name: "Top Picks", description: "Ver mejores pronósticos del día", url: "/#best" },
          { name: "Oportunidades BET593", short_name: "BET593", description: "Value bets en rango 1.9-2.5", url: "/#bet593" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff,woff2}"],
        skipWaiting: true,
        clientsClaim: true,
        runtimeCaching: [
          {
            urlPattern: /^https?.*\/api\/predictions/,
            handler: "StaleWhileRevalidate",
            options: { cacheName: "predictions-cache", expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 } },
          },
          {
            urlPattern: /^https?.*\/api\/events/,
            handler: "StaleWhileRevalidate",
            options: { cacheName: "events-cache", expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 6 } },
          },
          {
            urlPattern: /^https?.*\/api\/odds/,
            handler: "NetworkFirst",
            options: { cacheName: "odds-cache", expiration: { maxEntries: 200, maxAgeSeconds: 60 * 30 }, networkTimeoutSeconds: 10 },
          },
          {
            urlPattern: /^https?.*\/api\/locker-room/,
            handler: "StaleWhileRevalidate",
            options: { cacheName: "locker-cache", expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 2 } },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: "module",
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": {
        target: "http://localhost:5001",
        changeOrigin: true,
        ws: true,
        secure: false,
        configure: (proxy, options) => {
          proxy.on('proxyReq', (proxyReq, req, res) => {
            // Log para debugging
          });
        }
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
  },
});