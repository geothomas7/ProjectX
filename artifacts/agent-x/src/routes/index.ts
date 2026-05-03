import { Router, type IRouter } from "express";
import healthRouter from "./health";
import chatRouter from "./chat";
import embedRouter from "./embed";
import routingRouter from "./routing";
import imagesRouter from "./images";
import agentRouter from "./agent";
import intakeRouter from "./intake";
import { requireInternalToken } from "../lib/auth";

const router: IRouter = Router();

// Health is open (used by deployment health checks and uptime probes).
router.use(healthRouter);

// Routing snapshot is also open — it contains no secrets and the api-server
// admin panel proxies it through to operators. If you want to lock it down,
// add `requireInternalToken` here too.
router.use(routingRouter);

// Everything else requires the internal service token.
router.use(requireInternalToken, chatRouter);
router.use(requireInternalToken, embedRouter);
router.use(requireInternalToken, imagesRouter);
router.use(requireInternalToken, agentRouter);
router.use(requireInternalToken, intakeRouter);

export default router;
