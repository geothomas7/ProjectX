import { Router, type IRouter } from "express";
import { db, aiUsageEventsTable } from "@workspace/db";
import { sql, gte } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";

/**
 * Admin endpoints. Gated by ADMIN_USER_IDS env var (comma-separated user
 * ids). We don't have a roles table yet — when we add one, replace the
 * env-list check with a row lookup.
 */
const router: IRouter = Router();
type AuthReq = typeof import("express").request & { userId: string };

function isAdmin(userId: string): boolean {
  const list = (process.env.ADMIN_USER_IDS || "").split(",").map(s => s.trim()).filter(Boolean);
  return list.includes(userId);
}

function requireAdmin(req: import("express").Request, res: import("express").Response, next: import("express").NextFunction): void {
  const userId = (req as unknown as AuthReq).userId;
  if (!isAdmin(userId)) {
    res.status(403).json({ error: "Admin only" });
    return;
  }
  next();
}

router.get("/admin/ai-usage/summary", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const days = Math.max(1, Math.min(90, Number(req.query.days) || 7));
  const since = new Date(Date.now() - days * 86400000);
  const rows = await db.execute<{
    user_id: string;
    task_type: string | null;
    model_id: string | null;
    calls: number;
    input_tokens: number;
    output_tokens: number;
    cost_usd: number;
    avg_latency_ms: number;
    errors: number;
  }>(sql`
    SELECT
      user_id,
      task_type,
      model_id,
      COUNT(*)::int                       AS calls,
      COALESCE(SUM(input_tokens), 0)::int AS input_tokens,
      COALESCE(SUM(output_tokens), 0)::int AS output_tokens,
      COALESCE(SUM(cost_usd), 0)::float8  AS cost_usd,
      COALESCE(AVG(latency_ms), 0)::int   AS avg_latency_ms,
      COUNT(*) FILTER (WHERE status = 'error')::int AS errors
    FROM ai_usage_events
    WHERE created_at >= ${since.toISOString()}
      AND task_type IS NOT NULL
    GROUP BY user_id, task_type, model_id
    ORDER BY cost_usd DESC
    LIMIT 500
  `);
  res.json({ sinceDays: days, rows: rows.rows });
});

export default router;
