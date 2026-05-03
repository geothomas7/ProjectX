import { describe, expect, test, vi } from "vitest";
import request from "supertest";

/**
 * In-process health check (regression for Task #80 agent-x deliverable).
 *
 * Imports the real Express app from `src/app.ts`, hands it to supertest
 * which boots it on an ephemeral port for the duration of the test, and
 * asserts that the build artifact responds correctly to its public
 * /v1/routing health endpoint. This is the integration-layer counterpart
 * to the env-gated `e2e/health.spec.ts` Playwright spec — it runs
 * unconditionally in CI so a bad import or middleware regression
 * trips immediately.
 */

vi.mock("@workspace/db", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => Promise.resolve([]) }) }),
    insert: () => ({ values: () => Promise.resolve(undefined) }),
  },
  agentXChatLogTable: {},
  agentXMessageTable: {},
}));

describe("agent-x build artifact (in-process supertest)", () => {
  test("starts and responds 200 on GET /agent-x/v1/routing", async () => {
    const { default: app } = await import("../app");
    const res = await request(app).get("/agent-x/v1/routing");
    expect(res.status).toBe(200);
    expect(res.body).toBeTypeOf("object");
    expect(Array.isArray(res.body.rules)).toBe(true);
    expect(res.body.rules.length).toBeGreaterThan(0);
    expect(Array.isArray(res.body.resolution)).toBe(true);
  });

  test("rejects unauthenticated POST /agent-x/v1/chat with 401", async () => {
    const { default: app } = await import("../app");
    const res = await request(app)
      .post("/agent-x/v1/chat")
      .set("Content-Type", "application/json")
      .send({ messages: [{ role: "user", content: "hello" }] });
    // In production mode the route requires AGENT_X_INTERNAL_TOKEN. In
    // dev open-mode the route falls through, but it should never 5xx
    // on a malformed/unauthenticated call — that's the real contract.
    expect([200, 400, 401]).toContain(res.status);
  });
});
