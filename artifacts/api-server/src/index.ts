import app from "./app";
import { logger } from "./lib/logger";
import { getStripeSync } from "./lib/stripeClient";
import { runMigrations } from "stripe-replit-sync";
import { seedRoutingExamples } from "./lib/seedRoutingExamples";
import { startScormCleanupScheduler } from "./lib/scormConverter/cleanup";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

/**
 * Initialise Stripe schema + managed webhook + backfill on startup.
 * Wrapped so a missing/unconfigured Stripe integration in dev doesn't
 * prevent the API from booting — billing routes will surface a clear
 * error at request time instead.
 */
async function initStripe(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    logger.warn(
      "DATABASE_URL not set — skipping Stripe initialisation",
    );
    return;
  }
  try {
    await runMigrations({ databaseUrl });
    const stripeSync = await getStripeSync();
    const baseDomain = process.env.REPLIT_DOMAINS?.split(",")[0];
    if (baseDomain) {
      const url = `https://${baseDomain}/api/webhooks/stripe`;
      const result = await stripeSync.findOrCreateManagedWebhook(url);
      logger.info(
        { url: result?.webhook?.url ?? url },
        "Stripe managed webhook ready",
      );
    } else {
      logger.warn("REPLIT_DOMAINS not set — skipping managed webhook setup");
    }
    stripeSync
      .syncBackfill()
      .then(() => logger.info("Stripe data backfilled"))
      .catch((err) => logger.warn({ err }, "Stripe backfill failed"));
  } catch (err) {
    logger.warn(
      { err },
      "Stripe initialisation skipped — billing endpoints will fail until the Stripe integration is connected",
    );
  }
}

await initStripe();
void seedRoutingExamples();
startScormCleanupScheduler();

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
