import { describe, expect, test, vi } from "vitest";
import { sql } from "drizzle-orm";

/**
 * DB-backed integration test for the email idempotency claim
 * (regression for Task #59). Skipped automatically when DATABASE_URL
 * is unset so unit-only runs (laptops without a dev DB, CI without a
 * provisioned PG) stay green.
 *
 * Cleans up after itself by deleting the rows it inserts, so it is
 * safe to run repeatedly against a shared dev database.
 */

const hasDb = !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)("email idempotency (DB-backed, Task #59)", () => {
  test("ON CONFLICT (idempotency_key) keeps a single row across racing claims", async () => {
    const { db } = await import("@workspace/db");
    const key = `test-idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const to = "test@example.invalid";

    try {
      const insertSql = sql`
        INSERT INTO email_log
          (user_id, to_email, from_email, template, subject, status, idempotency_key)
        VALUES
          (NULL, ${to}, ${to}, 'test', 'subj', 'claiming', ${key})
        ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
        DO NOTHING
        RETURNING id
      `;

      const first = await db.execute<{ id: string }>(insertSql);
      expect(first.rows.length).toBe(1);

      // Second concurrent attempt with the same key must NOT create a
      // new row — that is the whole guarantee callers depend on.
      const second = await db.execute<{ id: string }>(insertSql);
      expect(second.rows.length).toBe(0);

      const all = await db.execute<{ count: number }>(sql`
        SELECT COUNT(*)::int AS count FROM email_log WHERE idempotency_key = ${key}
      `);
      expect(all.rows[0]?.count).toBe(1);
    } finally {
      vi.restoreAllMocks();
      try {
        const { db } = await import("@workspace/db");
        await db.execute(sql`DELETE FROM email_log WHERE idempotency_key = ${key}`);
      } catch {
        // best-effort cleanup
      }
    }
  });
});
