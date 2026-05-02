import {
  pgTable,
  text,
  uuid,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Append-only log of every transactional email attempt (Task #47).
 *
 * Mirrored from the migration in `lib/db/migrations/2026-05-02_email-log.sql`.
 * `userId` is nullable because some emails (e.g. waitlist confirmation,
 * admin test send) fire BEFORE we have a local users row for the
 * recipient. `status` is one of:
 *   - `sent`    Resend accepted the message; `providerId` holds its id.
 *   - `failed`  Resend (or our wrapper) raised — `error` holds the reason.
 *   - `skipped` Console-only fallback in dev (no API key configured).
 */
export const emailLogTable = pgTable(
  "email_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id"),
    toEmail: text("to_email").notNull(),
    fromEmail: text("from_email").notNull(),
    template: text("template").notNull(),
    subject: text("subject").notNull(),
    status: text("status").notNull(),
    providerId: text("provider_id"),
    error: text("error"),
    /**
     * Optional caller-supplied dedupe key. Used by the Stripe webhook
     * email path to noop on redeliveries of the same event. Unique
     * (partial) index means a second insert with the same key throws.
     */
    idempotencyKey: text("idempotency_key"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    toEmailIdx: index("email_log_to_email_created_at_idx").on(
      t.toEmail,
      t.createdAt,
    ),
    templateIdx: index("email_log_template_created_at_idx").on(
      t.template,
      t.createdAt,
    ),
    idempotencyKeyUniq: uniqueIndex("email_log_idempotency_key_uniq").on(
      t.idempotencyKey,
    ),
  }),
);

export type EmailLogEntry = typeof emailLogTable.$inferSelect;
