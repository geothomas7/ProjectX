import { db, coursesTable, modulesTable, pagesTable, courseMessagesTable } from "@workspace/db";
import { and, asc, eq } from "drizzle-orm";
import { route } from "../router";
import { getProvider } from "../providers";
import type { ChatMessage } from "../providers";
import { logUsage } from "../usage";
import { computeCostUsd } from "../pricing";
import { logger } from "../logger";
import { TOOL_DEFINITIONS, executeTool, type ToolOutcome } from "./tools";
import { withSafetyPreamble, checkInput, checkOutput, maybeFlagUser } from "../safety";
import { SafetyRefusalError } from "./wrappers";

/**
 * Agent X orchestrator (Task #72).
 *
 * One model call per turn:
 *   1. Build the system prompt with a compact course outline (so the model
 *      can pass real pageId / moduleId values into add_quiz_block).
 *   2. Replay the chat thread + the new user message.
 *   3. Call the orchestrator model (agent.classify → Haiku) with all 5
 *      tools attached.
 *   4. If the model emits a tool call, dispatch it to executeTool() and
 *      surface the outcome. If it emits plain text, surface it as a
 *      `message` reply (intent ask_question, or request_export when the
 *      reply mentions publishing keywords).
 *
 * Persists ONE user turn and ONE assistant turn to course_messages with
 * the resolved intent + an open-shape resultMetadata payload — same shape
 * the api-server orchestrator wrote, so the chat panel renders unchanged.
 */

export type AgentSurface = "plan" | "editor" | "review";

export interface AgentTurnContext {
  surface?: AgentSurface;
  selectedBlockId?: string | null;
  selectedPageId?: string | null;
}

export interface AgentTurnInput {
  courseId: string;
  userId: string;
  message: string;
  context?: AgentTurnContext;
}

export type AgentIntent =
  | "modify_plan"
  | "generate_content"
  | "edit_specific_block"
  | "ask_question"
  | "run_review"
  | "request_export"
  | "ambiguous";

export type AgentTurnResult =
  | {
      type: "clarifying_question";
      intent: AgentIntent;
      question: string;
      options: string[] | null;
      assistantMessage: string;
    }
  | {
      type: "task_routed";
      intent: AgentIntent;
      assistantMessage: string;
      metadata: Record<string, unknown>;
    }
  | {
      type: "message";
      intent: AgentIntent;
      assistantMessage: string;
      metadata: Record<string, unknown>;
    };

/** SSE event envelopes the route writes; the api-server proxy parses these. */
export type OrchestratorEvent =
  | { event: "tool_call"; data: { name: string; arguments: string } }
  | { event: "task_routed"; data: { intent: string; metadata: Record<string, unknown> } }
  | { event: "clarifying_question"; data: { intent: string; question: string; options: string[] | null } }
  | { event: "message"; data: { intent: string; metadata: Record<string, unknown> } }
  | { event: "error"; data: { message: string } }
  | { event: "done"; data: AgentTurnResult };

const ORCHESTRATOR_SYSTEM = `You are the course-builder assistant. Your job is to look at one user message and decide which of your tools (if any) to call.

Available tools:
  - refine_plan(instruction): change the outline — add/remove modules, reword titles, change tone, refine outcomes.
  - rewrite_block(instruction): rewrite the currently selected content block. Requires a selected block in CONTEXT.
  - add_quiz_block(pageId, question, options, correctIndex, explanation): append a quiz to a specific page.
  - run_quality_review(): run a quality review and store the score.
  - ask_clarifying_question(question, options?): ask ONE short question when the request is ambiguous OR a required argument is missing (e.g. no selected block for rewrite_block).

Plain-text response (no tool call) is allowed for two cases:
  - The user is asking how to do something the orchestrator cannot do directly (export, publish, share-link, SCORM, download). Reply with a friendly one-line guidance.
  - The user is making smalltalk or asking a meta question. Briefly steer them to one of the actions you CAN take.

Rules:
  - Never call more than one tool per turn.
  - For rewrite_block, you MUST first verify CONTEXT.selectedBlockId is set; if it's null, call ask_clarifying_question instead.
  - For add_quiz_block, prefer CONTEXT.selectedPageId; if missing, ask_clarifying_question with chip options listing available pages.
  - Pass the user's instruction VERBATIM into refine_plan / rewrite_block — don't paraphrase.
  - Don't echo tool output back as text; the system surfaces it for you.`;

/** Heuristic: does this assistant text look like publish/export guidance? */
function requestExportHinted(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("publish") ||
    t.includes("export") ||
    t.includes("download") ||
    t.includes("scorm") ||
    t.includes("share link") ||
    t.includes("share-link")
  );
}

/**
 * Heuristic: is the user asking us to generate the actual lesson content
 * (the per-page blocks)? The orchestrator can't do this directly — Task
 * #72's tool surface intentionally omits it; the dedicated
 * `/courses/:id/generate` endpoint owns that flow. We surface a
 * `generate_content` intent + redirect metadata so the chat panel can
 * deep-link to the Plan page where the user clicks "Generate".
 */
function generateContentHinted(userMessage: string): boolean {
  const t = userMessage.toLowerCase();
  return (
    /\b(generate|fill in|fill out|write|create|produce|build)\b/.test(t) &&
    /\b(content|pages?|blocks?|lessons?|module content|the rest|everything)\b/.test(t)
  );
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
function estimateInputTokens(messages: ChatMessage[]): number {
  const chars = messages.reduce((acc, m) => acc + (m.content?.length ?? 0), 0);
  return Math.max(1, Math.ceil(chars / 4));
}

/** Compact outline the model uses for pageId/moduleId references. */
async function buildCourseOutline(courseId: string): Promise<string> {
  const modules = await db
    .select()
    .from(modulesTable)
    .where(eq(modulesTable.courseId, courseId))
    .orderBy(asc(modulesTable.sortOrder));
  const out: string[] = [];
  for (const m of modules) {
    out.push(`MODULE ${m.id} — ${m.title}`);
    const pages = await db
      .select()
      .from(pagesTable)
      .where(eq(pagesTable.moduleId, m.id))
      .orderBy(asc(pagesTable.sortOrder));
    for (const p of pages) {
      out.push(`  PAGE ${p.id} — ${p.title}`);
    }
  }
  return out.length === 0 ? "(no modules yet)" : out.join("\n");
}

/** Persist the user + assistant turns for this orchestrator call. */
async function persistTurns(opts: {
  courseId: string;
  userMessage: string;
  result: AgentTurnResult;
}): Promise<void> {
  await db.insert(courseMessagesTable).values({
    courseId: opts.courseId,
    role: "user",
    content: opts.userMessage,
    kind: "chat",
    intent: opts.result.intent,
  });
  if (opts.result.type === "clarifying_question") {
    await db.insert(courseMessagesTable).values({
      courseId: opts.courseId,
      role: "assistant",
      content: opts.result.assistantMessage,
      kind: "clarifying_question",
      options: opts.result.options,
      intent: opts.result.intent,
      resultMetadata: { intent: opts.result.intent, action: "ask_clarification" },
    });
  } else {
    await db.insert(courseMessagesTable).values({
      courseId: opts.courseId,
      role: "assistant",
      content: opts.result.assistantMessage,
      kind: "chat",
      options: null,
      intent: opts.result.intent,
      resultMetadata: opts.result.metadata,
    });
  }
}

export type EmitFn = (ev: OrchestratorEvent) => void;

/** Public entry point — drives one turn end-to-end and emits SSE events. */
export async function runAgentTurn(input: AgentTurnInput, emit: EmitFn): Promise<AgentTurnResult> {
  // Validate course ownership up front so a malformed call doesn't write a
  // phantom row; matches the api-server check it replaces.
  const [course] = await db
    .select()
    .from(coursesTable)
    .where(and(eq(coursesTable.id, input.courseId), eq(coursesTable.userId, input.userId)));
  if (!course) throw new Error("Course not found");

  const outline = await buildCourseOutline(input.courseId);
  const ctxLines: string[] = [
    `SURFACE: ${input.context?.surface ?? "unknown"}`,
    `selectedBlockId: ${input.context?.selectedBlockId ?? "null"}`,
    `selectedPageId: ${input.context?.selectedPageId ?? "null"}`,
  ];

  // Replay the existing thread so the model has prior turns. We cap the
  // tail to the last 20 messages — enough for context, cheap to ship.
  const thread = await db
    .select()
    .from(courseMessagesTable)
    .where(eq(courseMessagesTable.courseId, input.courseId))
    .orderBy(asc(courseMessagesTable.createdAt));
  const tail = thread.slice(-20);

  const messages: ChatMessage[] = [
    {
      role: "system",
      content: withSafetyPreamble(`${ORCHESTRATOR_SYSTEM}

CONTEXT:
${ctxLines.join("\n")}

COURSE OUTLINE (use these IDs for add_quiz_block):
${outline}`),
    },
    ...tail.map<ChatMessage>((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    })),
    { role: "user", content: input.message },
  ];

  // Pre-call safety check on the user's message. If it trips the
  // off-topic classifier or an injection regex, surface a friendly
  // refusal as a normal `message` turn (intent="ambiguous" so the chat
  // panel renders it in the standard bubble — no special UI required).
  const inputDecision = await checkInput({ userText: input.message });
  if (inputDecision.blocked) {
    const refusal: AgentTurnResult = {
      type: "message",
      intent: "ambiguous",
      assistantMessage: inputDecision.userMessage ?? "I can't help with that request.",
      metadata: {
        intent: "ambiguous",
        action: "blocked",
        blocked: true,
        reason: inputDecision.reason,
        userMessage: inputDecision.userMessage,
      },
    };
    // Best-effort usage row for the admin Errors view. We log against
    // agent.classify since that's the model that *would* have run.
    await logUsage({
      userId: input.userId,
      courseId: input.courseId,
      taskType: "agent.classify",
      decision: { provider: "openrouter", modelId: "anthropic/claude-haiku-4.5", route: "rule", taskType: "agent.classify" },
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs: 0,
      status: "blocked_input",
      errorCode: `${inputDecision.reason}:${inputDecision.detail ?? ""}`.slice(0, 200),
    });
    void maybeFlagUser({ userId: input.userId, reason: inputDecision.reason ?? "blocked_input" });
    emit({ event: "message", data: { intent: refusal.intent, metadata: refusal.metadata } });
    await persistTurns({ courseId: input.courseId, userMessage: input.message, result: refusal });
    emit({ event: "done", data: refusal });
    return refusal;
  }

  // Route the orchestrator call itself (Haiku via agent.classify).
  const decision = await route({ taskType: "agent.classify" });
  const provider = getProvider(decision.provider);
  const started = Date.now();

  let outcome: ToolOutcome | null = null;
  let assistantText = "";

  try {
    const resp = await provider.chat({
      modelId: decision.modelId,
      messages,
      maxTokens: 1024,
      tools: TOOL_DEFINITIONS as unknown as { name: string; description?: string; parameters: Record<string, unknown> }[],
      toolChoice: "auto",
    });
    const latencyMs = Date.now() - started;
    const status: "ok" | "ok_estimated_tokens" =
      resp.inputTokens != null && resp.outputTokens != null ? "ok" : "ok_estimated_tokens";
    const inTok = resp.inputTokens ?? estimateInputTokens(messages);
    const outTok = resp.outputTokens ?? estimateTokens(resp.text);
    await logUsage({
      userId: input.userId,
      courseId: input.courseId,
      taskType: decision.taskType,
      decision,
      inputTokens: inTok,
      outputTokens: outTok,
      costUsd: computeCostUsd(decision.modelId, inTok, outTok),
      latencyMs,
      status,
    });

    assistantText = resp.text ?? "";
    // Output safety check on the orchestrator's plain-text reply (when
    // it didn't pick a tool). We DON'T re-check tool-call branches —
    // those don't surface model text directly; their result strings are
    // generated server-side from tool outcomes.
    if (resp.toolCalls.length === 0 && assistantText.length > 0) {
      const outDec = await checkOutput({ text: assistantText });
      if (outDec.blocked) {
        await logUsage({
          userId: input.userId,
          courseId: input.courseId,
          taskType: decision.taskType,
          decision,
          inputTokens: inTok,
          outputTokens: outTok,
          costUsd: 0,
          latencyMs,
          status: "blocked_output",
          errorCode: `${outDec.reason}:${outDec.detail ?? ""}`.slice(0, 200),
        });
        void maybeFlagUser({ userId: input.userId, reason: outDec.reason ?? "blocked_output" });
        // Replace the model's text with the safe refusal copy.
        assistantText = outDec.userMessage ?? "I can't share that response.";
      }
    }
    if (resp.toolCalls.length > 0) {
      const tc = resp.toolCalls[0];
      emit({ event: "tool_call", data: { name: tc.name, arguments: tc.arguments } });
      outcome = await executeTool(tc.name, tc.arguments, {
        courseId: input.courseId,
        userId: input.userId,
        selectedBlockId: input.context?.selectedBlockId ?? null,
        selectedPageId: input.context?.selectedPageId ?? null,
      });
    }
  } catch (err) {
    const latencyMs = Date.now() - started;
    // Distinguish a SafetyRefusalError (raised by an internal tool's
    // output check) from a real provider error so the user sees the
    // right copy.
    if (err instanceof SafetyRefusalError) {
      void maybeFlagUser({ userId: input.userId, reason: err.reason });
      const friendly = err.userMessage || "I can't share that response.";
      const result: AgentTurnResult = {
        type: "message",
        intent: "ambiguous",
        assistantMessage: friendly,
        metadata: {
          intent: "ambiguous",
          action: "blocked",
          blocked: true,
          reason: err.reason,
          userMessage: friendly,
        },
      };
      emit({ event: "message", data: { intent: result.intent, metadata: result.metadata } });
      await persistTurns({ courseId: input.courseId, userMessage: input.message, result });
      emit({ event: "done", data: result });
      return result;
    }
    const errorCode = err instanceof Error ? err.message.slice(0, 200) : "unknown";
    await logUsage({
      userId: input.userId,
      courseId: input.courseId,
      taskType: decision.taskType,
      decision,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs,
      status: "error",
      errorCode,
    });
    logger.error({ err, courseId: input.courseId }, "orchestrator call failed");
    const friendly = "I hit an error processing that — please try again in a moment.";
    emit({ event: "error", data: { message: friendly } });
    const result: AgentTurnResult = {
      type: "message",
      intent: "ambiguous",
      assistantMessage: friendly,
      metadata: { intent: "ambiguous", action: "error", error: errorCode },
    };
    await persistTurns({ courseId: input.courseId, userMessage: input.message, result });
    emit({ event: "done", data: result });
    return result;
  }

  let finalResult: AgentTurnResult;
  if (outcome) {
    if (outcome.type === "task_routed") {
      emit({ event: "task_routed", data: { intent: outcome.intent, metadata: outcome.metadata } });
      finalResult = {
        type: "task_routed",
        intent: outcome.intent,
        assistantMessage: outcome.assistantMessage,
        metadata: outcome.metadata,
      };
    } else if (outcome.type === "clarifying_question") {
      emit({
        event: "clarifying_question",
        data: { intent: outcome.intent, question: outcome.question, options: outcome.options },
      });
      finalResult = {
        type: "clarifying_question",
        intent: outcome.intent,
        question: outcome.question,
        options: outcome.options,
        assistantMessage: outcome.assistantMessage,
      };
    } else {
      emit({ event: "message", data: { intent: outcome.intent, metadata: outcome.metadata } });
      finalResult = {
        type: "message",
        intent: outcome.intent,
        assistantMessage: outcome.assistantMessage,
        metadata: outcome.metadata,
      };
    }
  } else {
    // Plain text reply — guidance, smalltalk, generate-content help, or
    // export help. We classify in priority order:
    //   1. generate_content (heuristic on the USER message — they're
    //      asking us to fill in lesson content, which the dedicated
    //      generate endpoint owns; we deep-link to /plan).
    //   2. request_export (heuristic on the ASSISTANT reply — when the
    //      model talks about publishing/exporting/SCORM).
    //   3. ask_question (default canned guidance).
    const fallback =
      "I can refine the plan, rewrite the selected block, add a quiz, or run a quality review. Tell me which.";
    const text = assistantText.trim().length > 0 ? assistantText.trim() : fallback;
    let intent: AgentIntent;
    let metadata: Record<string, unknown>;
    if (generateContentHinted(input.message)) {
      intent = "generate_content";
      const generateText =
        "To generate the lesson content, open the Plan page and click \"Generate course content\" — that runs the per-module content pipeline (which I can't do from chat).";
      // Override the model's text so the user always gets the actionable
      // redirect, even if the model's phrasing was vague.
      finalResult = {
        type: "message",
        intent,
        assistantMessage: generateText,
        metadata: {
          intent,
          action: "redirect_to_plan",
          planUrl: `/course/${input.courseId}/plan`,
        },
      };
      emit({ event: "message", data: { intent, metadata: finalResult.metadata } });
      await persistTurns({ courseId: input.courseId, userMessage: input.message, result: finalResult });
      emit({ event: "done", data: finalResult });
      return finalResult;
    } else if (requestExportHinted(text)) {
      intent = "request_export";
      metadata = {
        intent,
        action: "redirect_to_publish",
        publishUrl: `/course/${input.courseId}/publish`,
      };
    } else {
      intent = "ask_question";
      metadata = { intent: "ask_question", action: "canned_help" };
    }
    emit({ event: "message", data: { intent, metadata } });
    finalResult = { type: "message", intent, assistantMessage: text, metadata };
  }

  await persistTurns({ courseId: input.courseId, userMessage: input.message, result: finalResult });
  emit({ event: "done", data: finalResult });
  return finalResult;
}
