import { logger } from "./logger";

/**
 * AgentXClient — thin HTTP wrapper around Agent X (artifacts/agent-x).
 *
 * Agent X is the project's single chokepoint for every LLM call: it owns
 * routing, provider selection, tool/function calling, metering, and the
 * one row written to ai_usage_events per call (including failures).
 *
 * This module exposes the SAME `runTask` / `embed` surface api-server's
 * callers used to talk to the in-process gateway, so claude.ts and
 * orchestrator.ts didn't need to change. Switching a task to a different
 * model now happens entirely in Agent X (artifacts/agent-x/src/lib/router.ts).
 */

export type TaskType =
  | "course.plan"
  | "course.module"
  | "course.review"
  | "course.refine"
  | "block.rewrite"
  | "agent.classify"
  | "agent.intake"
  | "image.generate"
  | "embed";

export interface RouteDecision {
  provider: string;
  modelId: string;
  route: "explicit" | "rule" | "embedding";
  taskType: TaskType;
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

interface AgentXChatResponse {
  text: string;
  toolCalls: Array<{ id: string; name: string; arguments: string }>;
  finishReason: string | null;
  decision: RouteDecision;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  status: "ok" | "ok_estimated_tokens";
}

interface AgentXEmbedResponse {
  vector: number[];
  dimension: number;
  decision: RouteDecision;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  status: string;
}

function getBaseUrl(): string {
  // Default to the in-Replit local Agent X port (9000) with the /agent-x
  // prefix the artifact serves itself under. Override with AGENT_X_BASE_URL
  // when running on a host where Agent X lives at a different URL.
  return (process.env.AGENT_X_BASE_URL ?? "http://127.0.0.1:9000/agent-x").replace(/\/+$/, "");
}

function getInternalToken(): string {
  return (process.env.AGENT_X_INTERNAL_TOKEN ?? "").trim();
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const url = `${getBaseUrl()}${path}`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getInternalToken();
  if (token) headers["x-agent-x-token"] = token;

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      // 5-minute ceiling matches the longest module-content generation we
      // see today; tune up if a future task type needs more wall time.
      signal: AbortSignal.timeout(300_000),
    });
  } catch (err) {
    throw new Error(
      `Agent X request to ${path} failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Agent X ${path} → ${resp.status}: ${text.slice(0, 500)}`);
  }
  return (await resp.json()) as T;
}

/**
 * Run an LLM task through Agent X. Routing, provider call, metering, and
 * the ai_usage_events row all happen on the gateway side. This wrapper
 * returns the same shape the in-process gateway used to return so the
 * existing claude.ts wrappers and orchestrator code keep working.
 */
export async function runTask(opts: RunTaskOptions): Promise<RunTaskResult> {
  try {
    const resp = await postJson<AgentXChatResponse>("/v1/chat", {
      taskType: opts.taskType,
      userId: opts.userId,
      courseId: opts.courseId,
      system: opts.input.system,
      user: opts.input.user,
      maxTokens: opts.input.maxTokens,
      modelOverride: opts.modelOverride,
    });
    return {
      text: resp.text,
      decision: resp.decision,
      inputTokens: resp.inputTokens,
      outputTokens: resp.outputTokens,
      costUsd: resp.costUsd,
      latencyMs: resp.latencyMs,
      status: resp.status,
    };
  } catch (err) {
    logger.error({ err, taskType: opts.taskType }, "Agent X runTask failed");
    throw err;
  }
}

/**
 * Embed text through Agent X. Today this is the local hash embedder; if
 * Agent X swaps to a real embedding provider the call shape stays the same.
 */
export async function embed(
  text: string,
  opts: { userId: string; courseId?: string },
): Promise<number[]> {
  try {
    const resp = await postJson<AgentXEmbedResponse>("/v1/embed", {
      text,
      userId: opts.userId,
      courseId: opts.courseId,
    });
    return resp.vector;
  } catch (err) {
    logger.error({ err }, "Agent X embed failed");
    throw err;
  }
}

/** Read-only routing snapshot — surfaced by the admin panel. */
export interface RoutingSnapshot {
  rules: Array<{ taskType: TaskType; provider: string; modelId: string }>;
  resolution: string[];
  providers: string[];
  pricing: Array<{
    provider: string;
    modelId: string;
    inputPer1M: number;
    outputPer1M: number;
  }>;
}

export async function fetchRoutingSnapshot(): Promise<RoutingSnapshot> {
  const url = `${getBaseUrl()}/v1/routing`;
  const resp = await fetch(url, {
    method: "GET",
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) {
    throw new Error(`Agent X /v1/routing → ${resp.status}`);
  }
  return (await resp.json()) as RoutingSnapshot;
}
