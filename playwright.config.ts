/**
 * Playwright E2E harness (wave-3b). Two auto-started servers:
 *  - API on 127.0.0.1:8081 from the in-memory fake stores (no Postgres needed);
 *  - Web dev server (vite) on 5173, which proxies /v1 to the API.
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  // One worker: the API is a single in-memory instance shared by every spec, so
  // specs must not race each other (and must not burst past its rate limiter).
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  // Local runs retry 0 times: a green local run is genuinely green, and the
  // --repeat-each=3 flake check would be masked by retries otherwise.
  retries: 0,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/", open: "never" }],
  ],
  use: {
    baseURL: "http://localhost:5173",
    ...devices["Desktop Chrome"],
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
  webServer: [
    {
      command: "pnpm --filter api exec tsx test/e2e-api.ts",
      url: "http://127.0.0.1:8081/v1/health",
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: "pnpm --filter web dev",
      url: "http://localhost:5173",
      reuseExistingServer: true,
      timeout: 90_000,
    },
  ],
});
