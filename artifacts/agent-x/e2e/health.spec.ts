import { test, expect } from "@playwright/test";

/**
 * Agent X HTTP smoke. Hits the public /v1/routing endpoint (read-only,
 * no auth, no DB writes) to prove the service is up and the routing
 * table is being served correctly. Auth + chat routing is covered by
 * the unit tests in `src/lib/router.test.ts`.
 */

// AGENT_X_BASE_URL must include the /agent-x path prefix the service
// is mounted under (e.g. http://127.0.0.1:9000/agent-x). Skip when unset
// so this spec doesn't fire on a fresh laptop without the dev workflow.
const baseUrl = process.env.AGENT_X_BASE_URL;
test.skip(!baseUrl, "AGENT_X_BASE_URL not set");

test("GET /v1/routing returns the rule table", async ({ request }) => {
  const res = await request.get(`${baseUrl}/v1/routing`);
  expect(res.status()).toBe(200);
  const body = (await res.json()) as {
    rules: Array<{ taskType: string; provider: string; modelId: string }>;
    resolution: string[];
  };
  expect(Array.isArray(body.rules)).toBe(true);
  expect(body.rules.length).toBeGreaterThan(0);
  expect(body.resolution.join(" ")).toMatch(/explicit/);
});
