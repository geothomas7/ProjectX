import { db, userSafetyFlagsTable } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

/**
 * Per-user / per-IP / per-route rate limits (Task #82). In-memory token
 * buckets — we don't need cross-instance accuracy for an abuse signal,
 * just enough to make a runaway script slow down. Combined with the
 * DB-backed `user_safety_flags` table we get a durable record of users
 * who repeatedly hit refusals.
 *
 * No auto-suspend: hitting the flag count just records a row; operators
 * triage manually via the admin Errors view.
 */

interface Bucket {
  windowStart: number;
  count: number;
}

const buckets = new Map<string, Bucket>();
const WINDOW_MS = 60_000; // 1 minute

const LIMITS: Record<string, number> = {
  "user:chat": 60,
  "user:image": 10,
  "user:embed": 240,
  "user:agent": 60,
  "ip:chat": 120,
  "ip:image": 30,
  "ip:embed": 480,
  "ip:agent": 120,
};

export type RateRoute = "chat" | "image" | "embed" | "agent";

export interface RateCheck {
  ok: boolean;
  scope?: "user" | "ip";
}

function bump(key: string, limit: number): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now - b.windowStart >= WINDOW_MS) {
    buckets.set(key, { windowStart: now, count: 1 });
    return true;
  }
  b.count += 1;
  return b.count <= limit;
}

export function checkRate(opts: {
  route: RateRoute;
  userId?: string | null;
  ip?: string | null;
}): RateCheck {
  if (opts.userId) {
    const key = `user:${opts.route}:${opts.userId}`;
    const limit = LIMITS[`user:${opts.route}`] ?? 60;
    if (!bump(key, limit)) return { ok: false, scope: "user" };
  }
  if (opts.ip) {
    const key = `ip:${opts.route}:${opts.ip}`;
    const limit = LIMITS[`ip:${opts.route}`] ?? 120;
    if (!bump(key, limit)) return { ok: false, scope: "ip" };
  }
  return { ok: true };
}

const FLAG_THRESHOLD = 3;

/**
 * Recount this user's blocked_input/blocked_output rows in the last 24h
 * via ai_usage_events and upsert a user_safety_flags row when the count
 * crosses FLAG_THRESHOLD. Best-effort — never throws.
 */
export async function maybeFlagUser(opts: {
  userId: string;
  reason: string;
}): Promise<void> {
  try {
    const rows = await db.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count
      FROM ai_usage_events
      WHERE user_id = ${opts.userId}::uuid
        AND created_at >= now() - interval '24 hours'
        AND status IN ('blocked_input', 'blocked_output')
    `);
    const count = rows.rows[0]?.count ?? 0;
    if (count < FLAG_THRESHOLD) return;
    await db
      .insert(userSafetyFlagsTable)
      .values({
        userId: opts.userId,
        refusalCount24h: count,
        lastReason: opts.reason,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userSafetyFlagsTable.userId,
        set: {
          refusalCount24h: count,
          lastReason: opts.reason,
          lastSeenAt: new Date(),
        },
      });
  } catch (err) {
    logger.warn({ err, userId: opts.userId }, "maybeFlagUser failed (non-fatal)");
  }
}
