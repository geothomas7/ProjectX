import { Router, type IRouter } from "express";
import { db, waitlistEntriesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { z } from "zod/v4";
import { logger } from "../lib/logger";

const router: IRouter = Router();

/**
 * Public waitlist signup endpoint backing the marketing landing page.
 *
 * Auth: none — this is the front door for prospects.
 * Spam controls:
 *   - `botcheck` honeypot: any non-empty value silently 200s without a write.
 *   - In-memory sliding-window per-IP rate limit: 5 inserts / hour.
 *   - Zod validation rejects malformed payloads with a 400.
 *   - Duplicate emails return the same success shape as a fresh insert so
 *     we don't leak who's already on the list.
 */

const sizeOptions = [
  "1-10",
  "11-50",
  "51-200",
  "201-500",
  "501-2000",
  "2000+",
] as const;

// Mirror the option labels from the form, but normalize the curly en-dashes
// the prototype used so payloads coming from any client (curl, retro forms)
// validate the same way.
function normalizeSize(v: string): string {
  return v.replace(/[\u2013\u2014]/g, "-").replace(/[,\s]/g, "");
}

const waitlistSchema = z.object({
  fullName: z.string().trim().min(1, "Please enter your name.").max(200),
  email: z.string().trim().toLowerCase().email("Please enter a valid email address.").max(320),
  role: z.string().trim().min(1, "Please share your role.").max(200),
  organizationName: z.string().trim().min(1, "Please enter your organization.").max(200),
  organizationSize: z
    .string()
    .trim()
    .transform(normalizeSize)
    .refine((v) => (sizeOptions as readonly string[]).includes(v), {
      message: "Please select a size.",
    }),
  industry: z.string().trim().min(1, "Please select an industry.").max(120),
  country: z.string().trim().min(1, "Please select a country.").max(120),
  trainingNeed: z
    .string()
    .trim()
    .min(1, "Tell us a bit about what you need to build.")
    .max(4000),
  // Honeypot — must be empty / undefined for real humans. Any non-empty
  // value silently succeeds without a DB write.
  botcheck: z.string().optional(),
});

// Sliding-window rate limiter, keyed by client IP. In-memory is fine here
// because the API server is a single replica in dev/prod today and this
// only needs to deter casual abuse — anything more sophisticated belongs
// behind a proper limiter (Redis / Cloudflare).
const RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT = 5;
const ipHits = new Map<string, number[]>();

function rateLimitOk(ip: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  const hits = (ipHits.get(ip) || []).filter((t) => t > cutoff);
  if (hits.length >= RATE_LIMIT) {
    ipHits.set(ip, hits);
    return false;
  }
  hits.push(now);
  ipHits.set(ip, hits);
  return true;
}

// Periodically prune stale buckets so the Map doesn't grow unbounded if the
// process is long-lived. Cheap; runs every 15 minutes.
setInterval(
  () => {
    const cutoff = Date.now() - RATE_WINDOW_MS;
    for (const [ip, hits] of ipHits) {
      const fresh = hits.filter((t) => t > cutoff);
      if (fresh.length === 0) ipHits.delete(ip);
      else ipHits.set(ip, fresh);
    }
  },
  15 * 60 * 1000,
).unref?.();

router.post("/waitlist", async (req, res): Promise<void> => {
  const parsed = waitlistSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({
      error: "validation_failed",
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
    return;
  }

  // Honeypot tripped — pretend success so the bot moves on, but don't write.
  if (parsed.data.botcheck && parsed.data.botcheck.trim().length > 0) {
    logger.info({ ip: req.ip }, "[waitlist] honeypot tripped — silent 200");
    res.json({ ok: true });
    return;
  }

  const ip = (req.ip || req.socket?.remoteAddress || "unknown").toString();
  if (!rateLimitOk(ip)) {
    logger.warn({ ip }, "[waitlist] rate limit exceeded");
    res.status(429).json({ error: "rate_limited" });
    return;
  }

  const {
    fullName,
    email,
    role,
    organizationName,
    organizationSize,
    industry,
    country,
    trainingNeed,
  } = parsed.data;

  // Mask emails in logs — keep just the first char + domain so ops can
  // correlate without dumping full PII into log streams.
  const maskedEmail = email.replace(/^(.).*?@/, "$1***@");

  try {
    // Pre-check for an existing row. The `email` column has only a
    // non-unique index in the current schema, so we can't rely on a
    // 23505 error to dedupe — we have to check first. Race conditions
    // here are benign for a waitlist (worst case: two rows for the same
    // email if two requests arrive in the same millisecond), and the
    // 23505 fallback below still covers it if a unique constraint is
    // added later.
    const existing = await db
      .select({ id: waitlistEntriesTable.id })
      .from(waitlistEntriesTable)
      .where(eq(waitlistEntriesTable.email, email))
      .limit(1);

    if (existing.length > 0) {
      logger.info(
        { email: maskedEmail },
        "[waitlist] duplicate signup — silent 200",
      );
      res.json({ ok: true });
      return;
    }

    const [row] = await db
      .insert(waitlistEntriesTable)
      .values({
        fullName,
        email,
        role,
        organizationName,
        organizationSize,
        industry,
        country,
        trainingNeed,
        source: "landing",
        status: "new",
      })
      .returning();

    // Confirmation email is intentionally NOT sent here — it's out of
    // scope for this task. The signup is recorded; ops fan-out lives
    // elsewhere (admin batch sends, drip campaigns, etc.).

    logger.info(
      { id: row.id, email: maskedEmail, source: "landing" },
      "[waitlist] signup",
    );
    res.json({ ok: true });
  } catch (err) {
    // Future-proof: if a unique constraint is added on email, this still
    // dedupes silently instead of 500ing.
    const code = (err as { code?: string }).code;
    if (code === "23505") {
      logger.info(
        { email: maskedEmail },
        "[waitlist] duplicate signup — silent 200",
      );
      res.json({ ok: true });
      return;
    }
    logger.error({ err }, "[waitlist] insert failed");
    res.status(500).json({ error: "server_error" });
  }
});

export default router;
