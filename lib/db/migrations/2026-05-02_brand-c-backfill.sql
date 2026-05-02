-- Task #42 — Brand Direction C rollout. One-shot migration that:
--   1. Moves the column DEFAULT on users.primary_color / users.accent_color
--      to the new Brand C hexes (also handled idempotently by drizzle push).
--   2. Back-fills existing rows that are still on the OLD platform defaults
--      so they pick up the new palette automatically. Rows whose values
--      differ from the old defaults (i.e. users who personalised their
--      branding on /settings/branding) are intentionally left alone.
--
-- Idempotent: ALTER ... SET DEFAULT is a no-op once already set; the
-- UPDATE statements only match rows still on the OLD defaults, so re-running
-- this file is safe.

ALTER TABLE users ALTER COLUMN primary_color SET DEFAULT '#2B4B6F';
ALTER TABLE users ALTER COLUMN accent_color  SET DEFAULT '#C47A2E';

UPDATE users
   SET primary_color = '#2B4B6F'
 WHERE primary_color = '#0F4C5C';

UPDATE users
   SET accent_color = '#C47A2E'
 WHERE accent_color = '#E8963E';
