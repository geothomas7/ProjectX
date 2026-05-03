import { describe, expect, test, vi, beforeEach } from "vitest";
import express from "express";

/**
 * Auth-gating contract (regression for Task #63).
 *
 * Every protected route in api-server depends on three middlewares:
 *   - `requireAuth` (Clerk session)
 *   - `requireAdmin` (owner-tier role)
 *   - `requireAdminOrOperator` (operator role)
 *
 * If any of these silently let an unauthenticated or under-privileged
 * request through, the entire admin surface opens up. These tests
 * assemble a tiny in-process express app, swap `@clerk/express` and
 * `@workspace/db` for stubs we control, then exercise each middleware
 * via supertest-style fetches into the listening port.
 */

vi.mock("@clerk/express", () => {
  let nextUserId: string | null = null;
  return {
    __esModule: true,
    __setUserId: (id: string | null) => {
      nextUserId = id;
    },
    getAuth: () => ({ userId: nextUserId }),
    clerkClient: {
      users: {
        getUser: async () => ({
          primaryEmailAddress: {
            emailAddress: "test@example.com",
            verification: { status: "verified" },
          },
          emailAddresses: [],
          firstName: "Test",
          lastName: "User",
        }),
      },
    },
  };
});

vi.mock("@workspace/db", () => {
  // Tiny chainable stub: every call returns `this` until awaited; the
  // resolved value is set per-test via `__setRows`.
  let nextRows: unknown[] = [];
  const chain: any = {
    __setRows: (rows: unknown[]) => {
      nextRows = rows;
    },
    select: () => chain,
    from: () => chain,
    where: () => Promise.resolve(nextRows),
    insert: () => chain,
    values: () => chain,
    onConflictDoUpdate: () => chain,
    returning: () => Promise.resolve(nextRows),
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

// Side-effect-free stubs for everything else `requireAuth` imports.
vi.mock("../lib/seedTestAccount", () => ({ maybeSeedTestAccount: async () => undefined }));
vi.mock("./seedTestAccount", () => ({ maybeSeedTestAccount: async () => undefined }));
vi.mock("../lib/email/resend", () => ({ sendEmailAsync: () => undefined }));
vi.mock("./email/resend", () => ({ sendEmailAsync: () => undefined }));

async function startApp(
  configure: (app: express.Express) => void,
): Promise<{ url: string; close: () => Promise<void> }> {
  const app = express();
  configure(app);
  return await new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}

describe("requireAuth (Task #63)", () => {
  beforeEach(async () => {
    const clerk = (await import("@clerk/express")) as unknown as {
      __setUserId: (id: string | null) => void;
    };
    clerk.__setUserId(null);
  });

  test("returns 401 when no Clerk session is present", async () => {
    const { requireAuth } = await import("./auth");
    const { url, close } = await startApp((app) => {
      app.get("/protected", requireAuth, (_req, res) => res.json({ ok: true }));
    });
    try {
      const res = await fetch(`${url}/protected`);
      expect(res.status).toBe(401);
      const body = (await res.json()) as { error: string };
      expect(body.error).toMatch(/unauthorized/i);
    } finally {
      await close();
    }
  });
});

describe("requireAdmin / requireAdminOrOperator (Task #63)", () => {
  test("requireAdmin returns 401 when userId is missing on the request", async () => {
    const { requireAdmin } = await import("./adminAuth");
    const { url, close } = await startApp((app) => {
      app.get("/admin-only", requireAdmin, (_req, res) => res.json({ ok: true }));
    });
    try {
      const res = await fetch(`${url}/admin-only`);
      expect(res.status).toBe(401);
    } finally {
      await close();
    }
  });

  test("requireAdmin returns 403 for an authed but non-admin user", async () => {
    const db = (await import("@workspace/db")) as unknown as {
      db: { __setRows: (r: unknown[]) => void };
    };
    db.db.__setRows([{ isAdmin: false, isOperator: false }]);

    const { requireAdmin } = await import("./adminAuth");
    const { url, close } = await startApp((app) => {
      app.get(
        "/admin-only",
        (req, _res, next) => {
          (req as unknown as { userId: string }).userId = "user-123";
          next();
        },
        requireAdmin,
        (_req, res) => res.json({ ok: true }),
      );
    });
    try {
      const res = await fetch(`${url}/admin-only`);
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: string };
      expect(body.error).toMatch(/admin/i);
    } finally {
      await close();
    }
  });

  test("requireAdminOrOperator allows operators but blocks plain users", async () => {
    const db = (await import("@workspace/db")) as unknown as {
      db: { __setRows: (r: unknown[]) => void };
    };
    const { requireAdminOrOperator } = await import("./adminAuth");

    // Plain user → 403
    db.db.__setRows([{ isAdmin: false, isOperator: false }]);
    let server = await startApp((app) => {
      app.get(
        "/op",
        (req, _res, next) => {
          (req as unknown as { userId: string }).userId = "user-x";
          next();
        },
        requireAdminOrOperator,
        (_req, res) => res.json({ ok: true }),
      );
    });
    let res = await fetch(`${server.url}/op`);
    expect(res.status).toBe(403);
    await server.close();

    // Operator → 200
    db.db.__setRows([{ isAdmin: false, isOperator: true }]);
    server = await startApp((app) => {
      app.get(
        "/op",
        (req, _res, next) => {
          (req as unknown as { userId: string }).userId = "user-x";
          next();
        },
        requireAdminOrOperator,
        (_req, res) => res.json({ ok: true }),
      );
    });
    res = await fetch(`${server.url}/op`);
    expect(res.status).toBe(200);
    await server.close();
  });

  test("ADMIN_USER_IDS env fallback admits the listed user even when DB role is missing", async () => {
    const db = (await import("@workspace/db")) as unknown as {
      db: { __setRows: (r: unknown[]) => void };
    };
    db.db.__setRows([]); // no row in DB
    process.env.ADMIN_USER_IDS = "fallback-owner-1";

    const { requireAdmin } = await import("./adminAuth");
    const { url, close } = await startApp((app) => {
      app.get(
        "/admin-only",
        (req, _res, next) => {
          (req as unknown as { userId: string }).userId = "fallback-owner-1";
          next();
        },
        requireAdmin,
        (_req, res) => res.json({ ok: true }),
      );
    });
    try {
      const res = await fetch(`${url}/admin-only`);
      expect(res.status).toBe(200);
    } finally {
      delete process.env.ADMIN_USER_IDS;
      await close();
    }
  });
});
