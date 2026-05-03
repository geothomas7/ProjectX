import { describe, expect, test, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Integration test for auth gating across protected route surfaces
 * (regression for Task #63).
 *
 * Builds a minimal Express app per scenario, mounts the real
 * `requireAuth` / `requireAdmin` / `requireAdminOrOperator`
 * middlewares from `src/lib`, and uses supertest to assert the
 * response codes for unauthenticated, authenticated-non-admin,
 * authenticated-operator, and authenticated-admin callers.
 *
 * Clerk and the DB are mocked at the module boundary so the test
 * runs without DATABASE_URL or Clerk env vars.
 */

let nextClerkUserId: string | null = null;
let nextRoleRow: { isAdmin: boolean; isOperator: boolean } | undefined;

vi.mock("@clerk/express", () => ({
  __esModule: true,
  getAuth: () => ({ userId: nextClerkUserId }),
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

vi.mock("@workspace/db", () => {
  const chain: any = {
    select: () => chain,
    from: () => chain,
    where: () => Promise.resolve(nextRoleRow ? [nextRoleRow] : []),
    insert: () => chain,
    values: () => chain,
    onConflictDoUpdate: () => chain,
    returning: () => Promise.resolve(nextRoleRow ? [nextRoleRow] : []),
    update: () => chain,
    set: () => Promise.resolve(undefined),
  };
  return {
    db: chain,
    usersTable: {
      id: "id",
      email: "email",
      isAdmin: "is_admin",
      isOperator: "is_operator",
      externalAuthId: "external_auth_id",
    },
  };
});
vi.mock("../lib/seedTestAccount", () => ({ maybeSeedTestAccount: async () => undefined }));
vi.mock("../lib/email/resend", () => ({ sendEmailAsync: () => undefined }));

function buildApp(
  configure: (
    app: express.Express,
    mw: {
      requireAuth: express.RequestHandler;
      requireAdmin: express.RequestHandler;
      requireAdminOrOperator: express.RequestHandler;
    },
  ) => void,
): Promise<express.Express> {
  return Promise.all([import("../lib/auth"), import("../lib/adminAuth")]).then(
    ([auth, admin]) => {
      const app = express();
      app.use(express.json());
      configure(app, {
        requireAuth: auth.requireAuth,
        requireAdmin: admin.requireAdmin,
        requireAdminOrOperator: admin.requireAdminOrOperator,
      });
      return app;
    },
  );
}

describe("Auth gating integration (Task #63)", () => {
  beforeEach(() => {
    nextClerkUserId = null;
    nextRoleRow = undefined;
  });

  test("requireAuth: GET protected route → 401 for anonymous caller", async () => {
    const app = await buildApp((app, mw) => {
      app.get("/protected", mw.requireAuth, (_req, res) => res.json({ ok: true }));
    });
    const res = await request(app).get("/protected");
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/unauthorized/i);
  });

  test("requireAdmin: anonymous → 401 (no userId on request)", async () => {
    const app = await buildApp((app, mw) => {
      app.get("/admin/x", mw.requireAdmin, (_req, res) => res.json({ ok: true }));
    });
    const res = await request(app).get("/admin/x");
    expect(res.status).toBe(401);
  });

  test("requireAdmin: plain user → 403", async () => {
    nextRoleRow = { isAdmin: false, isOperator: false };
    const app = await buildApp((app, mw) => {
      app.get(
        "/admin/x",
        (req, _res, next) => {
          (req as unknown as { userId: string }).userId = "user-1";
          next();
        },
        mw.requireAdmin,
        (_req, res) => res.json({ ok: true }),
      );
    });
    const res = await request(app).get("/admin/x");
    expect(res.status).toBe(403);
  });

  test("requireAdmin: actual admin → 200", async () => {
    nextRoleRow = { isAdmin: true, isOperator: true };
    const app = await buildApp((app, mw) => {
      app.get(
        "/admin/x",
        (req, _res, next) => {
          (req as unknown as { userId: string }).userId = "owner-1";
          next();
        },
        mw.requireAdmin,
        (_req, res) => res.json({ ok: true }),
      );
    });
    const res = await request(app).get("/admin/x");
    expect(res.status).toBe(200);
  });

  test("requireAdminOrOperator: operator → 200, plain user → 403", async () => {
    // Operator allowed
    nextRoleRow = { isAdmin: false, isOperator: true };
    let app = await buildApp((app, mw) => {
      app.get(
        "/op",
        (req, _res, next) => {
          (req as unknown as { userId: string }).userId = "op-1";
          next();
        },
        mw.requireAdminOrOperator,
        (_req, res) => res.json({ ok: true }),
      );
    });
    let res = await request(app).get("/op");
    expect(res.status).toBe(200);

    // Plain user blocked
    nextRoleRow = { isAdmin: false, isOperator: false };
    app = await buildApp((app, mw) => {
      app.get(
        "/op",
        (req, _res, next) => {
          (req as unknown as { userId: string }).userId = "u-1";
          next();
        },
        mw.requireAdminOrOperator,
        (_req, res) => res.json({ ok: true }),
      );
    });
    res = await request(app).get("/op");
    expect(res.status).toBe(403);
  });

  test("ADMIN_USER_IDS env fallback admits the listed user even with empty DB", async () => {
    nextRoleRow = undefined; // no row
    process.env.ADMIN_USER_IDS = "fallback-owner";
    const app = await buildApp((app, mw) => {
      app.get(
        "/admin/x",
        (req, _res, next) => {
          (req as unknown as { userId: string }).userId = "fallback-owner";
          next();
        },
        mw.requireAdmin,
        (_req, res) => res.json({ ok: true }),
      );
    });
    try {
      const res = await request(app).get("/admin/x");
      expect(res.status).toBe(200);
    } finally {
      delete process.env.ADMIN_USER_IDS;
    }
  });
});
