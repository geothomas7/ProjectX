import type { Request, Response, NextFunction } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

/**
 * DB-backed role checks for the /admin surface.
 *
 * Two roles:
 *   - is_admin (owner-tier): full access incl. /admin/settings
 *   - is_operator: everything except /admin/settings
 * Admin implies operator; the legacy ADMIN_USER_IDS env list keeps
 * working as a hard-coded fallback so a misconfigured DB can't lock
 * the human owner out.
 */
function envFallback(userId: string): boolean {
  const list = (process.env.ADMIN_USER_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.includes(userId);
}

type AuthReq = Request & { userId: string; userEmail: string };

async function loadRoles(
  userId: string,
): Promise<{ isAdmin: boolean; isOperator: boolean } | null> {
  const [row] = await db
    .select({
      isAdmin: usersTable.isAdmin,
      isOperator: usersTable.isOperator,
    })
    .from(usersTable)
    .where(eq(usersTable.id, userId));
  if (!row) return null;
  return { isAdmin: row.isAdmin, isOperator: row.isOperator };
}

export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = (req as AuthReq).userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const roles = await loadRoles(userId);
  if (roles?.isAdmin || envFallback(userId)) {
    next();
    return;
  }
  res.status(403).json({ error: "Admin only" });
}

export async function requireAdminOrOperator(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = (req as AuthReq).userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const roles = await loadRoles(userId);
  if (roles?.isAdmin || roles?.isOperator || envFallback(userId)) {
    next();
    return;
  }
  res.status(403).json({ error: "Operator access required" });
}

/**
 * Owner bootstrap. Run from requireAuth on every successful
 * authentication so the human whose email matches OWNER_EMAIL is
 * promoted to is_admin=true on first hit. Idempotent — once promoted,
 * the UPDATE is a no-op next time.
 */
export async function maybePromoteOwner(
  userId: string,
  email: string,
): Promise<void> {
  const ownerEmail = (process.env.OWNER_EMAIL || "").trim().toLowerCase();
  if (!ownerEmail) return;
  if (email.toLowerCase() !== ownerEmail) return;
  await db
    .update(usersTable)
    .set({ isAdmin: true })
    .where(eq(usersTable.id, userId));
}
