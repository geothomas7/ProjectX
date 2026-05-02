-- Promote waitlist_entries.status from free-form text to a strict enum.
-- This locks status values at the DB level so a buggy code path can't
-- write garbage like 'declned' or 'rejected'. Existing rows are coerced
-- by the cast (no rename needed because all current values already match
-- the four allowed states).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'waitlist_status'
  ) THEN
    CREATE TYPE waitlist_status AS ENUM ('new', 'contacted', 'admitted', 'declined');
  END IF;
END$$;

ALTER TABLE waitlist_entries
  ALTER COLUMN status DROP DEFAULT;

ALTER TABLE waitlist_entries
  ALTER COLUMN status TYPE waitlist_status
  USING status::waitlist_status;

ALTER TABLE waitlist_entries
  ALTER COLUMN status SET DEFAULT 'new'::waitlist_status;
