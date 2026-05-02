import { Router, type IRouter, type Request, type Response } from "express";
import { db, usersTable } from "@workspace/db";
import { eq, sql, and, isNull, gt } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { requireAdmin, requireAdminOrOperator } from "../../lib/adminAuth";

type AuthReq = Request & { userId: string; userEmail: string };

const router: IRouter = Router();

/**
 * Load the target row + the caller's role and decide whether the
 * caller may modify the target.
 *
 * Rules (defends against operator-led owner lockout):
 *   - You can never destructively act on yourself (self-suspend etc).
 *   - Only an owner (is_admin) may modify another admin or another
 *     operator. Operators are limited to plain users.
 *   - Only an owner may change is_operator (privilege grant).
 * Returns the loaded target row on success, or sends a 4xx and returns
 * null on rejection.
 */
async function authorizeTargetMutation(
  req: Request,
  res: Response,
  opts: { allowSelf?: boolean; requireOwnerForPrivileged?: boolean } = {},
): Promise<{
  target: typeof usersTable.$inferSelect;
  callerIsAdmin: boolean;
} | null> {
  const targetId = String(req.params.id);
  const meId = (req as AuthReq).userId;

  const [me] = await db
    .select({ isAdmin: usersTable.isAdmin })
    .from(usersTable)
    .where(eq(usersTable.id, meId));
  const callerIsAdmin = Boolean(me?.isAdmin);

  const [target] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, targetId));
  if (!target) {
    res.status(404).json({ error: "User not found" });
    return null;
  }

  if (!opts.allowSelf && target.id === meId) {
    res.status(400).json({ error: "Cannot perform this action on yourself" });
    return null;
  }

  // Operators may not touch admins or other operators.
  if (
    !callerIsAdmin &&
    (target.isAdmin || target.isOperator) &&
    target.id !== meId
  ) {
    res.status(403).json({ error: "Owner-only target" });
    return null;
  }

  if (opts.requireOwnerForPrivileged && !callerIsAdmin) {
    res.status(403).json({ error: "Owner-only action" });
    return null;
  }

  return { target, callerIsAdmin };
}

/**
 * Paginated user table with denormalised stats. We compute course count
 * and 7-day AI usage in subqueries so the operator UI gets everything
 * in a single round trip.
 */
router.get(
  "/admin/users",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const search = String(req.query.search || "").trim().toLowerCase();
    const status = String(req.query.status || "all"); // all | active | suspended | deleted
    const sort = String(req.query.sort || "created_at"); // created_at | last_active | course_count
    const dir = String(req.query.dir || "desc") === "asc" ? "ASC" : "DESC";
    const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 50));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    const sortCol =
      sort === "last_active"
        ? "last_active"
        : sort === "course_count"
          ? "course_count"
          : "created_at";

    const searchPattern = `%${search}%`;
    const rows = await db.execute<{
      id: string;
      email: string;
      full_name: string | null;
      org_name: string | null;
      plan: string;
      is_admin: boolean;
      is_operator: boolean;
      suspended: boolean;
      suspended_reason: string | null;
      deleted_at: string | null;
      created_at: string;
      last_active: string | null;
      course_count: number;
      ai_usage_7d: number;
      ai_cost_7d: number;
    }>(sql`
      SELECT
        u.id, u.email, u.full_name, u.org_name, u.plan,
        u.is_admin, u.is_operator, u.suspended, u.suspended_reason,
        u.deleted_at, u.created_at,
        (SELECT MAX(created_at) FROM ai_usage_events WHERE user_id = u.id) AS last_active,
        (SELECT COUNT(*) FROM courses WHERE user_id = u.id)::int AS course_count,
        (SELECT COUNT(*) FROM ai_usage_events
           WHERE user_id = u.id AND created_at >= now() - interval '7 days')::int AS ai_usage_7d,
        COALESCE((SELECT SUM(cost_usd) FROM ai_usage_events
           WHERE user_id = u.id AND created_at >= now() - interval '7 days'), 0)::float8 AS ai_cost_7d
      FROM users u
      WHERE
        (${search} = '' OR LOWER(u.email) LIKE ${searchPattern} OR LOWER(COALESCE(u.full_name, '')) LIKE ${searchPattern})
        AND (
          ${status} = 'all' AND u.deleted_at IS NULL
          OR ${status} = 'active' AND u.suspended = false AND u.deleted_at IS NULL
          OR ${status} = 'suspended' AND u.suspended = true AND u.deleted_at IS NULL
          OR ${status} = 'deleted' AND u.deleted_at IS NOT NULL
        )
      ORDER BY ${sql.raw(sortCol)} ${sql.raw(dir)} NULLS LAST
      LIMIT ${limit} OFFSET ${offset}
    `);

    const totalRow = await db.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count FROM users u
      WHERE
        (${search} = '' OR LOWER(u.email) LIKE ${searchPattern} OR LOWER(COALESCE(u.full_name, '')) LIKE ${searchPattern})
        AND (
          ${status} = 'all' AND u.deleted_at IS NULL
          OR ${status} = 'active' AND u.suspended = false AND u.deleted_at IS NULL
          OR ${status} = 'suspended' AND u.suspended = true AND u.deleted_at IS NULL
          OR ${status} = 'deleted' AND u.deleted_at IS NOT NULL
        )
    `);

    res.json({
      users: rows.rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        orgName: r.org_name,
        plan: r.plan,
        isAdmin: r.is_admin,
        isOperator: r.is_operator,
        suspended: r.suspended,
        suspendedReason: r.suspended_reason,
        deletedAt: r.deleted_at,
        createdAt: r.created_at,
        lastActive: r.last_active,
        courseCount: r.course_count,
        aiUsage7d: r.ai_usage_7d,
        aiCost7d: r.ai_cost_7d,
      })),
      total: totalRow.rows[0]?.count ?? 0,
      limit,
      offset,
    });
  },
);

/**
 * Detailed view for a single user — used by the admin user-detail
 * panel. Returns the same fields as the list endpoint plus the most
 * recent AI usage events so an operator can see what the user has been
 * doing without leaving the admin app.
 */
router.get(
  "/admin/users/:id",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const id = String(req.params.id);
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, id));
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    // Denormalised counts + last 20 AI calls for the detail panel.
    const stats = await db.execute<{
      course_count: number;
      ai_usage_7d: number;
      ai_cost_7d: number;
      last_active: string | null;
    }>(sql`
      SELECT
        (SELECT COUNT(*) FROM courses WHERE user_id = ${id})::int AS course_count,
        (SELECT COUNT(*) FROM ai_usage_events
           WHERE user_id = ${id} AND created_at >= now() - interval '7 days')::int AS ai_usage_7d,
        COALESCE((SELECT SUM(cost_usd) FROM ai_usage_events
           WHERE user_id = ${id} AND created_at >= now() - interval '7 days'), 0)::float8 AS ai_cost_7d,
        (SELECT MAX(created_at) FROM ai_usage_events WHERE user_id = ${id}) AS last_active
    `);
    const recent = await db.execute<{
      id: string;
      created_at: string;
      task_type: string | null;
      model_id: string | null;
      status: string | null;
      cost_usd: number | null;
      latency_ms: number | null;
    }>(sql`
      SELECT id, created_at, task_type, model_id, status, cost_usd, latency_ms
      FROM ai_usage_events
      WHERE user_id = ${id}
      ORDER BY created_at DESC
      LIMIT 20
    `);

    const s = stats.rows[0];
    res.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        orgName: user.orgName,
        plan: user.plan,
        isAdmin: user.isAdmin,
        isOperator: user.isOperator,
        suspended: user.suspended,
        suspendedReason: user.suspendedReason,
        deletedAt: user.deletedAt,
        createdAt: user.createdAt,
      },
      stats: {
        courseCount: s?.course_count ?? 0,
        aiUsage7d: s?.ai_usage_7d ?? 0,
        aiCost7d: s?.ai_cost_7d ?? 0,
        lastActive: s?.last_active ?? null,
      },
      recentEvents: recent.rows.map((r) => ({
        id: r.id,
        createdAt: r.created_at,
        taskType: r.task_type,
        modelId: r.model_id,
        status: r.status,
        costUsd: r.cost_usd,
        latencyMs: r.latency_ms,
      })),
    });
  },
);

router.patch(
  "/admin/users/:id",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const body = req.body as Partial<{
      fullName: string | null;
      plan: string;
      isOperator: boolean;
      resetAiQuota: boolean;
    }>;

    // Plan/name/quota changes are allowed for operator-of-plain-user;
    // role grants (isOperator) require owner.
    const wantsRoleChange = typeof body.isOperator === "boolean";
    const auth = await authorizeTargetMutation(req, res, {
      allowSelf: !wantsRoleChange, // owners may rename themselves; not grant themselves operator
      requireOwnerForPrivileged: wantsRoleChange,
    });
    if (!auth) return;
    const targetId = auth.target.id;

    const updates: Record<string, unknown> = {};
    if ("fullName" in body) updates.fullName = body.fullName ?? null;
    if (typeof body.plan === "string" && (body.plan === "free" || body.plan === "pro")) {
      updates.plan = body.plan;
    }
    if (typeof body.isOperator === "boolean") {
      // Don't allow stripping operator from an admin (admins implicitly
      // have operator rights anyway, but we keep the column meaningful).
      if (auth.target.isAdmin && body.isOperator === false) {
        res.status(400).json({ error: "Cannot remove operator from owner" });
        return;
      }
      updates.isOperator = body.isOperator;
    }

    if (Object.keys(updates).length > 0) {
      await db.update(usersTable).set(updates).where(eq(usersTable.id, targetId));
    }

    if (body.resetAiQuota) {
      // Quota counts rows from today; clear today's quota-bucket inserts
      // (keeps the gateway analytics rows intact).
      await db.execute(sql`
        DELETE FROM ai_usage_events
        WHERE user_id = ${targetId}
          AND created_at >= date_trunc('day', now())
          AND task_type IS NULL
      `);
    }

    res.json({ ok: true });
  },
);

router.post(
  "/admin/users/:id/suspend",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const auth = await authorizeTargetMutation(req, res);
    if (!auth) return;
    const targetId = auth.target.id;
    const reason = String((req.body as { reason?: string })?.reason || "").trim() || null;
    await db
      .update(usersTable)
      .set({ suspended: true, suspendedReason: reason })
      .where(eq(usersTable.id, targetId));
    res.json({ ok: true });
  },
);

router.post(
  "/admin/users/:id/unsuspend",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const auth = await authorizeTargetMutation(req, res);
    if (!auth) return;
    const targetId = auth.target.id;
    await db
      .update(usersTable)
      .set({ suspended: false, suspendedReason: null })
      .where(eq(usersTable.id, targetId));
    res.json({ ok: true });
  },
);

router.delete(
  "/admin/users/:id",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const auth = await authorizeTargetMutation(req, res);
    if (!auth) return;
    const targetId = auth.target.id;
    // Soft delete only — schema keeps the row for 30 days so an admin can
    // recover it via POST /admin/users/:id/restore.
    await db
      .update(usersTable)
      .set({ deletedAt: new Date() })
      .where(and(eq(usersTable.id, targetId), isNull(usersTable.deletedAt)));
    res.json({ ok: true });
  },
);

router.post(
  "/admin/users/:id/restore",
  requireAuth,
  requireAdmin, // restoring is owner-only — undeletes a soft-deleted row.
  async (req, res): Promise<void> => {
    const targetId = String(req.params.id);
    // Only restore rows that are actually deleted AND still inside the
    // 30-day recovery window. Beyond that the row should be considered
    // permanently gone, even if it hasn't been hard-deleted yet.
    const result = await db
      .update(usersTable)
      .set({ deletedAt: null })
      .where(
        and(
          eq(usersTable.id, targetId),
          sql`${usersTable.deletedAt} IS NOT NULL`,
          gt(usersTable.deletedAt, sql`now() - interval '30 days'`),
        ),
      )
      .returning({ id: usersTable.id });
    if (result.length === 0) {
      res
        .status(404)
        .json({ error: "User is not recoverable (not deleted or past 30-day window)" });
      return;
    }
    res.json({ ok: true });
  },
);

export default router;
