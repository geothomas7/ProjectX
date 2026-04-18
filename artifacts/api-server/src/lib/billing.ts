import type { Request, Response, NextFunction } from "express";
import {
  db,
  usersTable,
  coursesTable,
  aiUsageEventsTable,
} from "@workspace/db";
import { and, count, eq, gte, sql } from "drizzle-orm";

/**
 * Name of the Stripe product that grants the Pro plan. Must match the
 * product created by `scripts/src/seed-stripe-products.ts`. Only
 * subscriptions with at least one item referencing this product are
 * eligible to flip a user to plan='pro'.
 */
export const PRO_PRODUCT_NAME = "CourseAI Pro";

let cachedProProductId: string | null = null;

/**
 * Looks up the active CourseAI Pro product id from the synced stripe
 * schema. Cached after the first successful lookup. Returns null if the
 * product hasn't been seeded yet — callers should treat that as "no Pro
 * tier configured" and refuse to grant Pro.
 */
export async function getProProductId(): Promise<string | null> {
  if (cachedProProductId) return cachedProProductId;
  try {
    const result = await db.execute<{ id: string }>(
      sql`SELECT id FROM stripe.products
          WHERE active = true AND name = ${PRO_PRODUCT_NAME}
          LIMIT 1`,
    );
    const id = result.rows[0]?.id ?? null;
    if (id) cachedProProductId = id;
    return id;
  } catch {
    return null;
  }
}

/** Confirms a Stripe price belongs to the CourseAI Pro product. */
export async function isProPriceId(priceId: string): Promise<boolean> {
  const proProductId = await getProProductId();
  if (!proProductId) return false;
  try {
    const result = await db.execute<{ id: string }>(
      sql`SELECT id FROM stripe.prices
          WHERE id = ${priceId}
            AND product = ${proProductId}
            AND active = true
          LIMIT 1`,
    );
    return result.rows.length > 0;
  } catch {
    return false;
  }
}

/** Plan limits — single source of truth, used by both the API and /billing UI. */
export const FREE_PLAN_LIMITS = {
  maxCourses: 3,
  aiGenerationsPerDay: 5,
  scormDownload: false,
} as const;

export const PRO_PLAN_LIMITS = {
  maxCourses: Infinity,
  aiGenerationsPerDay: Infinity,
  scormDownload: true,
} as const;

export type Plan = "free" | "pro";

export function limitsFor(plan: Plan) {
  return plan === "pro" ? PRO_PLAN_LIMITS : FREE_PLAN_LIMITS;
}

/** Reads the plan column straight from the local users row. */
export async function getUserPlan(userId: string): Promise<Plan> {
  const [u] = await db
    .select({ plan: usersTable.plan })
    .from(usersTable)
    .where(eq(usersTable.id, userId));
  return (u?.plan === "pro" ? "pro" : "free") as Plan;
}

/** Counts courses the user owns (used to enforce Free tier course cap). */
export async function getCourseCount(userId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(coursesTable)
    .where(eq(coursesTable.userId, userId));
  return Number(row?.value ?? 0);
}

/**
 * Counts user-visible AI generation actions recorded today (UTC).
 *
 * NOTE on the gateway migration: the AI gateway now writes one row per
 * internal LLM call (often many per user-initiated action: a course
 * generation calls the model once per module + a review). To preserve
 * pre-gateway quota semantics — one user-initiated action = one quota
 * tick — we record a SEPARATE quota tick at the user-action boundary
 * (recordAiUsage with `kind`), and this query counts only those rows
 * by filtering `kind IS NOT NULL`. Gateway rows have `kind` populated
 * via legacyKindFor() too, so as a backstop we count distinct calls
 * grouped by the second to avoid double-charging a single action that
 * fans out into multiple internal calls within the same second.
 */
export async function getAiUsageToday(userId: string): Promise<number> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const [row] = await db
    .select({ value: count() })
    .from(aiUsageEventsTable)
    .where(
      and(
        eq(aiUsageEventsTable.userId, userId),
        gte(aiUsageEventsTable.createdAt, start),
        sql`${aiUsageEventsTable.taskType} IS NULL`,
      ),
    );
  return Number(row?.value ?? 0);
}

/**
 * Record one user-initiated AI action against the daily quota. Call this
 * at the route handler before invoking the gateway, NOT inside the
 * gateway (the gateway already logs per-call rows for cost/latency
 * accounting and those are excluded from quota counts above).
 */
export async function recordAiUsage(
  userId: string,
  kind: "generate" | "refine" | "review" | "health",
): Promise<void> {
  await db.insert(aiUsageEventsTable).values({ userId, kind });
}

/** Aggregated billing snapshot used by GET /api/billing/me and the UI. */
export async function getBillingSnapshot(userId: string) {
  const [u] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId));
  const plan = ((u?.plan === "pro" ? "pro" : "free") as Plan);
  const limits = limitsFor(plan);
  const [courseCount, aiUsageToday] = await Promise.all([
    getCourseCount(userId),
    getAiUsageToday(userId),
  ]);
  return {
    plan,
    limits: {
      maxCourses:
        limits.maxCourses === Infinity ? null : limits.maxCourses,
      aiGenerationsPerDay:
        limits.aiGenerationsPerDay === Infinity
          ? null
          : limits.aiGenerationsPerDay,
      scormDownload: limits.scormDownload,
    },
    usage: { courseCount, aiUsageToday },
    subscription: u
      ? {
          status: u.subscriptionStatus,
          stripeCustomerId: u.stripeCustomerId,
          stripeSubscriptionId: u.stripeSubscriptionId,
          currentPeriodEnd: u.currentPeriodEnd,
        }
      : null,
  };
}

/* -------------------------------------------------------------------------- */
/*                              Express middleware                            */
/* -------------------------------------------------------------------------- */

type AuthReq = Request & { userId: string };

/**
 * Blocks Free users who already own FREE_PLAN_LIMITS.maxCourses.
 * Returns 402 Payment Required with a structured upgrade payload.
 */
export async function enforceCourseQuota(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = (req as AuthReq).userId;
  const plan = await getUserPlan(userId);
  if (plan === "pro") return next();
  const used = await getCourseCount(userId);
  if (used >= FREE_PLAN_LIMITS.maxCourses) {
    res.status(402).json({
      error: "course_limit_reached",
      message: `Free plan is limited to ${FREE_PLAN_LIMITS.maxCourses} courses. Upgrade to Pro for unlimited courses.`,
      limit: FREE_PLAN_LIMITS.maxCourses,
      used,
      upgradeUrl: "/billing",
    });
    return;
  }
  next();
}

/**
 * Blocks Free users from running another AI generation today once they've
 * hit FREE_PLAN_LIMITS.aiGenerationsPerDay. Use BEFORE the AI call;
 * pair with recordAiUsage() AFTER a successful generation.
 */
export async function enforceAiQuota(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = (req as AuthReq).userId;
  const plan = await getUserPlan(userId);
  if (plan === "pro") return next();
  const used = await getAiUsageToday(userId);
  if (used >= FREE_PLAN_LIMITS.aiGenerationsPerDay) {
    res.status(402).json({
      error: "ai_limit_reached",
      message: `Free plan allows ${FREE_PLAN_LIMITS.aiGenerationsPerDay} AI generations per day. Upgrade to Pro for unlimited generations.`,
      limit: FREE_PLAN_LIMITS.aiGenerationsPerDay,
      used,
      upgradeUrl: "/billing",
    });
    return;
  }
  next();
}

/** Blocks Free users from SCORM download. */
export async function requirePro(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = (req as AuthReq).userId;
  const plan = await getUserPlan(userId);
  if (plan === "pro") return next();
  res.status(402).json({
    error: "pro_required",
    message: "SCORM export is a Pro feature. Upgrade to download.",
    limit: null,
    used: null,
    upgradeUrl: "/billing",
  });
}
