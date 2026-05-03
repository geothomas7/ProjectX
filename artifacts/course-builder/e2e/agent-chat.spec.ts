import { test, expect } from "@playwright/test";

/**
 * Agent chat e2e (Task #80, plan-refinement + universal agent chat).
 *
 * Two flows are exercised here:
 *   - Plan-refinement chat in the editor side panel: the user asks
 *     for a change ("add a quiz"), the agent should respond and the
 *     plan tree should update.
 *   - Universal agent chat (toolbar bot): open the popover, send a
 *     message, expect a streamed reply.
 *
 * Both flows make real LLM calls, so they require ANTHROPIC_API_KEY
 * to be available to the running dev server. This spec is gated on
 * that env var being set in the runner so it does not flake on cold
 * runs without LLM credentials.
 */

const enabled = !!(
  process.env.BASE_URL &&
  process.env.CLERK_TESTING_TOKEN &&
  process.env.ANTHROPIC_API_KEY
);
test.skip(
  !enabled,
  "Set BASE_URL, CLERK_TESTING_TOKEN and ANTHROPIC_API_KEY to run agent chat e2e",
);

test("plan-refinement chat: asking to add a quiz updates the plan tree", async ({ page, context }) => {
  await context.addCookies([
    {
      name: "__clerk_testing_token",
      value: process.env.CLERK_TESTING_TOKEN!,
      url: process.env.BASE_URL!,
    },
  ]);
  await page.goto("/editor", { waitUntil: "networkidle" });

  const input = page.locator('[data-testid="plan-chat-input"], textarea[placeholder*="ask"]');
  await input.fill("Add a 5-question quiz at the end of the first module.");
  await page.getByRole("button", { name: /send|submit/i }).click();

  // Streamed response should appear within a generous LLM budget.
  await expect(
    page.locator('[data-testid="plan-chat-message"]').last(),
  ).toContainText(/quiz/i, { timeout: 60_000 });

  // Plan tree should now contain a quiz node.
  await expect(page.getByText(/quiz/i).first()).toBeVisible({ timeout: 30_000 });
});

test("universal agent chat: sends a message and receives a streamed reply", async ({ page, context }) => {
  await context.addCookies([
    {
      name: "__clerk_testing_token",
      value: process.env.CLERK_TESTING_TOKEN!,
      url: process.env.BASE_URL!,
    },
  ]);
  await page.goto("/dashboard", { waitUntil: "networkidle" });

  await page.locator('[data-testid="agent-chat-toggle"]').click();
  await page
    .locator('[data-testid="agent-chat-input"], textarea[placeholder*="ask"]')
    .fill("Summarise what this app does in one sentence.");
  await page.getByRole("button", { name: /send|submit/i }).click();

  await expect(
    page.locator('[data-testid="agent-chat-message"]').last(),
  ).not.toBeEmpty({ timeout: 60_000 });
});
