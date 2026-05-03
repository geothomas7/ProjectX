import { describe, expect, test } from "vitest";
import Stripe from "stripe";

/**
 * Stripe webhook signature verification (regression for Task #59).
 *
 * The production handler in `webhookHandlers.ts` calls
 * `stripe.webhooks.constructEvent(payload, sig, secret)` to verify
 * every incoming webhook. This test pins the contract:
 *   - A correctly signed payload parses into the expected event object.
 *   - A payload signed with the wrong secret throws.
 *   - A payload whose body has been tampered with (one byte changed)
 *     after signing throws.
 *   - A signature header older than the tolerance window throws.
 *
 * We exercise the real `stripe` SDK (no mocking) so any future SDK
 * upgrade that changes the verification surface will fail loudly here
 * before it ships to production.
 */

const SECRET = "whsec_test_super_secret_key_only_for_unit_tests";

function makeRawPayload(): { payload: string; eventId: string } {
  const eventId = "evt_test_" + Math.random().toString(36).slice(2);
  const payload = JSON.stringify({
    id: eventId,
    object: "event",
    type: "invoice.paid",
    created: Math.floor(Date.now() / 1000),
    data: { object: { id: "in_test_1", customer: "cus_test_1" } },
  });
  return { payload, eventId };
}

function signPayload(payload: string, secret: string, timestamp: number): string {
  // Re-implements the documented Stripe scheme so we control every input
  // (timestamp, secret, body) precisely without relying on a test util
  // that might paper over real verification differences.
  const crypto = require("node:crypto") as typeof import("node:crypto");
  const signedPayload = `${timestamp}.${payload}`;
  const v1 = crypto.createHmac("sha256", secret).update(signedPayload).digest("hex");
  return `t=${timestamp},v1=${v1}`;
}

describe("Stripe webhook signature verification", () => {
  const stripe = new Stripe("sk_test_dummy_unit_test_key", {
    apiVersion: "2024-06-20" as Stripe.LatestApiVersion,
  });

  test("a correctly signed payload constructs into the expected event", () => {
    const { payload, eventId } = makeRawPayload();
    const ts = Math.floor(Date.now() / 1000);
    const header = signPayload(payload, SECRET, ts);

    const event = stripe.webhooks.constructEvent(payload, header, SECRET);
    expect(event.id).toBe(eventId);
    expect(event.type).toBe("invoice.paid");
  });

  test("a payload signed with the wrong secret is rejected", () => {
    const { payload } = makeRawPayload();
    const ts = Math.floor(Date.now() / 1000);
    const header = signPayload(payload, "whsec_completely_different", ts);

    expect(() =>
      stripe.webhooks.constructEvent(payload, header, SECRET),
    ).toThrow(/signature/i);
  });

  test("a tampered body invalidates the signature", () => {
    const { payload } = makeRawPayload();
    const ts = Math.floor(Date.now() / 1000);
    const header = signPayload(payload, SECRET, ts);

    // Mutate the customer id after signing — exactly the kind of attack
    // signature verification exists to defeat.
    const tampered = payload.replace("cus_test_1", "cus_attacker");

    expect(() =>
      stripe.webhooks.constructEvent(tampered, header, SECRET),
    ).toThrow(/signature/i);
  });

  test("a signature outside the tolerance window is rejected", () => {
    const { payload } = makeRawPayload();
    const ancientTs = Math.floor(Date.now() / 1000) - 60 * 60 * 24; // 24h ago
    const header = signPayload(payload, SECRET, ancientTs);

    // Default tolerance is 300s; pass an explicit small tolerance to be
    // explicit about the boundary we care about.
    expect(() =>
      stripe.webhooks.constructEvent(payload, header, SECRET, 300),
    ).toThrow(/timestamp/i);
  });
});
