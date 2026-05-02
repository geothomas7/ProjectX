-- SCORM Converter (Task #54): standalone /converter/ artifact tables.
--
-- `scorm_jobs` tracks one conversion (PDF/PPT/PPTX/DOC/DOCX -> SCORM 1.2 +
-- 2004 zip). The job moves through awaiting_upload -> uploaded? ->
-- processing -> converting -> packaging -> ready (or failed). Source PDFs,
-- rendered slide PNGs, and the two persisted SCORM zips all live in object
-- storage; their ids are stored on the row so the hourly cleanup sweeper
-- (lib/scormConverter/cleanup.ts) can delete them after `expires_at` passes
-- (24h TTL).
--
-- `scorm_converter_leads` is the email-gate capture log feeding the
-- AI Course Builder funnel. One row per /download request (so a user
-- generating both 1.2 and 2004 packages produces two rows). `scorm_version`
-- and `file_type` let the team segment leads by intent.
--
-- Idempotent so this re-runs cleanly on fresh checkouts.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'scorm_job_status') THEN
    CREATE TYPE scorm_job_status AS ENUM (
      'awaiting_upload',
      'uploaded',
      'processing',
      'converting',
      'packaging',
      'ready',
      'failed',
      'expired'
    );
  END IF;
END$$;

-- Older deployments created the enum before staged-progress was a
-- requirement; backfill the two new values so this migration is safe to
-- re-run against any environment.
ALTER TYPE scorm_job_status ADD VALUE IF NOT EXISTS 'converting';
ALTER TYPE scorm_job_status ADD VALUE IF NOT EXISTS 'packaging';

CREATE TABLE IF NOT EXISTS scorm_jobs (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status                     scorm_job_status NOT NULL DEFAULT 'awaiting_upload',
  original_filename          text NOT NULL,
  content_type               text NOT NULL,
  size_bytes                 integer NOT NULL,
  source_object_id           text NOT NULL,
  page_count                 integer,
  thumbnail_object_ids       jsonb NOT NULL DEFAULT '[]'::jsonb,
  scorm_package_object_ids   jsonb NOT NULL DEFAULT '{}'::jsonb,
  course_title               text,
  lead_email                 text,
  error_message              text,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  expires_at                 timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS scorm_jobs_status_idx  ON scorm_jobs(status);
CREATE INDEX IF NOT EXISTS scorm_jobs_expires_idx ON scorm_jobs(expires_at);

CREATE TABLE IF NOT EXISTS scorm_converter_leads (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email               text NOT NULL,
  job_id              uuid,
  original_filename   text,
  course_title        text,
  scorm_version       text,
  file_type           text,
  source              text NOT NULL DEFAULT 'scorm-converter',
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- Some environments (including this one's dev DB) had the leads table
-- created via raw ALTER during early iteration on the task; backfill the
-- columns idempotently so a fresh `psql -f` against a partially-populated
-- DB still ends in the right shape.
ALTER TABLE scorm_converter_leads ADD COLUMN IF NOT EXISTS scorm_version text;
ALTER TABLE scorm_converter_leads ADD COLUMN IF NOT EXISTS file_type     text;

CREATE INDEX IF NOT EXISTS scorm_converter_leads_email_idx   ON scorm_converter_leads(email);
CREATE INDEX IF NOT EXISTS scorm_converter_leads_created_idx ON scorm_converter_leads(created_at);
