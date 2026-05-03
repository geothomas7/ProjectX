import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod";
import { runInternalTask } from "../lib/agent/wrappers";
import { extractJson, INTAKE_PROMPT } from "../lib/agent/prompts";
import { logger } from "../lib/logger";

/**
 * POST /v1/agent/intake — generate the kickoff questionnaire (Task #73).
 *
 * Input:  { userId, courseId?, prompt }
 * Output: { questionnaire: { questions: IntakeQuestion[] } }
 *
 * One Haiku call (taskType `agent.intake`); usage logged via runInternalTask.
 * Validation here is strict — we reject malformed shapes rather than passing
 * a half-broken questionnaire to the form, which would render badly.
 */

const router: IRouter = Router();

const Body = z.object({
  userId: z.string().uuid(),
  courseId: z.string().uuid().optional(),
  prompt: z.string().min(1).max(4000),
});

const QUESTION_TYPES = [
  "chip_select",
  "multi_select",
  "free_text",
  "file_upload",
  "link_input",
] as const;

const IntakeQuestion = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(200),
  // Accept both snake_case (canonical, per spec) and camelCase from the
  // model — small models slip between the two; we always emit snake_case.
  help_text: z.string().max(240).optional(),
  helpText: z.string().max(240).optional(),
  placeholder: z.string().max(160).optional(),
  type: z.enum(QUESTION_TYPES),
  options: z.array(z.string().min(1).max(60)).max(10).optional(),
  subjective: z.boolean().optional().default(false),
  required: z.boolean().optional().default(false),
});

const Questionnaire = z.object({
  questions: z.array(IntakeQuestion).min(4).max(14),
});

router.post("/v1/agent/intake", async (req: Request, res: Response) => {
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
    return;
  }
  const { userId, courseId, prompt } = parsed.data;

  try {
    const text = await runInternalTask({
      taskType: "agent.intake",
      system: INTAKE_PROMPT,
      user: `FREEFORM PROMPT:\n${prompt}`,
      maxTokens: 2048,
      userId,
      courseId,
    });

    const raw = extractJson(text) as Record<string, unknown>;
    const result = Questionnaire.safeParse(raw);
    if (!result.success) {
      logger.error({ raw, issues: result.error.flatten() }, "intake questionnaire failed schema");
      res.status(502).json({ error: "invalid_questionnaire", details: result.error.flatten() });
      return;
    }

    // Normalise + hard-enforce the product contract: 6–12 questions, unique
    // snake_case ids, `options` required for chip/multi (forbidden elsewhere),
    // and at most one `required: true`. The Zod schema is intentionally loose
    // (4–14, no id pattern) so we can repair small model mistakes here rather
    // than 502'ing the whole flow.
    const questions = enforceContract(result.data.questions);

    res.json({ questionnaire: { questions } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    logger.error({ err }, "intake call failed");
    res.status(502).json({ error: "intake_failed", message: msg });
  }
});

type Q = z.infer<typeof IntakeQuestion>;

const SNAKE_CASE_RE = /^[a-z][a-z0-9_]*$/;

function enforceContract(input: Q[]): Q[] {
  // 1. Per-question normalisation: snake_case the id, enforce the
  //    options-by-type rule, and downgrade chip/multi questions whose
  //    options the model forgot to a free_text fallback.
  const seen = new Set<string>();
  const cleaned: Q[] = [];
  for (const raw of input) {
    const q = normaliseOne(raw, seen);
    if (q) cleaned.push(q);
  }

  // 2. At-most-one required: keep the first required question in document
  //    order, downgrade the rest. Done before clamping so the trim step
  //    can preserve the right one.
  let sawRequired = false;
  const requiredCapped = cleaned.map((q) => {
    if (!q.required) return q;
    if (sawRequired) return { ...q, required: false };
    sawRequired = true;
    return q;
  });

  // 3. Count: trim to 12 (preserve the lone required + first-N rest), or
  //    pad to 6 with fallbacks (skipping any that would re-introduce a
  //    required question or clash with an existing id).
  if (requiredCapped.length > 12) {
    const required = requiredCapped.find((q) => q.required);
    const rest = requiredCapped.filter((q) => !q.required);
    const out = required ? [required, ...rest].slice(0, 12) : rest.slice(0, 12);
    return out;
  }
  if (requiredCapped.length < 6) {
    const ids = new Set(requiredCapped.map((q) => q.id));
    const padded = [...requiredCapped];
    const hasRequired = sawRequired;
    for (const fb of FALLBACK_QUESTIONS) {
      if (padded.length >= 6) break;
      if (ids.has(fb.id)) continue;
      // Don't introduce a second required when the model already had one.
      const safe = hasRequired && fb.required ? { ...fb, required: false } : fb;
      padded.push(safe);
      ids.add(fb.id);
    }
    return padded;
  }
  return requiredCapped;
}

function normaliseOne(q: Q, seen: Set<string>): Q | null {
  // Coerce to a unique snake_case id; drop the question if we cannot.
  let id = q.id.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!id || !SNAKE_CASE_RE.test(id)) return null;
  let candidate = id;
  let n = 2;
  while (seen.has(candidate)) candidate = `${id}_${n++}`;
  seen.add(candidate);

  // Coalesce camelCase → snake_case for help_text. Drop the camelCase key
  // so the wire payload is canonical.
  const help = q.help_text ?? q.helpText;
  const placeholder = q.placeholder;
  const base: Q = { ...q, id: candidate, help_text: help, helpText: undefined, placeholder };

  // Options-by-type contract.
  if (base.type === "chip_select" || base.type === "multi_select") {
    let opts = (base.options ?? []).filter((o) => o.trim().length > 0);
    if (opts.length < 2) {
      // Model forgot or gave only one option → degrade to free_text rather
      // than ship an unselectable chip widget to the UI.
      return { ...base, type: "free_text", options: undefined };
    }
    opts = opts.slice(0, 6);
    // Subjective chip_select questions must offer a "Decide for me" chip in
    // their options so the affordance is reachable inside the chip group
    // itself (the UI also renders a dashed companion button for parity
    // across all question types). Idempotent — never duplicate.
    if (base.type === "chip_select" && base.subjective) {
      if (!opts.some((o) => o.toLowerCase() === "decide for me")) {
        if (opts.length >= 6) opts = opts.slice(0, 5);
        opts.push("Decide for me");
      }
    }
    return { ...base, options: opts };
  }
  // file_upload / link_input / free_text MUST NOT carry chips.
  if (base.options && base.options.length > 0) {
    return { ...base, options: undefined };
  }
  return base;
}

const FALLBACK_QUESTIONS: Q[] = [
  {
    id: "primary_outcome",
    label: "What should learners be able to DO after the course?",
    type: "free_text",
    required: true,
    subjective: false,
  },
  {
    id: "audience_role",
    label: "Who is this course for?",
    type: "chip_select",
    options: ["New hires", "Existing staff", "Managers", "External partners"],
    subjective: false,
    required: false,
  },
  {
    id: "course_length",
    label: "How long should the course be?",
    type: "chip_select",
    options: ["Quick (10–15 min)", "Standard (20–30 min)", "Comprehensive (45+ min)"],
    subjective: false,
    required: false,
  },
  {
    id: "tone",
    label: "What tone fits this audience best?",
    type: "chip_select",
    options: ["Professional", "Conversational", "Scenario-based", "Technical"],
    subjective: true,
    required: false,
  },
  {
    id: "source_materials",
    label: "Any source documents we should learn from?",
    helpText: "Optional. Upload SOPs, slide decks or PDFs (≤ 10 MB each).",
    type: "file_upload",
    subjective: false,
    required: false,
  },
  {
    id: "reference_links",
    label: "Any reference links we should draw from?",
    type: "link_input",
    subjective: false,
    required: false,
  },
];

export default router;
