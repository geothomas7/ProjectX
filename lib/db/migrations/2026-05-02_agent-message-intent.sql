-- Task #46: Universal agent orchestrator persists per-turn intent and a
-- structured result payload alongside the chat thread so the panel can
-- replay routed actions ("Refined plan", "Rewrote block", "Health re-checked")
-- without re-running them.
ALTER TABLE course_messages
  ADD COLUMN IF NOT EXISTS intent text,
  ADD COLUMN IF NOT EXISTS result_metadata jsonb;
