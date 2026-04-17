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

router.get("/auth/me", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as typeof req & { userId: string }).userId;
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  if (!user) {
    res.status(401).json({ error: "User not found" });
    return;
  }
  res.json({
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    orgName: user.orgName,
    logoUrl: user.logoUrl,
    primaryColor: user.primaryColor,
    accentColor: user.accentColor,
    createdAt: user.createdAt,
  });
});

router.patch("/auth/me", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as typeof req & { userId: string }).userId;
  const { fullName, orgName, logoUrl, primaryColor, accentColor } = req.body || {};
  const updateData: Record<string, unknown> = {};
  if (fullName !== undefined) updateData.fullName = fullName;
  if (orgName !== undefined) updateData.orgName = orgName;
  if (logoUrl !== undefined) updateData.logoUrl = logoUrl;
  if (primaryColor !== undefined) updateData.primaryColor = primaryColor;
  if (accentColor !== undefined) updateData.accentColor = accentColor;
  const [user] = await db.update(usersTable).set(updateData).where(eq(usersTable.id, userId)).returning();
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    orgName: user.orgName,
    logoUrl: user.logoUrl,
    primaryColor: user.primaryColor,
    accentColor: user.accentColor,
    createdAt: user.createdAt,
  });
});

export default router;
