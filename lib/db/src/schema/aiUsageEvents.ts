import { pgTable, uuid, text, timestamp, integer, doublePrecision, index } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

/**
 * Per-call AI usage log. Originally a thin per-day quota counter
 * (kind = "generate" | "refine" | ...), now extended to be the canonical
 * usage event written by the AI gateway for every call: success or failure.
 *
 * Old quota path (billing.ts → recordAiUsage()) still inserts rows with
 * just userId + kind, and the per-day count query still works because it
 * counts rows by userId + createdAt regardless of which columns are filled.
 */
export const aiUsageEventsTable = pgTable(
  "ai_usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    courseId: uuid("course_id"),
    // Legacy quota bucket: 'generate' | 'refine' | 'review' | 'health'.
    kind: text("kind"),
    // New canonical fields written by the gateway.
    taskType: text("task_type"),                 // e.g. 'course.plan', 'block.rewrite', 'embed'
    route: text("route"),                        // 'rule' | 'embedding' | 'explicit'
    provider: text("provider"),                  // e.g. 'anthropic' | 'local-hash'
    modelId: text("model_id"),                   // e.g. 'claude-sonnet-4-5'
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    costUsd: doublePrecision("cost_usd"),
    latencyMs: integer("latency_ms"),
    status: text("status"),                      // 'ok' | 'ok_estimated_tokens' | 'error'
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    userIdCreatedAtIdx: index("ai_usage_events_user_id_created_at_idx").on(
      t.userId,
      t.createdAt,
    ),
    taskTypeCreatedAtIdx: index("ai_usage_events_task_type_created_at_idx").on(
      t.taskType,
      t.createdAt,
    ),
  }),
);

export type AiUsageEvent = typeof aiUsageEventsTable.$inferSelect;
