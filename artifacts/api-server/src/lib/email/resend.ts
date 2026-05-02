import { db, platformSettingsTable, emailLogTable } from "@workspace/db";
import { eq, sql as dsql } from "drizzle-orm";
import { Resend } from "resend";
import { logger } from "../logger";
import { renderTemplate, type TemplateId, type TemplateData } from "./templates";

/**
 * Transactional email sender (Task #47).
 *
 * - Resolves the Resend API key from `RESEND_API_KEY` first, then from
 *   `platform_settings.resend_api_key` (so the owner can rotate it from
 *   /admin/settings without redeploying).
 * - `from` defaults to `onboarding@resend.dev` (Resend's free shared
 *   sender) so a freshly-cloned dev workspace works without DNS setup.
 *   In production, set `RESEND_FROM` (or `platform_settings.resend_from`)
 *   to a verified domain.
 * - When `NODE_ENV !== 'production'` every send is short-circuited to a
 *   console preview so dev/test never hit the network, regardless of
 *   whether a Resend key is configured. Each attempt is recorded in
 *   `email_log` with one of these statuses:
 *     - `sent`      — Resend accepted the message (production only)
 *     - `failed`    — Resend rejected, or production with no key
 *     - `console`   — dev/test console-only preview
 *     - `duplicate` — idempotency-key dedupe; a prior row already exists
 *     - `claiming`  — transient row written before the send completes;
 *                     overwritten with the final status on success/error.
 *                     A row stuck in `claiming` indicates the process
 *                     crashed mid-send.
 *
 * Always returns a structured result; never throws. Email is best-effort.
 */

export type EmailResult =
  | { ok: true; status: "sent"; providerId: string | null }
  | { ok: true; status: "console"; reason: string }
  | { ok: true; status: "duplicate"; reason: string }
  | { ok: false; status: "failed"; error: string };

export interface SendEmailArgs {
  to: string;
  template: TemplateId;
  data?: TemplateData;
  /** Optional override; otherwise resolved from env / platform_settings. */
  from?: string;
  /** When known, links the log row to the user. */
  userId?: string;
  /**
   * Optional dedupe key. When provided, a prior row with the same key
   * short-circuits the send (returns `duplicate` with reason). Used by
   * the Stripe webhook path to noop on event redeliveries. Should be a
   * stable, namespaced string (e.g. `stripe:evt_123`).
   */
  idempotencyKey?: string;
}

const DEFAULT_FROM = "CourseAI <onboarding@resend.dev>";

async function resolveSetting(key: string): Promise<string | null> {
  try {
    const [row] = await db
      .select()
      .from(platformSettingsTable)
      .where(eq(platformSettingsTable.key, key));
    const v = (row?.value as { value?: string } | undefined)?.value;
    return v ? String(v).trim() : null;
  } catch {
    return null;
  }
}

async function resolveApiKey(): Promise<string | null> {
  const env = process.env.RESEND_API_KEY?.trim();
  if (env) return env;
  return await resolveSetting("resend_api_key");
}

async function resolveFrom(override?: string): Promise<string> {
  if (override?.trim()) return override.trim();
  const env = process.env.RESEND_FROM?.trim();
  if (env) return env;
  const stored = await resolveSetting("resend_from");
  return stored || DEFAULT_FROM;
}

interface LogRowInput {
  userId?: string;
  to: string;
  from: string;
  template: string;
  subject: string;
  status: "sent" | "failed" | "console" | "duplicate" | "claiming";
  providerId?: string | null;
  error?: string | null;
  idempotencyKey?: string | null;
}

type ClaimResult =
  | { kind: "none" } // no idempotency key supplied
  | { kind: "claimed"; rowId: string } // claim row reserved; caller should send
  | { kind: "duplicate" } // another invocation already claimed this key
  | { kind: "error" }; // DB blip; caller should send best-effort

/**
 * Atomically reserves a row for an idempotency key. Returns a tagged
 * result so the caller can distinguish a true duplicate from a transient
 * DB blip — the former skips, the latter falls through to send so we
 * never silently drop an email because of a database hiccup.
 *
 * Implementation: relies on the partial unique index on
 * `email_log (idempotency_key) WHERE idempotency_key IS NOT NULL`.
 * Postgres' ON CONFLICT requires the index columns and predicate to
 * match exactly, so we spell out `WHERE idempotency_key IS NOT NULL`.
 */
async function claimIdempotency(opts: LogRowInput): Promise<ClaimResult> {
  if (!opts.idempotencyKey) return { kind: "none" };
  try {
    const result = await db.execute<{ id: string }>(dsql`
      INSERT INTO email_log
        (user_id, to_email, from_email, template, subject, status, idempotency_key)
      VALUES
        (${opts.userId ?? null}, ${opts.to}, ${opts.from}, ${opts.template},
         ${opts.subject}, 'claiming', ${opts.idempotencyKey})
      ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
      DO NOTHING
      RETURNING id
    `);
    const row = result.rows[0];
    return row ? { kind: "claimed", rowId: row.id } : { kind: "duplicate" };
  } catch (err) {
    // DB blip — caller treats this as "no claim" and falls through to a
    // best-effort send. Better to risk a duplicate delivery than to drop
    // the email entirely on a transient error.
    logger.warn({ err, idempotencyKey: opts.idempotencyKey }, "Idempotency claim failed");
    return { kind: "error" };
  }
}

/**
 * Finalises a previously claimed row with the actual send outcome.
 * Updates `subject` too in case rendering happened after the claim.
 */
async function finalizeClaim(
  rowId: string,
  patch: Pick<LogRowInput, "subject" | "status" | "providerId" | "error">,
): Promise<void> {
  try {
    await db
      .update(emailLogTable)
      .set({
        subject: patch.subject,
        status: patch.status,
        providerId: patch.providerId ?? null,
        error: patch.error ?? null,
      })
      .where(eq(emailLogTable.id, rowId));
  } catch (err) {
    logger.warn({ err, rowId }, "Failed to finalize email_log claim row");
  }
}

/**
 * Standalone insert for the no-idempotency path (most templates).
 * Mirrors the original best-effort behaviour: log failures here MUST
 * never mask the actual delivery outcome.
 */
async function logEmail(opts: LogRowInput): Promise<void> {
  try {
    await db.insert(emailLogTable).values({
      userId: opts.userId ?? null,
      toEmail: opts.to,
      fromEmail: opts.from,
      template: opts.template,
      subject: opts.subject,
      status: opts.status,
      providerId: opts.providerId ?? null,
      error: opts.error ?? null,
      idempotencyKey: opts.idempotencyKey ?? null,
    });
  } catch (err) {
    logger.warn({ err }, "Failed to write email_log row");
  }
}

export async function sendEmail(args: SendEmailArgs): Promise<EmailResult> {
  const to = (args.to || "").trim().toLowerCase();
  if (!to) {
    return { ok: false, status: "failed", error: "Missing recipient" };
  }

  let rendered;
  try {
    rendered = renderTemplate(args.template, args.data ?? {});
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    logger.warn({ err, template: args.template }, "Failed to render email template");
    return { ok: false, status: "failed", error };
  }

  const apiKey = await resolveApiKey();
  const from = await resolveFrom(args.from);

  // Atomically reserve a log row for this idempotency key BEFORE any
  // network call. We only skip on a confirmed `duplicate` — a DB error
  // during the claim step falls through to a best-effort send so a
  // transient blip can't silently drop email.
  const claim = await claimIdempotency({
    userId: args.userId,
    to,
    from,
    template: args.template,
    subject: rendered.subject,
    status: "claiming",
    idempotencyKey: args.idempotencyKey,
  });
  if (claim.kind === "duplicate") {
    return {
      ok: true,
      status: "duplicate",
      reason: `Duplicate send suppressed by idempotency key ${args.idempotencyKey}`,
    };
  }
  const claimRowId = claim.kind === "claimed" ? claim.rowId : null;

  // Helper closures so we can record the outcome the same way regardless
  // of whether we used a claim row (UPDATE) or not (INSERT).
  const recordOutcome = async (
    status: "sent" | "failed" | "console",
    extra: { providerId?: string | null; error?: string | null } = {},
  ): Promise<void> => {
    if (claimRowId) {
      await finalizeClaim(claimRowId, {
        subject: rendered.subject,
        status,
        providerId: extra.providerId,
        error: extra.error,
      });
    } else {
      await logEmail({
        userId: args.userId,
        to,
        from,
        template: args.template,
        subject: rendered.subject,
        status,
        providerId: extra.providerId,
        error: extra.error,
        idempotencyKey: args.idempotencyKey,
      });
    }
  };

  // Console-only fallback for ALL non-production environments. The task
  // spec is explicit: a configured RESEND_API_KEY in dev/test must NOT
  // accidentally send real mail. We log the rendered preview, write a
  // `console` row to email_log, and return success without ever touching
  // Resend. Production is the only environment that talks to the network.
  if (process.env.NODE_ENV !== "production") {
    const reason = apiKey
      ? "console-only fallback (NODE_ENV !== production)"
      : "RESEND_API_KEY not configured (dev console fallback)";
    logger.info(
      {
        to,
        from,
        template: args.template,
        subject: rendered.subject,
        // Print just a snippet so the dev console isn't flooded with HTML.
        preview: rendered.text.slice(0, 240),
      },
      `[email] ${reason}`,
    );
    await recordOutcome("console", { error: reason });
    return { ok: true, status: "console", reason };
  }

  // Production with a missing key is a hard failure so it surfaces in
  // monitoring rather than silently dropping mail.
  if (!apiKey) {
    const error = "RESEND_API_KEY not configured";
    await recordOutcome("failed", { error });
    return { ok: false, status: "failed", error };
  }

  try {
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({
      from,
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    if (result.error) {
      const error =
        (result.error as { message?: string }).message ||
        JSON.stringify(result.error);
      logger.warn(
        { err: result.error, to, template: args.template },
        "Resend returned an error",
      );
      await recordOutcome("failed", { error });
      return { ok: false, status: "failed", error };
    }

    const providerId = result.data?.id ?? null;
    await recordOutcome("sent", { providerId });
    return { ok: true, status: "sent", providerId };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    logger.warn(
      { err, to, template: args.template },
      "Resend send threw an exception",
    );
    await recordOutcome("failed", { error });
    return { ok: false, status: "failed", error };
  }
}

/**
 * Fire-and-forget convenience: schedules the send on the next tick and
 * swallows the result. Used at trigger sites (auth upsert, waitlist
 * admit, generation finalizer, Stripe webhook) where blocking the user-
 * facing response on email delivery would be wrong. Outcomes still land
 * in `email_log` for the operator.
 */
export function sendEmailAsync(args: SendEmailArgs): void {
  setImmediate(() => {
    void sendEmail(args).catch((err) => {
      logger.warn({ err }, "sendEmailAsync background send failed");
    });
  });
}
