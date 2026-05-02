import { pgTable, text, uuid, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const usersTable = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"),
  externalAuthId: text("external_auth_id").unique(),
  fullName: text("full_name"),
  orgName: text("org_name"),
  logoUrl: text("logo_url"),
  // Brand Direction C — Warm Professional. New users start with the
  // platform palette; per-user overrides on /settings/branding still apply.
  primaryColor: text("primary_color").notNull().default("#2B4B6F"),
  accentColor: text("accent_color").notNull().default("#C47A2E"),
  // Billing
  plan: text("plan").notNull().default("free"), // 'free' | 'pro'
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  subscriptionStatus: text("subscription_status"),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
