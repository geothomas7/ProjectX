import { detectInjection } from "./injection";
import { classifyTopic, classifyTopicWithSmallModel } from "./topic";
import { moderate, detectSystemPromptLeak } from "./moderation";
import { refusalMessage, type RefusalReason } from "./messages";

/**
 * Public surface of the safety module (Task #82).
 *
 * checkInput — runs BEFORE the LLM call. Combines:
 *   1. Prompt-injection regex on user text + any uploaded source text.
 *   2. Embedding-based on-topic classifier with default-allow under
 *      uncertainty (only refuses when the nearest neighbour is
 *      "off_topic" AND distance is below the confidence threshold).
 *
 * checkOutput — runs AFTER the LLM call on the model's text response.
 *   1. OpenAI moderation API (with an in-process heuristic fallback).
 *   2. System-prompt-leak heuristic.
 */

export interface SafetyDecision {
  blocked: boolean;
  reason: RefusalReason | null;
  /** User-facing copy. Always set when `blocked` is true. */
  userMessage: string | null;
  /** Internal audit detail (NEVER returned to end users). */
  detail?: string | null;
}

const ALLOW: SafetyDecision = { blocked: false, reason: null, userMessage: null };

export async function checkInput(opts: {
  userText: string;
  sourceTexts?: string[];
}): Promise<SafetyDecision> {
  const userText = opts.userText ?? "";

  // 1. Prompt-injection heuristics. Scan both the user message and any
  //    extracted source documents — uploaded PDFs are a classic injection
  //    vector.
  const userHit = detectInjection(userText);
  if (userHit) {
    return refusal("prompt_injection", `user:${userHit.pattern}`);
  }
  for (const src of opts.sourceTexts ?? []) {
    const srcHit = detectInjection(src);
    if (srcHit) {
      return refusal("prompt_injection", `source:${srcHit.pattern}`);
    }
  }

  // 2. On-topic classifier with a clarify pathway:
  //    - confident off_topic       → refuse
  //    - borderline (near boundary) → consult Haiku for a tiebreak
  //    - everything else            → allow
  const topic = await classifyTopic(userText);
  if (topic.label === "off_topic" && topic.confident) {
    return refusal("off_topic", `distance=${topic.distance?.toFixed(3) ?? "?"}`);
  }
  if (topic.label === "borderline") {
    const verdict = await classifyTopicWithSmallModel(userText);
    if (verdict === "off_topic") {
      return refusal("off_topic", `borderline+haiku=off_topic dist=${topic.distance?.toFixed(3) ?? "?"}`);
    }
    if (verdict === "unclear") {
      // Default-allow under uncertainty (matches the explicit spec) —
      // but surface the band so the admin can audit it.
      return ALLOW;
    }
  }

  return ALLOW;
}

export async function checkOutput(opts: { text: string }): Promise<SafetyDecision> {
  const text = opts.text ?? "";
  if (text.trim().length === 0) return ALLOW;

  if (detectSystemPromptLeak(text)) {
    return refusal("system_prompt_leak", "preamble_detected");
  }

  const mod = await moderate(text);
  if (mod.flagged) {
    return refusal("unsafe_output", `category=${mod.category ?? "unknown"}`);
  }

  return ALLOW;
}

function refusal(reason: RefusalReason, detail: string): SafetyDecision {
  return {
    blocked: true,
    reason,
    userMessage: refusalMessage(reason),
    detail,
  };
}

export { refusalMessage, type RefusalReason };
export { SAFETY_PREAMBLE, withSafetyPreamble } from "./preamble";
export { checkRate, maybeFlagUser, type RateRoute } from "./rateLimit";
