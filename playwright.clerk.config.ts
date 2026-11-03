import { defineConfig, devices } from "@playwright/test";
import { loadClerkLocalEnv } from "./e2e/helpers/clerk-dev-env";

const clerkEnv = loadClerkLocalEnv();
Object.assign(process.env, clerkEnv);

const baseURL = "http://localhost:3310";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /clerk-browser-acceptance\.spec\.ts|clerk-capture-acceptance\.spec\.ts/,
  globalSetup: "./e2e/clerk-local.global-setup.ts",
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 120_000,
  use: {
    baseURL,
    trace: "retain-on-failure",
    video: "off",
  },
  projects: [
    {
      name: "chromium",
      grepInvert: /@mobile/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile",
      grep: /@mobile/,
      use: { ...devices["Pixel 5"] },
    },
  ],
  webServer: {
    command: "npx next dev --port 3310",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      ...clerkEnv,
      VITEST: "",
      NEXT_PUBLIC_DEMO_MODE: "false",
      VANTA_ALLOW_DEMO_MODE: "",
    },
  },
});
