import { db, coursesTable, modulesTable, pagesTable, blocksTable, courseMessagesTable } from "@workspace/db";
import { and, asc, eq, max } from "drizzle-orm";
import { refineCoursePlan, rewriteBlock, generateQualityReview } from "./wrappers";

/**
 * Five starter tools for the Agent X orchestrator (Task #72).
 *
 * Each tool here is a pair: a JSON-schema definition the LLM sees in its
 * tool-calling contract, plus an executor the orchestrator runs after the
 * model picks it. Executors return a `ToolOutcome` the orchestrator turns
 * into the final tagged-union AgentTurnResponse the api-server proxy sends
 * back to the universal chat panel.
 *
 * The mapping is intentionally narrow:
 *   refine_plan          → course.refine  (Sonnet) → applies plan changes
 *   rewrite_block        → block.rewrite  (Haiku)  → applies content change
 *   add_quiz_block       → DB-only insert (no LLM) → appends a quiz
 *   run_quality_review   → course.review  (Sonnet) → updates course health
 *   ask_clarifying_question → emits clarifying_question event, no work
 *
 * `request_export` is intentionally NOT a tool — when the model decides the
 * user is asking about publishing it answers in plain text, which the
 * orchestrator surfaces as a `message` AgentTurnResponse with intent
 * `request_export` (detected via the `requestExportHinted()` heuristic).
 */

export type ToolName =
  | "refine_plan"
  | "rewrite_block"
  | "add_quiz_block"
  | "run_quality_review"
  | "ask_clarifying_question";

export interface ToolContext {
  courseId: string;
  userId: string;
  selectedBlockId: string | null;
  selectedPageId: string | null;
}

/**
 * Result of executing one tool. The orchestrator turns this into either a
 * task_routed, clarifying_question, or message AgentTurnResponse.
 */
export type ToolOutcome =
  | {
      type: "task_routed";
      intent: "modify_plan" | "edit_specific_block" | "run_review";
      assistantMessage: string;
      metadata: Record<string, unknown>;
    }
  | {
      type: "clarifying_question";
      intent: "modify_plan" | "edit_specific_block" | "ambiguous";
      question: string;
      options: string[] | null;
      assistantMessage: string;
    }
  | {
      type: "message";
      intent: "ask_question" | "modify_plan" | "edit_specific_block";
      assistantMessage: string;
      metadata: Record<string, unknown>;
    };

/** Tool schemas the LLM sees. Keep descriptions short — they cost tokens. */
export const TOOL_DEFINITIONS = [
  {
    name: "refine_plan",
    description:
      "Refine the course outline: rename modules/pages, add/remove modules, change the title/description, learning outcomes, or tone. Use when the user wants to CHANGE the structure or wording of the plan.",
    parameters: {
      type: "object",
      properties: {
        instruction: {
          type: "string",
          description: "Pass through the user's full instruction verbatim.",
        },
      },
      required: ["instruction"],
    },
  },
  {
    name: "rewrite_block",
    description:
      "Rewrite the currently selected content block (text, callout, quiz, scenario, etc.). REQUIRES a selected block — call ask_clarifying_question if none is selected.",
    parameters: {
      type: "object",
      properties: {
        instruction: {
          type: "string",
          description: "What the user wants done to the block, verbatim.",
        },
      },
      required: ["instruction"],
    },
  },
  {
    name: "add_quiz_block",
    description:
      "Append a new multiple-choice quiz block to a specific page. Use when the user asks to add a quiz, a knowledge check, or a question.",
    parameters: {
      type: "object",
      properties: {
        pageId: {
          type: "string",
          description:
            "ID of the page the quiz should be appended to. If unsure, use the selectedPageId from CONTEXT or call ask_clarifying_question.",
        },
        question: { type: "string", description: "The quiz question." },
        options: {
          type: "array",
          items: { type: "string" },
          minItems: 2,
          maxItems: 6,
          description: "Answer options (2–6).",
        },
        correctIndex: {
          type: "integer",
          minimum: 0,
          description: "Index of the correct option (0-based).",
        },
        explanation: {
          type: "string",
          description: "Short explanation shown after the learner answers.",
        },
      },
      required: ["pageId", "question", "options", "correctIndex", "explanation"],
    },
  },
  {
    name: "run_quality_review",
    description:
      "Run a full quality review of the course (reading level, outcome coverage, accessibility…) and store the resulting health snapshot. Use when the user asks to check, review, audit, or score the course.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "ask_clarifying_question",
    description:
      "Ask the user ONE short clarifying question when their request is ambiguous or you're missing required context (e.g. no selected block for rewrite_block).",
    parameters: {
      type: "object",
      properties: {
        question: { type: "string", description: "One short question." },
        options: {
          type: "array",
          items: { type: "string", maxLength: 40 },
          minItems: 2,
          maxItems: 4,
          description: "2–4 short answer chips, each ≤ 40 chars. Optional.",
        },
        intent: {
          type: "string",
          enum: ["modify_plan", "edit_specific_block", "run_review", "generate_content", "request_export", "ambiguous"],
          description:
            "The intent this clarification belongs to (e.g. \"edit_specific_block\" when the user asked to rewrite but no block was selected). Defaults to \"ambiguous\" when omitted.",
        },
      },
      required: ["question"],
    },
  },
] as const;

// =============================================================================
// Executors
// =============================================================================

/**
 * Apply a refined plan to the database. Mirrors api-server's old handler:
 * wipes modules/pages and re-inserts in order, updates the course brief,
 * clears the pending clarifying-question banner.
 */
async function applyRefinedPlan(opts: {
  courseId: string;
  course: typeof coursesTable.$inferSelect;
  refined: Awaited<ReturnType<typeof refineCoursePlan>> & { kind: "result" };
}): Promise<void> {
  const refined = opts.refined.refined;
  const brief = (opts.course.courseBrief as Record<string, unknown>) ?? {};
  const newBrief = {
    ...brief,
    title: refined.title,
    description: refined.description,
    learningOutcomes: refined.learningOutcomes,
    recommendedTone: refined.recommendedTone,
  };
  await db
    .update(coursesTable)
    .set({
      title: refined.title,
      description: refined.description,
      courseBrief: newBrief,
      pendingClarifyingQuestion: null,
      pendingClarifyingOptions: null,
    })
    .where(eq(coursesTable.id, opts.courseId));
  await db.delete(modulesTable).where(eq(modulesTable.courseId, opts.courseId));
  for (let i = 0; i < refined.modules.length; i++) {
    const m = refined.modules[i];
    const [createdMod] = await db
      .insert(modulesTable)
      .values({ courseId: opts.courseId, title: m.title, objective: m.objective, sortOrder: i, status: "queued" })
      .returning();
    for (let j = 0; j < m.pages.length; j++) {
      await db.insert(pagesTable).values({ moduleId: createdMod.id, title: m.pages[j].title, sortOrder: j });
    }
  }
}

async function execRefinePlan(args: { instruction: string }, ctx: ToolContext): Promise<ToolOutcome> {
  const [course] = await db.select().from(coursesTable).where(eq(coursesTable.id, ctx.courseId));
  if (!course) throw new Error("Course not found");
  const brief = (course.courseBrief as Record<string, unknown>) ?? {};
  const modulesCur = await db
    .select()
    .from(modulesTable)
    .where(eq(modulesTable.courseId, ctx.courseId))
    .orderBy(asc(modulesTable.sortOrder));
  const modulesWithPages = await Promise.all(
    modulesCur.map(async (m) => {
      const pages = await db
        .select()
        .from(pagesTable)
        .where(eq(pagesTable.moduleId, m.id))
        .orderBy(asc(pagesTable.sortOrder));
      return {
        title: m.title,
        objective: m.objective ?? "",
        pages: pages.map((p) => ({ title: p.title, description: "" })),
      };
    }),
  );
  const thread = await db
    .select()
    .from(courseMessagesTable)
    .where(eq(courseMessagesTable.courseId, ctx.courseId))
    .orderBy(asc(courseMessagesTable.createdAt));

  const result = await refineCoursePlan({
    courseBrief: brief,
    currentPlan: {
      title: course.title,
      description: course.description ?? "",
      learningOutcomes: (brief.learningOutcomes as string[]) ?? [],
      modules: modulesWithPages,
      recommendedTone: (brief.recommendedTone as string) ?? "professional",
    },
    message: args.instruction,
    thread: thread.map((t) => ({ role: t.role, content: t.content })),
    userId: ctx.userId,
    courseId: ctx.courseId,
  });

  if (result.kind === "clarifying_question") {
    await db
      .update(coursesTable)
      .set({ pendingClarifyingQuestion: result.question, pendingClarifyingOptions: result.options })
      .where(eq(coursesTable.id, ctx.courseId));
    return {
      type: "clarifying_question",
      intent: "modify_plan",
      question: result.question,
      options: result.options,
      assistantMessage: result.assistantMessage,
    };
  }

  await applyRefinedPlan({ courseId: ctx.courseId, course, refined: result });
  return {
    type: "task_routed",
    intent: "modify_plan",
    assistantMessage: result.refined.assistantMessage,
    metadata: {
      intent: "modify_plan",
      action: "refined_plan",
      moduleCount: result.refined.modules.length,
      title: result.refined.title,
    },
  };
}

async function execRewriteBlock(args: { instruction: string }, ctx: ToolContext): Promise<ToolOutcome> {
  const blockId = ctx.selectedBlockId;
  if (!blockId) {
    const question =
      "Which block would you like me to edit? Click a block in the editor first, then send your request.";
    return {
      type: "clarifying_question",
      intent: "edit_specific_block",
      question,
      options: null,
      assistantMessage: question,
    };
  }
  // Verify the block belongs to this course (block→page→module→course).
  // Without the join, any block UUID known to the caller could be edited
  // — classic IDOR. The courseId itself is already authorised upstream.
  const [blockRow] = await db
    .select({ block: blocksTable, courseId: modulesTable.courseId })
    .from(blocksTable)
    .innerJoin(pagesTable, eq(pagesTable.id, blocksTable.pageId))
    .innerJoin(modulesTable, eq(modulesTable.id, pagesTable.moduleId))
    .where(eq(blocksTable.id, blockId));
  const block = blockRow?.block;
  if (!block || blockRow?.courseId !== ctx.courseId) {
    const msg =
      "I couldn't find that block in this course — it may have been deleted or belongs elsewhere. Pick another block and try again.";
    return {
      type: "message",
      intent: "edit_specific_block",
      assistantMessage: msg,
      metadata: { intent: "edit_specific_block", action: "block_missing" },
    };
  }

  const result = await rewriteBlock({
    block: { type: block.type, content: block.content as Record<string, unknown> },
    instruction: args.instruction,
    userId: ctx.userId,
    courseId: ctx.courseId,
  });

  if (result.kind === "clarifying_question") {
    return {
      type: "clarifying_question",
      intent: "edit_specific_block",
      question: result.question,
      options: result.options,
      assistantMessage: result.question,
    };
  }
  await db.update(blocksTable).set({ content: result.content }).where(eq(blocksTable.id, blockId));
  const summary = `Updated the ${block.type} block.`;
  return {
    type: "task_routed",
    intent: "edit_specific_block",
    assistantMessage: summary,
    metadata: {
      intent: "edit_specific_block",
      action: "rewrote_block",
      blockId,
      blockType: block.type,
    },
  };
}

async function execAddQuizBlock(
  args: {
    pageId: string;
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  },
  ctx: ToolContext,
): Promise<ToolOutcome> {
  // Authorisation join — the page must live under this course.
  const [pageRow] = await db
    .select({ page: pagesTable, courseId: modulesTable.courseId })
    .from(pagesTable)
    .innerJoin(modulesTable, eq(modulesTable.id, pagesTable.moduleId))
    .where(eq(pagesTable.id, args.pageId));
  if (!pageRow || pageRow.courseId !== ctx.courseId) {
    const msg = "I couldn't find that page in this course — try clicking the page first and ask again.";
    return {
      type: "message",
      intent: "modify_plan",
      assistantMessage: msg,
      metadata: { intent: "modify_plan", action: "page_missing" },
    };
  }
  if (!Array.isArray(args.options) || args.options.length < 2) {
    const msg = "I need at least two answer options to add a quiz — could you tell me the choices?";
    return {
      type: "clarifying_question",
      intent: "modify_plan",
      question: msg,
      options: null,
      assistantMessage: msg,
    };
  }
  const correctIdx =
    Number.isInteger(args.correctIndex) && args.correctIndex >= 0 && args.correctIndex < args.options.length
      ? args.correctIndex
      : 0;

  const [maxRow] = await db
    .select({ max: max(blocksTable.sortOrder) })
    .from(blocksTable)
    .where(eq(blocksTable.pageId, args.pageId));
  const nextSort = (maxRow?.max ?? -1) + 1;

  const content = {
    question: args.question,
    type: "multiple_choice",
    options: args.options.map((label, i) => ({ label, correct: i === correctIdx })),
    explanation: args.explanation,
  };
  const [created] = await db
    .insert(blocksTable)
    .values({ pageId: args.pageId, type: "quiz", content, sortOrder: nextSort })
    .returning();

  const summary = `Added a quiz block to the page.`;
  return {
    type: "task_routed",
    intent: "modify_plan",
    assistantMessage: summary,
    metadata: {
      intent: "modify_plan",
      action: "added_quiz_block",
      pageId: args.pageId,
      blockId: created.id,
    },
  };
}

async function execRunQualityReview(_args: Record<string, never>, ctx: ToolContext): Promise<ToolOutcome> {
  const [course] = await db.select().from(coursesTable).where(eq(coursesTable.id, ctx.courseId));
  if (!course) throw new Error("Course not found");
  const modules = await db
    .select()
    .from(modulesTable)
    .where(eq(modulesTable.courseId, ctx.courseId))
    .orderBy(asc(modulesTable.sortOrder));
  const allContent: unknown[] = [];
  for (const m of modules) {
    const pages = await db
      .select()
      .from(pagesTable)
      .where(eq(pagesTable.moduleId, m.id))
      .orderBy(asc(pagesTable.sortOrder));
    for (const p of pages) {
      const blocks = await db
        .select()
        .from(blocksTable)
        .where(eq(blocksTable.pageId, p.id))
        .orderBy(asc(blocksTable.sortOrder));
      allContent.push({ module: m.title, page: p.title, blocks });
    }
  }
  const brief = (course.courseBrief as Record<string, unknown>) ?? {};
  const outcomes = (brief.learningOutcomes as string[]) ?? [];
  const report = await generateQualityReview({
    courseBrief: brief,
    outcomes,
    content: allContent,
    userId: ctx.userId,
    courseId: ctx.courseId,
  });
  const health = {
    score: (report.score as number) ?? 0,
    warningCount: (report.warningCount as number) ?? 0,
    failureCount: (report.failureCount as number) ?? 0,
    lastCheckedAt: new Date().toISOString(),
    checks: (report.checks as object[]) ?? [],
    summary: (report.summary as string) ?? "",
  };
  await db.update(coursesTable).set({ courseHealth: health }).where(eq(coursesTable.id, ctx.courseId));
  const summary = `Quality review complete — score ${health.score}/100 (${health.warningCount} warnings, ${health.failureCount} failures).`;
  return {
    type: "task_routed",
    intent: "run_review",
    assistantMessage: summary,
    metadata: {
      intent: "run_review",
      action: "ran_review",
      score: health.score,
      warningCount: health.warningCount,
      failureCount: health.failureCount,
      summary: health.summary,
    },
  };
}

function execAskClarifying(
  args: { question: string; options?: string[]; intent?: string },
  _ctx: ToolContext,
): ToolOutcome {
  const opts = Array.isArray(args.options)
    ? args.options
        .filter((s): s is string => typeof s === "string")
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.length <= 40)
        .slice(0, 4)
    : [];
  // Only the intents that ToolOutcome.clarifying_question accepts; anything
  // else (or omitted) collapses to "ambiguous".
  const intent: "modify_plan" | "edit_specific_block" | "ambiguous" =
    args.intent === "modify_plan" || args.intent === "edit_specific_block" ? args.intent : "ambiguous";
  return {
    type: "clarifying_question",
    intent,
    question: args.question,
    options: opts.length > 0 ? opts : null,
    assistantMessage: args.question,
  };
}

export async function executeTool(
  name: string,
  rawArgs: string,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  let args: Record<string, unknown>;
  try {
    args = rawArgs.trim() === "" ? {} : (JSON.parse(rawArgs) as Record<string, unknown>);
  } catch (err) {
    throw new Error(`Tool ${name} got invalid JSON arguments: ${err instanceof Error ? err.message : "unknown"}`);
  }
  switch (name) {
    case "refine_plan":
      return execRefinePlan({ instruction: String(args.instruction ?? "") }, ctx);
    case "rewrite_block":
      return execRewriteBlock({ instruction: String(args.instruction ?? "") }, ctx);
    case "add_quiz_block":
      return execAddQuizBlock(
        {
          pageId: String(args.pageId ?? ""),
          question: String(args.question ?? ""),
          options: Array.isArray(args.options)
            ? (args.options as unknown[]).map((s) => String(s))
            : [],
          correctIndex: Number(args.correctIndex ?? 0),
          explanation: String(args.explanation ?? ""),
        },
        ctx,
      );
    case "run_quality_review":
      return execRunQualityReview({} as Record<string, never>, ctx);
    case "ask_clarifying_question":
      return execAskClarifying(
        {
          question: String(args.question ?? ""),
          options: Array.isArray(args.options)
            ? (args.options as unknown[]).map((s) => String(s))
            : undefined,
          intent: typeof args.intent === "string" ? args.intent : undefined,
        },
        ctx,
      );
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// Re-export the and+eq imports so the orchestrator can keep its imports tidy.
export { and, eq };
