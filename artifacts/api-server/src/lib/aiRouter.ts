import { db, routingExamplesTable } from "@workspace/db";
import { sql } from "drizzle-orm";
import { vectorLiteral } from "./aiEmbedding";
import { embed } from "./aiGateway";

/**
 * The router decides which provider+model handles a given task.
 *
 * Resolution order:
 *   1. Explicit override (caller passed `modelOverride`).
 *   2. Rules table keyed by `taskType`.
 *   3. Embedding nearest-neighbour over routing_examples (for free-text
 *      requests that didn't pin a task type).
 *
 * Adding a new task type is one line in TASK_TYPE_RULES below; switching
 * an existing task type to a different model is also one line. Callers
 * never see model ids — only logical task types.
 */

export type TaskType =
  | "course.plan"
  | "course.module"
  | "course.review"
  | "course.refine"
  | "block.rewrite"
  | "agent.classify"
  | "embed";

export interface RouteDecision {
  provider: string;
  modelId: string;
  route: "explicit" | "rule" | "embedding";
  taskType: TaskType;
}

/**
 * Single source of truth for which model handles which task.
 * Strong/expensive model for course-shaping work; small/cheap model for
 * short utility rewrites; local hash for routing-only embeddings.
 */
export const TASK_TYPE_RULES: Record<TaskType, { provider: string; modelId: string }> = {
  "course.plan":    { provider: "anthropic", modelId: "claude-sonnet-4-5" },
  "course.module":  { provider: "anthropic", modelId: "claude-sonnet-4-5" },
  "course.review":  { provider: "anthropic", modelId: "claude-sonnet-4-5" },
  "course.refine":  { provider: "anthropic", modelId: "claude-sonnet-4-5" },
  "block.rewrite":  { provider: "anthropic", modelId: "claude-haiku-4-5"  },
  // The orchestrator's intent classifier — short prompt, must be cheap + fast
  // because it runs on every chat turn before any "real" work is dispatched.
  "agent.classify": { provider: "anthropic", modelId: "claude-haiku-4-5"  },
  "embed":          { provider: "local-hash", modelId: "local-hash-256"   },
};

export interface RouteRequest {
  taskType?: TaskType;
  prompt?: string;
  modelOverride?: { provider: string; modelId: string };
  /** Identity for metering the classifier embed call (when used). */
  userId?: string;
  courseId?: string;
}

export async function route(req: RouteRequest): Promise<RouteDecision> {
  if (req.modelOverride) {
    return {
      provider: req.modelOverride.provider,
      modelId: req.modelOverride.modelId,
      route: "explicit",
      taskType: req.taskType ?? "course.plan",
    };
  }

  if (req.taskType && TASK_TYPE_RULES[req.taskType]) {
    const r = TASK_TYPE_RULES[req.taskType];
    return { provider: r.provider, modelId: r.modelId, route: "rule", taskType: req.taskType };
  }

  // Embedding fallback: classify the prompt against seeded examples.
  // Routed through gateway.embed() so the classifier call shows up in
  // ai_usage_events alongside the actual model call it routed to.
  if (req.prompt && req.userId) {
    const vecArr = await embed(req.prompt, { userId: req.userId, courseId: req.courseId });
    const vec = vectorLiteral(vecArr);
    const rows = await db.execute<{ task_type: string; distance: number }>(sql`
      SELECT task_type, embedding <=> ${vec}::vector AS distance
      FROM routing_examples
      ORDER BY embedding <=> ${vec}::vector
      LIMIT 1
    `);
    const hit = rows.rows[0]?.task_type as TaskType | undefined;
    if (hit && TASK_TYPE_RULES[hit]) {
      const r = TASK_TYPE_RULES[hit];
      return { provider: r.provider, modelId: r.modelId, route: "embedding", taskType: hit };
    }
  }

  // Last-resort default: strong course planner.
  const def = TASK_TYPE_RULES["course.plan"];
  return { provider: def.provider, modelId: def.modelId, route: "rule", taskType: "course.plan" };
}
