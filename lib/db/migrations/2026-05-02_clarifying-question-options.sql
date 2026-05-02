-- Task #45: Standardize clarifying-question contract.
-- Adds optional answer-chip arrays alongside the question text on both the
-- chat-thread message rows and the course's "pending question" pointer.
-- All ALTERs are idempotent so re-running is a no-op.

ALTER TABLE course_messages
  ADD COLUMN IF NOT EXISTS options jsonb;

ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS pending_clarifying_options jsonb;
