import { Router, type IRouter } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { getUncachableStripeClient } from "../../lib/stripeClient";
import {
  getBillingSnapshot,
  getProProductId,
  isProPriceId,
} from "../../lib/billing";
import { logger } from "../../lib/logger";

const router: IRouter = Router();

type AuthReq = typeof import("express").request & {
  userId: string;
  userEmail: string;
};

function appBaseUrl(): string {
  const domain = process.env.REPLIT_DOMAINS?.split(",")[0];
  return domain ? `https://${domain}` : "http://localhost:5000";
}

/** Returns the user's plan, limits, current usage, and Stripe sub state. */
router.get(
  "/billing/me",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = (req as unknown as AuthReq).userId;
    res.json(await getBillingSnapshot(userId));
  },
);

/**
 * Lists active Pro prices (monthly + yearly) discovered from the synced
 * stripe schema. Falls back to an empty array if products haven't been
 * seeded yet.
 */
router.get(
  "/billing/prices",
  requireAuth,
  async (_req, res): Promise<void> => {
    try {
      const proProductId = await getProProductId();
      if (!proProductId) {
        res.json({ prices: [] });
        return;
      }
      const sql = (await import("drizzle-orm")).sql;
      const result = await db.execute<{
        id: string;
        unit_amount: number;
        currency: string;
        recurring: { interval?: string } | null;
        product_name: string;
      }>(
        sql`
          SELECT pr.id, pr.unit_amount, pr.currency, pr.recurring,
                 p.name AS product_name
          FROM stripe.prices pr
          JOIN stripe.products p ON p.id = pr.product
          WHERE pr.active = true AND p.active = true
            AND p.id = ${proProductId}
          ORDER BY pr.unit_amount ASC
        `,
      );
      res.json({ prices: result.rows });
    } catch (err) {
      logger.warn({ err }, "stripe.prices not available yet");
      res.json({ prices: [] });
    }
  },
);

/**
 * Creates a Checkout Session for the given Stripe price and returns its URL.
 * Lazily creates the Stripe Customer on first checkout.
 */
router.post(
  "/billing/checkout",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = (req as unknown as AuthReq).userId;
    const userEmail = (req as unknown as AuthReq).userEmail;
    const { priceId } = req.body ?? {};
    if (!priceId || typeof priceId !== "string") {
      res.status(400).json({ error: "priceId is required" });
      return;
    }

    // Allowlist: only prices that belong to our CourseAI Pro product can
    // be checked out. Without this guard a malicious caller could pass
    // any price_id and the webhook would happily flip them to Pro.
    if (!(await isProPriceId(priceId))) {
      res.status(400).json({ error: "Invalid priceId" });
      return;
    }

    try {
      const stripe = await getUncachableStripeClient();
      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId));
      if (!user) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: userEmail,
          metadata: { userId },
        });
        customerId = customer.id;
        await db
          .update(usersTable)
          .set({ stripeCustomerId: customerId })
          .where(eq(usersTable.id, userId));
      }

      const base = appBaseUrl();
      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: `${base}/billing?status=success`,
        cancel_url: `${base}/billing?status=cancelled`,
        allow_promotion_codes: true,
      });

      res.json({ url: session.url });
    } catch (err) {
      logger.error({ err }, "Failed to create Stripe checkout session");
      res.status(500).json({ error: "Failed to create checkout session" });
    }
  },
);

/** Returns a Stripe Customer Portal URL for managing the active subscription. */
router.post(
  "/billing/portal",
  requireAuth,
  async (req, res): Promise<void> => {
    const userId = (req as unknown as AuthReq).userId;
    try {
      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId));
      if (!user?.stripeCustomerId) {
        res.status(400).json({ error: "No Stripe customer for this account" });
        return;
      }
      const stripe = await getUncachableStripeClient();
      const session = await stripe.billingPortal.sessions.create({
        customer: user.stripeCustomerId,
        return_url: `${appBaseUrl()}/billing`,
      });
      res.json({ url: session.url });
    } catch (err) {
      logger.error({ err }, "Failed to create Stripe billing portal session");
      res.status(500).json({ error: "Failed to open billing portal" });
    }
  },
);

export default router;
