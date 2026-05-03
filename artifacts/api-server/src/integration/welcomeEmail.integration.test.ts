import { describe, expect, test, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Welcome-email branch coverage for `requireAuth` (Task #63).
 *
 * The auth handler distinguishes a TRUE brand-new signup from a
 * legacy/waitlist-claim path:
 *   - brand-new (no row matched email)            → fire welcome
 *   - pre-existing row claimed by Clerk on first login → DO NOT fire
 *
 * Soft-deleted users must be blocked at the gate even if Clerk
 * still presents a valid session.
 */

const sendEmailAsyncMock = vi.fn();
let preExistingRow: { id: string } | undefined;
let upsertedRow: {
  id: string;
  email: string;
  externalAuthId: string;
  fullName: string | null;
  deletedAt: Date | null;
  suspended: boolean;
  suspendedReason: string | null;
} = {
  id: "user-1",
  email: "tester@example.com",
  externalAuthId: "clerk-1",
  fullName: "T Tester",
  deletedAt: null,
  suspended: false,
  suspendedReason: null,
};

vi.mock("@clerk/express", () => ({
  __esModule: true,
  getAuth: () => ({ userId: "clerk-1" }),
  clerkClient: {
    users: {
      getUser: async () => ({
        primaryEmailAddress: {
          emailAddress: "tester@example.com",
          verification: { status: "verified" },
        },
        emailAddresses: [],
        firstName: "T",
        lastName: "Tester",
      }),
    },
  },
}));
vi.mock("../lib/seedTestAccount", () => ({ maybeSeedTestAccount: async () => undefined }));
vi.mock("../lib/email/resend", () => ({ sendEmailAsync: sendEmailAsyncMock }));
vi.mock("../lib/adminAuth", () => ({
  maybePromoteOwner: async () => undefined,
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireAdminOrOperator: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
let whereCallCount = 0;
vi.mock("@workspace/db", () => {
  const chain: any = {
    select: () => chain,
    from: () => chain,
    where: () => {
      whereCallCount += 1;
      // 1st where(): externalAuthId lookup → none (forces new-user branch).
      // 2nd where(): email pre-existence check.
      if (whereCallCount === 1) return Promise.resolve([]);
      return Promise.resolve(preExistingRow ? [preExistingRow] : []);
    },
    insert: () => chain,
    values: () => chain,
    onConflictDoUpdate: () => chain,
    returning: () => Promise.resolve([upsertedRow]),
    update: () => chain,
    set: () => Promise.resolve(undefined),
  };
  return {
    db: chain,
    usersTable: {
      id: "id",
      email: "email",
      externalAuthId: "external_auth_id",
      fullName: "full_name",
    },
  };
});

async function buildApp(): Promise<express.Express> {
  const { requireAuth } = await import("../lib/auth");
  const app = express();
  app.get("/me", requireAuth, (req, res) => {
    res.json({ userId: (req as unknown as { userId: string }).userId });
  });
  return app;
}

describe("Welcome email branch (Task #63)", () => {
  beforeEach(() => {
    sendEmailAsyncMock.mockClear();
    whereCallCount = 0;
    preExistingRow = undefined;
    upsertedRow = {
      id: "user-1",
      email: "tester@example.com",
      externalAuthId: "clerk-1",
      fullName: "T Tester",
      deletedAt: null,
      suspended: false,
      suspendedReason: null,
    };
  });

  test("brand-new signup → welcome email fired exactly once", async () => {
    preExistingRow = undefined; // no pre-existing row
    const app = await buildApp();
    const res = await request(app).get("/me");
    expect(res.status).toBe(200);
    expect(sendEmailAsyncMock).toHaveBeenCalledTimes(1);
    expect(sendEmailAsyncMock.mock.calls[0][0]).toMatchObject({
      template: "welcome",
      to: "tester@example.com",
    });
  });

  test("Clerk-claim of pre-existing row → NO welcome email", async () => {
    preExistingRow = { id: "user-1" }; // legacy/waitlist row already exists
    const app = await buildApp();
    const res = await request(app).get("/me");
    expect(res.status).toBe(200);
    expect(sendEmailAsyncMock).not.toHaveBeenCalled();
  });

  test("soft-deleted user cannot authenticate (403)", async () => {
    preExistingRow = { id: "user-1" };
    upsertedRow = { ...upsertedRow, deletedAt: new Date() };
    const app = await buildApp();
    const res = await request(app).get("/me");
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/deleted/i);
    expect(sendEmailAsyncMock).not.toHaveBeenCalled();
  });

  test("suspended user is blocked at the gate (403 with reason)", async () => {
    preExistingRow = { id: "user-1" };
    upsertedRow = {
      ...upsertedRow,
      suspended: true,
      suspendedReason: "policy violation",
    };
    const app = await buildApp();
    const res = await request(app).get("/me");
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/suspended/i);
    expect(res.body.reason).toBe("policy violation");
  });
});
