import { route, type TaskType } from "../router";
import { getProvider } from "../providers";
import type { ChatMessage } from "../providers";
import { logUsage } from "../usage";
import { computeCostUsd } from "../pricing";
import { logger } from "../logger";
import {
  REFINE_PLAN_PROMPT,
  REVIEW_PROMPT,
  REWRITE_BLOCK_PROMPT,
  briefSystemPrefix,
  extractJson,
  parseClarifyingQuestion,
} from "./prompts";
import { withSafetyPreamble, checkInput, checkOutput } from "../safety";

/**
 * In-process wrappers around the LLM tasks the orchestrator's tools call.
 *
 * Each wrapper resolves a task to a provider+model via route(), runs the
 * non-streaming chat call directly through getProvider() (no HTTP self-call
 * back into Agent X), and writes one ai_usage_events row — success or
 * failure. This is the same observability you'd get from /v1/chat, just
 * inlined for orchestrator use.
 */

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function totalCharsIn(messages: ChatMessage[]): number {
  return messages.reduce((acc, m) => acc + (m.content?.length ?? 0), 0);
}

function estimateInputTokens(messages: ChatMessage[]): number {
  return Math.max(1, Math.ceil(totalCharsIn(messages) / 4));
}

/**
 * Thrown by an internal task call when checkOutput refuses the model's
 * response. Carries the structured refusal payload so the orchestrator
 * can surface it as a friendly message instead of an opaque 500.
 */
export class SafetyRefusalError extends Error {
  constructor(public readonly reason: string, public readonly userMessage: string) {
    super(`safety_refusal:${reason}`);
    this.name = "SafetyRefusalError";
  }
}

interface RunInternalOpts {
  taskType: TaskType;
  system: string;
  user: string;
  maxTokens: number;
  userId: string;
  courseId?: string;
  /**
   * Extra text fields that originated from the user (uploaded source
   * docs, course outline pasted from a brief, etc.). Scanned for
   * prompt injection alongside `user` so PDFs / source materials
   * can't smuggle override instructions through tool-invoked calls.
   */
  sourceTexts?: string[];
}

/** One LLM call + usage logging. Returns the raw text. */
export async function runInternalTask(opts: RunInternalOpts): Promise<string> {
  const decision = await route({ taskType: opts.taskType });
  const messages: ChatMessage[] = [
    { role: "system", content: withSafetyPreamble(opts.system) },
    { role: "user", content: opts.user },
  ];
  const started = Date.now();
  try {
    // SAFETY: same input gate as /v1/chat. Without this, tool-invoked
    // model calls (plan, refine, rewrite, review, etc.) would be a
    // documented bypass around the on-topic / prompt-injection checks.
    const inDec = await checkInput({
      userText: opts.user,
      sourceTexts: opts.sourceTexts,
    });
    if (inDec.blocked) {
      await logUsage({
        userId: opts.userId,
        courseId: opts.courseId,
        taskType: decision.taskType,
        decision,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: Date.now() - started,
        status: "blocked_input",
        errorCode: `${inDec.reason}:${inDec.detail ?? ""}`.slice(0, 200),
      });
      throw new SafetyRefusalError(inDec.reason ?? "unsafe_input", inDec.userMessage ?? "");
    }
    const provider = getProvider(decision.provider);
    const result = await provider.chat({
      modelId: decision.modelId,
      messages,
      maxTokens: opts.maxTokens,
    });
    const latencyMs = Date.now() - started;
    const status: "ok" | "ok_estimated_tokens" =
      result.inputTokens != null && result.outputTokens != null ? "ok" : "ok_estimated_tokens";
    const inTok = result.inputTokens ?? estimateInputTokens(messages);
    const outTok = result.outputTokens ?? estimateTokens(result.text);

    // Output moderation + system-prompt-leak check on every internal call
    // — orchestrator-driven LLM output is rendered to users just like a
    // direct chat reply, so it gets the same safety gate.
    const outDec = await checkOutput({ text: result.text });
    if (outDec.blocked) {
      await logUsage({
        userId: opts.userId,
        courseId: opts.courseId,
        taskType: decision.taskType,
        decision,
        inputTokens: inTok,
        outputTokens: outTok,
        costUsd: computeCostUsd(decision.modelId, inTok, outTok),
        latencyMs,
        status: "blocked_output",
        errorCode: `${outDec.reason}:${outDec.detail ?? ""}`.slice(0, 200),
      });
      throw new SafetyRefusalError(outDec.reason ?? "unsafe_output", outDec.userMessage ?? "");
    }

    await logUsage({
      userId: opts.userId,
      courseId: opts.courseId,
      taskType: decision.taskType,
      decision,
      inputTokens: inTok,
      outputTokens: outTok,
      costUsd: computeCostUsd(decision.modelId, inTok, outTok),
      latencyMs,
      status,
    });
    return result.text;
  } catch (err) {
    // SafetyRefusalError already wrote a `blocked_output` row above —
    // rethrow without writing another `error` row so the admin Errors
    // view doesn't double-count it.
    if (err instanceof SafetyRefusalError) throw err;
    const latencyMs = Date.now() - started;
    const errorCode = err instanceof Error ? err.message.slice(0, 200) : "unknown";
    await logUsage({
      userId: opts.userId,
      courseId: opts.courseId,
      taskType: decision.taskType,
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs,
      status: "error",
      errorCode,
    });
    logger.error({ err, taskType: opts.taskType }, "internal LLM call failed");
    throw err;
  }
}

// =============================================================================
// course.refine — refine plan
// =============================================================================

export interface RefinedPlanData {
  title: string;
  description: string;
  learningOutcomes: string[];
  modules: { title: string; objective: string; pages: { title: string; description: string }[] }[];
  recommendedTone: string;
  assistantMessage: string;
}

export type RefineCoursePlanWrapped =
  | { kind: "result"; refined: RefinedPlanData }
  | { kind: "clarifying_question"; question: string; options: string[] | null; assistantMessage: string };

export async function refineCoursePlan(opts: {
  courseBrief: Record<string, unknown>;
  currentPlan: {
    title: string;
    description: string;
    learningOutcomes: string[];
    modules: { title: string; objective: string; pages: { title: string }[] }[];
    recommendedTone: string;
  };
  message: string;
  thread: { role: string; content: string }[];
  userId: string;
  courseId: string;
}): Promise<RefineCoursePlanWrapped> {
  const threadStr = opts.thread.length
    ? `PRIOR THREAD:\n${opts.thread.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join("\n")}\n\n`
    : "";
  const userMsg = `${threadStr}CURRENT PLAN:\n${JSON.stringify(opts.currentPlan, null, 2)}\n\nUSER MESSAGE: ${opts.message}`;

  const text = await runInternalTask({
    taskType: "course.refine",
    system: REFINE_PLAN_PROMPT + briefSystemPrefix(opts.courseBrief),
    user: userMsg,
    maxTokens: 4096,
    userId: opts.userId,
    courseId: opts.courseId,
  });

  const parsed = extractJson(text) as Record<string, unknown>;
  const clarifying = parseClarifyingQuestion(parsed.clarifying_question);
  const assistantMessage =
    (parsed.assistant_message as string) ||
    (clarifying ? "I need a bit more info before I change the plan." : "Plan updated.");
  if (clarifying) {
    return {
      kind: "clarifying_question",
      question: clarifying.question,
      options: clarifying.options,
      assistantMessage,
    };
  }
  const refined: RefinedPlanData = {
    title: (parsed.title as string) || opts.currentPlan.title,
    description: (parsed.description as string) || opts.currentPlan.description,
    learningOutcomes: (parsed.learning_outcomes as string[]) || opts.currentPlan.learningOutcomes,
    modules: (parsed.modules as RefinedPlanData["modules"]) || opts.currentPlan.modules,
    recommendedTone: (parsed.recommended_tone as string) || opts.currentPlan.recommendedTone,
    assistantMessage,
  };
  return { kind: "result", refined };
}

// =============================================================================
// course.review
// =============================================================================

export async function generateQualityReview(opts: {
  courseBrief: Record<string, unknown>;
  outcomes: string[];
  content: unknown[];
  userId: string;
  courseId: string;
}): Promise<Record<string, unknown>> {
  const userMsg = `LEARNING OUTCOMES: ${opts.outcomes.join("; ")}
FULL COURSE CONTENT: ${JSON.stringify(opts.content).slice(0, 10000)}`;
  const text = await runInternalTask({
    taskType: "course.review",
    system: REVIEW_PROMPT + briefSystemPrefix(opts.courseBrief),
    user: userMsg,
    maxTokens: 4096,
    userId: opts.userId,
    courseId: opts.courseId,
  });
  return extractJson(text) as Record<string, unknown>;
}

// =============================================================================
// block.rewrite
// =============================================================================

export type RewriteBlockResult =
  | { kind: "result"; content: Record<string, unknown> }
  | { kind: "clarifying_question"; question: string; options: string[] | null };

export async function rewriteBlock(opts: {
  block: { type: string; content: Record<string, unknown> };
  instruction: string;
  userId: string;
  courseId: string;
}): Promise<RewriteBlockResult> {
  const userMsg = `BLOCK TYPE: ${opts.block.type}
CURRENT CONTENT JSON:
${JSON.stringify(opts.block.content, null, 2)}

INSTRUCTION: ${opts.instruction}`;

  const text = await runInternalTask({
    taskType: "block.rewrite",
    system: REWRITE_BLOCK_PROMPT,
    user: userMsg,
    maxTokens: 1024,
    userId: opts.userId,
    courseId: opts.courseId,
  });

  const parsed = extractJson(text) as Record<string, unknown>;
  const clarifying = parseClarifyingQuestion(parsed.clarifying_question);
  if (clarifying) {
    return { kind: "clarifying_question", question: clarifying.question, options: clarifying.options };
  }
  if (parsed.content && typeof parsed.content === "object") {
    return { kind: "result", content: parsed.content as Record<string, unknown> };
  }
  // Legacy fallback: treat the parsed object as content if it shares any
  // key with the input shape — guards against malformed clarifications
  // being silently persisted as content.
  const inputKeys = Object.keys(opts.block.content ?? {});
  const sharesKey = inputKeys.some((k) => Object.prototype.hasOwnProperty.call(parsed, k));
  if (sharesKey) {
    return { kind: "result", content: parsed };
  }
  throw new Error("AI rewrite returned an unrecognised payload shape");
}
