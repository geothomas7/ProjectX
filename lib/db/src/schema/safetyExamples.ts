import { pgTable, uuid, text, timestamp, vector, index } from "drizzle-orm/pg-core";
import { EMBEDDING_DIM } from "./routingExamples";

/**
 * Seed examples for the on-topic safety classifier (Task #82).
 *
 * Agent X embeds incoming user prompts with the same local hash embedder
 * used for routing, then finds the nearest example here. If the nearest
 * neighbour is labelled "off_topic" AND the cosine distance is below the
 * confidence threshold, the call is refused as off-topic. Default-allow
 * under uncertainty — we'd rather let a borderline prompt through than
 * silently refuse legitimate course-building work.
 */
export const safetyExamplesTable = pgTable(
  "safety_examples",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "on_topic" — course building / training / instructional design.
     *  "off_topic" — anything else (medical advice, legal advice, hate, etc.) */
    label: text("label").notNull(),
    examplePrompt: text("example_prompt").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIM }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    labelIdx: index("safety_examples_label_idx").on(t.label),
  }),
);

export type SafetyExample = typeof safetyExamplesTable.$inferSelect;
