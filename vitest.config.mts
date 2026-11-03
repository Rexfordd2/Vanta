import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    globals: true,
    include: [
      "src/**/*.test.{ts,tsx}",
      "src/**/*.spec.{ts,tsx}",
      "api/**/*.test.{ts,tsx}",
    ],
    // Windows + Next server-module imports contend under full parallelism.
    // Cap workers so 5–12s integration imports stay deterministic.
    maxWorkers: "50%",
    // Isolate public feature flags from the developer shell (e.g. a prior
    // `next build` with NEXT_PUBLIC_ENABLE_GAME_MODE=true must not fail default-off contracts).
    env: {
      NEXT_PUBLIC_ENABLE_GAME_MODE: "",
      NEXT_PUBLIC_DEMO_MODE: "",
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "server-only": path.resolve(__dirname, "./src/tests/shims/server-only.ts"),
    },
  },
});
