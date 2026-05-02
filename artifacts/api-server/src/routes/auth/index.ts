import { Router, type IRouter } from "express";
import { db, usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";

const router: IRouter = Router();

/**
 * Auth endpoints.
 *
 * Sign-in / sign-up / sign-out are now handled by the Clerk hosted widgets
 * mounted at /auth/login and /auth/signup in the React app. The legacy
 * POST /auth/login, /auth/signup, /auth/logout endpoints have been removed.
 *
 * /auth/me returns the internal user profile, looked up by the Clerk session
 * via requireAuth (which transparently backfills external_auth_id on first
 * sign-in for existing email/password accounts).
 */

// Whitelist of accepted training-focus chip values. Mirrored on the
// client (Dashboard onboarding modal). Anything else is rejected so a
// stray client can't inject arbitrary text into the column.
const TRAINING_FOCUS_VALUES = new Set([
  "workplace_safety",
  "compliance",
  "hr",
  "cybersecurity",
  "sales",
  "other",
]);

function serializeUser(user: typeof usersTable.$inferSelect) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    orgName: user.orgName,
    logoUrl: user.logoUrl,
    primaryColor: user.primaryColor,
    accentColor: user.accentColor,
    createdAt: user.createdAt,
    // First-run onboarding state (Task #48). Both null on a brand-new
    // signup; the client uses them to gate the welcome modal,
    // pre-filled prompt, publish-button tooltip, and first-export toast.
    trainingFocus: user.trainingFocus,
    onboardingCompletedAt: user.onboardingCompletedAt,
  };
}

router.get("/auth/me", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as typeof req & { userId: string }).userId;
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  if (!user) {
    res.status(401).json({ error: "User not found" });
    return;
  }
  res.json(serializeUser(user));
});

router.patch("/auth/me", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as typeof req & { userId: string }).userId;
  const {
    fullName,
    orgName,
    logoUrl,
    primaryColor,
    accentColor,
    trainingFocus,
    completeOnboarding,
  } = (req.body || {}) as Record<string, unknown>;

  const updateData: Record<string, unknown> = {};
  if (fullName !== undefined) updateData.fullName = fullName;
  if (orgName !== undefined) updateData.orgName = orgName;
  if (logoUrl !== undefined) updateData.logoUrl = logoUrl;
  if (primaryColor !== undefined) updateData.primaryColor = primaryColor;
  if (accentColor !== undefined) updateData.accentColor = accentColor;

  if (trainingFocus !== undefined) {
    if (trainingFocus === "clear" || trainingFocus === null) {
      updateData.trainingFocus = null;
    } else if (
      typeof trainingFocus === "string" &&
      TRAINING_FOCUS_VALUES.has(trainingFocus)
    ) {
      updateData.trainingFocus = trainingFocus;
    } else {
      res.status(400).json({
        error: `Invalid trainingFocus. Allowed: ${[...TRAINING_FOCUS_VALUES].join(", ")} (or "clear" to reset)`,
      });
      return;
    }
  }

  // Onboarding completion is one-way: once stamped, the value never
  // moves. Implemented as a single atomic UPDATE expression so a
  // simultaneous tooltip-dismiss + SCORM-export-toast (each issuing
  // its own PATCH) cannot race past a select-then-update check and
  // overwrite the original timestamp. `coalesce` keeps the existing
  // non-null value; null rows get stamped with now().
  if (completeOnboarding === true) {
    updateData.onboardingCompletedAt = sql`coalesce(${usersTable.onboardingCompletedAt}, now())`;
  }

  // Empty PATCH body is a no-op; just return the current row so the
  // client can refresh its cache without bouncing through GET /auth/me.
  if (Object.keys(updateData).length === 0) {
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json(serializeUser(user));
    return;
  }

  const [user] = await db
    .update(usersTable)
    .set(updateData)
    .where(eq(usersTable.id, userId))
    .returning();
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json(serializeUser(user));
});

export default router;
