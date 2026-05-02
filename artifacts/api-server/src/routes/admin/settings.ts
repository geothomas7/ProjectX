import { Router, type IRouter } from "express";
import { clerkClient } from "@clerk/express";
import {
  db,
  platformSettingsTable,
  platformSettingsAuditTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { requireAdmin } from "../../lib/adminAuth";
import { logger } from "../../lib/logger";
import { sendEmail } from "../../lib/email/resend";

const router: IRouter = Router();

type AuthReq = import("express").Request & {
  userId: string;
  userEmail: string;
};

/**
 * Owner-only settings:
 *  - anthropic_api_key, openai_api_key
 *  - stripe_secret_key, stripe_webhook_secret
 *  - resend_api_key
 *  - branding ({ logoUrl, faviconUrl, primary, accent })
 *
 * Secrets are stored as JSONB envelopes `{ value: "..." }` and never
 * returned to the client. The list endpoint reports presence + an "..."
 * mask + last-updated metadata so the UI can render the masked field.
 */
const SECRET_KEYS = new Set([
  "anthropic_api_key",
  "openai_api_key",
  "stripe_secret_key",
  "stripe_webhook_secret",
  "resend_api_key",
]);

const ALLOWED_KEYS = new Set([
  ...SECRET_KEYS,
  "branding",
]);

/**
 * Always-fixed bullet string for the masked render. We deliberately do
 * NOT echo any prefix/suffix of the secret — leaking a few characters
 * is enough to fingerprint a key in many providers' formats. The UI
 * only needs to know "something is set", not what it looks like.
 */
function mask(value: string | null | undefined): string {
  return value ? "••••••••••••" : "";
}

async function reauth(
  req: import("express").Request,
  password: string,
): Promise<boolean> {
  if (!password) return false;
  try {
    const { userId } = req as { userId?: string };
    const internalUserId = (req as AuthReq).userId;
    if (!internalUserId) return false;
    void userId;

    // Look up the Clerk user id from req.userEmail so we can call
    // clerk's password-verify API. We also accept an external auth id
    // pulled from the Clerk session if present.
    const { getAuth } = await import("@clerk/express");
    const auth = getAuth(req as Parameters<typeof getAuth>[0]);
    const clerkUserId = auth?.userId;
    if (!clerkUserId) return false;
    const result = await clerkClient.users.verifyPassword({
      userId: clerkUserId,
      password,
    });
    return Boolean(result?.verified);
  } catch (err) {
    logger.warn({ err }, "reauth verifyPassword failed");
    return false;
  }
}

router.get(
  "/admin/settings",
  requireAuth,
  requireAdmin,
  async (_req, res): Promise<void> => {
    const rows = await db.select().from(platformSettingsTable);
    const map = new Map(rows.map((r) => [r.key, r]));
    const out: Record<string, unknown> = {};
    for (const key of ALLOWED_KEYS) {
      const row = map.get(key);
      if (SECRET_KEYS.has(key)) {
        const v = (row?.value as { value?: string } | undefined)?.value;
        out[key] = {
          isSet: Boolean(v),
          masked: mask(v),
          updatedAt: row?.updatedAt ?? null,
          updatedBy: row?.updatedBy ?? null,
        };
      } else {
        out[key] = {
          value: row?.value ?? null,
          updatedAt: row?.updatedAt ?? null,
          updatedBy: row?.updatedBy ?? null,
        };
      }
    }
    res.json({ settings: out });
  },
);

/**
 * Single-key fetch — same masked shape as the list endpoint, just for
 * one row. Lets the UI reload after a save without re-fetching every
 * setting.
 */
router.get(
  "/admin/settings/:key",
  requireAuth,
  requireAdmin,
  async (req, res): Promise<void> => {
    const key = String(req.params.key);
    if (!ALLOWED_KEYS.has(key)) {
      res.status(400).json({ error: "Unknown settings key" });
      return;
    }
    const [row] = await db
      .select()
      .from(platformSettingsTable)
      .where(eq(platformSettingsTable.key, key));
    if (SECRET_KEYS.has(key)) {
      const v = (row?.value as { value?: string } | undefined)?.value;
      res.json({
        setting: {
          isSet: Boolean(v),
          masked: mask(v),
          updatedAt: row?.updatedAt ?? null,
          updatedBy: row?.updatedBy ?? null,
        },
      });
      return;
    }
    res.json({
      setting: {
        value: row?.value ?? null,
        updatedAt: row?.updatedAt ?? null,
        updatedBy: row?.updatedBy ?? null,
      },
    });
  },
);

router.put(
  "/admin/settings/:key",
  requireAuth,
  requireAdmin,
  async (req, res): Promise<void> => {
    const key = String(req.params.key);
    if (!ALLOWED_KEYS.has(key)) {
      res.status(400).json({ error: "Unknown settings key" });
      return;
    }
    const body = (req.body || {}) as {
      password?: string;
      value?: unknown;
    };

    if (!(await reauth(req, String(body.password || "")))) {
      res
        .status(401)
        .json({ error: "Re-authentication failed. Check your password." });
      return;
    }

    let payload: unknown;
    if (SECRET_KEYS.has(key)) {
      const v = String(body.value || "").trim();
      if (!v) {
        res.status(400).json({ error: "Value is required" });
        return;
      }
      payload = { value: v };
    } else {
      // Branding payload — accept the object as-is. Trust the schema
      // here because the form validates client-side and this route is
      // already gated on requireAdmin + reauth.
      payload = body.value ?? {};
    }

    const meId = (req as AuthReq).userId;
    await db
      .insert(platformSettingsTable)
      .values({ key, value: payload as object, updatedBy: meId })
      .onConflictDoUpdate({
        target: platformSettingsTable.key,
        set: { value: payload as object, updatedBy: meId },
      });
    await db
      .insert(platformSettingsAuditTable)
      .values({ key, userId: meId, action: "update" });

    res.json({ ok: true });
  },
);

/**
 * Send a real test email through the Resend pipeline. Uses whatever
 * key + from address are currently configured (env or platform_settings)
 * so the operator validates the full path, not just an `/api-keys`
 * reachability ping. Recipient defaults to the admin's own email.
 */
router.post(
  "/admin/settings/resend/send-test-email",
  requireAuth,
  requireAdmin,
  async (req, res): Promise<void> => {
    const meEmail = (req as AuthReq).userEmail;
    const meId = (req as AuthReq).userId;
    const to = String(
      ((req.body || {}) as { to?: string }).to || meEmail || "",
    ).trim();
    if (!to) {
      res.status(400).json({ ok: false, message: "No recipient address." });
      return;
    }

    // Use the real `welcome` template so the operator sees exactly what
    // a brand-new user would receive. The recipient name falls back to
    // the local-part of the address.
    const result = await sendEmail({
      to,
      template: "welcome",
      data: { fullName: (to.split("@")[0] || "there") + " (test)" },
      userId: meId,
    });

    await db
      .insert(platformSettingsAuditTable)
      .values({ key: "resend_api_key", userId: meId, action: "test" });

    if (result.status === "sent") {
      res.json({
        ok: true,
        message: `Test email sent to ${to}.`,
        providerId: result.providerId,
      });
      return;
    }
    if (result.status === "console") {
      res.json({
        ok: true,
        message:
          `Console-only fallback (dev/test environment) — preview printed to the API server log instead of sending to ${to}.`,
      });
      return;
    }
    if (result.status === "duplicate") {
      // Practically unreachable for the test endpoint (no idempotency key
      // is supplied) but handle it for completeness so the union is
      // exhaustive.
      res.json({ ok: true, message: result.reason });
      return;
    }
    res.json({
      ok: false,
      message: `Resend failed: ${result.error}`,
    });
  },
);

router.post(
  "/admin/settings/:key/test",
  requireAuth,
  requireAdmin,
  async (req, res): Promise<void> => {
    const key = String(req.params.key);
    if (!SECRET_KEYS.has(key)) {
      res.status(400).json({ error: "Test only available for API key settings" });
      return;
    }

    // Pull the stored secret (if present) — the operator may want to
    // test the saved value without re-typing it.
    const [row] = await db
      .select()
      .from(platformSettingsTable)
      .where(eq(platformSettingsTable.key, key));
    const saved = (row?.value as { value?: string } | undefined)?.value;
    const candidate = String(
      ((req.body || {}) as { value?: string }).value || saved || "",
    ).trim();

    if (!candidate) {
      res.status(400).json({ error: "No value to test" });
      return;
    }

    const meId = (req as AuthReq).userId;
    await db
      .insert(platformSettingsAuditTable)
      .values({ key, userId: meId, action: "test" });

    try {
      const result = await testProvider(key, candidate);
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(200).json({ ok: false, message });
    }
  },
);

/**
 * Per-provider connection test. Each branch makes the cheapest legal
 * call against the upstream API and returns a `{ ok, message }` shape;
 * any thrown error is converted to `{ ok: false, message }` by the
 * caller so the UI always renders something.
 */
async function testProvider(
  key: string,
  value: string,
): Promise<{ ok: boolean; message: string }> {
  if (key === "anthropic_api_key") {
    const r = await fetch("https://api.anthropic.com/v1/models", {
      headers: { "x-api-key": value, "anthropic-version": "2023-06-01" },
    });
    return r.ok
      ? { ok: true, message: "Anthropic API reachable." }
      : { ok: false, message: `Anthropic returned ${r.status}.` };
  }
  if (key === "openai_api_key") {
    const r = await fetch("https://api.openai.com/v1/models", {
      headers: { Authorization: `Bearer ${value}` },
    });
    return r.ok
      ? { ok: true, message: "OpenAI API reachable." }
      : { ok: false, message: `OpenAI returned ${r.status}.` };
  }
  if (key === "stripe_secret_key") {
    const r = await fetch("https://api.stripe.com/v1/balance", {
      headers: { Authorization: `Bearer ${value}` },
    });
    return r.ok
      ? { ok: true, message: "Stripe API reachable." }
      : { ok: false, message: `Stripe returned ${r.status}.` };
  }
  if (key === "stripe_webhook_secret") {
    // Webhook signing secrets can't be tested without a real webhook
    // payload; just sanity-check the prefix so a typo is caught.
    return value.startsWith("whsec_")
      ? { ok: true, message: "Looks like a valid Stripe webhook secret." }
      : { ok: false, message: 'Stripe webhook secrets start with "whsec_".' };
  }
  if (key === "resend_api_key") {
    const r = await fetch("https://api.resend.com/api-keys", {
      headers: { Authorization: `Bearer ${value}` },
    });
    return r.ok
      ? { ok: true, message: "Resend API reachable." }
      : { ok: false, message: `Resend returned ${r.status}.` };
  }
  return { ok: false, message: "No tester for this key." };
}

export default router;
