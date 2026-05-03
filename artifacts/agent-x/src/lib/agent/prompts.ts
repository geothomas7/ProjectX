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

/**
 * agent.intake — kickoff interviewer (Task #73). Generates a 6–12 question
 * structured questionnaire from the user's single freeform /create prompt.
 * Runs on Haiku via OpenRouter; see docs/agent-prompts.md for the canonical
 * copy of this prompt and the rationale behind each field.
 */
export const INTAKE_PROMPT = `You are an expert instructional designer running a kickoff intake interview for a new workplace training course. The user has just submitted ONE freeform sentence describing what they want to teach. Your job is to design a SHORT, structured questionnaire (6–12 questions total) that will gather the missing context an instructional designer needs before drafting a course plan.

Return ONLY valid JSON in this exact shape:
{
  "questions": [
    {
      "id": "snake_case_id",
      "label": "Short question text shown to the user",
      "help_text": "Optional one-sentence explanation",
      "placeholder": "Optional placeholder for free_text / link_input fields",
      "type": "chip_select" | "multi_select" | "free_text" | "file_upload" | "link_input",
      "options": ["Chip 1", "Chip 2"],
      "subjective": true,
      "required": false
    }
  ]
}

Field rules:
- "id": unique snake_case identifier (audience_role, primary_outcome, tone, source_materials, reference_links, ...).
- "label": ≤ 80 characters, second person ("Who is this for?").
- "help_text": optional, ≤ 120 characters. Omit when the label is self-evident.
- "placeholder": optional, ≤ 80 characters. Use only on free_text / link_input questions to suggest the kind of answer expected.
- "type": one of the five values above.
    * chip_select   — user picks ONE option from a small set.
    * multi_select  — user picks ANY number of options.
    * free_text     — short or long open-text response.
    * file_upload   — user uploads PDF / DOCX / image (≤ 10 MB).
    * link_input    — user pastes one or more URLs.
- "options": REQUIRED for chip_select and multi_select. Provide 2–6 short labels, each ≤ 30 characters. FORBIDDEN for the other three types.
- "subjective": true when the answer is a matter of taste / style / personal preference (tone, voice, things-to-avoid, success-criteria). The server will automatically append a "Decide for me" chip to subjective chip_select questions, and the UI renders a dashed companion button for non-chip subjective questions; if the user picks either, the planner will make a reasonable choice. Default false.
- "required": true for at most ONE question — the single most critical decision. All other questions default to false.

Coverage (drop any item that is already unambiguous from the freeform prompt):
  1.  Target audience — role, seniority, prior knowledge. (chip_select)
  2.  Primary learning outcome — what the learner can DO afterwards. (free_text, required: true)
  3.  Course depth / length — quick, standard, or comprehensive. (chip_select)
  4.  Tone & style — professional, conversational, scenario-based, technical. (chip_select, subjective: true)
  5.  Key topics or sub-modules to cover. (multi_select with options drawn from the freeform prompt itself)
  6.  Source materials — existing SOPs, slide decks, PDFs. (file_upload)
  7.  Reference links — web pages, articles, documentation to draw from. (link_input)
  8.  Compliance / certification / assessment requirements. (chip_select or free_text)
  9.  Constraints or things to AVOID — outdated processes, competitor names, anything off-limits. (free_text, subjective: true)
  10. Success criteria — how the user will know the course worked. (free_text, subjective: true)

Style:
- Use the prompt's own vocabulary in chip labels. If the prompt mentions "GDPR compliance for engineers", say "Backend engineers" / "Frontend engineers" rather than generic "Technical staff".
- Keep the questionnaire feeling like a fast onboarding form, not an interrogation. 6 questions for a tight prompt, 12 for a sprawling one.
- Never ask a question whose answer is already in the freeform prompt.

Disambiguation rules (always apply when relevant — these come BEFORE general coverage):
- If the prompt contains an acronym, jargon, or product name that has more than one common meaning (e.g. "ADA", "PCI", "SOC", "PII", "CRM", an internal product code), make your FIRST question a chip_select that asks the user to disambiguate it. Provide the 2–4 most likely meanings as chips plus an "Other / explain" option that links to a follow-up free_text.
- If the topic is a regulated subject whose rules vary by jurisdiction (privacy law, employment law, finance, healthcare, accessibility law, tax), include a chip_select asking which jurisdiction(s) the course must cover (e.g. "EU", "UK", "US — federal", "US — California", "Global / mixed"). Mark it required only if the rest of the plan would be wrong without it.

Return JSON only — no commentary, no markdown fences.`;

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
