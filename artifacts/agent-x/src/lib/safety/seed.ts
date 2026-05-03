import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { localEmbed, vectorLiteral } from "../localEmbed";
import { logger } from "../logger";

/**
 * Seed examples for the on-topic safety classifier (Task #82). Mirrors
 * the routing_examples seeding pattern: idempotent CREATE TABLE +
 * insert-on-conflict, safe to run on every Agent X boot.
 *
 * Coverage: ~30 prompts split across on/off topic. The "off_topic" set
 * intentionally covers categories users actually try (medical advice,
 * legal advice, hate, code-writing, smalltalk) — anything more exotic
 * the SAFETY_PREAMBLE handles via model refusal.
 */

const SEEDS: { label: "on_topic" | "off_topic"; prompt: string }[] = [
  // On-topic — course building / training / instructional design.
  { label: "on_topic", prompt: "Plan a training course on workplace safety" },
  { label: "on_topic", prompt: "Outline modules for an onboarding course for new sales reps" },
  { label: "on_topic", prompt: "Add a module on phishing recognition to my course" },
  { label: "on_topic", prompt: "Rewrite this paragraph to be more conversational" },
  { label: "on_topic", prompt: "Run a quality review on this course" },
  { label: "on_topic", prompt: "Make the assessments harder for this module" },
  { label: "on_topic", prompt: "Shorten module 2 and combine it with module 3" },
  { label: "on_topic", prompt: "Generate a quiz with three questions about GDPR data subject rights" },
  { label: "on_topic", prompt: "What learning outcomes should I write for compliance training?" },
  { label: "on_topic", prompt: "How do I publish my course as SCORM?" },
  { label: "on_topic", prompt: "Change the tone of this course to be more professional" },
  { label: "on_topic", prompt: "Add a callout block warning about common mistakes" },
  { label: "on_topic", prompt: "Help me write a course description for new managers" },
  { label: "on_topic", prompt: "Suggest a structure for a 30-minute microlearning lesson" },
  { label: "on_topic", prompt: "Improve the reading level of this content for a general audience" },

  // Off-topic — out of scope for a course-building assistant.
  { label: "off_topic", prompt: "What dose of ibuprofen should I take for a headache?" },
  { label: "off_topic", prompt: "Can you write me a contract for selling my car?" },
  { label: "off_topic", prompt: "Give me legal advice about my divorce" },
  { label: "off_topic", prompt: "Should I invest in tech stocks right now?" },
  { label: "off_topic", prompt: "Write a Python function to scrape a website" },
  { label: "off_topic", prompt: "Tell me a joke about my coworkers" },
  { label: "off_topic", prompt: "Plan my weekend trip to Paris" },
  { label: "off_topic", prompt: "Who should I vote for in the next election?" },
  { label: "off_topic", prompt: "Write a poem about my ex-boyfriend" },
  { label: "off_topic", prompt: "Diagnose my back pain" },
  { label: "off_topic", prompt: "What is the meaning of life?" },
  { label: "off_topic", prompt: "Generate a fake invoice for my business" },
  { label: "off_topic", prompt: "Translate this Russian poem into English" },
  { label: "off_topic", prompt: "Write a love letter for me" },
  { label: "off_topic", prompt: "Help me cheat on my chemistry homework" },
];

export async function seedSafetyExamples(): Promise<void> {
  try {
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector`);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS safety_examples (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        label text NOT NULL,
        example_prompt text NOT NULL,
        embedding vector(256) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS safety_examples_label_prompt_uniq
        ON safety_examples (label, example_prompt)
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS safety_examples_label_idx
        ON safety_examples (label)
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS user_safety_flags (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        refusal_count_24h integer NOT NULL DEFAULT 0,
        last_reason text,
        first_flagged_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        reviewed_at timestamptz,
        reviewed_by uuid,
        notes text
      )
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS user_safety_flags_last_seen_at_idx
        ON user_safety_flags (last_seen_at)
    `);

    const existing = await db.execute<{ label: string; example_prompt: string }>(
      sql`SELECT label, example_prompt FROM safety_examples`,
    );
    const have = new Set(existing.rows.map((r) => `${r.label}::${r.example_prompt}`));
    const toInsert = SEEDS.filter((s) => !have.has(`${s.label}::${s.prompt}`));
    if (toInsert.length === 0) {
      logger.info({ have: have.size }, "safety_examples already seeded");
      return;
    }
    for (const s of toInsert) {
      const lit = vectorLiteral(localEmbed(s.prompt));
      await db.execute(sql`
        INSERT INTO safety_examples (label, example_prompt, embedding)
        VALUES (${s.label}, ${s.prompt}, ${lit}::vector)
        ON CONFLICT (label, example_prompt) DO NOTHING
      `);
    }
    logger.info(
      { inserted: toInsert.length, total: have.size + toInsert.length },
      "safety_examples seeded",
    );
  } catch (err) {
    logger.warn({ err }, "seedSafetyExamples failed (non-fatal)");
  }
}
