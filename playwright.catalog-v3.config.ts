import { defineConfig, devices } from "@playwright/test";

// Web #51: the public catalogue on the opt-in contract v3 (`catalog_occurrences_v3`, Engine V035), offline.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "public-catalog-v3.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    channel: process.env.PLAYWRIGHT_CHANNEL,
    baseURL: "http://127.0.0.1:3131",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node e2e/fixtures/public-catalog/server.mjs",
      url: "http://127.0.0.1:3132/health",
      reuseExistingServer: false,
      env: { CATALOG_FIXTURE_PORT: "3132" },
    },
    {
      command: "npm run dev -- --hostname 127.0.0.1 --port 3131",
      url: "http://127.0.0.1:3131",
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        APP_ENV: "development",
        APP_ORIGIN: "http://127.0.0.1:3131",
        NEXT_TEST_DIST_DIR: ".next-e2e-catalog-v3",
        PUBLIC_CATALOG_MODE: "local-rpc",
        PUBLIC_CATALOG_CONTRACT_VERSION: "3",
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3132",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_offline_catalog",
        ADMIN_DEV_AUTH_MODE: "disabled",
      },
    },
  ],
});
