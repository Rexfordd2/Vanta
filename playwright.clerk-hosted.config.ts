import { defineConfig, devices } from "@playwright/test";
import { loadHostedPreviewEnv } from "./e2e/helpers/hosted-preview-env";

const env = loadHostedPreviewEnv();
Object.assign(process.env, env);

export default defineConfig({
  testDir: "./e2e",
  testMatch: /clerk-hosted-acceptance\.spec\.ts/,
  globalSetup: "./e2e/clerk-hosted.global-setup.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: env.VANTA_PREVIEW_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    { name: "chromium", grepInvert: /@mobile/, use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", grep: /@mobile/, use: { ...devices["Pixel 5"] } },
  ],
});
