import { Router, type IRouter } from "express";
import { requireAuth } from "../../lib/auth";
import { requireAdminOrOperator } from "../../lib/adminAuth";
import { fetchRoutingSnapshot } from "../../lib/aiGateway";
import { logger } from "../../lib/logger";

const router: IRouter = Router();

/**
 * GET /admin/routing — read-only mirror of Agent X's /v1/routing.
 * Lets the admin panel show which provider+model handles each task type
 * without giving the panel write access to the routing table.
 */
router.get(
  "/admin/routing",
  requireAuth,
  requireAdminOrOperator,
  async (_req, res): Promise<void> => {
    try {
      const snapshot = await fetchRoutingSnapshot();
      res.json(snapshot);
    } catch (err) {
      logger.warn({ err }, "Failed to fetch Agent X routing snapshot");
      res.status(502).json({
        error: "agent_x_unavailable",
        message: "Agent X did not respond to /v1/routing.",
      });
    }
  },
);

export default router;
