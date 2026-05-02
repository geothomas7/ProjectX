-- Task #42 — Brand Direction C rollout. One-shot migration that:
--   1. Moves the column DEFAULT on users.primary_color / users.accent_color
--      to the new Brand C hexes (also handled idempotently by drizzle push).
--   2. Back-fills existing rows that are still on the OLD platform defaults
--      so they pick up the new palette automatically.
--
-- Customisation discipline: a user who has changed EITHER colour on
-- /settings/branding has shown intent to manage their own brand. We must
-- not touch the un-customised half — flipping their other colour to the
-- new platform amber/slate could break the harmony they chose. The single
-- UPDATE below therefore requires BOTH columns to still match the OLD
-- defaults before it will rewrite the row.
--
-- Idempotent: ALTER ... SET DEFAULT is a no-op once already set; the
-- UPDATE only matches rows still on BOTH old defaults, so re-running this
-- file is safe.

ALTER TABLE users ALTER COLUMN primary_color SET DEFAULT '#2B4B6F';
ALTER TABLE users ALTER COLUMN accent_color  SET DEFAULT '#C47A2E';

UPDATE users
   SET primary_color = '#2B4B6F',
       accent_color  = '#C47A2E'
 WHERE primary_color = '#0F4C5C'
   AND accent_color  = '#E8963E';
