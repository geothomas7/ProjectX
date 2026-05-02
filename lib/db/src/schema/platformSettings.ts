import { pgTable, text, uuid, timestamp, jsonb, index } from "drizzle-orm/pg-core";

/**
 * Owner-managed platform-wide settings. Values are JSON envelopes so each
 * key can shape its payload (e.g. `{ value: "sk_live_…" }` for secrets,
 * `{ logoUrl, primary, accent }` for branding). Read at request time, not
 * cached at boot, so a change in /admin/settings takes effect immediately.
 *
 * Encryption-at-rest is deferred (per task scope). Treat the table as
 * sensitive — never log values, never return raw secrets to the client.
 */
export const platformSettingsTable = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  updatedBy: uuid("updated_by"),
});

export type PlatformSetting = typeof platformSettingsTable.$inferSelect;

/**
 * Append-only audit trail of every settings write. We log the key + actor
 * + action ('update' | 'test'), never the secret value, so the trail is
 * safe to surface in the admin UI.
 */
export const platformSettingsAuditTable = pgTable(
  "platform_settings_audit",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    userId: uuid("user_id").notNull(),
    action: text("action").notNull(), // 'update' | 'test'
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    keyCreatedAtIdx: index("platform_settings_audit_key_created_at_idx").on(t.key, t.createdAt),
  }),
);

export type PlatformSettingsAuditEntry = typeof platformSettingsAuditTable.$inferSelect;
