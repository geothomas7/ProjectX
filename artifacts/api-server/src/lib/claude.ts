import { logger } from "./logger";
import { runTask } from "./aiGateway";

/**
 * Course-builder AI calls. Every call here is a thin wrapper that
 * builds the prompt and parses the response — the actual model call,
 * routing, metering, and usage logging live in aiGateway.ts. To switch
 * a task to a different model, edit artifacts/agent-x/src/lib/router.ts
 * (no changes needed here — api-server only speaks HTTP to Agent X).
 */

/**
 * Standard "ask the human" contract used by every task type below.
 * The model may, INSTEAD of producing a normal result, return a
 * `clarifying_question` field. The value is one of:
 *   - null (no question — proceed with the result)
 *   - { "question": "…", "options": ["…", "…"] }   (preferred — chips)
 *   - "…" (plain string — accepted for backwards-compat)
 *
 * `options` is optional. When present it must contain 2–4 short chip
 * labels (≤ 40 chars each) representing common answers. The UI renders
 * them as clickable chips alongside a freeform input.
 */
const CLARIFYING_DIRECTIVE = `
VERIFIER-ASKS-HUMAN CONTRACT (applies to every task type):
- Set "clarifying_question" to null when no question is needed.
- Otherwise return EITHER a plain string question OR an object:
  { "question": "<one short question>", "options": ["…", "…"] }
- Provide 2–4 short option chips (≤ 40 chars) covering the most likely
  answers when the choice is naturally enumerable. Omit "options" when
  freeform is the only sensible answer.
- Never set more than one question.`;

const PLANNING_PROMPT = `You are an expert instructional designer. The user wants to create a workplace training course.

Your job: from a single freeform prompt, infer the course structure AND infer reasonable defaults for any missing fields (audience level, course length, source documents). The user has not been asked any pre-questions, so be thoughtful in your inference.

Return ONLY valid JSON with this exact structure:
{
  "title": "Course Title",
  "description": "Brief course description",
  "audience": {
    "role": "Target role description",
    "level": "beginner|intermediate|advanced",
    "context": "Why they need this training"
  },
  "estimated_duration_minutes": 25,
  "inferred_audience_level": "beginner|intermediate|advanced",
  "inferred_course_length": "quick|standard|comprehensive",
  "inferred_style": "Conversational",
  "learning_outcomes": [
    "Outcome 1 using Bloom's taxonomy action verbs (identify, describe, explain, demonstrate, evaluate)",
    "Outcome 2...",
    "Outcome 3..."
  ],
  "modules": [
    {
      "title": "Module 1: Title",
      "objective": "What this module teaches",
      "pages": [
        { "title": "Page title", "description": "Brief description of content" }
      ]
    }
  ],
  "assessment": {
    "title": "Final Assessment",
    "question_count": 10,
    "pass_threshold": 80,
    "description": "Knowledge check covering all learning outcomes"
  },
  "recommended_tone": "professional|conversational|scenario_based|technical",
  "clarifying_question": null
}

Guidelines:
- Generate 3-6 learning outcomes using Bloom's taxonomy verbs
- Create 3-5 modules with 2-4 pages each
- Each module should map to at least one learning outcome
- For "quick" courses: 2-3 modules, 2 pages each
- For "standard" courses: 3-4 modules, 3 pages each
- For "comprehensive" courses: 4-6 modules, 3-4 pages each
- The final module should always be an assessment/knowledge check
- "inferred_style" should be a short human label like "Conversational" or "Formal & Compliance-focused"
- If the prompt is genuinely ambiguous on a single key fact (e.g. "is this annual training or a first-time onboarding?", "is this audience customer-facing or internal?"), set "clarifying_question" per the contract below. Otherwise leave it null.
${CLARIFYING_DIRECTIVE}`;

const GENERATION_PROMPT = `You are an expert instructional designer creating course content. Generate the complete content for one module of a course.

For each page, generate an array of content blocks. Use these block types:
- "text": For instructional content. Use HTML with h2, h3, p, strong, em, ul, ol tags.
- "callout": For key points, warnings, tips. Variants: "info", "warning", "tip", "important".
- "quiz": For knowledge checks. Include question, type (multiple_choice/true_false), options with correct flags, and explanation.
- "scenario": For situational practice. Include situation, question, and options with feedback.
- "accordion": For supplementary/reference content that can be expanded.
- "divider": To visually separate sections.

Return ONLY valid JSON:
{
  "pages": [
    {
      "title": "Page Title",
      "blocks": [
        { "type": "text", "content": { "html": "<h2>...</h2><p>...</p>" } },
        { "type": "callout", "content": { "variant": "tip", "title": "...", "body": "..." } }
      ]
    }
  ],
  "clarifying_question": null
}

Guidelines:
- Each page should have 3-6 blocks
- Start each page with a text block introducing the topic
- Include at least one callout per page highlighting a key point
- For quiz questions: always include 4 options for multiple choice, with exactly one correct answer
- Every quiz must include an explanation shown after answering
- For scenarios: include situation, question, and 3 options each with feedback text and correct boolean
- Use the COURSE BRIEF for audience persona, brand voice, prior decisions, and pedagogical preferences. Stay consistent across modules.
- If the brief contradicts the source, or a critical detail is missing, set "clarifying_question" per the contract and STILL emit a best-effort pages array. Otherwise leave it null.
${CLARIFYING_DIRECTIVE}`;

const REFINE_PLAN_PROMPT = `You are an expert instructional designer refining an existing course plan based on a user message.

You will receive: the COURSE BRIEF, the CURRENT PLAN (title, description, learning outcomes, modules with pages), and the USER MESSAGE.

Apply the user's request and return ONLY valid JSON:
{
  "title": "Course Title",
  "description": "...",
  "learning_outcomes": ["..."],
  "modules": [
    { "title": "...", "objective": "...", "pages": [ { "title": "...", "description": "..." } ] }
  ],
  "recommended_tone": "professional|conversational|scenario_based|technical",
  "assistant_message": "One short sentence summarising the change you made.",
  "clarifying_question": null
}

Rules:
- Preserve unchanged modules and outcomes verbatim where possible.
- If the user's request is genuinely ambiguous, set clarifying_question per the contract and DO NOT change the plan (return current values).
- Always return assistant_message describing what you did or what you need clarified.
${CLARIFYING_DIRECTIVE}`;

const REVIEW_PROMPT = `You are a course quality reviewer. Analyze this course and produce a quality report.

Return ONLY valid JSON:
{
  "score": 87,
  "warningCount": 2,
  "failureCount": 0,
  "checks": [
    { "name": "Learning Outcome Coverage", "status": "pass|warning|fail", "details": "..." },
    { "name": "Assessment Quality", "status": "pass|warning|fail", "details": "..." },
    { "name": "Content Completeness", "status": "pass|warning|fail", "details": "..." },
    { "name": "Reading Level", "status": "pass|warning|fail", "details": "...", "score": "Grade 8" },
    { "name": "Accessibility", "status": "pass|warning|fail", "details": "..." },
    { "name": "Estimated Completion Time", "status": "pass|warning|fail", "details": "..." }
  ],
  "estimated_duration_minutes": 22,
  "overall_status": "ready|needs_attention|critical_issues",
  "summary": "Brief summary of the review."
}

Guidelines:
- score: integer 0-100. Start at 100, subtract 5 per warning and 15 per failure.
- Use the COURSE BRIEF for audience persona, brand voice, and prior decisions.`;

const REWRITE_BLOCK_PROMPT = `You are a copy editor improving a single course content block.
You'll receive a block (type + content JSON) and an INSTRUCTION from the author.

Return ONLY a JSON object — no commentary, no markdown fences. Use ONE of these two shapes:

A) NORMAL REWRITE — the rewritten content, wrapped so we know it's a result:
   { "content": <new content JSON with the SAME shape as the input "content"> }
   Preserve the block type's structure (e.g. text blocks keep "html"; callouts
   keep variant/title/body; quizzes keep question/options/explanation).

B) NEEDS CLARIFICATION — when the instruction is genuinely ambiguous:
   { "clarifying_question": { "question": "<one short question>", "options": ["…", "…"] } }
   Do NOT also return "content" in this case.
${CLARIFYING_DIRECTIVE}`;

function briefSystemPrefix(brief: Record<string, unknown> | null | undefined): string {
  if (!brief || Object.keys(brief).length === 0) return "";
  return `\n\nPERSISTENT COURSE BRIEF (the course's memory across sessions — honour these decisions, persona, and voice in every output):\n${JSON.stringify(brief, null, 2)}\n`;
}

function extractJson(text: string): unknown {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Failed to parse JSON from model response");
  return JSON.parse(jsonMatch[0]);
}

/** Parsed clarifying question — see CLARIFYING_DIRECTIVE for the contract. */
export interface ClarifyingPayload {
  question: string;
  options: string[] | null;
}

/**
 * Normalise the model's `clarifying_question` field to ClarifyingPayload | null.
 * Accepts plain strings (legacy) and the new {question, options} object.
 * Sanitises options to a max of 4 short strings.
 */
export function parseClarifyingQuestion(raw: unknown): ClarifyingPayload | null {
  if (raw == null) return null;
  if (typeof raw === "string") {
    const q = raw.trim();
    return q.length === 0 ? null : { question: q, options: null };
  }
  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const q = typeof obj.question === "string" ? obj.question.trim() : "";
    if (q.length === 0) return null;
    // Cap matches the directive (≤ 40 chars per chip, max 4 chips).
    // We trim and drop empties so a sloppy model doesn't surface blank pills.
    const opts = Array.isArray(obj.options)
      ? obj.options
          .filter((x): x is string => typeof x === "string")
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && s.length <= 40)
          .slice(0, 4)
      : [];
    return { question: q, options: opts.length > 0 ? opts : null };
  }
  return null;
}

export interface CoursePlanData {
  title: string;
  description: string;
  audience: { role: string; level: string; context: string };
  estimatedDurationMinutes: number;
  learningOutcomes: string[];
  modules: { title: string; objective: string; pages: { title: string; description: string }[] }[];
  assessment: { title: string; question_count: number; pass_threshold: number; description: string };
  recommendedTone: string;
  inferredAudienceLevel: string;
  inferredCourseLength: string;
  inferredStyle: string;
}

/**
 * Uniform tagged-union return shape used by every AI wrapper in this file.
 * Either the model produced a usable `result` OR it asked the human a
 * `clarifying_question`. For wrappers where the model is asked to keep
 * emitting a "best effort" payload alongside the question, the partial data
 * is exposed as `partial` on the clarifying branch so callers can choose
 * to surface it (course plan + module pages do this; refine does not).
 */
export type CoursePlanWrapped =
  | { kind: "result"; plan: CoursePlanData }
  | { kind: "clarifying_question"; question: string; options: string[] | null; partial: CoursePlanData };

export async function generateCoursePlan(opts: {
  prompt: string;
  brief?: Record<string, unknown>;
  userId: string;
  courseId?: string;
}): Promise<CoursePlanWrapped> {
  const userMsg = `Create a course plan for this freeform prompt: "${opts.prompt}"\n\nInfer audience level, course length, and style from the prompt itself.`;

  const result = await runTask({
    taskType: "course.plan",
    userId: opts.userId,
    courseId: opts.courseId,
    input: {
      system: PLANNING_PROMPT + briefSystemPrefix(opts.brief),
      user: userMsg,
      maxTokens: 4096,
    },
  });

  const parsed = extractJson(result.text) as Record<string, unknown>;
  const clarifying = parseClarifyingQuestion(parsed.clarifying_question);
  const plan: CoursePlanData = {
    title: parsed.title as string,
    description: parsed.description as string,
    audience: (parsed.audience as { role: string; level: string; context: string }) || { role: "", level: (parsed.inferred_audience_level as string) || "beginner", context: "" },
    estimatedDurationMinutes: (parsed.estimated_duration_minutes as number) || 25,
    learningOutcomes: (parsed.learning_outcomes as string[]) || [],
    modules: (parsed.modules as CoursePlanData["modules"]) || [],
    assessment: (parsed.assessment as CoursePlanData["assessment"]) || { title: "Final Assessment", question_count: 10, pass_threshold: 80, description: "" },
    recommendedTone: (parsed.recommended_tone as string) || "professional",
    inferredAudienceLevel: (parsed.inferred_audience_level as string) || "beginner",
    inferredCourseLength: (parsed.inferred_course_length as string) || "standard",
    inferredStyle: (parsed.inferred_style as string) || "Conversational",
  };
  if (clarifying) {
    return { kind: "clarifying_question", question: clarifying.question, options: clarifying.options, partial: plan };
  }
  return { kind: "result", plan };
}

export interface GeneratedPage {
  title: string;
  blocks: { type: string; content: Record<string, unknown> }[];
}

export type ModuleGenerationWrapped =
  | { kind: "result"; pages: GeneratedPage[] }
  | { kind: "clarifying_question"; question: string; options: string[] | null; partial: GeneratedPage[] };

export async function generateModuleContent(opts: {
  courseBrief: Record<string, unknown>;
  module: { title: string; objective: string; pages: string[] };
  outcomes: string[];
  audienceLevel: string;
  tone: string;
  userId: string;
  courseId?: string;
}): Promise<ModuleGenerationWrapped> {
  const userMsg = `MODULE TO GENERATE:
Title: ${opts.module.title}
Objective: ${opts.module.objective}
Pages: ${opts.module.pages.join(", ")}

Write at a ${opts.audienceLevel} reading level.
Use a ${opts.tone} tone.
Content should directly support these learning outcomes: ${opts.outcomes.join("; ")}`;

  const result = await runTask({
    taskType: "course.module",
    userId: opts.userId,
    courseId: opts.courseId,
    input: {
      system: GENERATION_PROMPT + briefSystemPrefix(opts.courseBrief),
      user: userMsg,
      maxTokens: 8192,
    },
  });

  let parsed: Record<string, unknown>;
  try {
    parsed = extractJson(result.text) as Record<string, unknown>;
  } catch (err) {
    logger.error({ text: result.text }, "Failed to parse module content");
    throw err;
  }
  const clarifying = parseClarifyingQuestion(parsed.clarifying_question);
  const pages = (parsed.pages as GeneratedPage[]) || [];
  if (clarifying) {
    return { kind: "clarifying_question", question: clarifying.question, options: clarifying.options, partial: pages };
  }
  return { kind: "result", pages };
}

export interface RefinedPlanData {
  title: string;
  description: string;
  learningOutcomes: string[];
  modules: { title: string; objective: string; pages: { title: string; description: string }[] }[];
  recommendedTone: string;
  assistantMessage: string;
}

/**
 * Refine doesn't surface a partial — the prompt instructs the model to leave
 * the plan unchanged when it asks for clarification, so there's nothing
 * useful to expose alongside the question. We DO carry the assistantMessage
 * through so callers can still show it in the chat thread.
 */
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
  courseId?: string;
}): Promise<RefineCoursePlanWrapped> {
  const threadStr = opts.thread.length
    ? `PRIOR THREAD:\n${opts.thread.map(m => `${m.role.toUpperCase()}: ${m.content}`).join("\n")}\n\n`
    : "";
  const userMsg = `${threadStr}CURRENT PLAN:\n${JSON.stringify(opts.currentPlan, null, 2)}\n\nUSER MESSAGE: ${opts.message}`;

  const result = await runTask({
    taskType: "course.refine",
    userId: opts.userId,
    courseId: opts.courseId,
    input: {
      system: REFINE_PLAN_PROMPT + briefSystemPrefix(opts.courseBrief),
      user: userMsg,
      maxTokens: 4096,
    },
  });

  const parsed = extractJson(result.text) as Record<string, unknown>;
  const clarifying = parseClarifyingQuestion(parsed.clarifying_question);
  const assistantMessage = (parsed.assistant_message as string) || (clarifying ? "I need a bit more info before I change the plan." : "Plan updated.");
  if (clarifying) {
    return { kind: "clarifying_question", question: clarifying.question, options: clarifying.options, assistantMessage };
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

export async function generateQualityReview(opts: {
  courseBrief: Record<string, unknown>;
  outcomes: string[];
  content: unknown[];
  userId: string;
  courseId?: string;
}): Promise<Record<string, unknown>> {
  const userMsg = `LEARNING OUTCOMES: ${opts.outcomes.join("; ")}
FULL COURSE CONTENT: ${JSON.stringify(opts.content).slice(0, 10000)}`;

  const result = await runTask({
    taskType: "course.review",
    userId: opts.userId,
    courseId: opts.courseId,
    input: {
      system: REVIEW_PROMPT + briefSystemPrefix(opts.courseBrief),
      user: userMsg,
      maxTokens: 4096,
    },
  });

  return extractJson(result.text) as Record<string, unknown>;
}

/** Tagged-union result for block.rewrite. See REWRITE_BLOCK_PROMPT. */
export type RewriteBlockResult =
  | { kind: "result"; content: Record<string, unknown> }
  | { kind: "clarifying_question"; question: string; options: string[] | null };

/** Routes to the small/cheap model. Used by POST /api/blocks/:id/rewrite. */
export async function rewriteBlock(opts: {
  block: { type: string; content: Record<string, unknown> };
  instruction: string;
  userId: string;
  courseId?: string;
}): Promise<RewriteBlockResult> {
  const userMsg = `BLOCK TYPE: ${opts.block.type}
CURRENT CONTENT JSON:
${JSON.stringify(opts.block.content, null, 2)}

INSTRUCTION: ${opts.instruction}`;

  const result = await runTask({
    taskType: "block.rewrite",
    userId: opts.userId,
    courseId: opts.courseId,
    input: {
      system: REWRITE_BLOCK_PROMPT,
      user: userMsg,
      maxTokens: 1024,
    },
  });

  const parsed = extractJson(result.text) as Record<string, unknown>;
  const clarifying = parseClarifyingQuestion(parsed.clarifying_question);
  if (clarifying) {
    return { kind: "clarifying_question", question: clarifying.question, options: clarifying.options };
  }
  // Prefer the new `{ content: {...} }` envelope. Fall back to the bare
  // object ONLY when it has no `clarifying_question` field at all and looks
  // like the same shape as the input content — this prevents a malformed
  // clarification payload (e.g. `{question:"..."}` without the wrapper)
  // from being silently persisted as block content.
  if (parsed.content && typeof parsed.content === "object") {
    return { kind: "result", content: parsed.content as Record<string, unknown> };
  }
  // Legacy fallback: treat the parsed object as content only if it shares
  // at least one key with the original block's content shape.
  const inputKeys = Object.keys(opts.block.content ?? {});
  const sharesKey = inputKeys.some((k) => Object.prototype.hasOwnProperty.call(parsed, k));
  if (sharesKey) {
    return { kind: "result", content: parsed };
  }
  throw new Error("AI rewrite returned an unrecognised payload shape");
}
