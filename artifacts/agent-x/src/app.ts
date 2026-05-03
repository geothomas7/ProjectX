import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { getInternalToken } from "./lib/auth";

const app: Express = express();

app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);

app.use(cors({ origin: true, credentials: true }));
// Bigger limit than the default 100kb — module-content prompts can carry
// the whole course brief plus a multi-page outline as a single user message.
app.use(express.json({ limit: "4mb" }));

if (!getInternalToken() && process.env.NODE_ENV !== "production") {
  logger.warn(
    "AGENT_X_INTERNAL_TOKEN not set — running in dev open mode. Set this in production.",
  );
}

app.use("/agent-x", router);

export default app;
