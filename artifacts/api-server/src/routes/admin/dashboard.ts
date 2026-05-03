import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { requireAdminOrOperator } from "../../lib/adminAuth";

const router: IRouter = Router();

/**
 * Dashboard overview — five stat cards plus a recent-activity feed.
 *
 * All numbers are computed live (no caching) since traffic is tiny;
 * if/when this gets hot we can move to a materialised view. The
 * activity feed unions three event sources in a single CTE so
 * pagination stays simple.
 */
router.get(
  "/admin/dashboard",
  requireAuth,
  requireAdminOrOperator,
  async (_req, res): Promise<void> => {
    const stats = await db.execute<{
      total_users: number;
      active_7d: number;
      courses_created_7d: number;
      ai_cost_7d: number;
      ai_calls_24h: number;
      ai_errors_24h: number;
    }>(sql`
      SELECT
        (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL)::int          AS total_users,
        (SELECT COUNT(DISTINCT user_id)
           FROM ai_usage_events
           WHERE created_at >= now() - interval '7 days')::int               AS active_7d,
        (SELECT COUNT(*) FROM courses
           WHERE created_at >= now() - interval '7 days')::int               AS courses_created_7d,
        COALESCE((SELECT SUM(cost_usd) FROM ai_usage_events
           WHERE created_at >= now() - interval '7 days'), 0)::float8        AS ai_cost_7d,
        (SELECT COUNT(*) FROM ai_usage_events
           WHERE created_at >= now() - interval '24 hours')::int             AS ai_calls_24h,
        (SELECT COUNT(*) FROM ai_usage_events
           WHERE status = 'error' AND created_at >= now() - interval '24 hours')::int AS ai_errors_24h
    `);
    const s = stats.rows[0] ?? {
      total_users: 0,
      active_7d: 0,
      courses_created_7d: 0,
      ai_cost_7d: 0,
      ai_calls_24h: 0,
      ai_errors_24h: 0,
    };

    const errorRate24h =
      s.ai_calls_24h > 0 ? s.ai_errors_24h / s.ai_calls_24h : 0;

    const activity = await db.execute<{
      kind: string;
      created_at: string;
      label: string;
      detail: string | null;
    }>(sql`
      (
        SELECT 'signup' AS kind, created_at,
               COALESCE(full_name, email) AS label,
               email AS detail
        FROM users
        WHERE deleted_at IS NULL
        ORDER BY created_at DESC
        LIMIT 20
      )
      UNION ALL
      (
        SELECT 'publish' AS kind, published_at AS created_at,
               title AS label,
               id::text AS detail
        FROM courses
        WHERE published_at IS NOT NULL
        ORDER BY published_at DESC
        LIMIT 20
      )
      UNION ALL
      (
        SELECT 'ai_error' AS kind, created_at,
               COALESCE(task_type, 'unknown') AS label,
               error_code AS detail
        FROM ai_usage_events
        WHERE status = 'error'
        ORDER BY created_at DESC
        LIMIT 20
      )
      UNION ALL
      (
        SELECT 'safety_flag' AS kind, last_seen_at AS created_at,
               COALESCE(u.email, f.user_id::text) AS label,
               (COALESCE(f.last_reason, 'flagged') ||
                ' · ' || f.refusal_count_24h::text || ' refusals/24h') AS detail
        FROM user_safety_flags f
        LEFT JOIN users u ON u.id = f.user_id
        ORDER BY last_seen_at DESC
        LIMIT 20
      )
      ORDER BY created_at DESC
      LIMIT 20
    `);

    res.json({
      stats: {
        totalUsers: s.total_users,
        active7d: s.active_7d,
        coursesCreated7d: s.courses_created_7d,
        aiCost7d: s.ai_cost_7d,
        aiErrorRate24h: errorRate24h,
        aiCalls24h: s.ai_calls_24h,
      },
      activity: activity.rows.map((r) => ({
        kind: r.kind,
        createdAt: r.created_at,
        label: r.label,
        detail: r.detail,
      })),
    });
  },
);

export default router;
