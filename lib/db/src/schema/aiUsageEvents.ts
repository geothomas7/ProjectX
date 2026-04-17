import { pgTable, uuid, text, timestamp, index } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

/**
 * Records each AI generation event so we can enforce per-day quotas
 * (e.g. Free plan = 5 AI generations / day).
 */
export const aiUsageEventsTable = pgTable(
  "ai_usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // 'generate' | 'refine' | 'review' | 'health'
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    userIdCreatedAtIdx: index("ai_usage_events_user_id_created_at_idx").on(
      t.userId,
      t.createdAt,
    ),
  }),
);

export type AiUsageEvent = typeof aiUsageEventsTable.$inferSelect;
