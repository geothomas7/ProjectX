import type { Request, Response, NextFunction } from "express";
import { getAuth, clerkClient } from "@clerk/express";
import { db, usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { maybeSeedTestAccount } from "./seedTestAccount";
import { maybePromoteOwner } from "./adminAuth";
import { sendEmailAsync } from "./email/resend";

/**
 * requireAuth — Clerk-backed session guard.
 *
 * Verifies a Clerk session, then maps the Clerk user to our internal
 * users.id (UUID). Existing email/password users created before the
 * Clerk migration are matched by email on first sign-in (only if Clerk
 * reports the email as verified) and "claimed" by setting
 * users.external_auth_id. New Clerk users get a fresh row.
 *
 * Sets req.userId (internal UUID) and req.userEmail.
 *
 * Concurrency: the first-login mapping path uses INSERT ... ON CONFLICT
 * (email) DO UPDATE so two simultaneous requests for the same brand-new
 * Clerk user can't collide on the email unique constraint.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const auth = getAuth(req);
  const clerkUserId = auth?.userId;
  if (!clerkUserId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    // Fast path: Clerk user already linked to a local row.
    let [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.externalAuthId, clerkUserId));

    if (!user) {
      // Pull the Clerk profile to discover the email + verification + name.
      const clerkUser = await clerkClient.users.getUser(clerkUserId);
      const primary = clerkUser.primaryEmailAddress;
      const email = (
        primary?.emailAddress ?? clerkUser.emailAddresses?.[0]?.emailAddress
      )?.toLowerCase();
      const verified =
        primary?.verification?.status === "verified" ||
        clerkUser.emailAddresses?.[0]?.verification?.status === "verified";

      if (!email) {
        res.status(401).json({ error: "Authenticated user has no email" });
        return;
      }

      // SECURITY: Only allow email-based legacy claim when Clerk has
      // verified the email. Without this check, a freshly-signed-up user
      // with an unverified email matching a legacy account could take
      // over that account's data.
      if (!verified) {
        res.status(401).json({ error: "Email is not verified" });
        return;
      }

      const fullName =
        [clerkUser.firstName, clerkUser.lastName]
          .filter(Boolean)
          .join(" ")
          .trim() || null;

      // Pre-check whether a row already exists for this email so we can
      // distinguish a true brand-new signup (welcome email) from a legacy
      // claim path (no welcome). There's a tiny race where two concurrent
      // first-logins for the same email could both observe "no row" and
      // each fire a welcome — Clerk's email-uniqueness gating combined
      // with how rarely two browsers race the very first session for the
      // same account makes that acceptable.
      const [preExisting] = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.email, email));
      const wasInserted = !preExisting;

      // Atomic upsert keyed on the email unique constraint:
      //   - If no row exists for this email, insert one with external_auth_id.
      //   - If a row already exists (legacy account or a concurrent first-
      //     login request that beat us here), set its external_auth_id.
      // The COALESCE ensures we don't overwrite an existing external_auth_id
      // belonging to a different Clerk user — in that case the row is
      // unchanged and we'll detect the conflict below.
      const [upserted] = await db
        .insert(usersTable)
        .values({
          email,
          externalAuthId: clerkUserId,
          fullName,
        })
        .onConflictDoUpdate({
          target: usersTable.email,
          set: {
            externalAuthId: sql`COALESCE(${usersTable.externalAuthId}, EXCLUDED.external_auth_id)`,
            fullName: sql`COALESCE(${usersTable.fullName}, EXCLUDED.full_name)`,
          },
        })
        .returning();

      if (upserted.externalAuthId !== clerkUserId) {
        // The local row is already claimed by a different Clerk user —
        // refuse to authenticate as it rather than silently overriding.
        res
          .status(409)
          .json({ error: "Email is already linked to a different account" });
        return;
      }

      user = upserted;

      // Fire-and-forget: seed a demo course for test accounts on first login.
      maybeSeedTestAccount(user.id, email).catch(() => undefined);

      // Welcome email — only on a TRUE brand-new signup (the upsert
      // actually inserted a row, not a legacy claim path). `wasInserted`
      // comes from the `xmax = 0` flag on the RETURNING clause above, so
      // a user re-claiming a pre-existing waitlist or import row will
      // not receive a welcome.
      if (wasInserted) {
        sendEmailAsync({
          to: email,
          template: "welcome",
          data: { fullName: fullName ?? email.split("@")[0] },
          userId: user.id,
        });
      }
    }

    // Block soft-deleted accounts. The row stays around for 30 days so
    // an owner can restore it, but until then the user can't make any
    // API calls.
    if (user.deletedAt) {
      res.status(403).json({ error: "Account deleted" });
      return;
    }

    // Block suspended accounts at the gate — they keep a valid Clerk
    // session but every API call returns 403 with the operator's reason.
    if (user.suspended) {
      res.status(403).json({
        error: "Account suspended",
        reason: user.suspendedReason ?? null,
      });
      return;
    }

    // Owner bootstrap: promote the OWNER_EMAIL match to is_admin on first
    // hit. Cheap (no-op once promoted) and runs before any /admin handler
    // so the workspace owner is never locked out.
    await maybePromoteOwner(user.id, user.email);

    (req as Request & { userId: string; userEmail: string }).userId = user.id;
    (req as Request & { userId: string; userEmail: string }).userEmail =
      user.email;
    next();
  } catch (err) {
    res.status(401).json({ error: "Failed to verify session" });
  }
}
