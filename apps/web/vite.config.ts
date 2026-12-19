import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

// With E2E_HEADERS=deploy the preview server sends the production security headers, read from
// deploy/Caddyfile, so the browser tests check the real policy against every screen (D68).
function deployHeaders(): Record<string, string> {
  if (process.env.E2E_HEADERS !== "deploy") return {};
  const file = readFileSync(new URL("../../deploy/Caddyfile", import.meta.url), "utf8");
  const block = /\n\theader \{\n([\s\S]*?)\n\t\}/.exec(file)?.[1] ?? "";
  const headers: Record<string, string> = {};
  for (const m of block.matchAll(/^\t\t([A-Za-z-]+) "([^"]*)"$/gm)) headers[m[1]!] = m[2]!;
  if (!headers["Content-Security-Policy"]) throw new Error("No security headers found in deploy/Caddyfile");
  return headers;
}

// The API runs on :4000; the dev server proxies /api so the app is same-origin (cookies, CSRF).
// The Host header is passed through unchanged (changeOrigin: false): the API finds the school from
// it, so http://sha.localhost:5173 is Sample Hope Academy's address (D72).
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 5173,
    proxy: { "/api": { target: process.env.API_URL ?? "http://localhost:4000", changeOrigin: false } },
  },
  preview: {
    port: 4173,
    headers: deployHeaders(),
    proxy: { "/api": { target: process.env.API_URL ?? "http://localhost:4000", changeOrigin: false } },
  },
  build: {
    sourcemap: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Keep the libraries in their own cached files so a code change re-downloads less on slow data.
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          data: ["@tanstack/react-query", "react-hook-form", "@hookform/resolvers", "zod"],
          ui: ["@radix-ui/react-dialog", "@radix-ui/react-dropdown-menu", "lucide-react"],
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["icon.svg"],
      manifest: {
        name: "EduCore Liberia",
        short_name: "EduCore",
        description: "School records made simple",
        theme_color: "#102A43",
        background_color: "#F8FAFC",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // Cache the app shell only. API responses are never cached by the service worker;
        // offline attendance data lives in IndexedDB (spec 16.3).
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
      },
    }),
  ],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
} as Parameters<typeof defineConfig>[0]);
