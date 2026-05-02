import { db, coursesTable, modulesTable, pagesTable, blocksTable, courseMessagesTable } from "@workspace/db";
import { and, asc, eq } from "drizzle-orm";
import {
  refineCoursePlan,
  rewriteBlock,
  generateQualityReview,
} from "../claude";
import { runTask } from "../aiGateway";
import {
  publishGenerationEvent,
  releaseGenerationLock,
  shouldAbort,
  clearAbort,
  tryAcquireGenerationLock,
} from "../generationEvents";
import { snapshotCourse } from "../snapshot";
import { logger } from "../logger";

/**
 * Unified agent orchestrator (Task #46).
 *
 * `runAgentTurn` is the single entry-point used by the universal chat panel.
 * For every user turn it:
 *   1. Classifies the message into one of the AgentIntent values via Haiku.
 *   2. Routes to the appropriate underlying wrapper (refine, rewrite, review…).
 *   3. Persists BOTH the user turn and the assistant turn to course_messages,
 *      tagged with the resolved intent and a structured `result_metadata` row
 *      so the chat UI can render rich "I refined the plan / I rewrote a block"
 *      summaries without re-running the model.
 *
 * The output is a tagged union with three branches the UI knows how to render:
 *   - clarifying_question — render answer chips (same component used elsewhere)
 *   - task_routed         — show the assistant message + a small "X happened" badge
 *   - message             — plain assistant reply (used for canned responses too)
 */

export type AgentIntent =
  | "modify_plan"
  | "generate_content"
  | "edit_specific_block"
  | "ask_question"
  | "run_review"
  | "request_export"
  | "ambiguous";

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

export type AgentTurnOutput =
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

/**
 * Haiku classifier prompt — kept short on purpose so the call stays cheap
 * and snappy. Returns ONLY a JSON object with `intent` (one of the enum
 * values below) and `reason` (one short sentence, kept for debugging).
 */
const CLASSIFIER_SYSTEM = `You are an intent classifier for a course-authoring chat agent.
The user message is one chat turn. Classify it into EXACTLY ONE of:
  - "modify_plan"        — change the outline, add/remove modules, reword titles, change tone, refine learning outcomes.
  - "generate_content"   — start or continue generating module content (full pages, blocks).
  - "edit_specific_block"— rewrite/improve the currently selected block (only valid when CONTEXT.selectedBlockId is set).
  - "ask_question"       — the user is asking the assistant a question, requesting an explanation, or chatting.
  - "run_review"         — run a quality review / health check on the course.
  - "request_export"     — publish, export, download, SCORM, share-link, embed.
  - "ambiguous"          — the request is unclear; we should ask one clarifying question.

Return ONLY valid JSON, no commentary, no markdown:
  { "intent": "<one of the above>", "reason": "<one short sentence>" }`;

interface ClassifierResult {
  intent: AgentIntent;
  reason: string;
}

const VALID_INTENTS: ReadonlySet<AgentIntent> = new Set([
  "modify_plan",
  "generate_content",
  "edit_specific_block",
  "ask_question",
  "run_review",
  "request_export",
  "ambiguous",
]);

async function classifyIntent(opts: {
  message: string;
  userId: string;
  courseId: string;
  context?: AgentTurnContext;
}): Promise<ClassifierResult> {
  const ctxLines: string[] = [];
  ctxLines.push(`SURFACE: ${opts.context?.surface ?? "unknown"}`);
  ctxLines.push(`selectedBlockId: ${opts.context?.selectedBlockId ?? "null"}`);
  ctxLines.push(`selectedPageId: ${opts.context?.selectedPageId ?? "null"}`);

  try {
    const result = await runTask({
      taskType: "agent.classify",
      userId: opts.userId,
      courseId: opts.courseId,
      input: {
        system: CLASSIFIER_SYSTEM,
        user: `CONTEXT:\n${ctxLines.join("\n")}\n\nUSER MESSAGE: ${opts.message}`,
        maxTokens: 128,
      },
    });
    const match = result.text.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("classifier returned no JSON");
    const parsed = JSON.parse(match[0]) as { intent?: string; reason?: string };
    const raw = (parsed.intent ?? "").toString();
    const intent: AgentIntent = VALID_INTENTS.has(raw as AgentIntent)
      ? (raw as AgentIntent)
      : "ambiguous";
    return { intent, reason: typeof parsed.reason === "string" ? parsed.reason : "" };
  } catch (err) {
    // If the classifier itself fails (network, parse, quota), default to
    // ambiguous so the user gets a clarifying prompt instead of a 500.
    logger.warn({ err, message: opts.message.slice(0, 200) }, "agent.classify failed; defaulting to ambiguous");
    return { intent: "ambiguous", reason: "classifier-error" };
  }
}

/** Persist the user + assistant turns for this orchestrator call. */
async function persistTurns(opts: {
  courseId: string;
  userMessage: string;
  intent: AgentIntent;
  assistant: { content: string; kind: string; options: string[] | null; metadata: Record<string, unknown> | null };
}): Promise<void> {
  await db.insert(courseMessagesTable).values({
    courseId: opts.courseId,
    role: "user",
    content: opts.userMessage,
    kind: "chat",
    intent: opts.intent,
  });
  await db.insert(courseMessagesTable).values({
    courseId: opts.courseId,
    role: "assistant",
    content: opts.assistant.content,
    kind: opts.assistant.kind,
    options: opts.assistant.options,
    intent: opts.intent,
    resultMetadata: opts.assistant.metadata,
  });
}

// =============================================================================
// Intent handlers
// =============================================================================

/** Reuse the same wrapper /refine-plan calls so behaviour stays identical. */
async function handleModifyPlan(input: AgentTurnInput): Promise<AgentTurnOutput> {
  const { courseId, userId, message } = input;
  const [course] = await db.select().from(coursesTable).where(eq(coursesTable.id, courseId));
  if (!course) throw new Error("Course not found");

  const brief = course.courseBrief as Record<string, unknown>;
  const modulesCur = await db.select().from(modulesTable).where(eq(modulesTable.courseId, courseId)).orderBy(asc(modulesTable.sortOrder));
  const modulesWithPages = await Promise.all(
    modulesCur.map(async (m) => {
      const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder));
      return { title: m.title, objective: m.objective || "", pages: pages.map((p) => ({ title: p.title, description: "" })) };
    }),
  );

  const thread = await db.select().from(courseMessagesTable).where(eq(courseMessagesTable.courseId, courseId)).orderBy(asc(courseMessagesTable.createdAt));

  const refineResult = await refineCoursePlan({
    courseBrief: brief,
    currentPlan: {
      title: course.title,
      description: course.description || "",
      learningOutcomes: (brief.learningOutcomes as string[]) || [],
      modules: modulesWithPages,
      recommendedTone: (brief.recommendedTone as string) || "professional",
    },
    message,
    thread: thread.map((t) => ({ role: t.role, content: t.content })),
    userId,
    courseId,
  });

  if (refineResult.kind === "clarifying_question") {
    await persistTurns({
      courseId,
      userMessage: message,
      intent: "modify_plan",
      assistant: {
        content: refineResult.question,
        kind: "clarifying_question",
        options: refineResult.options,
        metadata: { intent: "modify_plan", action: "ask_clarification" },
      },
    });
    await db.update(coursesTable)
      .set({ pendingClarifyingQuestion: refineResult.question, pendingClarifyingOptions: refineResult.options })
      .where(eq(coursesTable.id, courseId));
    return {
      type: "clarifying_question",
      intent: "modify_plan",
      question: refineResult.question,
      options: refineResult.options,
      assistantMessage: refineResult.assistantMessage,
    };
  }

  const refined = refineResult.refined;
  const newBrief = {
    ...brief,
    title: refined.title,
    description: refined.description,
    learningOutcomes: refined.learningOutcomes,
    recommendedTone: refined.recommendedTone,
  };
  await db.update(coursesTable)
    .set({ title: refined.title, description: refined.description, courseBrief: newBrief, pendingClarifyingQuestion: null, pendingClarifyingOptions: null })
    .where(eq(coursesTable.id, courseId));
  await db.delete(modulesTable).where(eq(modulesTable.courseId, courseId));
  for (let i = 0; i < refined.modules.length; i++) {
    const m = refined.modules[i];
    const [createdMod] = await db.insert(modulesTable)
      .values({ courseId, title: m.title, objective: m.objective, sortOrder: i, status: "queued" })
      .returning();
    for (let j = 0; j < m.pages.length; j++) {
      await db.insert(pagesTable).values({ moduleId: createdMod.id, title: m.pages[j].title, sortOrder: j });
    }
  }
  await snapshotCourse({ courseId, userId, label: "Plan refined via chat" });

  const metadata = {
    intent: "modify_plan" as const,
    action: "refined_plan",
    moduleCount: refined.modules.length,
    title: refined.title,
  };
  await persistTurns({
    courseId,
    userMessage: message,
    intent: "modify_plan",
    assistant: { content: refined.assistantMessage, kind: "chat", options: null, metadata },
  });

  return {
    type: "task_routed",
    intent: "modify_plan",
    assistantMessage: refined.assistantMessage,
    metadata,
  };
}

/**
 * Edit the currently-selected block. Falls back to clarifying_question when
 * the user is in a surface without a selection (we can't guess which block).
 */
async function handleEditBlock(input: AgentTurnInput): Promise<AgentTurnOutput> {
  const blockId = input.context?.selectedBlockId ?? null;
  if (!blockId) {
    const question = "Which block would you like me to edit? Click a block in the editor first, then send your request.";
    await persistTurns({
      courseId: input.courseId,
      userMessage: input.message,
      intent: "edit_specific_block",
      assistant: {
        content: question,
        kind: "clarifying_question",
        options: null,
        metadata: { intent: "edit_specific_block", action: "ask_for_selection" },
      },
    });
    return {
      type: "clarifying_question",
      intent: "edit_specific_block",
      question,
      options: null,
      assistantMessage: question,
    };
  }

  // Look up the block and verify it actually belongs to this course
  // (block -> page -> module -> course). Without this join a caller
  // who knew any block UUID could rewrite content in courses they don't
  // own — classic IDOR. The courseId is already authorised by the route
  // guard upstream.
  const [blockRow] = await db
    .select({ block: blocksTable, courseId: modulesTable.courseId })
    .from(blocksTable)
    .innerJoin(pagesTable, eq(pagesTable.id, blocksTable.pageId))
    .innerJoin(modulesTable, eq(modulesTable.id, pagesTable.moduleId))
    .where(eq(blocksTable.id, blockId));
  const block = blockRow?.block;
  if (!block || blockRow?.courseId !== input.courseId) {
    const msg = "I couldn't find that block in this course — it may have been deleted or belongs elsewhere. Pick another block and try again.";
    await persistTurns({
      courseId: input.courseId,
      userMessage: input.message,
      intent: "edit_specific_block",
      assistant: { content: msg, kind: "chat", options: null, metadata: { intent: "edit_specific_block", action: "block_missing" } },
    });
    return { type: "message", intent: "edit_specific_block", assistantMessage: msg, metadata: { action: "block_missing" } };
  }

  const result = await rewriteBlock({
    block: { type: block.type, content: block.content as Record<string, unknown> },
    instruction: input.message,
    userId: input.userId,
    courseId: input.courseId,
  });

  if (result.kind === "clarifying_question") {
    await persistTurns({
      courseId: input.courseId,
      userMessage: input.message,
      intent: "edit_specific_block",
      assistant: {
        content: result.question,
        kind: "clarifying_question",
        options: result.options,
        metadata: { intent: "edit_specific_block", action: "ask_clarification", blockId },
      },
    });
    return {
      type: "clarifying_question",
      intent: "edit_specific_block",
      question: result.question,
      options: result.options,
      assistantMessage: result.question,
    };
  }

  await db.update(blocksTable).set({ content: result.content }).where(eq(blocksTable.id, blockId));
  void snapshotCourse({ courseId: input.courseId, userId: input.userId, label: "Block rewritten via chat" });

  const summary = `Updated the ${block.type} block.`;
  const metadata = {
    intent: "edit_specific_block" as const,
    action: "rewrote_block",
    blockId,
    blockType: block.type,
  };
  await persistTurns({
    courseId: input.courseId,
    userMessage: input.message,
    intent: "edit_specific_block",
    assistant: { content: summary, kind: "chat", options: null, metadata },
  });
  return { type: "task_routed", intent: "edit_specific_block", assistantMessage: summary, metadata };
}

/**
 * For generate_content, we don't (re-)run the heavy generation loop here —
 * the dedicated `/generate` and `/resume-generation` endpoints already own
 * the SSE channel and the lock. The orchestrator instead replies with a
 * friendly redirect telling the user where to go (or what already happened).
 *
 * This intentionally matches the spec's minimal-version fall-back: rather
 * than fork a second generation loop here, we steer the user to the existing
 * one which already has the full UX (per-page progress, cancel button, etc.).
 */
async function handleGenerateContent(input: AgentTurnInput): Promise<AgentTurnOutput> {
  const [course] = await db.select().from(coursesTable).where(eq(coursesTable.id, input.courseId));
  if (!course) throw new Error("Course not found");
  const inProgress = !tryAcquireGenerationLock(input.courseId);
  if (!inProgress) {
    // We were able to acquire it ourselves — release immediately, the user
    // hasn't actually started a generation; we just want to know if one was running.
    releaseGenerationLock(input.courseId);
  }
  const msg = inProgress
    ? "Content generation is already running. You can watch progress on the Generate page."
    : "Ready when you are — open the Plan page and click Approve & Build Course to start full content generation.";
  const metadata = {
    intent: "generate_content" as const,
    action: inProgress ? "redirect_to_generate" : "redirect_to_plan",
    inProgress,
    redirectUrl: inProgress ? `/course/${input.courseId}/generate` : `/course/${input.courseId}/plan`,
  };
  await persistTurns({
    courseId: input.courseId,
    userMessage: input.message,
    intent: "generate_content",
    assistant: { content: msg, kind: "chat", options: null, metadata },
  });
  return { type: "message", intent: "generate_content", assistantMessage: msg, metadata };
}

async function handleAskQuestion(input: AgentTurnInput): Promise<AgentTurnOutput> {
  // Ask-question is intentionally a thin canned reply for the minimal version.
  // We acknowledge the question and steer the user toward the actions the
  // orchestrator CAN take (refine plan, edit block, run review, publish).
  const msg =
    "I can help you in a few specific ways here: refine the plan, rewrite a selected block, run a quality review, or hand you off to publish. Tell me which of those you'd like — for example: 'shorten module 2', 'rewrite this block more conversationally', 'run a quality review', or 'how do I export?'.";
  const metadata = { intent: "ask_question" as const, action: "canned_help" };
  await persistTurns({
    courseId: input.courseId,
    userMessage: input.message,
    intent: "ask_question",
    assistant: { content: msg, kind: "chat", options: null, metadata },
  });
  return { type: "message", intent: "ask_question", assistantMessage: msg, metadata };
}

async function handleRunReview(input: AgentTurnInput): Promise<AgentTurnOutput> {
  const [course] = await db.select().from(coursesTable).where(eq(coursesTable.id, input.courseId));
  if (!course) throw new Error("Course not found");
  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, input.courseId)).orderBy(asc(modulesTable.sortOrder));
  const allContent: unknown[] = [];
  for (const m of modules) {
    const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder));
    for (const p of pages) {
      const blocks = await db.select().from(blocksTable).where(eq(blocksTable.pageId, p.id)).orderBy(asc(blocksTable.sortOrder));
      allContent.push({ module: m.title, page: p.title, blocks });
    }
  }
  const brief = course.courseBrief as Record<string, unknown>;
  const outcomes = (brief.learningOutcomes as string[]) || [];
  const report = await generateQualityReview({ courseBrief: brief, outcomes, content: allContent, userId: input.userId, courseId: input.courseId });
  const health = {
    score: (report.score as number) ?? 0,
    warningCount: (report.warningCount as number) ?? 0,
    failureCount: (report.failureCount as number) ?? 0,
    lastCheckedAt: new Date().toISOString(),
    checks: (report.checks as object[]) ?? [],
    summary: (report.summary as string) ?? "",
  };
  await db.update(coursesTable).set({ courseHealth: health }).where(eq(coursesTable.id, input.courseId));

  const summary = `Quality review complete — score ${health.score}/100 (${health.warningCount} warnings, ${health.failureCount} failures).`;
  const metadata = {
    intent: "run_review" as const,
    action: "ran_review",
    score: health.score,
    warningCount: health.warningCount,
    failureCount: health.failureCount,
    summary: health.summary,
  };
  await persistTurns({
    courseId: input.courseId,
    userMessage: input.message,
    intent: "run_review",
    assistant: { content: summary, kind: "chat", options: null, metadata },
  });
  return { type: "task_routed", intent: "run_review", assistantMessage: summary, metadata };
}

async function handleRequestExport(input: AgentTurnInput): Promise<AgentTurnOutput> {
  const publishUrl = `/course/${input.courseId}/publish`;
  const msg = "When you're ready to publish or export, head to Review & Publish. From there you can publish to a share-link or download a SCORM package.";
  const metadata = { intent: "request_export" as const, action: "redirect_to_publish", publishUrl };
  await persistTurns({
    courseId: input.courseId,
    userMessage: input.message,
    intent: "request_export",
    assistant: { content: msg, kind: "chat", options: null, metadata },
  });
  return { type: "message", intent: "request_export", assistantMessage: msg, metadata };
}

async function handleAmbiguous(input: AgentTurnInput): Promise<AgentTurnOutput> {
  const question = "I'm not sure what you'd like me to do — could you tell me a bit more?";
  const options = [
    "Refine the plan",
    "Rewrite the selected block",
    "Run a quality review",
    "Help me publish",
  ];
  await persistTurns({
    courseId: input.courseId,
    userMessage: input.message,
    intent: "ambiguous",
    assistant: {
      content: question,
      kind: "clarifying_question",
      options,
      metadata: { intent: "ambiguous", action: "ask_clarification" },
    },
  });
  return {
    type: "clarifying_question",
    intent: "ambiguous",
    question,
    options,
    assistantMessage: question,
  };
}

// Re-export the lock helpers so the route layer doesn't need to know they
// live in generationEvents (keeps the orchestrator the single import).
export { tryAcquireGenerationLock, releaseGenerationLock, publishGenerationEvent, shouldAbort, clearAbort };

/** Public entry point — see file header for the contract. */
export async function runAgentTurn(input: AgentTurnInput): Promise<AgentTurnOutput> {
  // Verify access up-front so a malformed call doesn't write a phantom row.
  const [course] = await db.select().from(coursesTable)
    .where(and(eq(coursesTable.id, input.courseId), eq(coursesTable.userId, input.userId)));
  if (!course) throw new Error("Course not found");

  const { intent } = await classifyIntent({
    message: input.message,
    userId: input.userId,
    courseId: input.courseId,
    context: input.context,
  });

  switch (intent) {
    case "modify_plan":         return handleModifyPlan(input);
    case "edit_specific_block": return handleEditBlock(input);
    case "generate_content":    return handleGenerateContent(input);
    case "run_review":          return handleRunReview(input);
    case "request_export":      return handleRequestExport(input);
    case "ask_question":        return handleAskQuestion(input);
    case "ambiguous":
    default:                    return handleAmbiguous(input);
  }
}
