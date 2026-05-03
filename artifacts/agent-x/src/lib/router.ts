import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { localEmbed, vectorLiteral } from "./localEmbed";

/**
 * Agent X's routing table maps logical task types to (provider, modelId).
 *
 * Resolution order (in route()):
 *   1. Explicit `modelOverride` from the caller.
 *   2. Rule lookup by `taskType` in TASK_TYPE_RULES.
 *   3. Embedding nearest-neighbour over routing_examples (free-text prompts
 *      with no explicit task type).
 *
 * Adding a new task type / switching a model is a one-line change here.
 */

export type TaskType =
  | "course.plan"
  | "course.module"
  | "course.review"
  | "course.refine"
  | "block.rewrite"
  | "agent.classify"
  | "agent.intake"
  | "image.generate"
  | "embed";

export interface RouteDecision {
  provider: string;
  modelId: string;
  route: "explicit" | "rule" | "embedding";
  taskType: TaskType;
}

/**
 * Single source of truth for which model handles which task.
 *   - course.* → Sonnet via OpenRouter (strong, multi-step planning work)
 *   - block.rewrite, agent.* → Haiku via OpenRouter (cheap utility calls)
 *   - embed → local hash (routing fallback only — not a real embed)
 *   - image.generate → not implemented in Agent X (use a separate image service)
 */
export const TASK_TYPE_RULES: Record<TaskType, { provider: string; modelId: string }> = {
  "course.plan":     { provider: "openrouter", modelId: "anthropic/claude-sonnet-4.5" },
  "course.module":   { provider: "openrouter", modelId: "anthropic/claude-sonnet-4.5" },
  "course.review":   { provider: "openrouter", modelId: "anthropic/claude-sonnet-4.5" },
  "course.refine":   { provider: "openrouter", modelId: "anthropic/claude-sonnet-4.5" },
  "block.rewrite":   { provider: "openrouter", modelId: "anthropic/claude-haiku-4.5"  },
  "agent.classify":  { provider: "openrouter", modelId: "anthropic/claude-haiku-4.5"  },
  "agent.intake":    { provider: "openrouter", modelId: "anthropic/claude-haiku-4.5"  },
  "embed":           { provider: "local-hash", modelId: "local-hash-256"               },
  "image.generate":  { provider: "not-implemented", modelId: "not-implemented"         },
};

export interface RouteRequest {
  taskType?: TaskType;
  prompt?: string;
  modelOverride?: { provider: string; modelId: string };
}

/**
 * Read-only snapshot of the routing table for the public /v1/routing
 * endpoint. Includes the full rule set so the admin panel can render it.
 */
export function getRoutingTable(): {
  rules: Array<{ taskType: TaskType; provider: string; modelId: string }>;
  resolution: string[];
} {
  return {
    rules: (Object.keys(TASK_TYPE_RULES) as TaskType[]).map((t) => ({
      taskType: t,
      provider: TASK_TYPE_RULES[t].provider,
      modelId: TASK_TYPE_RULES[t].modelId,
    })),
    resolution: [
      "1. explicit modelOverride from caller",
      "2. rule lookup by taskType",
      "3. embedding nearest-neighbour over routing_examples",
    ],
  };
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

  // Embedding fallback. Uses the local hash embedder — no external call,
  // no extra ai_usage_events row. We classify the prompt against seeded
  // examples and use the nearest match's task type.
  if (req.prompt && req.prompt.trim().length > 0) {
    const vec = vectorLiteral(localEmbed(req.prompt));
    try {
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
    } catch {
      // routing_examples may not exist yet on a brand-new DB — fall through
      // to the default below.
    }
  }

  const def = TASK_TYPE_RULES["course.plan"];
  return { provider: def.provider, modelId: def.modelId, route: "rule", taskType: "course.plan" };
}
