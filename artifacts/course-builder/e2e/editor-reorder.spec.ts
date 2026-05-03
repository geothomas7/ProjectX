import { test, expect } from "@playwright/test";

/**
 * Editor block-reorder persistence (regression for Task #14, browser side).
 *
 * Drag the second block above the first, reload the page, and assert
 * the new order persists. The pure-helper unit tests in
 * `lib/blocks/reorder.test.ts` cover the math; this spec proves the
 * full DnD → API → DB → render loop holds end to end.
 */

const enabled = !!(process.env.BASE_URL && process.env.CLERK_TESTING_TOKEN);
test.skip(!enabled, "Set BASE_URL and CLERK_TESTING_TOKEN to run editor e2e");

test("dragging block 2 above block 1 persists across a reload", async ({ page, context }) => {
  await context.addCookies([
    {
      name: "__clerk_testing_token",
      value: process.env.CLERK_TESTING_TOKEN!,
      url: process.env.BASE_URL!,
    },
  ]);

  await page.goto("/editor", { waitUntil: "networkidle" });

  const blocks = page.locator('[data-testid="course-block"]');
  await expect(blocks).toHaveCount(2, { timeout: 15_000 });

  const firstText = (await blocks.nth(0).innerText()).trim();
  const secondText = (await blocks.nth(1).innerText()).trim();

  // Drag block 2 above block 1 via the drag handle.
  const handle = blocks.nth(1).locator('[data-testid="drag-handle"]');
  const target = blocks.nth(0);
  await handle.dragTo(target);

  await page.waitForResponse(
    (res) => res.url().includes("/api/blocks/") && res.status() < 400,
    { timeout: 10_000 },
  );

  await page.reload({ waitUntil: "networkidle" });
  const reloaded = page.locator('[data-testid="course-block"]');
  await expect(reloaded.nth(0)).toContainText(secondText);
  await expect(reloaded.nth(1)).toContainText(firstText);
});
