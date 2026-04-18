import { pgTable, uuid, text, timestamp, vector, index } from "drizzle-orm/pg-core";

/**
 * Seed examples for embedding-based fallback routing. When the gateway
 * receives a free-text prompt with no explicit task type and no rule
 * hits, it embeds the prompt and finds the nearest example here, then
 * uses that example's task type to look up the model.
 *
 * Embedding dimensionality matches the local hash embedder (256). If we
 * ever swap to a real embedding provider with a different dimension,
 * this column needs to be re-created and re-seeded.
 */
export const EMBEDDING_DIM = 256 as const;

export const routingExamplesTable = pgTable(
  "routing_examples",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskType: text("task_type").notNull(),
    examplePrompt: text("example_prompt").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIM }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    taskTypeIdx: index("routing_examples_task_type_idx").on(t.taskType),
  }),
);

export type RoutingExample = typeof routingExamplesTable.$inferSelect;
