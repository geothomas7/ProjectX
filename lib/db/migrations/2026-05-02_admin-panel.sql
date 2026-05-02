-- Admin / operator panel — schema additions for Task #43.
-- Idempotent: every ALTER / CREATE uses IF NOT EXISTS so re-running
-- the migration runner (or re-applying after a `drizzle-kit push` that
-- has already added the columns) is a safe no-op.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_admin         boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_operator      boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspended        boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspended_reason text,
  ADD COLUMN IF NOT EXISTS deleted_at       timestamptz;

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name         text NOT NULL,
  email             text NOT NULL,
  role              text,
  organization_name text,
  organization_size text,
  industry          text,
  country           text,
  training_need     text,
  source            text NOT NULL DEFAULT 'web',
  status            text NOT NULL DEFAULT 'new',
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS waitlist_entries_status_idx ON waitlist_entries (status);
CREATE INDEX IF NOT EXISTS waitlist_entries_email_idx  ON waitlist_entries (email);

CREATE TABLE IF NOT EXISTS platform_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

CREATE TABLE IF NOT EXISTS platform_settings_audit (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key        text NOT NULL,
  user_id    uuid NOT NULL,
  action     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_settings_audit_key_created_at_idx
  ON platform_settings_audit (key, created_at);
