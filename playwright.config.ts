import { defineConfig, devices } from "@playwright/test";

/**
 * E2E suite. Default target: production preview workers.dev URL
 * (BASE_URL env overrides). Square-dependent flows run only when the
 * sandbox is configured (see docs/TESTING.md).
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  retries: 1,
  use: {
    baseURL: process.env.BASE_URL ?? "https://essentialsamora.royal-mode-6adb.workers.dev",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
