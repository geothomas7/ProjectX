import { describe, expect, test, vi } from "vitest";

// router.ts pulls in @workspace/db transitively (for the embedding-fallback
// branch). The DB module throws at import time when DATABASE_URL is unset,
// which would make this suite fail on a CI runner without that env var even
// though every test below exercises the pure explicit/rule branches.
// Stub the DB import so the module loads in any environment.
vi.mock("@workspace/db", () => ({
  db: { execute: async () => ({ rows: [] }) },
}));

const { TASK_TYPE_RULES, getRoutingTable, route } = await import("./router");
type TaskType = keyof typeof TASK_TYPE_RULES;

describe("getRoutingTable", () => {
  test("returns one rule entry per known task type", () => {
    const table = getRoutingTable();
    expect(table.rules.length).toBe(Object.keys(TASK_TYPE_RULES).length);
    for (const r of table.rules) {
      expect(TASK_TYPE_RULES[r.taskType]).toEqual({
        provider: r.provider,
        modelId: r.modelId,
      });
    }
  });

  test("documents the resolution order so the admin panel renders it correctly", () => {
    const table = getRoutingTable();
    expect(table.resolution[0]).toMatch(/explicit/);
    expect(table.resolution[1]).toMatch(/rule/);
    expect(table.resolution[2]).toMatch(/embedding/);
  });
});

describe("route()", () => {
  test("explicit modelOverride takes priority over the rule table", async () => {
    const decision = await route({
      taskType: "course.plan",
      modelOverride: { provider: "openai", modelId: "gpt-test" },
    });
    expect(decision.route).toBe("explicit");
    expect(decision.provider).toBe("openai");
    expect(decision.modelId).toBe("gpt-test");
  });

  test("known taskType uses the rule table", async () => {
    for (const taskType of Object.keys(TASK_TYPE_RULES) as TaskType[]) {
      const decision = await route({ taskType });
      expect(decision.route).toBe("rule");
      expect(decision.taskType).toBe(taskType);
      expect(decision.provider).toBe(TASK_TYPE_RULES[taskType].provider);
      expect(decision.modelId).toBe(TASK_TYPE_RULES[taskType].modelId);
    }
  });

  test("course.* tasks land on the strong (sonnet) model", () => {
    for (const t of ["course.plan", "course.module", "course.review", "course.refine"] as const) {
      expect(TASK_TYPE_RULES[t].modelId).toBe("anthropic/claude-sonnet-4.5");
    }
  });

  test("cheap utility tasks land on the small (haiku) model", () => {
    for (const t of ["block.rewrite", "agent.classify", "agent.intake"] as const) {
      expect(TASK_TYPE_RULES[t].modelId).toBe("anthropic/claude-haiku-4.5");
    }
  });
});
