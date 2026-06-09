import { defineConfig, devices } from "@playwright/test";
import {
  buildVercelBypassHeaders,
  isRemotePreviewUrl,
  loadPreviewEnvFiles,
  resolvePreviewBaseUrl,
  resolveProductionBaseUrl,
} from "./e2e/helpers/load-preview-env";

const mergedEnv = loadPreviewEnvFiles();
const isProductionSmoke = process.argv.some((arg) => arg.includes("production-smoke"));
const baseURL = isProductionSmoke
  ? resolveProductionBaseUrl(mergedEnv)
  : resolvePreviewBaseUrl(mergedEnv);
const bypassHeaders = buildVercelBypassHeaders(mergedEnv);
const previewTarget = isRemotePreviewUrl(baseURL);

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  use: {
    baseURL,
    trace: "on-first-retry",
    ...(bypassHeaders ? { extraHTTPHeaders: bypassHeaders } : {}),
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  ...(previewTarget
    ? {}
    : {
        webServer: {
          command: "npm run dev",
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          env: { ...process.env, NEXT_PUBLIC_DEMO_MODE: "true" },
          timeout: 120_000,
        },
      }),
});
