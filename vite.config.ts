import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@shared": fileURLToPath(new URL("./shared", import.meta.url)),
    },
  },
  // keep every font a real file: the CSP allows fonts from 'self' only, not data: URLs
  build: { assetsInlineLimit: 0 },
  // `npm run dev` serves the UI; API calls go to `wrangler dev` on 8787
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
});
