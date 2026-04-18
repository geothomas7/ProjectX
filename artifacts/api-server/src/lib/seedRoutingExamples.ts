import { db, routingExamplesTable } from "@workspace/db";
import { sql } from "drizzle-orm";
import { localEmbed, vectorLiteral } from "./aiEmbedding";
import { logger } from "./logger";
import type { TaskType } from "./aiRouter";

/**
 * Seed routing_examples on server boot, idempotently. We compare the
 * existing distinct (task_type, example_prompt) pairs against the desired
 * set and insert anything missing. Re-running is cheap and safe.
 *
 * Used by the embedding fallback in aiRouter.route(): a free-text prompt
 * with no explicit task type lands on its nearest neighbour here.
 */

const SEEDS: { taskType: TaskType; prompt: string }[] = [
  { taskType: "course.plan", prompt: "Plan a new training course on workplace safety basics" },
  { taskType: "course.plan", prompt: "Outline modules and learning outcomes for onboarding new sales reps" },
  { taskType: "course.plan", prompt: "Design a curriculum for GDPR compliance training" },
  { taskType: "course.plan", prompt: "Create a course structure that teaches first-line managers how to coach" },

  { taskType: "course.module", prompt: "Generate full content for the module on phishing email recognition" },
  { taskType: "course.module", prompt: "Write all pages and quizzes for the conflict resolution module" },
  { taskType: "course.module", prompt: "Produce content blocks for a module on GDPR data subject rights" },

  { taskType: "course.review", prompt: "Review this course for quality, gaps, and accessibility" },
  { taskType: "course.review", prompt: "Run a health check on the assessment and reading level" },
  { taskType: "course.review", prompt: "Audit this course against its learning outcomes" },

  { taskType: "course.refine", prompt: "Make the course shorter and more conversational" },
  { taskType: "course.refine", prompt: "Add a module on practical exercises and remove the history section" },
  { taskType: "course.refine", prompt: "Change the audience to senior engineers and tighten the outcomes" },

  { taskType: "block.rewrite", prompt: "Rewrite this paragraph to be more concise" },
  { taskType: "block.rewrite", prompt: "Soften the tone of this callout" },
  { taskType: "block.rewrite", prompt: "Make this quiz question harder and update the explanation" },
  { taskType: "block.rewrite", prompt: "Convert this bulleted list to flowing prose" },

  { taskType: "embed", prompt: "Embed this text for semantic search" },
];

export async function seedRoutingExamples(): Promise<void> {
  try {
    // Ensure pgvector + the schema this seed depends on exist before we
    // try to query routing_examples. This is the runtime equivalent of a
    // migration step for environments without a migration toolchain run.
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS vector`);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS routing_examples (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        task_type text NOT NULL,
        example_prompt text NOT NULL,
        embedding vector(256) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS routing_examples_task_prompt_uniq
        ON routing_examples (task_type, example_prompt)
    `);
    // Bootstrap ai_usage_events expanded columns (gateway metering).
    // Idempotent — safe on fresh and legacy databases.
    await db.execute(sql`
      ALTER TABLE ai_usage_events
        ADD COLUMN IF NOT EXISTS course_id uuid,
        ADD COLUMN IF NOT EXISTS task_type text,
        ADD COLUMN IF NOT EXISTS route text,
        ADD COLUMN IF NOT EXISTS provider text,
        ADD COLUMN IF NOT EXISTS model_id text,
        ADD COLUMN IF NOT EXISTS input_tokens integer,
        ADD COLUMN IF NOT EXISTS output_tokens integer,
        ADD COLUMN IF NOT EXISTS cost_usd double precision,
        ADD COLUMN IF NOT EXISTS latency_ms integer,
        ADD COLUMN IF NOT EXISTS status text,
        ADD COLUMN IF NOT EXISTS error_code text
    `);
    await db.execute(sql`ALTER TABLE ai_usage_events ALTER COLUMN kind DROP NOT NULL`);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS ai_usage_events_task_type_created_at_idx
        ON ai_usage_events (task_type, created_at)
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS ai_usage_events_user_id_created_at_idx
        ON ai_usage_events (user_id, created_at)
    `);
    const existing = await db.execute<{ task_type: string; example_prompt: string }>(
      sql`SELECT task_type, example_prompt FROM routing_examples`,
    );
    const have = new Set(existing.rows.map(r => `${r.task_type}::${r.example_prompt}`));
    const toInsert = SEEDS.filter(s => !have.has(`${s.taskType}::${s.prompt}`));
    if (toInsert.length === 0) {
      logger.info({ have: have.size }, "routing_examples already seeded");
      return;
    }
    for (const s of toInsert) {
      const lit = vectorLiteral(localEmbed(s.prompt));
      await db.execute(sql`
        INSERT INTO routing_examples (task_type, example_prompt, embedding)
        VALUES (${s.taskType}, ${s.prompt}, ${lit}::vector)
        ON CONFLICT (task_type, example_prompt) DO NOTHING
      `);
    }
    logger.info({ inserted: toInsert.length, total: have.size + toInsert.length }, "routing_examples seeded");
  } catch (err) {
    logger.warn({ err }, "seedRoutingExamples failed (non-fatal)");
  }
}
