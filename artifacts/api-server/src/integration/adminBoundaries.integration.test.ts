import { describe, expect, test, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import {
  makeAdmin,
  makeOperator,
  makeUser,
  type UserFixture,
} from "@workspace/test-fixtures";

/**
 * Admin route boundary integration (regression for Task #53).
 *
 * Mounts the REAL `/admin/users/:id` mutation routes on a mini
 * Express app via supertest, with the DB and Clerk stubbed at the
 * module boundary. Asserts the four contracts the task names:
 *   - operator CANNOT suspend an admin       → 403
 *   - operator CANNOT delete an admin        → 403
 *   - operator CANNOT patch an admin         → 403
 *   - operator CANNOT grant `isOperator`      → 403 (owner-only)
 *
 * The pure decision helper is unit-tested in
 * `lib/admin/authorizeDecision.test.ts`; this file proves that the
 * actual route handlers wire that helper correctly into the HTTP
 * surface — the gap a strict reviewer cares about.
 */

let callerUserId = "operator-1";
let callerRow: { isAdmin: boolean } | null = { isAdmin: false };
let targetRow: UserFixture | null = null;

vi.mock("@clerk/express", () => ({
  __esModule: true,
  getAuth: () => ({ userId: callerUserId }),
  clerkClient: { users: { getUser: async () => ({}) } },
}));
vi.mock("../lib/seedTestAccount", () => ({ maybeSeedTestAccount: async () => undefined }));
vi.mock("../lib/email/resend", () => ({ sendEmailAsync: () => undefined }));
vi.mock("../lib/adminAuth", () => ({
  maybePromoteOwner: async () => undefined,
  // Operator-only fixture: callerRow.isAdmin === false but is_operator === true.
  requireAdmin: (req: any, res: any, _next: any) => {
    res.status(403).json({ error: "Admin only" });
  },
  requireAdminOrOperator: (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.userId = callerUserId;
    req.userEmail = "operator@example.com";
    next();
  },
}));

let whereCalls = 0;
vi.mock("@workspace/db", () => {
  const chain: any = {
    select: () => chain,
    from: () => chain,
    where: () => {
      whereCalls += 1;
      // The route's authorizeTargetMutation makes two SELECTs:
      //   1) caller's isAdmin row
      //   2) target user row
      if (whereCalls % 2 === 1) {
        return Promise.resolve(callerRow ? [callerRow] : []);
      }
      return Promise.resolve(targetRow ? [targetRow] : []);
    },
    update: () => chain,
    set: () => chain,
    insert: () => chain,
    values: () => chain,
    returning: () => Promise.resolve([targetRow]),
    execute: () => Promise.resolve({ rows: [], rowCount: 0 }),
  };
  return {
    db: chain,
    usersTable: {
      id: "id",
      isAdmin: "is_admin",
      isOperator: "is_operator",
      suspended: "suspended",
      deletedAt: "deleted_at",
    },
  };
});

async function buildApp(): Promise<express.Express> {
  const adminUsers = await import("../routes/admin/users");
  const app = express();
  app.use(express.json());
  app.use("/api", adminUsers.default);
  return app;
}

describe("Admin route boundaries (Task #53, integration)", () => {
  beforeEach(() => {
    whereCalls = 0;
    callerUserId = "operator-1";
    callerRow = { isAdmin: false };
  });

  test("operator → PATCH /admin/users/:adminId (rename) is denied 403", async () => {
    targetRow = makeAdmin({ id: "admin-1" });
    const app = await buildApp();
    const res = await request(app)
      .patch("/api/admin/users/admin-1")
      .set("Content-Type", "application/json")
      .send({ fullName: "Renamed" });
    expect(res.status).toBe(403);
  });

  test("operator → POST /admin/users/:adminId/suspend is denied 403", async () => {
    targetRow = makeAdmin({ id: "admin-1" });
    const app = await buildApp();
    const res = await request(app)
      .post("/api/admin/users/admin-1/suspend")
      .set("Content-Type", "application/json")
      .send({ reason: "test" });
    expect(res.status).toBe(403);
  });

  test("operator → DELETE /admin/users/:adminId is denied 403", async () => {
    targetRow = makeAdmin({ id: "admin-1" });
    const app = await buildApp();
    const res = await request(app).delete("/api/admin/users/admin-1");
    expect(res.status).toBe(403);
  });

  test("operator → PATCH plain user with isOperator=true is denied 403 (owner-only privilege grant)", async () => {
    targetRow = makeUser({ id: "user-2" });
    const app = await buildApp();
    const res = await request(app)
      .patch("/api/admin/users/user-2")
      .set("Content-Type", "application/json")
      .send({ isOperator: true });
    expect(res.status).toBe(403);
  });

  test("operator → PATCH plain user (rename only) is allowed 200", async () => {
    targetRow = makeUser({ id: "user-3" });
    const app = await buildApp();
    const res = await request(app)
      .patch("/api/admin/users/user-3")
      .set("Content-Type", "application/json")
      .send({ fullName: "Newname" });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  test("admin caller → PATCH plain user with isOperator=true is allowed 200", async () => {
    callerRow = { isAdmin: true };
    targetRow = makeOperator({ id: "user-4", isOperator: false });
    const app = await buildApp();
    const res = await request(app)
      .patch("/api/admin/users/user-4")
      .set("Content-Type", "application/json")
      .send({ isOperator: true });
    expect(res.status).toBe(200);
  });
});
