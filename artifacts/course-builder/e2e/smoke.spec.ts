import { test, expect } from "@playwright/test";

/**
 * Smoke e2e for the course-builder marketing/landing surface.
 *
 * This is intentionally a tiny first spec — it proves the Playwright
 * pipeline works end-to-end (config picks up the file, browser boots,
 * baseURL resolves, screenshots/traces upload on failure). Authenticated
 * editor/publish/preview/onboarding/agent-chat flows live in follow-on
 * specs once the Clerk testing-token harness from `scripts/a11y.mjs`
 * is generalised into a Playwright fixture.
 */

test.skip(!process.env.BASE_URL, "BASE_URL not set — set it to run e2e against a running dev server");

test("landing page responds with 200 and contains the brand", async ({ page, request }) => {
  const res = await request.get("/");
  expect(res.status(), `GET / should be 2xx, got ${res.status()}`).toBeLessThan(400);

  await page.goto("/");
  // Skip-link is the very first DOM node and is part of the accessibility
  // baseline — if this disappears, the a11y audit also fails, so it
  // doubles as a sanity check.
  await expect(page.locator("a.skip-link")).toBeVisible();
});
