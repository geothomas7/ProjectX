import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import coursesRouter from "./courses";
import modulesRouter from "./modules";
import pagesRouter from "./pages";
import blocksRouter from "./blocks";
import billingRouter from "./billing";
import adminRouter from "./admin";
import eventsRouter from "./events";
import uploadsRouter from "./uploads";
import imagesRouter from "./images";
import scormConverterRouter from "./scormConverter";
import waitlistRouter from "./waitlist";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(coursesRouter);
router.use(modulesRouter);
router.use(pagesRouter);
router.use(blocksRouter);
router.use(billingRouter);
router.use(adminRouter);
router.use(eventsRouter);
router.use(uploadsRouter);
router.use(imagesRouter);
router.use(scormConverterRouter);
router.use(waitlistRouter);

export default router;
