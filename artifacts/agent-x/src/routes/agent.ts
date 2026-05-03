import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod";
import { runAgentTurn, type OrchestratorEvent } from "../lib/agent/orchestrator";
import { logger } from "../lib/logger";
import { checkRate, refusalMessage } from "../lib/safety";

/**
 * POST /v1/agent/turn — SSE.
 *
 * Body: { courseId, userId, message, context? }
 * Stream events: tool_call | task_routed | clarifying_question | message |
 *                error | done.
 *
 * The api-server proxies this endpoint; the proxy reads the final `done`
 * event payload and returns it as JSON to the universal chat panel,
 * preserving the existing AgentTurnResponse wire format.
 */

const router: IRouter = Router();

const Body = z.object({
  courseId: z.string().uuid(),
  userId: z.string().uuid(),
  message: z.string().min(1).max(4000),
  context: z
    .object({
      surface: z.enum(["plan", "editor", "review"]).optional(),
      selectedBlockId: z.string().nullable().optional(),
      selectedPageId: z.string().nullable().optional(),
    })
    .optional(),
});

router.post("/v1/agent/turn", async (req: Request, res: Response) => {
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
    return;
  }

  // Per-user / per-IP rate limit at gateway entry. We respond with a
  // plain JSON 429 here (BEFORE setting SSE headers) so the proxy can
  // surface a structured `{ blocked, reason, userMessage }` envelope.
  const rl = checkRate({
    route: "agent",
    userId: parsed.data.userId,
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

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (ev: OrchestratorEvent): void => {
    res.write(`event: ${ev.event}\n`);
    res.write(`data: ${JSON.stringify(ev.data)}\n\n`);
  };

  try {
    await runAgentTurn(
      {
        courseId: parsed.data.courseId,
        userId: parsed.data.userId,
        message: parsed.data.message,
        context: parsed.data.context,
      },
      send,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    logger.error({ err }, "agent turn failed");
    // Most failures are caught inside runAgentTurn and surfaced as a
    // friendly `done` event. This branch only fires for thrown-and-not-
    // caught errors (e.g. "Course not found") or DB outages.
    send({ event: "error", data: { message: msg } });
  } finally {
    res.end();
  }
});

export default router;
