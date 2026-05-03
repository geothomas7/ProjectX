/**
 * Prompts owned by Agent X's in-process orchestrator (Task #72).
 *
 * These were ported verbatim from artifacts/api-server/src/lib/claude.ts so
 * the orchestrator can stop reaching back into api-server. The clarifying
 * contract here matches the api-server one byte-for-byte — UI parsers in
 * the course-builder still expect this exact shape.
 */

export const CLARIFYING_DIRECTIVE = `
VERIFIER-ASKS-HUMAN CONTRACT (applies to every task type):
- Set "clarifying_question" to null when no question is needed.
- Otherwise return EITHER a plain string question OR an object:
  { "question": "<one short question>", "options": ["…", "…"] }
- Provide 2–4 short option chips (≤ 40 chars) covering the most likely
  answers when the choice is naturally enumerable. Omit "options" when
  freeform is the only sensible answer.
- Never set more than one question.`;

export const REFINE_PLAN_PROMPT = `You are an expert instructional designer refining an existing course plan based on a user message.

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

export const REVIEW_PROMPT = `You are a course quality reviewer. Analyze this course and produce a quality report.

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

export const REWRITE_BLOCK_PROMPT = `You are a copy editor improving a single course content block.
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

export function briefSystemPrefix(brief: Record<string, unknown> | null | undefined): string {
  if (!brief || Object.keys(brief).length === 0) return "";
  return `\n\nPERSISTENT COURSE BRIEF (the course's memory across sessions — honour these decisions, persona, and voice in every output):\n${JSON.stringify(brief, null, 2)}\n`;
}

export interface ClarifyingPayload {
  question: string;
  options: string[] | null;
}

/** Mirror of api-server's parseClarifyingQuestion — accepts string OR {question,options}. */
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

export function extractJson(text: string): unknown {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Failed to parse JSON from model response");
  return JSON.parse(jsonMatch[0]);
}
