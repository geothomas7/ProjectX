import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";

/**
 * End-to-end idempotency for the email-send pipeline (Task #59).
 *
 * Asserts the contract callers actually rely on: invoking
 * `sendEmail({ idempotencyKey })` twice with the same key results
 * in EXACTLY ONE Resend HTTP call. The DB-level ON CONFLICT
 * invariant is covered by `email/idempotency.integration.test.ts`;
 * this test plugs that DB claim into the real `sendEmail` code path
 * with the Resend SDK stubbed at the module boundary, so a future
 * refactor that bypasses the claim (or fires Resend before claiming)
 * will fail loudly here.
 */

const resendSendMock = vi.fn(async () => ({ data: { id: "re_test_1" }, error: null }));
let claimRowsLeft = 1; // first call returns a row, subsequent return empty

vi.mock("resend", () => ({
  Resend: vi.fn().mockImplementation(() => ({
    emails: { send: resendSendMock },
  })),
}));

vi.mock("@workspace/db", () => {
  const chain: any = {
    select: () => chain,
    from: () => chain,
    where: () => Promise.resolve([]),
    update: () => chain,
    set: () => chain,
    insert: () => chain,
    values: () => Promise.resolve(undefined),
    execute: () => {
      // Mirrors the `INSERT ... ON CONFLICT (idempotency_key) DO NOTHING
      // RETURNING id` claim: first call wins (1 row), second loses (0).
      if (claimRowsLeft > 0) {
        claimRowsLeft -= 1;
        return Promise.resolve({ rows: [{ id: "elog_1" }], rowCount: 1 });
      }
      return Promise.resolve({ rows: [], rowCount: 0 });
    },
  };
  return {
    db: chain,
    emailLogTable: { id: "id", idempotencyKey: "idempotency_key" },
    platformSettingsTable: { key: "key", value: "value" },
  };
});

describe("Resend send idempotency end-to-end (Task #59)", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalKey = process.env.RESEND_API_KEY;
  beforeEach(() => {
    resendSendMock.mockClear();
    claimRowsLeft = 1;
    process.env.NODE_ENV = "production";
    process.env.RESEND_API_KEY = "re_test";
  });
  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalKey;
  });

  test("two sends with the same idempotency key fire Resend exactly once", async () => {
    const { sendEmail } = await import("../lib/email/resend");
    const args = {
      to: "user@example.invalid",
      template: "welcome" as const,
      data: { fullName: "Tester" },
      idempotencyKey: "welcome:user-1",
    };
    const first = await sendEmail(args);
    const second = await sendEmail(args);
    expect(first.status).toBe("sent");
    expect(second.status).toBe("duplicate");
    expect(resendSendMock).toHaveBeenCalledTimes(1);
  });
});
