import { defineConfig, devices } from "@playwright/test";

/**
 * Root Playwright config. Each artifact's e2e specs live under
 * `artifacts/<name>/e2e/*.spec.ts` and are picked up automatically.
 *
 * Specs are environment-gated: anything that requires a running
 * service uses `test.skip(!process.env.BASE_URL, ...)` so the suite
 * stays green on a fresh checkout without secrets. Set BASE_URL (and
 * any per-suite vars) to enable the real assertions in CI.
 */
export default defineConfig({
  testDir: ".",
  testMatch: ["artifacts/**/e2e/**/*.spec.ts"],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
});
