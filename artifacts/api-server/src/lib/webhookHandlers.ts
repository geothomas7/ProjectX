import { db, usersTable } from "@workspace/db";
import { eq, sql as dsql } from "drizzle-orm";
import { getStripeSync } from "./stripeClient";
import { getProProductId } from "./billing";
import { logger } from "./logger";

/**
 * Stripe webhook handler. Delegates the heavy lifting to stripe-replit-sync
 * (which keeps the `stripe` schema tables in sync), then mirrors the
 * subscription state we care about onto the local users row so we can
 * gate features without round-tripping to Stripe on every request.
 */
export class WebhookHandlers {
  static async processWebhook(
    payload: Buffer,
    signature: string,
  ): Promise<void> {
    if (!Buffer.isBuffer(payload)) {
      throw new Error(
        "STRIPE WEBHOOK ERROR: Payload must be a Buffer. " +
          "Ensure the webhook route is registered BEFORE app.use(express.json()).",
      );
    }

    const sync = await getStripeSync();
    await sync.processWebhook(payload, signature);

    // After stripe-replit-sync has updated stripe.* tables, refresh any
    // user rows whose subscription status may have changed.
    await syncUserBillingState();
  }
}

/**
 * Reads the latest subscription per customer from the synced stripe schema
 * and writes plan + status onto users. A subscription only grants
 * plan='pro' if (a) its status is active|trialing AND (b) at least one of
 * its items references the approved CourseAI Pro product. Otherwise the
 * user is reset to plan='free' (covers cancellation, incomplete_expired,
 * and any active subscription on a non-Pro product).
 */
async function syncUserBillingState(): Promise<void> {
  try {
    const proProductId = await getProProductId();
    // If the Pro product isn't seeded yet we can't safely grant Pro to
    // anyone — fall back to free for all known subscription customers.
    const proProductExpr = proProductId
      ? dsql`${proProductId}`
      : dsql`NULL::text`;

    await db.execute(dsql`
      WITH latest AS (
        SELECT DISTINCT ON (s.customer)
          s.customer,
          s.id AS subscription_id,
          s.status,
          to_timestamp(s.current_period_end) AS current_period_end
        FROM stripe.subscriptions s
        ORDER BY s.customer, s.created DESC
      ),
      with_pro AS (
        SELECT
          l.*,
          EXISTS (
            SELECT 1
            FROM stripe.subscription_items si
            JOIN stripe.prices pr ON pr.id = si.price
            WHERE si.subscription = l.subscription_id
              AND pr.product = ${proProductExpr}
          ) AS is_pro_product
        FROM latest l
      )
      UPDATE users u SET
        plan = CASE
          WHEN wp.status IN ('active', 'trialing') AND wp.is_pro_product
            THEN 'pro'
          ELSE 'free'
        END,
        stripe_subscription_id = wp.subscription_id,
        subscription_status = wp.status,
        current_period_end = wp.current_period_end,
        updated_at = now()
      FROM with_pro wp
      WHERE u.stripe_customer_id = wp.customer
        AND (
          u.stripe_subscription_id IS DISTINCT FROM wp.subscription_id
          OR u.subscription_status IS DISTINCT FROM wp.status
          OR u.current_period_end IS DISTINCT FROM wp.current_period_end
          OR (
            u.plan = 'pro' AND NOT (
              wp.status IN ('active', 'trialing') AND wp.is_pro_product
            )
          )
          OR (
            u.plan = 'free' AND wp.status IN ('active', 'trialing')
              AND wp.is_pro_product
          )
        );
    `);
    void usersTable; // keep import alive for type re-exports
    void eq;
  } catch (err) {
    logger.error({ err }, "Failed to sync user billing state");
  }
}
