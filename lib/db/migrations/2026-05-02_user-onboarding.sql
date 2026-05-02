-- Task #48: First-run onboarding state on the users table.
--
-- `training_focus` is the answer to the one-question follow-up shown after
-- the welcome modal (workplace_safety / compliance / hr / cybersecurity /
-- sales / other). Stored as freeform text so we can grow the option set
-- without another migration; the UI side gates inputs to a known list.
--
-- `onboarding_completed_at` is set by the client the first time either
--   (a) the publish-button tooltip is dismissed, or
--   (b) a SCORM export succeeds.
-- A non-null value suppresses every onboarding nudge (welcome modal,
-- pre-fill, tooltip, success toast) thereafter. Idempotent.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS training_focus          text,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz;
