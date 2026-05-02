import { Router, type IRouter } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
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

  // Onboarding completion is one-way: once stamped, ignore subsequent
  // requests so a re-trigger of the tooltip OR a second SCORM export
  // doesn't move the timestamp forward. This keeps the welcome modal
  // permanently dismissed for any user who has finished the flow once.
  if (completeOnboarding === true) {
    const [existing] = await db
      .select({ onboardingCompletedAt: usersTable.onboardingCompletedAt })
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    if (existing && existing.onboardingCompletedAt === null) {
      updateData.onboardingCompletedAt = new Date();
    }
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
