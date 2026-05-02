import { Router, type IRouter } from "express";
import { db, waitlistEntriesTable, usersTable } from "@workspace/db";
import { eq, desc, sql } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { requireAdminOrOperator } from "../../lib/adminAuth";
import { logger } from "../../lib/logger";
import { sendEmailAsync } from "../../lib/email/resend";

const router: IRouter = Router();

const ALLOWED_STATUSES = new Set([
  "new",
  "contacted",
  "admitted",
  "declined",
]);

router.get(
  "/admin/waitlist",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const status = String(req.query.status || "all");
    const search = String(req.query.search || "").trim().toLowerCase();
    const pat = `%${search}%`;
    const rows = await db.execute<{
      id: string;
      full_name: string;
      email: string;
      role: string | null;
      organization_name: string | null;
      organization_size: string | null;
      industry: string | null;
      country: string | null;
      training_need: string | null;
      source: string;
      status: string;
      notes: string | null;
      created_at: string;
      updated_at: string;
    }>(sql`
      SELECT * FROM waitlist_entries
      WHERE (${status} = 'all' OR status = ${status})
        AND (${search} = '' OR LOWER(email) LIKE ${pat} OR LOWER(full_name) LIKE ${pat})
      ORDER BY created_at DESC
      LIMIT 500
    `);
    res.json({
      entries: rows.rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        email: r.email,
        role: r.role,
        organizationName: r.organization_name,
        organizationSize: r.organization_size,
        industry: r.industry,
        country: r.country,
        trainingNeed: r.training_need,
        source: r.source,
        status: r.status,
        notes: r.notes,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    });
  },
);

router.post(
  "/admin/waitlist",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const b = (req.body || {}) as Partial<{
      fullName: string;
      email: string;
      role: string;
      organizationName: string;
      organizationSize: string;
      industry: string;
      country: string;
      trainingNeed: string;
      source: string;
      notes: string;
    }>;
    if (!b.fullName || !b.email) {
      res.status(400).json({ error: "fullName and email are required" });
      return;
    }
    const [row] = await db
      .insert(waitlistEntriesTable)
      .values({
        fullName: b.fullName,
        email: b.email.toLowerCase(),
        role: b.role || null,
        organizationName: b.organizationName || null,
        organizationSize: b.organizationSize || null,
        industry: b.industry || null,
        country: b.country || null,
        trainingNeed: b.trainingNeed || null,
        source: b.source || "manual",
        notes: b.notes || null,
      })
      .returning();

    // Confirmation email — fire-and-forget so the admin's POST returns
    // immediately. Public sign-up forms route through this same endpoint
    // (the future marketing-site form will POST here) so this single
    // hook covers both surfaces.
    sendEmailAsync({
      to: row.email,
      template: "waitlist_confirmation",
      data: { fullName: row.fullName },
    });

    res.json({ entry: row });
  },
);

router.patch(
  "/admin/waitlist/:id",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const id = String(req.params.id);
    const b = (req.body || {}) as Partial<{
      status: string;
      notes: string | null;
    }>;
    const updates: Record<string, unknown> = {};
    if (typeof b.status === "string") {
      if (!ALLOWED_STATUSES.has(b.status)) {
        res.status(400).json({ error: "Invalid status" });
        return;
      }
      updates.status = b.status;
    }
    if ("notes" in b) updates.notes = b.notes ?? null;

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "Nothing to update" });
      return;
    }
    await db
      .update(waitlistEntriesTable)
      .set(updates)
      .where(eq(waitlistEntriesTable.id, id));
    res.json({ ok: true });
  },
);

/**
 * Decline an entry with an optional reason. We append the reason to the
 * notes column with a timestamp so the next operator viewing the row
 * can see why we said no — keeps decline history alongside other notes
 * without needing a separate column or audit table.
 */
router.post(
  "/admin/waitlist/:id/decline",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const id = String(req.params.id);
    const reason = String(
      ((req.body || {}) as { reason?: string }).reason || "",
    ).trim();
    const [entry] = await db
      .select()
      .from(waitlistEntriesTable)
      .where(eq(waitlistEntriesTable.id, id));
    if (!entry) {
      res.status(404).json({ error: "Waitlist entry not found" });
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const declineNote = reason
      ? `[declined ${stamp}] ${reason}`
      : `[declined ${stamp}]`;
    const newNotes = entry.notes
      ? `${entry.notes}\n${declineNote}`
      : declineNote;
    await db
      .update(waitlistEntriesTable)
      .set({ status: "declined", notes: newNotes })
      .where(eq(waitlistEntriesTable.id, id));
    res.json({ ok: true });
  },
);

/**
 * Admit — flips the entry to admitted and creates a placeholder users
 * row keyed by email. The Resend integration (separate task) will pick
 * up the new row and send the invite. For now we just log the intent
 * so the operator gets immediate feedback and we know what to wire.
 */
router.post(
  "/admin/waitlist/:id/admit",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const id = String(req.params.id);
    const [entry] = await db
      .select()
      .from(waitlistEntriesTable)
      .where(eq(waitlistEntriesTable.id, id));
    if (!entry) {
      res.status(404).json({ error: "Waitlist entry not found" });
      return;
    }
    const email = entry.email.toLowerCase();

    // Idempotent: if a users row already exists for this email, just
    // bump the waitlist status.
    const existing = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.email, email));

    if (existing.length === 0) {
      await db.insert(usersTable).values({
        email,
        fullName: entry.fullName,
        orgName: entry.organizationName ?? null,
      });
    }

    await db
      .update(waitlistEntriesTable)
      .set({ status: "admitted" })
      .where(eq(waitlistEntriesTable.id, id));

    // Invite email (Task #47). Fire-and-forget — the admin's response
    // shouldn't block on Resend. If sending fails the row already says
    // 'admitted' and we log the failure to email_log so the operator can
    // re-trigger from the waitlist UI later.
    sendEmailAsync({
      to: email,
      template: "waitlist_admitted",
      data: { fullName: entry.fullName },
    });
    logger.info({ email, waitlistId: id }, "[waitlist] admit — invite email queued");

    res.json({ ok: true, inviteSent: true });
  },
);

router.delete(
  "/admin/waitlist/:id",
  requireAuth,
  requireAdminOrOperator,
  async (req, res): Promise<void> => {
    const id = String(req.params.id);
    await db
      .delete(waitlistEntriesTable)
      .where(eq(waitlistEntriesTable.id, id));
    res.json({ ok: true });
  },
);

export default router;
