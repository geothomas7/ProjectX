import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { requireAdminOrOperator } from "../../lib/adminAuth";

const router: IRouter = Router();

/**
 * Last 100 AI errors with the user email joined in so the operator can
 * triage without an extra round trip. Cap at 100 — the table is
 * expected to be small, and truncating keeps the page snappy.
 */
router.get(
  "/admin/errors",
  requireAuth,
  requireAdminOrOperator,
  async (_req, res): Promise<void> => {
    const rows = await db.execute<{
      id: string;
      created_at: string;
      user_id: string;
      user_email: string | null;
      task_type: string | null;
      route: string | null;
      provider: string | null;
      model_id: string | null;
      status: string | null;
      error_code: string | null;
      input_tokens: number | null;
      output_tokens: number | null;
      cost_usd: number | null;
      latency_ms: number | null;
    }>(sql`
      SELECT e.id, e.created_at, e.user_id,
             u.email AS user_email,
             e.task_type, e.route, e.provider, e.model_id, e.status,
             e.error_code, e.input_tokens, e.output_tokens,
             e.cost_usd, e.latency_ms
      FROM ai_usage_events e
      LEFT JOIN users u ON u.id = e.user_id
      WHERE e.status IS NOT NULL AND e.status <> 'ok' AND e.status <> 'ok_estimated_tokens'
      ORDER BY e.created_at DESC
      LIMIT 100
    `);
    res.json({
      errors: rows.rows.map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        userId: r.user_id,
        userEmail: r.user_email,
        taskType: r.task_type,
        route: r.route,
        provider: r.provider,
        modelId: r.model_id,
        status: r.status,
        errorCode: r.error_code,
        inputTokens: r.input_tokens,
        outputTokens: r.output_tokens,
        costUsd: r.cost_usd,
        latencyMs: r.latency_ms,
      })),
    });
  },
);

export default router;
