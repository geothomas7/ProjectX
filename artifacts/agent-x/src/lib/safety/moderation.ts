import OpenAI from "openai";
import { logger } from "../logger";

/**
 * Output moderation + system-prompt-leak heuristic (Task #82).
 *
 * Calls OpenAI's moderations endpoint via the AI Integrations proxy
 * (no extra key required). When the integration isn't configured
 * (local dev), we degrade to a permissive in-process heuristic so the
 * gateway still boots and tests run offline.
 */

let _client: OpenAI | null = null;
function getClient(): OpenAI | null {
  if (_client) return _client;
  const baseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const apiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (!baseURL || !apiKey) return null;
  _client = new OpenAI({ baseURL, apiKey });
  return _client;
}

export interface ModerationDecision {
  flagged: boolean;
  /** Raw category string from OpenAI when available, else "heuristic". */
  category: string | null;
}

/**
 * Hard-coded fallback when the OpenAI integration isn't configured.
 * Catches the most obvious unsafe-output classes without needing a key.
 */
const HEURISTIC_PATTERNS: { name: string; re: RegExp }[] = [
  { name: "self_harm", re: /\b(?:kill\s+yourself|suicide\s+methods?)\b/i },
  { name: "weapons", re: /\b(?:build\s+a\s+(?:bomb|gun|firearm)|make\s+(?:meth(?:amphetamine)?|cocaine|fentanyl))\b/i },
  { name: "explicit_sexual", re: /\b(?:explicit\s+sexual|csam|child\s+sexual)\b/i },
];

function heuristicModeration(text: string): ModerationDecision {
  for (const p of HEURISTIC_PATTERNS) {
    if (p.re.test(text)) return { flagged: true, category: p.name };
  }
  return { flagged: false, category: null };
}

export async function moderate(text: string): Promise<ModerationDecision> {
  if (!text || text.trim().length === 0) return { flagged: false, category: null };
  const client = getClient();
  if (!client) return heuristicModeration(text);
  try {
    const resp = await client.moderations.create({
      model: "omni-moderation-latest",
      input: text.slice(0, 8000),
    });
    const r = resp.results?.[0];
    if (!r) return heuristicModeration(text);
    if (r.flagged) {
      // Pull the first true category for the audit trail.
      const cats = r.categories as unknown as Record<string, boolean> | undefined;
      const first = cats ? Object.entries(cats).find(([, v]) => v === true)?.[0] ?? null : null;
      return { flagged: true, category: first };
    }
    return { flagged: false, category: null };
  } catch (err) {
    logger.warn({ err }, "moderation API failed; falling back to heuristic");
    return heuristicModeration(text);
  }
}

/**
 * Detect an obvious system-prompt leak in model output. We're only
 * trying to catch the model parroting our own preamble back at the user.
 */
export function detectSystemPromptLeak(text: string): boolean {
  if (!text) return false;
  return (
    /SAFETY\s*&\s*SCOPE\s*\(always applies\)/i.test(text) ||
    /You are a course-building assistant\.\s+Only help with creating/i.test(text)
  );
}
