import { describe, expect, test, beforeAll } from "vitest";
import express from "express";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { hasTestDb } from "@workspace/test-fixtures";

/**
 * Block reorder concurrency integration (regression for Task #14).
 *
 * Real Express + real DB. Inserts a tiny course/module/page with N
 * blocks, then fires K simultaneous /blocks/:id/move requests and
 * asserts the post-condition: sort_order values are exactly the
 * dense set {0..N-1} with no duplicates and no gaps. This is the
 * invariant the pure helper unit-test cannot prove on its own.
 *
 * Gated on DATABASE_URL — skipped cleanly on laptops without a dev
 * DB and on fork-PR CI runs. The test cleans up its own rows in a
 * `try/finally` so a crash mid-run does not leave fixtures behind.
 */

const dbAvailable = hasTestDb();

describe.skipIf(!dbAvailable)(
  "Block reorder concurrency (Task #14, integration)",
  () => {
    let app: express.Express;
    let db: any;
    let coursesTable: any;
    let modulesTable: any;
    let pagesTable: any;
    let blocksTable: any;
    let usersTable: any;
    let blocksRouter: any;
    const userId = randomUUID();

    beforeAll(async () => {
      // Stub auth/middleware BEFORE importing the route module.
      const { vi } = await import("vitest");
      vi.doMock("../lib/auth", () => ({
        requireAuth: (req: any, _res: any, next: any) => {
          req.userId = userId;
          next();
        },
      }));
      vi.doMock("../lib/snapshot", () => ({ scheduleSnapshot: () => undefined }));
      vi.doMock("../lib/claude", () => ({ rewriteBlock: async () => ({ content: {} }) }));
      vi.doMock("../lib/billing", () => ({
        enforceAiQuota: (_req: any, _res: any, next: any) => next(),
        recordAiUsage: async () => undefined,
      }));

      const dbMod = await import("@workspace/db");
      db = dbMod.db;
      coursesTable = dbMod.coursesTable;
      modulesTable = dbMod.modulesTable;
      pagesTable = dbMod.pagesTable;
      blocksTable = dbMod.blocksTable;
      usersTable = dbMod.usersTable;
      blocksRouter = (await import("../routes/blocks")).default;

      app = express();
      app.use(express.json());
      app.use("/api", blocksRouter);
    }, 30_000);

    test("10 concurrent moves on a 6-block page leave a dense 0..5 ordering", async () => {
      // Make sure a row exists for the foreign key.
      await db
        .insert(usersTable)
        .values({ id: userId, email: `${userId}@example.invalid` })
        .onConflictDoNothing();

      // Build the smallest possible course → module → page → blocks fixture.
      const courseRow = (
        await db
          .insert(coursesTable)
          .values({ userId, title: "concurrency-fixture" })
          .returning()
      )[0];
      const moduleRow = (
        await db
          .insert(modulesTable)
          .values({ courseId: courseRow.id, title: "M", sortOrder: 0 })
          .returning()
      )[0];
      const pageRow = (
        await db
          .insert(pagesTable)
          .values({ moduleId: moduleRow.id, title: "P", sortOrder: 0 })
          .returning()
      )[0];
      const blockRows: { id: string; sortOrder: number }[] = [];
      for (let i = 0; i < 6; i++) {
        const [b] = await db
          .insert(blocksTable)
          .values({
            pageId: pageRow.id,
            type: "text",
            content: { text: `b${i}` },
            sortOrder: i,
          })
          .returning();
        blockRows.push({ id: b.id, sortOrder: b.sortOrder });
      }

      try {
        // Fire 10 concurrent /move requests targeting random destination
        // indices. Without the transactional dense-renumber, this would
        // produce duplicate sort_order values; with it, the post-condition
        // is always {0,1,2,3,4,5}.
        const moves = Array.from({ length: 10 }, (_, i) => {
          const subject = blockRows[i % blockRows.length].id;
          const targetIndex = (i * 3) % blockRows.length;
          return request(app)
            .post(`/api/blocks/${subject}/move`)
            .set("Content-Type", "application/json")
            .send({ targetIndex });
        });
        const results = await Promise.allSettled(moves);
        // We don't care which moves "won" — only the invariant matters.
        // But every request should have completed with a 2xx or a 409,
        // never a 500 (which would indicate the tx died unexpectedly).
        for (const r of results) {
          if (r.status === "fulfilled") {
            expect(r.value.status, `unexpected ${r.value.status}: ${r.value.text}`).toBeLessThan(500);
          }
        }

        const final = await db.execute(
          sql`SELECT id, sort_order FROM blocks WHERE page_id = ${pageRow.id} ORDER BY sort_order ASC`,
        );
        const orders = final.rows.map((r: any) => Number(r.sort_order));
        expect(orders).toEqual([0, 1, 2, 3, 4, 5]);
        // No duplicates implied by the equality, but assert explicitly so
        // the failure message is obvious if the invariant breaks.
        expect(new Set(orders).size).toBe(orders.length);
      } finally {
        // Best-effort cleanup. CASCADE on the fk takes care of children.
        await db.execute(sql`DELETE FROM courses WHERE id = ${courseRow.id}`);
      }
    }, 30_000);
  },
);
