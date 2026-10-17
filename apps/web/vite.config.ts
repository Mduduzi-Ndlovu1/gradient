import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Record/save payloads go same-origin POST /v1/rides (apps/web/src/record/
      // save.ts, API_PATHS { base: "" }); without this proxy the dev server
      // answers 404 and every save fails (wave-3b red evidence).
      "/v1": {
        target: "http://127.0.0.1:8081",
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
  },
});
