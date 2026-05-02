import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { requireAdminOrOperator } from "../../lib/adminAuth";

const router: IRouter = Router();

/**
 * Aggregate AI spend by (user, task, model) over the last `days` days.
 * Same shape as the original /admin/ai-usage/summary endpoint so the
 * legacy tooling keeps working — we just gate it on the new DB role
 * check instead of the env-var allowlist.
 */
router.get(
  "/admin/ai-usage/summary",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const days = Math.max(1, Math.min(90, Number(req.query.days) || 7));
    const since = new Date(Date.now() - days * 86400000);
    const rows = await db.execute<{
      user_id: string;
      user_email: string | null;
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
        e.user_id,
        u.email AS user_email,
        e.task_type,
        e.model_id,
        COUNT(*)::int                         AS calls,
        COALESCE(SUM(e.input_tokens), 0)::int AS input_tokens,
        COALESCE(SUM(e.output_tokens), 0)::int AS output_tokens,
        COALESCE(SUM(e.cost_usd), 0)::float8  AS cost_usd,
        COALESCE(AVG(e.latency_ms), 0)::int   AS avg_latency_ms,
        COUNT(*) FILTER (WHERE e.status = 'error')::int AS errors
      FROM ai_usage_events e
      LEFT JOIN users u ON u.id = e.user_id
      WHERE e.created_at >= ${since.toISOString()}
        AND e.task_type IS NOT NULL
      GROUP BY e.user_id, u.email, e.task_type, e.model_id
      ORDER BY cost_usd DESC
      LIMIT 500
    `);

    // Cost-per-day series for the line chart.
    const series = await db.execute<{ day: string; cost_usd: number; calls: number }>(sql`
      SELECT date_trunc('day', created_at)::date AS day,
             COALESCE(SUM(cost_usd), 0)::float8  AS cost_usd,
             COUNT(*)::int                       AS calls
      FROM ai_usage_events
      WHERE created_at >= ${since.toISOString()}
        AND task_type IS NOT NULL
      GROUP BY day
      ORDER BY day ASC
    `);

    res.json({
      sinceDays: days,
      rows: rows.rows,
      series: series.rows.map((r) => ({
        day: r.day,
        costUsd: r.cost_usd,
        calls: r.calls,
      })),
    });
  },
);

export default router;
