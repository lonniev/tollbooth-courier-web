import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// No build time, commit or random value goes into the output: the same source
// and lockfile build the same bytes (checked in CI).
export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  build: {
    outDir: "dist",
    target: "es2022",
    sourcemap: false,
    modulePreload: { polyfill: false },
  },
});
