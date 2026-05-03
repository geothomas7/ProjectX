import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod";
import { route, type TaskType } from "../lib/router";
import { getProvider } from "../lib/providers";
import type { ChatMessage, ChatRequest, ChatToolDefinition } from "../lib/providers";
import { logUsage } from "../lib/usage";
import { computeCostUsd } from "../lib/pricing";
import { logger } from "../lib/logger";
import {
  checkInput,
  checkOutput,
  withSafetyPreamble,
  checkRate,
  maybeFlagUser,
  refusalMessage,
} from "../lib/safety";

const router: IRouter = Router();

const TASK_TYPES: TaskType[] = [
  "course.plan",
  "course.module",
  "course.review",
  "course.refine",
  "block.rewrite",
  "agent.classify",
  "agent.intake",
  "image.generate",
  "embed",
];

const MessageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string(),
  toolCallId: z.string().optional(),
  name: z.string().optional(),
  toolCalls: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        arguments: z.string(),
      }),
    )
    .optional(),
});

const ToolDefSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  parameters: z.record(z.string(), z.unknown()),
});

const ChatBody = z
  .object({
    taskType: z.enum(TASK_TYPES as [TaskType, ...TaskType[]]).optional(),
    userId: z.string().uuid(),
    courseId: z.string().uuid().optional(),
    messages: z.array(MessageSchema).optional(),
    system: z.string().optional(),
    user: z.string().optional(),
    /** Extracted text from uploaded source documents — also scanned for injection. */
    sourceTexts: z.array(z.string()).optional(),
    maxTokens: z.number().int().positive().max(32_000).optional(),
    temperature: z.number().min(0).max(2).optional(),
    tools: z.array(ToolDefSchema).optional(),
    toolChoice: z
      .union([z.literal("auto"), z.literal("none"), z.object({ name: z.string() })])
      .optional(),
    modelOverride: z
      .object({ provider: z.string(), modelId: z.string() })
      .optional(),
  })
  .refine(
    (b) => (b.messages && b.messages.length > 0) || (b.user && b.user.length > 0),
    { message: "Provide either `messages` or `user`" },
  );

type ChatBodyT = z.infer<typeof ChatBody>;

/**
 * Build the wire-message list and inject the SAFETY_PREAMBLE into the
 * system message. If the caller supplied no system message, we synthesise
 * one containing only the preamble. The preamble is idempotent so this
 * is safe even if the caller already pre-wrapped their prompt.
 */
function buildMessages(body: ChatBodyT): ChatMessage[] {
  if (body.messages && body.messages.length > 0) {
    const out: ChatMessage[] = body.messages.map((m) => ({
      role: m.role,
      content: m.content,
      toolCallId: m.toolCallId,
      name: m.name,
      toolCalls: m.toolCalls,
    }));
    const sysIdx = out.findIndex((m) => m.role === "system");
    if (sysIdx >= 0) {
      out[sysIdx] = { ...out[sysIdx], content: withSafetyPreamble(out[sysIdx].content) };
    } else {
      out.unshift({ role: "system", content: withSafetyPreamble("") });
    }
    return out;
  }
  const out: ChatMessage[] = [];
  out.push({ role: "system", content: withSafetyPreamble(body.system) });
  if (body.user) out.push({ role: "user", content: body.user });
  return out;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
function totalCharsIn(messages: ChatMessage[]): number {
  return messages.reduce((acc, m) => acc + (m.content?.length ?? 0), 0);
}
function estimateInputTokens(messages: ChatMessage[]): number {
  return Math.max(1, Math.ceil(totalCharsIn(messages) / 4));
}

/** Concatenated user-role content, used for safety scanning. */
function userTextOf(messages: ChatMessage[]): string {
  return messages
    .filter((m) => m.role === "user")
    .map((m) => m.content)
    .join("\n");
}

const NON_CHAT_TASKS: ReadonlySet<TaskType> = new Set(["embed"]);

/** Build the structured refusal payload returned to callers. */
function refusalEnvelope(reason: string, userMessage: string) {
  return {
    blocked: true,
    reason,
    userMessage,
    text: userMessage,
    toolCalls: [],
    finishReason: "blocked",
    decision: null,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    latencyMs: 0,
  };
}

/** POST /v1/chat — non-streaming chat completion. */
router.post("/v1/chat", async (req: Request, res: Response) => {
  const parsed = ChatBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;
  if (body.taskType && NON_CHAT_TASKS.has(body.taskType)) {
    res.status(400).json({
      error: "wrong_endpoint",
      message: "Use POST /v1/embed for embedding tasks.",
    });
    return;
  }
  if (body.taskType === "image.generate") {
    res.status(400).json({
      error: "wrong_endpoint",
      message: "Use POST /v1/images/generate for image tasks.",
    });
    return;
  }

  // Per-user/IP rate limit. Returns a structured 429 — different from a
  // safety refusal because it doesn't represent a content decision.
  const rl = checkRate({
    route: "chat",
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

  const messages = buildMessages(body);
  const promptForRouting = messages.map((m) => m.content).join("\n").slice(0, 4000);

  // Pre-call safety check on user-role content + uploaded source texts.
  const userText = userTextOf(messages);
  const inputDecision = await checkInput({
    userText,
    sourceTexts: body.sourceTexts,
  });
  if (inputDecision.blocked) {
    const decision = await route({
      taskType: body.taskType,
      prompt: promptForRouting,
      modelOverride: body.modelOverride,
    });
    await logUsage({
      userId: body.userId,
      courseId: body.courseId,
      taskType: decision.taskType,
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs: 0,
      status: "blocked_input",
      errorCode: `${inputDecision.reason}:${inputDecision.detail ?? ""}`.slice(0, 200),
    });
    void maybeFlagUser({ userId: body.userId, reason: inputDecision.reason ?? "blocked_input" });
    res.json({ ...refusalEnvelope(inputDecision.reason ?? "unsafe_input", inputDecision.userMessage ?? ""), decision });
    return;
  }

  const decision = await route({
    taskType: body.taskType,
    prompt: promptForRouting,
    modelOverride: body.modelOverride,
  });

  const started = Date.now();
  try {
    const provider = getProvider(decision.provider);
    const chatReq: ChatRequest = {
      modelId: decision.modelId,
      messages,
      maxTokens: body.maxTokens,
      temperature: body.temperature,
      tools: body.tools as ChatToolDefinition[] | undefined,
      toolChoice: body.toolChoice,
    };
    const result = await provider.chat(chatReq);
    const latencyMs = Date.now() - started;
    const inTok = result.inputTokens ?? estimateInputTokens(messages);
    const outTok = result.outputTokens ?? estimateTokens(result.text);
    const costUsd = computeCostUsd(decision.modelId, inTok, outTok);

    // Post-call output moderation + system-prompt-leak check.
    const outputDecision = await checkOutput({ text: result.text });
    if (outputDecision.blocked) {
      await logUsage({
        userId: body.userId,
        courseId: body.courseId,
        taskType: decision.taskType,
        decision,
        inputTokens: inTok,
        outputTokens: outTok,
        costUsd,
        latencyMs,
        status: "blocked_output",
        errorCode: `${outputDecision.reason}:${outputDecision.detail ?? ""}`.slice(0, 200),
      });
      void maybeFlagUser({ userId: body.userId, reason: outputDecision.reason ?? "blocked_output" });
      res.json({ ...refusalEnvelope(outputDecision.reason ?? "unsafe_output", outputDecision.userMessage ?? ""), decision, inputTokens: inTok, outputTokens: outTok, costUsd, latencyMs });
      return;
    }

    const status: "ok" | "ok_estimated_tokens" =
      result.inputTokens != null && result.outputTokens != null ? "ok" : "ok_estimated_tokens";
    await logUsage({
      userId: body.userId,
      courseId: body.courseId,
      taskType: decision.taskType,
      decision,
      inputTokens: inTok,
      outputTokens: outTok,
      costUsd,
      latencyMs,
      status,
    });
    res.json({
      blocked: false,
      reason: null,
      userMessage: null,
      text: result.text,
      toolCalls: result.toolCalls,
      finishReason: result.finishReason ?? null,
      decision,
      inputTokens: inTok,
      outputTokens: outTok,
      costUsd,
      latencyMs,
      status,
    });
  } catch (err) {
    const latencyMs = Date.now() - started;
    const errorCode = err instanceof Error ? err.message.slice(0, 200) : "unknown";
    await logUsage({
      userId: body.userId,
      courseId: body.courseId,
      taskType: decision.taskType,
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs,
      status: "error",
      errorCode,
    });
    logger.error({ err, taskType: decision.taskType }, "chat call failed");
    res.status(502).json({ error: "provider_failed", message: errorCode });
  }
});

/** POST /v1/chat/stream — SSE streaming chat completion. Same safety flow. */
router.post("/v1/chat/stream", async (req: Request, res: Response) => {
  const parsed = ChatBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;
  if (body.taskType && NON_CHAT_TASKS.has(body.taskType)) {
    res.status(400).json({
      error: "wrong_endpoint",
      message: "Use POST /v1/embed for embedding tasks.",
    });
    return;
  }
  if (body.taskType === "image.generate") {
    res.status(400).json({
      error: "wrong_endpoint",
      message: "Use POST /v1/images/generate for image tasks.",
    });
    return;
  }
  const rl = checkRate({
    route: "chat",
    userId: body.userId,
    ip: (req.ip ?? req.socket?.remoteAddress) || null,
  });
  if (!rl.ok) {
    res.status(429).json({
      blocked: true,
      reason: "rate_limited",
      userMessage: refusalMessage("rate_limited"),
    });
    return;
  }

  const messages = buildMessages(body);
  const promptForRouting = messages.map((m) => m.content).join("\n").slice(0, 4000);

  const userText = userTextOf(messages);
  const inputDecision = await checkInput({ userText, sourceTexts: body.sourceTexts });

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (event: string, data: unknown): void => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  if (inputDecision.blocked) {
    const decision = await route({
      taskType: body.taskType,
      prompt: promptForRouting,
      modelOverride: body.modelOverride,
    });
    await logUsage({
      userId: body.userId,
      courseId: body.courseId,
      taskType: decision.taskType,
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs: 0,
      status: "blocked_input",
      errorCode: `${inputDecision.reason}:${inputDecision.detail ?? ""}`.slice(0, 200),
    });
    void maybeFlagUser({ userId: body.userId, reason: inputDecision.reason ?? "blocked_input" });
    send("blocked", { reason: inputDecision.reason, userMessage: inputDecision.userMessage });
    send("done", { ...refusalEnvelope(inputDecision.reason ?? "unsafe_input", inputDecision.userMessage ?? ""), decision });
    res.end();
    return;
  }

  const decision = await route({
    taskType: body.taskType,
    prompt: promptForRouting,
    modelOverride: body.modelOverride,
  });
  send("decision", { decision });

  const started = Date.now();
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let textOut = "";

  try {
    const provider = getProvider(decision.provider);
    const stream = provider.chatStream({
      modelId: decision.modelId,
      messages,
      maxTokens: body.maxTokens,
      temperature: body.temperature,
      tools: body.tools as ChatToolDefinition[] | undefined,
      toolChoice: body.toolChoice,
    });

    // SAFETY: buffer text deltas server-side instead of forwarding them
    // immediately. checkOutput cannot run until the model is finished,
    // so any token we forward early would bypass moderation. We still
    // forward `tool_call` events live (those carry no model prose) and
    // emit a periodic `progress` heartbeat so the UI knows the request
    // is still alive without leaking content.
    let lastHeartbeat = Date.now();
    for await (const ev of stream) {
      if (ev.type === "text") {
        textOut += ev.delta;
        const now = Date.now();
        if (now - lastHeartbeat > 1000) {
          send("progress", { chars: textOut.length });
          lastHeartbeat = now;
        }
      } else if (ev.type === "tool_call") {
        send("tool_call", {
          index: ev.index,
          id: ev.id,
          name: ev.name,
          argumentsDelta: ev.argumentsDelta,
        });
      } else if (ev.type === "done") {
        inputTokens = ev.response.inputTokens;
        outputTokens = ev.response.outputTokens;
        const latencyMs = Date.now() - started;
        const inTok = inputTokens ?? estimateInputTokens(messages);
        const outTok = outputTokens ?? estimateTokens(ev.response.text || textOut);
        const costUsd = computeCostUsd(decision.modelId, inTok, outTok);

        const finalText = ev.response.text || textOut;
        const outputDecision = await checkOutput({ text: finalText });
        if (outputDecision.blocked) {
          await logUsage({
            userId: body.userId,
            courseId: body.courseId,
            taskType: decision.taskType,
            decision,
            inputTokens: inTok,
            outputTokens: outTok,
            costUsd,
            latencyMs,
            status: "blocked_output",
            errorCode: `${outputDecision.reason}:${outputDecision.detail ?? ""}`.slice(0, 200),
          });
          void maybeFlagUser({ userId: body.userId, reason: outputDecision.reason ?? "blocked_output" });
          // No buffered text is forwarded — the user only ever sees the
          // refusal copy.
          send("blocked", { reason: outputDecision.reason, userMessage: outputDecision.userMessage });
          send("done", { ...refusalEnvelope(outputDecision.reason ?? "unsafe_output", outputDecision.userMessage ?? ""), decision, inputTokens: inTok, outputTokens: outTok, costUsd, latencyMs });
          break;
        }

        // Safe — flush the buffered text now as a single delta so existing
        // clients that listen for `text` events still render it.
        if (finalText.length > 0) {
          send("text", { delta: finalText });
        }

        const status: "ok" | "ok_estimated_tokens" =
          inputTokens != null && outputTokens != null ? "ok" : "ok_estimated_tokens";
        await logUsage({
          userId: body.userId,
          courseId: body.courseId,
          taskType: decision.taskType,
          decision,
          inputTokens: inTok,
          outputTokens: outTok,
          costUsd,
          latencyMs,
          status,
        });
        send("done", {
          blocked: false,
          reason: null,
          userMessage: null,
          text: finalText,
          toolCalls: ev.response.toolCalls,
          finishReason: ev.response.finishReason ?? null,
          decision,
          inputTokens: inTok,
          outputTokens: outTok,
          costUsd,
          latencyMs,
          status,
        });
      }
    }
    res.end();
  } catch (err) {
    const latencyMs = Date.now() - started;
    const errorCode = err instanceof Error ? err.message.slice(0, 200) : "unknown";
    await logUsage({
      userId: body.userId,
      courseId: body.courseId,
      taskType: decision.taskType,
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs,
      status: "error",
      errorCode,
    });
    logger.error({ err, taskType: decision.taskType }, "chat stream failed");
    send("error", { message: errorCode });
    res.end();
  }
});

export default router;
