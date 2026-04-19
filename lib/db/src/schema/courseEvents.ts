import { pgTable, uuid, text, timestamp, jsonb, index } from "drizzle-orm/pg-core";

/**
 * Anonymous course-engagement events from the public /preview/:id learner
 * view. Used by the per-course analytics dashboard. No PII is collected;
 * `sessionId` is a cookie value generated client-side.
 *
 * Event types:
 *   - "view"           : learner opened the course (fired once per session)
 *   - "page_view"      : learner navigated to a page (pageId required)
 *   - "quiz_answer"    : learner submitted a quiz answer
 *                        payload: { blockId, correct: boolean }
 *   - "course_complete": learner reached the last page (fired once per session)
 */
export const courseEventsTable = pgTable(
  "course_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: text("session_id").notNull(),
    courseId: uuid("course_id").notNull(),
    pageId: uuid("page_id"),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    courseCreatedIdx: index("course_events_course_id_created_at_idx").on(t.courseId, t.createdAt),
    courseSessionIdx: index("course_events_course_id_session_id_idx").on(t.courseId, t.sessionId),
    courseTypeIdx: index("course_events_course_id_event_type_idx").on(t.courseId, t.eventType),
  }),
);

export type CourseEvent = typeof courseEventsTable.$inferSelect;
