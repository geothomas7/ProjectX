import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import coursesRouter from "./courses";
import modulesRouter from "./modules";
import pagesRouter from "./pages";
import blocksRouter from "./blocks";
import billingRouter from "./billing";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(coursesRouter);
router.use(modulesRouter);
router.use(pagesRouter);
router.use(blocksRouter);
router.use(billingRouter);

export default router;
