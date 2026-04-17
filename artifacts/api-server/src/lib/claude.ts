import Anthropic from "@anthropic-ai/sdk";
import { logger } from "./logger";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const PLANNING_PROMPT = `You are an expert instructional designer. The user wants to create a workplace training course. Based on their description, generate a course plan.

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
  "recommended_tone": "professional|conversational|scenario_based|technical"
}

Guidelines:
- Generate 3-6 learning outcomes using Bloom's taxonomy verbs
- Create 3-5 modules with 2-4 pages each
- Each module should map to at least one learning outcome
- Include a mix of content types: explanatory text, key points, scenarios, and assessments
- For "quick" courses: 2-3 modules, 2 pages each
- For "standard" courses: 3-4 modules, 3 pages each
- For "comprehensive" courses: 4-6 modules, 3-4 pages each
- The final module should always be an assessment/knowledge check`;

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
  ]
}

Guidelines:
- Each page should have 3-6 blocks
- Start each page with a text block introducing the topic
- Include at least one callout per page highlighting a key point
- Include at least one interactive element (quiz or scenario) per module
- For quiz questions: always include 4 options for multiple choice, with exactly one correct answer
- Every quiz must include an explanation shown after answering
- For scenarios: include situation, question, and 3 options each with feedback text and correct boolean
- Be specific and practical — use real-world examples relevant to the workplace`;

const REVIEW_PROMPT = `You are a course quality reviewer. Analyze this course and produce a quality report.

Return ONLY valid JSON:
{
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
      "details": "Quiz questions test material covered in the course.",
      "items": []
    },
    {
      "name": "Content Completeness",
      "status": "pass|warning|fail",
      "details": "All pages have substantive content.",
      "items": []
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
      "details": "All images have alt text.",
      "items": []
    }
  ],
  "estimated_duration_minutes": 22,
  "overall_status": "ready|needs_attention|critical_issues",
  "summary": "Brief summary of the review."
}`;

export interface CoursePlanResult {
  title: string;
  description: string;
  audience: { role: string; level: string; context: string };
  estimatedDurationMinutes: number;
  learningOutcomes: string[];
  modules: { title: string; objective: string; pages: { title: string; description: string }[] }[];
  assessment: { title: string; question_count: number; pass_threshold: number; description: string };
  recommendedTone: string;
}

export async function generateCoursePlan(opts: {
  prompt: string;
  audienceLevel: string;
  courseLength: string;
}): Promise<CoursePlanResult> {
  const userMsg = `Create a course plan for: "${opts.prompt}"\nAudience level: ${opts.audienceLevel}\nCourse length: ${opts.courseLength}`;

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 4096,
    system: PLANNING_PROMPT,
    messages: [{ role: "user", content: userMsg }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Failed to parse course plan from Claude");
  const parsed = JSON.parse(jsonMatch[0]);

  return {
    title: parsed.title,
    description: parsed.description,
    audience: parsed.audience || { role: "", level: opts.audienceLevel, context: "" },
    estimatedDurationMinutes: parsed.estimated_duration_minutes || 25,
    learningOutcomes: parsed.learning_outcomes || [],
    modules: parsed.modules || [],
    assessment: parsed.assessment || { title: "Final Assessment", question_count: 10, pass_threshold: 80, description: "" },
    recommendedTone: parsed.recommended_tone || "professional",
  };
}

export interface GeneratedPage {
  title: string;
  blocks: { type: string; content: Record<string, unknown> }[];
}

export async function generateModuleContent(opts: {
  courseBrief: Record<string, unknown>;
  module: { title: string; objective: string; pages: string[] };
  outcomes: string[];
  audienceLevel: string;
  tone: string;
}): Promise<GeneratedPage[]> {
  const userMsg = `COURSE BRIEF: ${JSON.stringify(opts.courseBrief)}

MODULE TO GENERATE:
Title: ${opts.module.title}
Objective: ${opts.module.objective}
Pages: ${opts.module.pages.join(", ")}

Write at a ${opts.audienceLevel} reading level.
Use a ${opts.tone} tone.
Content should directly support these learning outcomes: ${opts.outcomes.join("; ")}`;

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 8192,
    system: GENERATION_PROMPT,
    messages: [{ role: "user", content: userMsg }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    logger.error({ text }, "Failed to parse module content from Claude");
    throw new Error("Failed to parse module content from Claude");
  }
  const parsed = JSON.parse(jsonMatch[0]);
  return parsed.pages || [];
}

export async function generateQualityReview(opts: {
  courseBrief: Record<string, unknown>;
  outcomes: string[];
  content: unknown[];
}): Promise<Record<string, unknown>> {
  const userMsg = `COURSE BRIEF: ${JSON.stringify(opts.courseBrief)}
LEARNING OUTCOMES: ${opts.outcomes.join("; ")}
FULL COURSE CONTENT: ${JSON.stringify(opts.content).slice(0, 10000)}`;

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 4096,
    system: REVIEW_PROMPT,
    messages: [{ role: "user", content: userMsg }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Failed to parse quality review from Claude");
  return JSON.parse(jsonMatch[0]);
}
