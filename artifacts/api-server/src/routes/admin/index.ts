import { Router, type IRouter } from "express";
import dashboardRouter from "./dashboard";
import usersRouter from "./users";
import waitlistRouter from "./waitlist";
import aiUsageRouter from "./aiUsage";
import errorsRouter from "./errors";
import settingsRouter from "./settings";
import routingRouter from "./routing";
import { requireAuth } from "../../lib/auth";
import { requireAdminOrOperator } from "../../lib/adminAuth";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router: IRouter = Router();

/**
 * GET /admin/me — gateway used by the admin UI shell to decide whether
 * to render the panel and which sidebar entries to show.
 */
router.get(
  "/admin/me",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const userId = (req as import("express").Request & { userId: string })
      .userId;
    const [row] = await db
      .select({
        id: usersTable.id,
        email: usersTable.email,
        fullName: usersTable.fullName,
        isAdmin: usersTable.isAdmin,
        isOperator: usersTable.isOperator,
      })
      .from(usersTable)
      .where(eq(usersTable.id, userId));

    // Env fallback for the legacy ADMIN_USER_IDS list — those operators
    // get owner-level access on the panel since there's no per-user
    // role record for them.
    const envFallback = (process.env.ADMIN_USER_IDS || "")
      .split(",")
      .map((s) => s.trim())
      .includes(userId);

    res.json({
      id: row?.id ?? userId,
      email: row?.email ?? "",
      fullName: row?.fullName ?? null,
      isAdmin: Boolean(row?.isAdmin) || envFallback,
      isOperator: Boolean(row?.isOperator) || Boolean(row?.isAdmin) || envFallback,
    });
  },
);

router.use(dashboardRouter);
router.use(usersRouter);
router.use(waitlistRouter);
router.use(aiUsageRouter);
router.use(errorsRouter);
router.use(settingsRouter);
router.use(routingRouter);

export default router;
