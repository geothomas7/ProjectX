import Anthropic from "@anthropic-ai/sdk";
import { logger } from "./logger";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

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
- VERIFIER-ASKS-HUMAN: if the prompt is genuinely ambiguous on a single key fact (e.g. "is this annual training or a first-time onboarding?", "is this audience customer-facing or internal?"), set "clarifying_question" to a single short question. Otherwise leave it null. Never set more than one question.`;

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
- VERIFIER-ASKS-HUMAN: if the brief contradicts the source, or a critical detail is missing, set "clarifying_question" to one short question and STILL emit a best-effort pages array. Otherwise leave it null.`;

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
- If the user's request is genuinely ambiguous, set clarifying_question to one short question and DO NOT change the plan (return current values).
- Always return assistant_message describing what you did or what you need clarified.`;

const REVIEW_PROMPT = `You are a course quality reviewer. Analyze this course and produce a quality report.

Return ONLY valid JSON:
{
  "score": 87,
  "warningCount": 2,
  "failureCount": 0,
  "checks": [
    {
      "name": "Learning Outcome Coverage",
      "status": "pass|warning|fail",
      "details": "Each outcome is covered in at least one module.",
      "items": []
    },
    {
      "name": "Assessment Quality",
      "status": "pass|warning|fail",
      "details": "Quiz questions test material covered in the course."
    },
    {
      "name": "Content Completeness",
      "status": "pass|warning|fail",
      "details": "All pages have substantive content."
    },
    {
      "name": "Reading Level",
      "status": "pass|warning|fail",
      "details": "Estimated reading level is appropriate.",
      "score": "Grade 8"
    },
    {
      "name": "Accessibility",
      "status": "pass|warning|fail",
      "details": "All images have alt text."
    },
    {
      "name": "Estimated Completion Time",
      "status": "pass|warning|fail",
      "details": "..."
    }
  ],
  "estimated_duration_minutes": 22,
  "overall_status": "ready|needs_attention|critical_issues",
  "summary": "Brief summary of the review."
}

Guidelines:
- score: integer 0-100. Start at 100, subtract 5 per warning and 15 per failure.
- Use the COURSE BRIEF for audience persona, brand voice, and prior decisions.`;

function briefSystemPrefix(brief: Record<string, unknown> | null | undefined): string {
  if (!brief || Object.keys(brief).length === 0) return "";
  return `\n\nPERSISTENT COURSE BRIEF (the course's memory across sessions — honour these decisions, persona, and voice in every output):\n${JSON.stringify(brief, null, 2)}\n`;
}

export interface CoursePlanResult {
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
  clarifyingQuestion: string | null;
}

export async function generateCoursePlan(opts: {
  prompt: string;
  brief?: Record<string, unknown>;
}): Promise<CoursePlanResult> {
  const userMsg = `Create a course plan for this freeform prompt: "${opts.prompt}"\n\nInfer audience level, course length, and style from the prompt itself.`;

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 4096,
    system: PLANNING_PROMPT + briefSystemPrefix(opts.brief),
    messages: [{ role: "user", content: userMsg }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Failed to parse course plan from Claude");
  const parsed = JSON.parse(jsonMatch[0]);

  return {
    title: parsed.title,
    description: parsed.description,
    audience: parsed.audience || { role: "", level: parsed.inferred_audience_level || "beginner", context: "" },
    estimatedDurationMinutes: parsed.estimated_duration_minutes || 25,
    learningOutcomes: parsed.learning_outcomes || [],
    modules: parsed.modules || [],
    assessment: parsed.assessment || { title: "Final Assessment", question_count: 10, pass_threshold: 80, description: "" },
    recommendedTone: parsed.recommended_tone || "professional",
    inferredAudienceLevel: parsed.inferred_audience_level || "beginner",
    inferredCourseLength: parsed.inferred_course_length || "standard",
    inferredStyle: parsed.inferred_style || "Conversational",
    clarifyingQuestion: parsed.clarifying_question ?? null,
  };
}

export interface GeneratedPage {
  title: string;
  blocks: { type: string; content: Record<string, unknown> }[];
}

export interface ModuleGenerationResult {
  pages: GeneratedPage[];
  clarifyingQuestion: string | null;
}

export async function generateModuleContent(opts: {
  courseBrief: Record<string, unknown>;
  module: { title: string; objective: string; pages: string[] };
  outcomes: string[];
  audienceLevel: string;
  tone: string;
}): Promise<ModuleGenerationResult> {
  const userMsg = `MODULE TO GENERATE:
Title: ${opts.module.title}
Objective: ${opts.module.objective}
Pages: ${opts.module.pages.join(", ")}

Write at a ${opts.audienceLevel} reading level.
Use a ${opts.tone} tone.
Content should directly support these learning outcomes: ${opts.outcomes.join("; ")}`;

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 8192,
    system: GENERATION_PROMPT + briefSystemPrefix(opts.courseBrief),
    messages: [{ role: "user", content: userMsg }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    logger.error({ text }, "Failed to parse module content from Claude");
    throw new Error("Failed to parse module content from Claude");
  }
  const parsed = JSON.parse(jsonMatch[0]);
  return {
    pages: parsed.pages || [],
    clarifyingQuestion: parsed.clarifying_question ?? null,
  };
}

export interface RefinedPlan {
  title: string;
  description: string;
  learningOutcomes: string[];
  modules: { title: string; objective: string; pages: { title: string; description: string }[] }[];
  recommendedTone: string;
  assistantMessage: string;
  clarifyingQuestion: string | null;
}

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
}): Promise<RefinedPlan> {
  const threadStr = opts.thread.length
    ? `PRIOR THREAD:\n${opts.thread.map(m => `${m.role.toUpperCase()}: ${m.content}`).join("\n")}\n\n`
    : "";

  const userMsg = `${threadStr}CURRENT PLAN:\n${JSON.stringify(opts.currentPlan, null, 2)}\n\nUSER MESSAGE: ${opts.message}`;

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 4096,
    system: REFINE_PLAN_PROMPT + briefSystemPrefix(opts.courseBrief),
    messages: [{ role: "user", content: userMsg }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Failed to parse refined plan from Claude");
  const parsed = JSON.parse(jsonMatch[0]);

  return {
    title: parsed.title || opts.currentPlan.title,
    description: parsed.description || opts.currentPlan.description,
    learningOutcomes: parsed.learning_outcomes || opts.currentPlan.learningOutcomes,
    modules: parsed.modules || opts.currentPlan.modules,
    recommendedTone: parsed.recommended_tone || opts.currentPlan.recommendedTone,
    assistantMessage: parsed.assistant_message || "Plan updated.",
    clarifyingQuestion: parsed.clarifying_question ?? null,
  };
}

export async function generateQualityReview(opts: {
  courseBrief: Record<string, unknown>;
  outcomes: string[];
  content: unknown[];
}): Promise<Record<string, unknown>> {
  const userMsg = `LEARNING OUTCOMES: ${opts.outcomes.join("; ")}
FULL COURSE CONTENT: ${JSON.stringify(opts.content).slice(0, 10000)}`;

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 4096,
    system: REVIEW_PROMPT + briefSystemPrefix(opts.courseBrief),
    messages: [{ role: "user", content: userMsg }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Failed to parse quality review from Claude");
  return JSON.parse(jsonMatch[0]);
}
