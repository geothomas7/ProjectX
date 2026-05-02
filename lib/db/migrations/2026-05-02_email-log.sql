-- Append-only log of every transactional email attempt (Task #47).
-- Stores recipient, template id, status (sent | failed | console | duplicate |
-- claiming), and the upstream Resend message id or error string so an
-- operator can audit deliverability without reaching into Resend's
-- dashboard.
--
-- `user_id` is nullable: waitlist confirmation emails fire BEFORE we
-- have a users row for the address, and the test email endpoint may
-- target an arbitrary recipient. Idempotent so re-running the migrations
-- script after a fresh checkout is a no-op.
--
-- `idempotency_key` is the caller-supplied dedupe key (e.g.
-- `stripe:evt_123`) used by the Stripe webhook path to noop on event
-- redeliveries. The partial unique index lets us keep dedupe optional
-- while still enforcing it atomically when a key is provided. The
-- `'claiming'` status is the transient state a row sits in between
-- claim and final UPDATE — see `lib/email/resend.ts`.

CREATE TABLE IF NOT EXISTS email_log (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid,
  to_email        text NOT NULL,
  from_email      text NOT NULL,
  template        text NOT NULL,
  subject         text NOT NULL,
  status          text NOT NULL,                -- 'sent' | 'failed' | 'console' | 'duplicate' | 'claiming'
  provider_id     text,                         -- Resend message id, when sent
  error           text,                         -- error message, when failed
  idempotency_key text,                         -- caller-supplied dedupe key
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- For older databases created before idempotency_key was added.
ALTER TABLE email_log
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE INDEX IF NOT EXISTS email_log_to_email_created_at_idx
  ON email_log (to_email, created_at DESC);
CREATE INDEX IF NOT EXISTS email_log_template_created_at_idx
  ON email_log (template, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS email_log_idempotency_key_uniq
  ON email_log (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
