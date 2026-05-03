import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod";
import { route, type TaskType } from "../lib/router";
import { getProvider } from "../lib/providers";
import type { ChatMessage, ChatRequest, ChatToolDefinition } from "../lib/providers";
import { logUsage } from "../lib/usage";
import { computeCostUsd } from "../lib/pricing";
import { logger } from "../lib/logger";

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
    // Either pass a full messages[] array, OR pass system/user shorthand.
    messages: z.array(MessageSchema).optional(),
    system: z.string().optional(),
    user: z.string().optional(),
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

function buildMessages(body: ChatBodyT): ChatMessage[] {
  if (body.messages && body.messages.length > 0) {
    return body.messages.map((m) => ({
      role: m.role,
      content: m.content,
      toolCallId: m.toolCallId,
      name: m.name,
      toolCalls: m.toolCalls,
    }));
  }
  const out: ChatMessage[] = [];
  if (body.system) out.push({ role: "system", content: body.system });
  if (body.user) out.push({ role: "user", content: body.user });
  return out;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function totalCharsIn(messages: ChatMessage[]): number {
  return messages.reduce((acc, m) => acc + (m.content?.length ?? 0), 0);
}

/**
 * Estimate input tokens directly from the concatenated message char count.
 * Avoids the trap of stringifying the count itself before estimating, which
 * would massively undercount real prompts (a 4000-char prompt would otherwise
 * be reported as ~1 token instead of ~1000).
 */
function estimateInputTokens(messages: ChatMessage[]): number {
  return Math.max(1, Math.ceil(totalCharsIn(messages) / 4));
}

/**
 * Task types /v1/chat refuses to handle: they belong on dedicated endpoints
 * and accepting them here would waste a routing call and return a confusing
 * 502 from the chat provider lookup.
 */
const NON_CHAT_TASKS: ReadonlySet<TaskType> = new Set(["embed", "image.generate"]);

/** POST /v1/chat — non-streaming chat completion. */
router.post("/v1/chat", async (req: Request, res: Response) => {
  const parsed = ChatBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;
  if (body.taskType && NON_CHAT_TASKS.has(body.taskType)) {
    if (body.taskType === "embed") {
      res.status(400).json({
        error: "wrong_endpoint",
        message: "Use POST /v1/embed for embedding tasks.",
      });
    } else {
      res.status(501).json({
        error: "not_implemented",
        message: "image.generate is not implemented in Agent X yet.",
      });
    }
    return;
  }
  const messages = buildMessages(body);
  const promptForRouting = messages.map((m) => m.content).join("\n").slice(0, 4000);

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
    const status: "ok" | "ok_estimated_tokens" =
      result.inputTokens != null && result.outputTokens != null ? "ok" : "ok_estimated_tokens";
    const inTok = result.inputTokens ?? estimateInputTokens(messages);
    const outTok = result.outputTokens ?? estimateTokens(result.text);
    const costUsd = computeCostUsd(decision.modelId, inTok, outTok);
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

/** POST /v1/chat/stream — SSE streaming chat completion. */
router.post("/v1/chat/stream", async (req: Request, res: Response) => {
  const parsed = ChatBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;
  if (body.taskType && NON_CHAT_TASKS.has(body.taskType)) {
    if (body.taskType === "embed") {
      res.status(400).json({
        error: "wrong_endpoint",
        message: "Use POST /v1/embed for embedding tasks.",
      });
    } else {
      res.status(501).json({
        error: "not_implemented",
        message: "image.generate is not implemented in Agent X yet.",
      });
    }
    return;
  }
  const messages = buildMessages(body);
  const promptForRouting = messages.map((m) => m.content).join("\n").slice(0, 4000);

  const decision = await route({
    taskType: body.taskType,
    prompt: promptForRouting,
    modelOverride: body.modelOverride,
  });

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (event: string, data: unknown): void => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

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

    for await (const ev of stream) {
      if (ev.type === "text") {
        textOut += ev.delta;
        send("text", { delta: ev.delta });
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
        const status: "ok" | "ok_estimated_tokens" =
          inputTokens != null && outputTokens != null ? "ok" : "ok_estimated_tokens";
        const inTok = inputTokens ?? estimateInputTokens(messages);
        const outTok = outputTokens ?? estimateTokens(ev.response.text || textOut);
        const costUsd = computeCostUsd(decision.modelId, inTok, outTok);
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
          text: ev.response.text || textOut,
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
