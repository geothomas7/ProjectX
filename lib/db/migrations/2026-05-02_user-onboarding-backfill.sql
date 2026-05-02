-- Task #48 follow-up: backfill onboarding completion for existing users.
--
-- The previous migration added `onboarding_completed_at` as nullable so
-- brand-new signups get the welcome flow. But every pre-existing user
-- also defaulted to NULL, which would have caused the publish-button
-- tooltip and first-export toast to fire for people who have already
-- been using the product for months.
--
-- Anyone who has at least one course (regardless of state) clearly is
-- not a brand-new user and is treated as already onboarded. New
-- accounts created after this migration runs are unaffected because
-- they have no courses yet. Idempotent: safe to re-run.
UPDATE users
SET onboarding_completed_at = now()
WHERE onboarding_completed_at IS NULL
  AND EXISTS (
    SELECT 1 FROM courses WHERE courses.user_id = users.id
  );
