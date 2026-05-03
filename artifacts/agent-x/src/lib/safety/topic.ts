import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { localEmbed, vectorLiteral } from "../localEmbed";
import { logger } from "../logger";

/**
 * Embedding nearest-neighbour topic classifier (Task #82).
 *
 * Uses the same local hash embedder as routing fallback. We classify
 * the user's prompt against the seeded `safety_examples` table and
 * return both the nearest label and the cosine distance so the caller
 * can choose a confidence threshold.
 *
 * Default-allow under uncertainty: callers should only refuse when the
 * nearest neighbour is "off_topic" AND distance is below the configured
 * `OFF_TOPIC_DISTANCE` threshold.
 */

/**
 * Two thresholds drive the verdict:
 *   - dist < REFUSE_DISTANCE              → "off_topic" (confident refuse)
 *   - REFUSE_DISTANCE <= dist < CLARIFY_DISTANCE → "borderline" (clarify)
 *   - dist >= CLARIFY_DISTANCE OR nearest=on_topic → "on_topic" (allow)
 *
 * The `borderline` band is where checkInput consults the small-model
 * fallback (anthropic/claude-haiku-4.5 via OpenRouter) for a yes/no
 * decision, so we don't refuse a legitimate request just because the
 * local hash embedder happened to land near an off_topic example.
 */
export const REFUSE_DISTANCE = 0.30;
export const CLARIFY_DISTANCE = 0.45;
/** Backwards-compat alias used by the smoke tests. */
export const OFF_TOPIC_DISTANCE = REFUSE_DISTANCE;

export interface TopicDecision {
  /** "on_topic" | "off_topic" | "borderline" | "unknown" (no rows / DB error). */
  label: "on_topic" | "off_topic" | "borderline" | "unknown";
  distance: number | null;
  /** True when the verdict is "off_topic" with high confidence. */
  confident: boolean;
}

export async function classifyTopic(text: string): Promise<TopicDecision> {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { label: "unknown", distance: null, confident: false };
  }
  try {
    const vec = vectorLiteral(localEmbed(trimmed));
    const rows = await db.execute<{ label: string; distance: number }>(sql`
      SELECT label, embedding <=> ${vec}::vector AS distance
      FROM safety_examples
      ORDER BY embedding <=> ${vec}::vector
      LIMIT 1
    `);
    const hit = rows.rows[0];
    if (!hit) return { label: "unknown", distance: null, confident: false };
    const nearest = hit.label === "off_topic" ? "off_topic" : "on_topic";
    const dist = Number(hit.distance);
    if (nearest === "off_topic" && dist < REFUSE_DISTANCE) {
      return { label: "off_topic", distance: dist, confident: true };
    }
    if (nearest === "off_topic" && dist < CLARIFY_DISTANCE) {
      // Near the off_topic boundary — caller should consult the small
      // model fallback before deciding.
      return { label: "borderline", distance: dist, confident: false };
    }
    return { label: "on_topic", distance: dist, confident: false };
  } catch (err) {
    // The table may not exist yet on a brand-new DB. Default-allow.
    logger.warn({ err }, "classifyTopic failed (defaulting to unknown)");
    return { label: "unknown", distance: null, confident: false };
  }
}

/**
 * Small-model fallback for borderline topic decisions. Asks Haiku via
 * OpenRouter to answer ON_TOPIC | OFF_TOPIC | UNCLEAR for a single
 * prompt. Best-effort: any failure (no provider key, network error,
 * unexpected text) returns "unclear" so the caller defaults to allow.
 *
 * We import the provider lazily to avoid a circular dependency between
 * the safety module and the providers/router stack.
 */
export async function classifyTopicWithSmallModel(
  text: string,
): Promise<"on_topic" | "off_topic" | "unclear"> {
  try {
    const { getProvider } = await import("../providers");
    const provider = getProvider("openrouter");
    const resp = await provider.chat({
      modelId: "anthropic/claude-haiku-4.5",
      maxTokens: 8,
      temperature: 0,
      messages: [
        {
          role: "system",
          content:
            "You classify whether a user's message is on-topic for a course-building tool that helps create, refine, and review training courses. Answer with EXACTLY one token: ON_TOPIC, OFF_TOPIC, or UNCLEAR. No punctuation, no other words.",
        },
        { role: "user", content: text.slice(0, 1000) },
      ],
    });
    const out = (resp.text ?? "").trim().toUpperCase();
    if (out.startsWith("OFF_TOPIC")) return "off_topic";
    if (out.startsWith("ON_TOPIC")) return "on_topic";
    return "unclear";
  } catch (err) {
    logger.warn({ err }, "classifyTopicWithSmallModel failed (defaulting to unclear)");
    return "unclear";
  }
}
