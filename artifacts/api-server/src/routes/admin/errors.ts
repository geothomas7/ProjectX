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
/**
 * GET /admin/errors
 *
 * Optional `?filter=` query param:
 *   - "all"      — every non-ok status (default)
 *   - "errors"   — provider errors only
 *   - "blocked"  — safety refusals only (blocked_input | blocked_output)
 *   - "flagged"  — flagged users only (joined from user_safety_flags)
 */
router.get(
  "/admin/errors",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const filter = String(req.query.filter ?? "all");
    const statusClause =
      filter === "errors"
        ? sql`AND e.status = 'error'`
        : filter === "blocked"
          ? sql`AND e.status IN ('blocked_input', 'blocked_output')`
          : filter === "flagged"
            ? sql`AND f.user_id IS NOT NULL`
            : sql``;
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
      flagged: boolean;
      refusal_count_24h: number | null;
    }>(sql`
      SELECT e.id, e.created_at, e.user_id,
             u.email AS user_email,
             e.task_type, e.route, e.provider, e.model_id, e.status,
             e.error_code, e.input_tokens, e.output_tokens,
             e.cost_usd, e.latency_ms,
             (f.user_id IS NOT NULL) AS flagged,
             f.refusal_count_24h
      FROM ai_usage_events e
      LEFT JOIN users u ON u.id = e.user_id
      LEFT JOIN user_safety_flags f ON f.user_id = e.user_id
      WHERE e.status IS NOT NULL
        AND e.status NOT IN ('ok', 'ok_estimated_tokens')
        ${statusClause}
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
        // Parsed reason code from `errorCode` ("reason:detail" for safety
        // refusals; null for other rows). The UI renders this as a
        // dedicated column so refusals stand out from real errors.
        reason:
          r.status === "blocked_input" || r.status === "blocked_output"
            ? (r.error_code ?? "").split(":")[0] || null
            : null,
        flagged: !!r.flagged,
        refusalCount24h: r.refusal_count_24h,
      })),
    });
  },
);

export default router;
