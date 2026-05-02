import { pgTable, text, uuid, timestamp, boolean } from "drizzle-orm/pg-core";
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
  // Roles + moderation. `is_admin` (owner-tier) and `is_operator` are
  // mutually compatible — admin implies all operator permissions.
  isAdmin: boolean("is_admin").notNull().default(false),
  isOperator: boolean("is_operator").notNull().default(false),
  suspended: boolean("suspended").notNull().default(false),
  suspendedReason: text("suspended_reason"),
  // Soft-delete with 30-day recovery window. Filtered out of normal
  // queries but kept on disk so an admin can undo a misclick.
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  // First-run onboarding (Task #48). `training_focus` is the answer to
  // the one-question follow-up; the UI maps it onto a pre-filled
  // example prompt on /create. `onboarding_completed_at` gates the
  // welcome modal + publish-button tooltip + first-export toast — once
  // set, none of those nudges fire again.
  trainingFocus: text("training_focus"),
  onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
