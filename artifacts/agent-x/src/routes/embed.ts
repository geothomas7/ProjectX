import { Router, type IRouter } from "express";
import { z } from "zod";
import { localEmbed } from "../lib/localEmbed";
import { route } from "../lib/router";
import { logUsage } from "../lib/usage";
import { computeCostUsd } from "../lib/pricing";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const EmbedBody = z.object({
  text: z.string().min(1),
  userId: z.string().uuid(),
  courseId: z.string().uuid().optional(),
});

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * POST /v1/embed — local deterministic embedding. Today this is the only
 * embedder Agent X exposes (OpenRouter doesn't support embeddings via the
 * AI Integrations proxy). When a real provider is wired up, swap the
 * implementation here — the routing rule for `embed` and the metering
 * downstream will pick it up automatically.
 */
router.post("/v1/embed", async (req, res) => {
  const parsed = EmbedBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
    return;
  }
  const { text, userId, courseId } = parsed.data;
  const decision = await route({ taskType: "embed" });
  const started = Date.now();
  try {
    const vector = localEmbed(text);
    const latencyMs = Date.now() - started;
    const inTok = estimateTokens(text);
    await logUsage({
      userId,
      courseId,
      taskType: "embed",
      decision,
      inputTokens: inTok,
      outputTokens: 0,
      costUsd: computeCostUsd(decision.modelId, inTok, 0),
      latencyMs,
      status: "ok",
    });
    res.json({
      vector,
      dimension: vector.length,
      decision,
      inputTokens: inTok,
      outputTokens: 0,
      costUsd: 0,
      latencyMs,
      status: "ok",
    });
  } catch (err) {
    const latencyMs = Date.now() - started;
    const errorCode = err instanceof Error ? err.message.slice(0, 200) : "unknown";
    await logUsage({
      userId,
      courseId,
      taskType: "embed",
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs,
      status: "error",
      errorCode,
    });
    logger.error({ err }, "embed failed");
    res.status(500).json({ error: "embed_failed", message: errorCode });
  }
});

export default router;
