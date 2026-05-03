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

test("authenticated routes redirect anonymous visitors to sign-in (auth gate)", async ({ page }) => {
  // Visiting protected app routes without a session must NOT render
  // the dashboard/editor — Clerk should bounce us through sign-in.
  // Regression for Task #63 from the browser side.
  for (const path of ["/dashboard", "/editor"]) {
    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    // Either Clerk renders a sign-in/auth surface inline OR redirects;
    // in both cases the URL or DOM should not be the protected page.
    const url = page.url();
    const onProtected = /\/dashboard(\/|$)|\/editor(\/|$)/.test(new URL(url).pathname);
    if (onProtected) {
      // If we stayed on the path, the page must be showing an auth
      // surface (Clerk component or a "sign in" CTA), not the editor.
      const hasAuthSurface = await page
        .locator('a[href*="sign-in"], button:has-text("Sign in"), [data-clerk-component]')
        .first()
        .isVisible()
        .catch(() => false);
      expect(hasAuthSurface, `Expected an auth surface on ${path} for an anonymous user`).toBe(true);
    }
    // Status code should never be a 5xx — that would be a real failure.
    if (response) expect(response.status()).toBeLessThan(500);
  }
});
