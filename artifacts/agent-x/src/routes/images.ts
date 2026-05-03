import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod";
import { route } from "../lib/router";
import { generateImage, type ImageSize } from "../lib/providers/openaiImages";
import { logUsage } from "../lib/usage";
import { computeImageCostUsd } from "../lib/pricing";
import { logger } from "../lib/logger";
import {
  checkInput,
  checkOutput,
  checkRate,
  maybeFlagUser,
  refusalMessage,
} from "../lib/safety";

/**
 * POST /v1/images/generate (Task #82).
 *
 * Same shape as text /v1/chat: pre-call safety check → routed model →
 * structured `{ blocked, reason, userMessage }` envelope on refusal,
 * `{ images: [...] }` on success. The api-server is the only caller —
 * it stores the resulting bytes in object storage with proper ACLs.
 */

const router: IRouter = Router();

const Body = z.object({
  userId: z.string().uuid(),
  courseId: z.string().uuid().optional(),
  prompt: z.string().min(3).max(1000),
  size: z.enum(["1024x1024", "1024x1536", "1536x1024"]).optional(),
  n: z.number().int().min(1).max(4).optional(),
});

router.post("/v1/images/generate", async (req: Request, res: Response) => {
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;

  const rl = checkRate({
    route: "image",
    userId: body.userId,
    ip: (req.ip ?? req.socket?.remoteAddress) || null,
  });
  if (!rl.ok) {
    res.status(429).json({
      blocked: true,
      reason: "rate_limited",
      userMessage: refusalMessage("rate_limited"),
      scope: rl.scope,
    });
    return;
  }

  const decision = await route({ taskType: "image.generate" });

  // Image prompts get the standard input safety check PLUS an image-
  // specific moderation pass on the prompt itself (the threat model
  // calls out unsafe image prompts as a distinct risk vs. unsafe chat).
  // checkOutput's moderation API + heuristic fallback catches the same
  // unsafe-content categories — reuse it on the prompt before we burn
  // a (paid) gpt-image-1 call.
  const inputDecision = await checkInput({ userText: body.prompt });
  const promptModeration = inputDecision.blocked
    ? inputDecision
    : await checkOutput({ text: body.prompt });
  if (inputDecision.blocked || promptModeration.blocked) {
    const dec = inputDecision.blocked ? inputDecision : promptModeration;
    await logUsage({
      userId: body.userId,
      courseId: body.courseId,
      taskType: "image.generate",
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs: 0,
      status: "blocked_input",
      errorCode: `${dec.reason}:${dec.detail ?? ""}`.slice(0, 200),
    });
    void maybeFlagUser({ userId: body.userId, reason: dec.reason ?? "blocked_input" });
    res.json({
      blocked: true,
      reason: dec.reason ?? "image_unsafe_prompt",
      userMessage: refusalMessage("image_unsafe_prompt"),
      decision,
      images: [],
    });
    return;
  }

  const started = Date.now();
  try {
    const images = await generateImage({
      modelId: decision.modelId,
      prompt: body.prompt,
      size: body.size as ImageSize | undefined,
      n: body.n ?? 1,
    });
    const latencyMs = Date.now() - started;
    const costUsd = computeImageCostUsd(decision.modelId, images.length);
    await logUsage({
      userId: body.userId,
      courseId: body.courseId,
      taskType: "image.generate",
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd,
      latencyMs,
      status: "ok",
    });
    res.json({
      blocked: false,
      reason: null,
      userMessage: null,
      decision,
      images: images.map((i) => ({ b64: i.b64, size: i.size })),
      costUsd,
      latencyMs,
    });
  } catch (err) {
    const latencyMs = Date.now() - started;
    const errorCode = err instanceof Error ? err.message.slice(0, 200) : "unknown";
    await logUsage({
      userId: body.userId,
      courseId: body.courseId,
      taskType: "image.generate",
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs,
      status: "error",
      errorCode,
    });
    logger.error({ err }, "image generation failed");
    res.status(502).json({ error: "provider_failed", message: errorCode });
  }
});

export default router;
