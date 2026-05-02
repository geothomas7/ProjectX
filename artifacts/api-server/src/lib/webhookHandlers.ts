import { db, usersTable, platformSettingsTable } from "@workspace/db";
import { sql as dsql, eq } from "drizzle-orm";
import Stripe from "stripe";
import {
  getStripeCredentials,
  getStripeSync,
  getUncachableStripeClient,
} from "./stripeClient";
import { getProProductId } from "./billing";
import { logger } from "./logger";
import { sendEmailAsync } from "./email/resend";

/**
 * Stripe webhook handler. Delegates the heavy lifting to stripe-replit-sync
 * (which keeps the `stripe` schema tables in sync), then mirrors the
 * subscription state we care about onto the local users row so we can
 * gate features without round-tripping to Stripe on every request.
 *
 * Also parses the raw event one extra time so we can fire transactional
 * emails on `customer.subscription.created` and `invoice.paid` (Task #47).
 * Parsing is best-effort — a parse failure never blocks the sync handler.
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

    // Independently parse the event so we can fire payment-confirmation
    // emails. Wrapped because a parse error here MUST NOT undo the work
    // already done by sync.processWebhook above.
    try {
      await maybeSendBillingEmail(payload, signature);
    } catch (err) {
      logger.warn({ err }, "Billing email side-effect failed");
    }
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
  } catch (err) {
    logger.error({ err }, "Failed to sync user billing state");
  }
}

/**
 * Re-parses the raw webhook payload so we can dispatch payment emails on
 * the events we care about. We intentionally re-construct the Stripe
 * client here (rather than threading the event out of stripe-replit-sync)
 * so the email side-effect stays decoupled from the sync library.
 *
 * Idempotency: Stripe redelivers webhooks aggressively. We pass the
 * event id as `idempotencyKey` so `sendEmail` short-circuits on the
 * second+ delivery of the same event (the email_log table has a unique
 * index on idempotency_key).
 */
async function maybeSendBillingEmail(
  payload: Buffer,
  signature: string,
): Promise<void> {
  // Parse + verify the event using the same secret stripe-replit-sync
  // uses. We let constructEvent throw on a bad signature; the outer
  // try/catch in processWebhook turns it into a warning.
  const stripe = await getUncachableStripeClient();
  const webhookSecret = await getWebhookSecret();
  if (!webhookSecret) return;

  const event = stripe.webhooks.constructEvent(
    payload,
    signature,
    webhookSecret,
  );

  if (
    event.type !== "customer.subscription.created" &&
    event.type !== "invoice.paid"
  ) {
    return;
  }

  const customerId = extractCustomerId(event);
  if (!customerId) return;

  const [user] = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      fullName: usersTable.fullName,
    })
    .from(usersTable)
    .where(eq(usersTable.stripeCustomerId, customerId));
  if (!user?.email) return;

  const data = renderBillingEmailData(event);
  sendEmailAsync({
    to: user.email,
    template: "payment_confirmation",
    data: { ...data, fullName: user.fullName },
    userId: user.id,
    // Namespace + Stripe event id makes the dedupe stable across
    // redeliveries while keeping room for other producers later.
    idempotencyKey: `stripe:${event.id}`,
  });
}

/**
 * Resolves the Stripe webhook signing secret using the SAME path that
 * `processWebhook` (via `getStripeSync`) uses — the Replit Stripe
 * connector. This guarantees that if signature verification succeeded
 * upstream, it will succeed here too. Falls back to env / platform_settings
 * for environments where the connector isn't installed (self-hosted dev,
 * tests). Returns null when nothing is configured — callers no-op silently.
 */
async function getWebhookSecret(): Promise<string | null> {
  // Prefer the connector-backed secret so we never diverge from
  // stripe-replit-sync. A failed lookup falls through to env / DB.
  try {
    const { webhookSecret } = await getStripeCredentials();
    if (webhookSecret) return webhookSecret;
  } catch {
    // connector not configured — keep going
  }
  if (process.env.STRIPE_WEBHOOK_SECRET) {
    return process.env.STRIPE_WEBHOOK_SECRET;
  }
  try {
    const [row] = await db
      .select()
      .from(platformSettingsTable)
      .where(eq(platformSettingsTable.key, "stripe_webhook_secret"));
    const v = (row?.value as { value?: string } | undefined)?.value;
    return v ? String(v) : null;
  } catch {
    return null;
  }
}

function extractCustomerId(event: Stripe.Event): string | null {
  const obj = event.data.object as { customer?: string | { id?: string } };
  const c = obj.customer;
  if (typeof c === "string") return c;
  if (c && typeof c === "object" && typeof c.id === "string") return c.id;
  return null;
}

function renderBillingEmailData(event: Stripe.Event): Record<string, unknown> {
  if (event.type === "invoice.paid") {
    const inv = event.data.object as Stripe.Invoice;
    const cents = inv.amount_paid ?? 0;
    const currency = (inv.currency || "usd").toUpperCase();
    return {
      amount: formatAmount(cents, currency),
      plan: "Pro",
      periodEnd:
        inv.lines?.data?.[0]?.period?.end
          ? new Date(inv.lines.data[0].period.end * 1000).toLocaleDateString(
              undefined,
              { year: "numeric", month: "long", day: "numeric" },
            )
          : null,
    };
  }
  // customer.subscription.created — no amount on the event itself; the
  // invoice.paid sibling covers the dollar figure. In recent Stripe API
  // versions `current_period_end` lives on each subscription item rather
  // than the subscription root, so we read from the first item and fall
  // back to the (older) root field via a permissive cast.
  const sub = event.data.object as Stripe.Subscription;
  const periodEndUnix =
    sub.items?.data?.[0]?.current_period_end ??
    (sub as unknown as { current_period_end?: number }).current_period_end ??
    null;
  return {
    plan: "Pro",
    periodEnd: periodEndUnix
      ? new Date(periodEndUnix * 1000).toLocaleDateString(undefined, {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : null,
  };
}

function formatAmount(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}
