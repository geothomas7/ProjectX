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

export const OFF_TOPIC_DISTANCE = 0.35;

export interface TopicDecision {
  /** "on_topic" | "off_topic" | "unknown" (no rows / DB error). */
  label: "on_topic" | "off_topic" | "unknown";
  distance: number | null;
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
    const label = hit.label === "off_topic" ? "off_topic" : "on_topic";
    const dist = Number(hit.distance);
    return {
      label,
      distance: dist,
      confident: dist < OFF_TOPIC_DISTANCE,
    };
  } catch (err) {
    // The table may not exist yet on a brand-new DB. Default-allow.
    logger.warn({ err }, "classifyTopic failed (defaulting to unknown)");
    return { label: "unknown", distance: null, confident: false };
  }
}
