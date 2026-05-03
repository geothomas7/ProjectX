import { sql } from "drizzle-orm";

/**
 * Test DB strategy
 * ----------------
 * All DB-touching integration tests in this monorepo follow one
 * convention: the test body runs inside a transaction that is
 * ALWAYS rolled back. This gives us:
 *   - zero pollution of the developer's dev database
 *   - safe parallel execution (each test's tx is isolated)
 *   - no need for a separate "test" Postgres instance
 *
 * Tests gate themselves on `DATABASE_URL` and skip cleanly when
 * it is unset (laptops without a dev DB, fork-PR CI runs).
 */

export const hasTestDb = (): boolean => !!process.env.DATABASE_URL;

/**
 * Run `fn` inside a transaction that is rolled back at the end,
 * regardless of whether `fn` throws. Returns the value `fn`
 * resolved with for assertion convenience.
 *
 * Implementation note: we deliberately throw a sentinel after `fn`
 * resolves so drizzle's `transaction()` rolls back. The caller
 * never sees the sentinel — we re-resolve with the captured value.
 */
export async function withTestDb<T>(fn: (tx: any) => Promise<T>): Promise<T> {
  if (!hasTestDb()) {
    throw new Error(
      "withTestDb called without DATABASE_URL — gate the test on `hasTestDb()`",
    );
  }
  const { db } = await import("@workspace/db");
  let captured: T | undefined;
  let captureError: unknown = null;
  const ROLLBACK = Symbol("test-fixtures rollback sentinel");
  try {
    await (db as any).transaction(async (tx: any) => {
      try {
        captured = await fn(tx);
      } catch (err) {
        captureError = err;
      }
      // Force rollback by throwing — drizzle propagates this out.
      throw ROLLBACK;
    });
  } catch (err) {
    if (err !== ROLLBACK) throw err;
  }
  if (captureError) throw captureError;
  return captured as T;
}

/** Convenience: wipe the supplied tables outside a transaction. */
export async function truncate(tableNames: string[]): Promise<void> {
  if (!hasTestDb()) return;
  const { db } = await import("@workspace/db");
  for (const t of tableNames) {
    await (db as any).execute(sql.raw(`TRUNCATE TABLE ${t} CASCADE`));
  }
}
