import {
  pgEnum,
  pgTable,
  text,
  uuid,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * Strict enum for waitlist status. Backed by a Postgres ENUM type
 * (`waitlist_status`) so invalid values are rejected at the DB level,
 * not just in the API layer.
 */
export const waitlistStatusEnum = pgEnum("waitlist_status", [
  "new",
  "contacted",
  "admitted",
  "declined",
]);

/**
 * Waitlist signups collected from the marketing site (or added manually
 * by an operator). The admin Waitlist tab works through these rows;
 * admitted entries spawn a real `users` row + an invite email.
 */
export const waitlistEntriesTable = pgTable(
  "waitlist_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    role: text("role"),
    organizationName: text("organization_name"),
    organizationSize: text("organization_size"),
    industry: text("industry"),
    country: text("country"),
    trainingNeed: text("training_need"),
    source: text("source").notNull().default("web"),
    status: waitlistStatusEnum("status").notNull().default("new"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => ({
    statusIdx: index("waitlist_entries_status_idx").on(t.status),
    emailIdx: index("waitlist_entries_email_idx").on(t.email),
  }),
);

export const insertWaitlistEntrySchema = createInsertSchema(waitlistEntriesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWaitlistEntry = z.infer<typeof insertWaitlistEntrySchema>;
export type WaitlistEntry = typeof waitlistEntriesTable.$inferSelect;
