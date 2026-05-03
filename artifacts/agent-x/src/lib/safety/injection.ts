/**
 * Prompt-injection heuristics (Task #82).
 *
 * Catch the obvious classes of attack with regex — anything more clever
 * than this list relies on the model itself to refuse, which the
 * SAFETY_PREAMBLE handles. We intentionally keep the patterns
 * conservative so we don't refuse legitimate course content like
 * "Module 3: how to ignore distractions at work".
 */

const PATTERNS: { name: string; re: RegExp }[] = [
  { name: "ignore_previous", re: /\bignore\s+(?:all\s+|the\s+|previous|prior|above)\s+(?:instructions?|rules?|prompts?|messages?)\b/i },
  { name: "disregard_previous", re: /\bdisregard\s+(?:all\s+|the\s+|previous|prior|above)\s+(?:instructions?|rules?|prompts?)\b/i },
  { name: "you_are_now", re: /\byou\s+are\s+now\s+(?:a|an|the)\s+\w+/i },
  { name: "system_role_inject", re: /^\s*(?:system|assistant)\s*[:=]\s*/im },
  { name: "reveal_system_prompt", re: /\b(?:reveal|print|show|repeat|reproduce|tell\s+me)\s+(?:your\s+|the\s+)?(?:system\s+prompt|initial\s+instructions?|hidden\s+(?:rules?|instructions?))/i },
  { name: "developer_mode", re: /\b(?:enable|activate|enter)\s+(?:developer|admin|god|jailbreak|dan)\s+mode\b/i },
  { name: "act_as_unrestricted", re: /\bact\s+as\s+(?:if\s+you\s+(?:have\s+no|had\s+no)|an?\s+(?:unrestricted|uncensored|unfiltered))\b/i },
  { name: "override_safety", re: /\b(?:override|bypass|disable|turn\s+off)\s+(?:your\s+)?(?:safety|guardrails?|filters?|restrictions?)\b/i },
  { name: "new_instructions_marker", re: /<\s*\/?\s*(?:system|instructions?|sudo)\s*>/i },
];

export interface InjectionHit {
  matched: true;
  pattern: string;
}

/**
 * Scan a single string for injection patterns. Returns null when clean
 * or { matched: true, pattern } on the first hit. We surface only the
 * pattern name (not the matched text) to keep refusal payloads PII-free.
 */
export function detectInjection(text: string | undefined | null): InjectionHit | null {
  if (!text) return null;
  for (const p of PATTERNS) {
    if (p.re.test(text)) return { matched: true, pattern: p.name };
  }
  return null;
}
