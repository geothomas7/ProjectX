import { test, expect } from "@playwright/test";

/**
 * Course-builder onboarding e2e (Task #80).
 *
 * Real Playwright spec — gated on BASE_URL + a Clerk testing-token
 * cookie or env so it can actually sign in. The full flow:
 *   1. Visit /onboarding
 *   2. Walk the multi-step intake form
 *   3. Submit and verify we land on the dashboard with a course row
 *
 * Skipped by default because it requires an authenticated browser
 * context. To enable in CI, provide CLERK_TESTING_TOKEN in the env
 * (matches the harness already used by `scripts/a11y.mjs`).
 */

const enabled = !!(process.env.BASE_URL && process.env.CLERK_TESTING_TOKEN);
test.skip(!enabled, "Set BASE_URL and CLERK_TESTING_TOKEN to run onboarding e2e");

test("first-run welcome modal appears on first dashboard visit, dismisses, and never reappears", async ({ page, context }) => {
  await context.addCookies([
    {
      name: "__clerk_testing_token",
      value: process.env.CLERK_TESTING_TOKEN!,
      url: process.env.BASE_URL!,
    },
  ]);

  // First visit — welcome modal should appear.
  await page.goto("/dashboard", { waitUntil: "networkidle" });
  const modal = page.locator('[data-testid="welcome-modal"], [role="dialog"]:has-text("Welcome")');
  await expect(modal).toBeVisible({ timeout: 15_000 });

  // Dismiss the modal.
  await page.getByRole("button", { name: /get started|dismiss|close/i }).first().click();
  await expect(modal).not.toBeVisible();

  // Reload — modal must not reappear (the dismissal is persisted server-side).
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  await expect(modal).not.toBeVisible();

  // Brand-new tab in the same context should also not see it.
  const fresh = await context.newPage();
  await fresh.goto("/dashboard", { waitUntil: "networkidle" });
  await fresh.waitForTimeout(1000);
  await expect(
    fresh.locator('[data-testid="welcome-modal"], [role="dialog"]:has-text("Welcome")'),
  ).not.toBeVisible();
  await fresh.close();
});

test("new user can complete onboarding and land on the dashboard", async ({ page, context }) => {
  await context.addCookies([
    {
      name: "__clerk_testing_token",
      value: process.env.CLERK_TESTING_TOKEN!,
      url: process.env.BASE_URL!,
    },
  ]);

  await page.goto("/onboarding", { waitUntil: "networkidle" });

  // Step 1 — Tell us about your audience
  await page.getByLabel(/what are you teaching/i).fill("New hire safety basics");
  await page.getByRole("button", { name: /next|continue/i }).click();

  // Step 2 — Audience size / industry / region (defaults are fine)
  await page.getByRole("button", { name: /next|continue/i }).click();

  // Step 3 — Generate
  await page.getByRole("button", { name: /generate|create course/i }).click();

  // Final — should land on /dashboard or /editor with a course present
  await expect(page).toHaveURL(/\/(dashboard|editor)/, { timeout: 30_000 });
  await expect(
    page.getByRole("heading", { name: /new hire safety/i }).first(),
  ).toBeVisible({ timeout: 15_000 });
});
