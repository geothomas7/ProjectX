import { pgTable, uuid, text, timestamp, integer, index } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

/**
 * Per-user safety flag (Task #82). Auto-populated by Agent X after a user
 * accumulates N refusals in 24h. Never auto-suspends — operators triage
 * via the admin Errors view → "View user" link.
 *
 * One row per user (upsert on userId). `refusalCount24h` is a rolling
 * snapshot; the live count is recomputed on every refusal from
 * ai_usage_events so this row always shows the current bad-actor signal.
 */
export const userSafetyFlagsTable = pgTable(
  "user_safety_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .unique()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    refusalCount24h: integer("refusal_count_24h").notNull().default(0),
    /** Most recent refusal reason code (e.g. "off_topic", "prompt_injection"). */
    lastReason: text("last_reason"),
    firstFlaggedAt: timestamp("first_flagged_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: uuid("reviewed_by"),
    notes: text("notes"),
  },
  (t) => ({
    lastSeenIdx: index("user_safety_flags_last_seen_at_idx").on(t.lastSeenAt),
  }),
);

export type UserSafetyFlag = typeof userSafetyFlagsTable.$inferSelect;
