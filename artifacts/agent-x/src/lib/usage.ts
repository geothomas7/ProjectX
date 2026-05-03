import { db, aiUsageEventsTable } from "@workspace/db";
import { logger } from "./logger";
import type { RouteDecision, TaskType } from "./router";

/** Map a task type to the legacy `kind` bucket used by api-server's quotas. */
export function legacyKindFor(t: TaskType): string {
  switch (t) {
    case "course.plan":
    case "course.module":
    case "block.rewrite":
    case "embed":
    case "agent.intake":
    case "image.generate":
      return "generate";
    case "course.review":
      return "review";
    case "course.refine":
    case "agent.classify":
      return "refine";
  }
}

export interface UsageRow {
  userId: string;
  courseId?: string;
  taskType: TaskType;
  decision: RouteDecision;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  status: string;
  errorCode?: string;
}

/**
 * Best-effort write into `ai_usage_events`. Never throws — logging the
 * usage event must not block or fail the caller's request.
 */
export async function logUsage(row: UsageRow): Promise<void> {
  try {
    await db.insert(aiUsageEventsTable).values({
      userId: row.userId,
      courseId: row.courseId,
      taskType: row.taskType,
      route: row.decision.route,
      provider: row.decision.provider,
      modelId: row.decision.modelId,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      costUsd: row.costUsd,
      latencyMs: row.latencyMs,
      status: row.status,
      errorCode: row.errorCode,
      kind: legacyKindFor(row.taskType),
    });
  } catch (err) {
    logger.warn({ err }, "ai_usage_events insert failed (non-fatal)");
  }
}
