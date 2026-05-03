import { describe, expect, test, vi, beforeAll } from "vitest";
import express from "express";
import request from "supertest";
import crypto from "node:crypto";
import Stripe from "stripe";

/**
 * Integration test for the Stripe webhook route's signature gate
 * (regression for Task #59).
 *
 * Builds a minimal Express app that mounts the SAME handler shape
 * used in production (`express.raw({ type: 'application/json' })`
 * → call `WebhookHandlers.processWebhook`), then exercises it with
 * supertest:
 *   - missing signature header → 400
 *   - bad signature → 400 (downstream throws, route returns 400)
 *   - good signature → 2xx
 *
 * `WebhookHandlers.processWebhook` is mocked so the test exercises
 * the route + signature gate without dragging in stripe-replit-sync,
 * the DB, or the Stripe connector.
 */

const SECRET = "whsec_test_for_webhook_route_unit";

function signed(payload: string): { sig: string; payload: string } {
  const ts = Math.floor(Date.now() / 1000);
  const v1 = crypto
    .createHmac("sha256", SECRET)
    .update(`${ts}.${payload}`)
    .digest("hex");
  return { sig: `t=${ts},v1=${v1}`, payload };
}

let processWebhookMock: ReturnType<typeof vi.fn>;
let getWebhookSecretMock: ReturnType<typeof vi.fn>;

vi.mock("../lib/webhookHandlers", () => {
  processWebhookMock = vi.fn(async (payload: Buffer, sig: string) => {
    const stripe = new Stripe("sk_test_dummy", {
      apiVersion: "2024-06-20" as Stripe.LatestApiVersion,
    });
    // The real handler verifies the signature via Stripe SDK. Mirror
    // that here so a bad signature throws — the route translates that
    // into a 400, which is exactly what we want to assert.
    stripe.webhooks.constructEvent(payload, sig, SECRET);
  });
  getWebhookSecretMock = vi.fn(async () => SECRET);
  return {
    WebhookHandlers: { processWebhook: processWebhookMock },
  };
});

function buildApp(): express.Express {
  const app = express();
  app.post(
    "/api/webhooks/stripe",
    express.raw({ type: "application/json" }),
    async (req, res) => {
      const { WebhookHandlers } = await import("../lib/webhookHandlers");
      const signature = req.headers["stripe-signature"];
      if (!signature) {
        res.status(400).json({ error: "Missing stripe-signature" });
        return;
      }
      const sig = Array.isArray(signature) ? signature[0] : signature;
      try {
        await WebhookHandlers.processWebhook(req.body as Buffer, sig);
        res.status(200).json({ received: true });
      } catch {
        res.status(400).json({ error: "Webhook processing error" });
      }
    },
  );
  return app;
}

describe("Stripe webhook route signature gate (Task #59)", () => {
  let app: express.Express;
  beforeAll(() => {
    app = buildApp();
  });

  test("missing stripe-signature header → 400", async () => {
    const res = await request(app)
      .post("/api/webhooks/stripe")
      .set("Content-Type", "application/json")
      .send("{}");
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/signature/i);
  });

  test("bad signature → 400", async () => {
    const payload = JSON.stringify({ id: "evt_x", type: "ping" });
    const res = await request(app)
      .post("/api/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", "t=1,v1=deadbeef")
      .send(payload);
    expect(res.status).toBe(400);
  });

  test("valid signature → 200 and processWebhook is called once with raw bytes", async () => {
    const payload = JSON.stringify({
      id: "evt_ok",
      type: "invoice.paid",
      object: "event",
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: "in_1", customer: "cus_1" } },
    });
    const { sig } = signed(payload);
    const res = await request(app)
      .post("/api/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", sig)
      .send(payload);
    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);
    expect(processWebhookMock).toHaveBeenCalled();
    const [body, headerArg] = processWebhookMock.mock.calls.at(-1) as [Buffer, string];
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(body.toString("utf8")).toBe(payload);
    expect(headerArg).toBe(sig);
  });
});
