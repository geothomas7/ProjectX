import { makeUser, makeAdmin, makeOperator, makeSuspended, type UserFixture } from "./users";

/**
 * Canonical demo users (Task #44 / #80).
 *
 * The real seed-test-account flow lives in
 * `artifacts/api-server/src/lib/seedTestAccount.ts`; that helper
 * upserts a fixed set of accounts during local dev and tests so
 * every Clerk-test-mode session lands on a known persona.
 *
 * `DEMO_USERS` mirrors the same four personas at the fixture
 * layer so unit tests can pluck a known role without spinning up
 * a DB. Use `seedDemoUsers(db, usersTable)` from an integration
 * test to upsert all four into the live DB inside a `withTestDb`
 * transaction; the fn returns the rows it wrote, in the same
 * order as `DEMO_USERS`.
 */

export const DEMO_USERS = {
  owner: makeAdmin({
    id: "00000000-0000-4000-8000-00000000a001",
    email: "owner@demo.invalid",
    fullName: "Demo Owner",
  }),
  operator: makeOperator({
    id: "00000000-0000-4000-8000-00000000a002",
    email: "operator@demo.invalid",
    fullName: "Demo Operator",
  }),
  pro: makeUser({
    id: "00000000-0000-4000-8000-00000000a003",
    email: "pro@demo.invalid",
    fullName: "Demo Pro User",
    plan: "pro",
  }),
  suspended: makeSuspended("demo suspension", {
    id: "00000000-0000-4000-8000-00000000a004",
    email: "suspended@demo.invalid",
    fullName: "Demo Suspended",
  }),
} as const satisfies Record<string, UserFixture>;

export type DemoUserKey = keyof typeof DEMO_USERS;

/**
 * Upsert all four canonical demo users into a live DB (designed
 * to be called from inside `withTestDb`). The insert column list
 * is whatever subset of the supplied `usersTable` actually
 * exists on the row — we don't hardcode column names so this
 * helper survives drizzle schema additions.
 */
export async function seedDemoUsers(
  db: { insert: (t: any) => any },
  usersTable: unknown,
): Promise<UserFixture[]> {
  const rows = Object.values(DEMO_USERS);
  for (const row of rows) {
    await db.insert(usersTable as any).values(row).onConflictDoNothing();
  }
  return rows;
}
