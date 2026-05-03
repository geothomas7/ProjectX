import { Router, type IRouter } from "express";
import { getRoutingTable } from "../lib/router";
import { listProviders } from "../lib/providers";
import { MODEL_PRICES } from "../lib/pricing";

const router: IRouter = Router();

/**
 * GET /v1/routing — read-only snapshot of Agent X's routing table.
 * Surfaced by the api-server admin panel so operators can audit which
 * model handles which task without grep'ing the source.
 */
router.get("/v1/routing", (_req, res) => {
  const table = getRoutingTable();
  res.json({
    ...table,
    providers: listProviders(),
    pricing: Object.values(MODEL_PRICES),
  });
});

export default router;
