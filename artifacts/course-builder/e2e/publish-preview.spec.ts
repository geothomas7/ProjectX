import { test, expect } from "@playwright/test";

/**
 * Publish + preview flow (Task #80).
 *
 * 1. Open a course in the editor.
 * 2. Click Publish; capture the share URL.
 * 3. Open the share URL in a fresh (anonymous) context — preview
 *    must render publicly without sign-in.
 */

const enabled = !!(process.env.BASE_URL && process.env.CLERK_TESTING_TOKEN);
test.skip(!enabled, "Set BASE_URL and CLERK_TESTING_TOKEN to run publish/preview e2e");

test("publish exposes a share link that renders for anonymous visitors", async ({ browser, page, context }) => {
  await context.addCookies([
    {
      name: "__clerk_testing_token",
      value: process.env.CLERK_TESTING_TOKEN!,
      url: process.env.BASE_URL!,
    },
  ]);

  await page.goto("/editor", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /publish/i }).click();

  const shareLink = page.locator('[data-testid="share-link"]');
  await expect(shareLink).toBeVisible({ timeout: 15_000 });
  const shareUrl = await shareLink.getAttribute("value")
    ?? await shareLink.innerText();
  expect(shareUrl).toMatch(/^https?:\/\//);

  // Open the share URL in a brand-new context (no cookies, no session).
  const anonCtx = await browser.newContext();
  const anonPage = await anonCtx.newPage();
  const res = await anonPage.goto(shareUrl!, { waitUntil: "networkidle" });
  expect(res?.status()).toBeLessThan(400);
  // The published preview must render the course title heading.
  await expect(anonPage.locator("h1, h2").first()).toBeVisible();
  await anonCtx.close();
});

test("/preview/:id renders the published course without auth", async ({ browser, page, context }) => {
  await context.addCookies([
    {
      name: "__clerk_testing_token",
      value: process.env.CLERK_TESTING_TOKEN!,
      url: process.env.BASE_URL!,
    },
  ]);

  // Discover a published course id from the dashboard so the spec is
  // self-contained — no external fixture required.
  await page.goto("/dashboard", { waitUntil: "networkidle" });
  const card = page.locator('[data-testid="course-card"][data-course-id]').first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  const courseId = await card.getAttribute("data-course-id");
  expect(courseId).toBeTruthy();

  // Hit the public /preview/:id route from a brand-new (anonymous) context.
  const anonCtx = await browser.newContext();
  const anonPage = await anonCtx.newPage();
  const res = await anonPage.goto(`/preview/${courseId}`, { waitUntil: "networkidle" });
  expect(res?.status(), "anonymous /preview/:id render").toBeLessThan(400);
  await expect(anonPage.locator("h1, h2").first()).toBeVisible({ timeout: 15_000 });
  // Must not bounce to a sign-in surface.
  await expect(anonPage).not.toHaveURL(/sign-in|sign_in|login/i);
  await anonCtx.close();
});

test("editor preview tab renders the course without leaving the editor", async ({ page, context }) => {
  await context.addCookies([
    {
      name: "__clerk_testing_token",
      value: process.env.CLERK_TESTING_TOKEN!,
      url: process.env.BASE_URL!,
    },
  ]);
  await page.goto("/editor", { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: /preview/i }).click();
  await expect(page.locator('[data-testid="preview-frame"], iframe')).toBeVisible({
    timeout: 10_000,
  });
});
