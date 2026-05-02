import { pgTable, text, uuid, timestamp, jsonb, integer, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const coursesTable = pgTable("courses", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  status: text("status").notNull().default("draft"),
  courseBrief: jsonb("course_brief").notNull().default({}),
  courseHealth: jsonb("course_health"),
  pendingClarifyingQuestion: text("pending_clarifying_question"),
  pendingClarifyingOptions: jsonb("pending_clarifying_options").$type<string[] | null>(),
  template: text("template").notNull().default("professional"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  publishedAt: timestamp("published_at", { withTimezone: true }),
});

export const modulesTable = pgTable("modules", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id").notNull(),
  title: text("title").notNull(),
  objective: text("objective"),
  sortOrder: integer("sort_order").notNull().default(0),
  status: text("status").notNull().default("queued"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pagesTable = pgTable("pages", {
  id: uuid("id").primaryKey().defaultRandom(),
  moduleId: uuid("module_id").notNull(),
  title: text("title").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const blocksTable = pgTable("blocks", {
  id: uuid("id").primaryKey().defaultRandom(),
  pageId: uuid("page_id").notNull(),
  type: text("type").notNull(),
  content: jsonb("content").notNull().default({}),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const courseVersionsTable = pgTable(
  "course_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id").notNull(),
    version: integer("version").notNull(),
    label: text("label").notNull().default("Manual save"),
    snapshot: jsonb("snapshot").notNull().default({}),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
    publishedBy: uuid("published_by").notNull(),
  },
  (t) => ({
    // Cursor pagination on the audit-trail panel filters by course_id and
    // orders by version DESC; this composite index keeps that query fast even
    // for courses with thousands of snapshots.
    courseVersionIdx: index("course_versions_course_id_version_idx").on(t.courseId, t.version),
    courseVersionUniq: uniqueIndex("course_versions_course_id_version_uniq").on(t.courseId, t.version),
  }),
);

export const courseMessagesTable = pgTable("course_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id").notNull(),
  role: text("role").notNull(),
  content: text("content").notNull(),
  kind: text("kind").notNull().default("chat"),
  options: jsonb("options").$type<string[] | null>(),
  // Set by the unified agent orchestrator (Task #46) so replays + analytics
  // can group turns by classified intent without re-running the classifier.
  intent: text("intent"),
  // Structured payload describing what the orchestrator did on this turn
  // (e.g. modules changed, block id rewritten, review score). Schema is
  // open by design — see lib/agent/orchestrator.ts for the canonical shape.
  resultMetadata: jsonb("result_metadata").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertCourseMessageSchema = createInsertSchema(courseMessagesTable).omit({ id: true, createdAt: true });
export type InsertCourseMessage = z.infer<typeof insertCourseMessageSchema>;
export type CourseMessage = typeof courseMessagesTable.$inferSelect;

export const insertCourseSchema = createInsertSchema(coursesTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertCourse = z.infer<typeof insertCourseSchema>;
export type Course = typeof coursesTable.$inferSelect;

export const insertModuleSchema = createInsertSchema(modulesTable).omit({ id: true, createdAt: true });
export type InsertModule = z.infer<typeof insertModuleSchema>;
export type Module = typeof modulesTable.$inferSelect;

export const insertPageSchema = createInsertSchema(pagesTable).omit({ id: true, createdAt: true });
export type InsertPage = z.infer<typeof insertPageSchema>;
export type Page = typeof pagesTable.$inferSelect;

export const insertBlockSchema = createInsertSchema(blocksTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertBlock = z.infer<typeof insertBlockSchema>;
export type Block = typeof blocksTable.$inferSelect;

export const insertCourseVersionSchema = createInsertSchema(courseVersionsTable).omit({ id: true, publishedAt: true });
export type InsertCourseVersion = z.infer<typeof insertCourseVersionSchema>;
export type CourseVersion = typeof courseVersionsTable.$inferSelect;
