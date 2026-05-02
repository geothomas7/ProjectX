import Anthropic from "@anthropic-ai/sdk";
import { db, aiUsageEventsTable } from "@workspace/db";
import { logger } from "./logger";
import { route, type TaskType, type RouteDecision } from "./aiRouter";
import { computeCostUsd } from "./aiPricing";
import { localEmbed } from "./aiEmbedding";

/**
 * The AI gateway is the single chokepoint for every AI call in the server.
 * Callers pass a logical task type + payload; the gateway routes, calls
 * the provider, measures token use + latency, computes USD cost from our
 * own price table, and writes one row to ai_usage_events per call —
 * including failures. Logging is best-effort and never blocks the caller.
 *
 * To add a new provider: add a branch in `callProvider` and a price row
 * in aiPricing.ts. To switch a task to a different model: edit
 * TASK_TYPE_RULES in aiRouter.ts. Callers never see model ids.
 */

let cachedAnthropic: Anthropic | null = null;
function getAnthropic(): Anthropic {
  if (cachedAnthropic) return cachedAnthropic;
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new Error(
      "ANTHROPIC_API_KEY is required for this AI task. Add it via Replit Secrets to enable course generation.",
    );
  }
  cachedAnthropic = new Anthropic({ apiKey: key });
  return cachedAnthropic;
}

export interface RunTaskInput {
  system?: string;
  user: string;
  maxTokens?: number;
}

export interface RunTaskOptions {
  taskType: TaskType;
  input: RunTaskInput;
  userId: string;
  courseId?: string;
  modelOverride?: { provider: string; modelId: string };
}

export interface RunTaskResult {
  text: string;
  decision: RouteDecision;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  status: "ok" | "ok_estimated_tokens";
}

/** Approximate token count when a provider doesn't return one. ~4 chars/token. */
function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

async function callProvider(decision: RouteDecision, input: RunTaskInput): Promise<{
  text: string;
  inputTokens: number | null;
  outputTokens: number | null;
}> {
  if (decision.provider === "anthropic") {
    const client = getAnthropic();
    const resp = await client.messages.create({
      model: decision.modelId,
      max_tokens: input.maxTokens ?? 4096,
      system: input.system,
      messages: [{ role: "user", content: input.user }],
    });
    const text = resp.content[0]?.type === "text" ? resp.content[0].text : "";
    return {
      text,
      inputTokens: resp.usage?.input_tokens ?? null,
      outputTokens: resp.usage?.output_tokens ?? null,
    };
  }
  throw new Error(`No provider implementation for ${decision.provider}`);
}

async function logUsage(row: {
  userId: string;
  courseId?: string;
  taskType: TaskType;
  decision: RouteDecision;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  status: string;
  errorCode?: string;
  kind?: string;
}): Promise<void> {
  try {
    await db.insert(aiUsageEventsTable).values({
      userId: row.userId,
      courseId: row.courseId,
      taskType: row.taskType,
      route: row.decision.route,
      provider: row.decision.provider,
      modelId: row.decision.modelId,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      costUsd: row.costUsd,
      latencyMs: row.latencyMs,
      status: row.status,
      errorCode: row.errorCode,
      kind: row.kind,
    });
  } catch (err) {
    logger.warn({ err }, "ai_usage_events insert failed (non-fatal)");
  }
}

/** Map a task type to the legacy `kind` bucket used by billing.ts quotas. */
function legacyKindFor(t: TaskType): string {
  switch (t) {
    case "course.plan": return "generate";
    case "course.module": return "generate";
    case "course.review": return "review";
    case "course.refine": return "refine";
    case "block.rewrite": return "generate";
    case "agent.classify": return "refine";
    case "embed": return "generate";
  }
}

/**
 * Run an LLM task through the gateway. All routing, metering, and
 * usage logging happens here. Throws if the provider call fails (and
 * still writes an `error` row to ai_usage_events).
 */
export async function runTask(opts: RunTaskOptions): Promise<RunTaskResult> {
  const decision = await route({
    taskType: opts.taskType,
    prompt: opts.input.user,
    modelOverride: opts.modelOverride,
  });
  const started = Date.now();
  try {
    const { text, inputTokens, outputTokens } = await callProvider(decision, opts.input);
    const latencyMs = Date.now() - started;
    const status: "ok" | "ok_estimated_tokens" =
      inputTokens != null && outputTokens != null ? "ok" : "ok_estimated_tokens";
    const inTok = inputTokens ?? estimateTokens((opts.input.system ?? "") + opts.input.user);
    const outTok = outputTokens ?? estimateTokens(text);
    const costUsd = computeCostUsd(decision.modelId, inTok, outTok);
    await logUsage({
      userId: opts.userId,
      courseId: opts.courseId,
      taskType: opts.taskType,
      decision,
      inputTokens: inTok,
      outputTokens: outTok,
      costUsd,
      latencyMs,
      status,
      kind: legacyKindFor(opts.taskType),
    });
    return { text, decision, inputTokens: inTok, outputTokens: outTok, costUsd, latencyMs, status };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const errorCode = err instanceof Error ? err.message.slice(0, 200) : "unknown";
    await logUsage({
      userId: opts.userId,
      courseId: opts.courseId,
      taskType: opts.taskType,
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs,
      status: "error",
      errorCode,
      kind: legacyKindFor(opts.taskType),
    });
    throw err;
  }
}

/**
 * Embed text through the gateway so embedding calls are also metered.
 * Today the embedder is the local hash; swap to a real provider in
 * aiEmbedding.ts and the metering / pricing here picks it up automatically.
 */
export async function embed(text: string, opts: { userId: string; courseId?: string }): Promise<number[]> {
  const decision = await route({ taskType: "embed" });
  const started = Date.now();
  const vec = localEmbed(text);
  const latencyMs = Date.now() - started;
  const inTok = estimateTokens(text);
  await logUsage({
    userId: opts.userId,
    courseId: opts.courseId,
    taskType: "embed",
    decision,
    inputTokens: inTok,
    outputTokens: 0,
    costUsd: computeCostUsd(decision.modelId, inTok, 0),
    latencyMs,
    status: "ok",
    kind: legacyKindFor("embed"),
  });
  return vec;
}
