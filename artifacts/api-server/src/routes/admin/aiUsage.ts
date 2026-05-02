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

    // Per-call event rows for the "recent calls" table. The aggregate
    // `rows` above powers the top-users / by-task summaries; this gives
    // the UI individual call status, model, tokens, latency, etc. so an
    // operator can scan the actual stream without leaving the page.
    const recent = await db.execute<{
      id: string;
      created_at: string;
      user_id: string;
      user_email: string | null;
      task_type: string | null;
      model_id: string | null;
      status: string | null;
      input_tokens: number | null;
      output_tokens: number | null;
      cost_usd: number | null;
      latency_ms: number | null;
    }>(sql`
      SELECT
        e.id,
        e.created_at,
        e.user_id,
        u.email AS user_email,
        e.task_type,
        e.model_id,
        e.status,
        e.input_tokens,
        e.output_tokens,
        e.cost_usd,
        e.latency_ms
      FROM ai_usage_events e
      LEFT JOIN users u ON u.id = e.user_id
      WHERE e.created_at >= ${since.toISOString()}
        AND e.task_type IS NOT NULL
      ORDER BY e.created_at DESC
      LIMIT 100
    `);

    res.json({
      sinceDays: days,
      rows: rows.rows,
      series: series.rows.map((r) => ({
        day: r.day,
        costUsd: r.cost_usd,
        calls: r.calls,
      })),
      recent: recent.rows.map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        userId: r.user_id,
        userEmail: r.user_email,
        taskType: r.task_type,
        modelId: r.model_id,
        status: r.status,
        inputTokens: r.input_tokens,
        outputTokens: r.output_tokens,
        costUsd: r.cost_usd,
        latencyMs: r.latency_ms,
      })),
    });
  },
);

export default router;
