/**
 * Idempotent script that creates the CourseAI Pro plan + monthly/yearly
 * prices in Stripe. Run after connecting the Stripe integration:
 *
 *   pnpm --filter @workspace/scripts exec tsx src/seed-stripe-products.ts
 */
import { getUncachableStripeClient } from "./stripeClient";

const MONTHLY_AMOUNT_CENTS = 1900; // $19/mo
const YEARLY_AMOUNT_CENTS = 19000; // $190/yr (≈ 17% off)

async function main() {
  const stripe = await getUncachableStripeClient();

  let product = (
    await stripe.products.search({ query: "name:'CourseAI Pro' AND active:'true'" })
  ).data[0];

  if (!product) {
    product = await stripe.products.create({
      name: "CourseAI Pro",
      description:
        "Unlimited courses, unlimited AI generations, SCORM 1.2 export.",
    });
    console.log(`Created product ${product.id}`);
  } else {
    console.log(`Reusing product ${product.id}`);
  }

  const existingPrices = await stripe.prices.list({
    product: product.id,
    active: true,
    limit: 50,
  });

  const hasMonthly = existingPrices.data.some(
    (p) =>
      p.recurring?.interval === "month" &&
      p.unit_amount === MONTHLY_AMOUNT_CENTS,
  );
  if (!hasMonthly) {
    const monthly = await stripe.prices.create({
      product: product.id,
      currency: "usd",
      unit_amount: MONTHLY_AMOUNT_CENTS,
      recurring: { interval: "month" },
    });
    console.log(`Created monthly price ${monthly.id}`);
  } else {
    console.log("Monthly price already exists");
  }

  const hasYearly = existingPrices.data.some(
    (p) =>
      p.recurring?.interval === "year" &&
      p.unit_amount === YEARLY_AMOUNT_CENTS,
  );
  if (!hasYearly) {
    const yearly = await stripe.prices.create({
      product: product.id,
      currency: "usd",
      unit_amount: YEARLY_AMOUNT_CENTS,
      recurring: { interval: "year" },
    });
    console.log(`Created yearly price ${yearly.id}`);
  } else {
    console.log("Yearly price already exists");
  }

  console.log("Seeding complete. Webhooks will sync to local DB shortly.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
