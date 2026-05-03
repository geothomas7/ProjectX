/**
 * Shared test fixtures for integration tests across artifacts.
 *
 * Two layers:
 *   - `./db` — connection helpers + a `withTestDb(fn)` wrapper that
 *     runs the body inside a transaction it rolls back at the end,
 *     so tests can write rows freely without polluting the dev DB.
 *   - `./users`, `./courses` — typed factories that produce
 *     deterministic test rows (deterministic IDs derived from the
 *     test title so failures are reproducible).
 *
 * The factories DO NOT insert by themselves — the caller decides
 * whether to write to a live `db` (inside `withTestDb`) or to feed
 * the row into a vi.mock chain. That keeps fixtures usable from
 * both DB-gated integration tests and pure unit tests.
 *
 * Usage:
 *   import { makeUser, makeCourse } from "@workspace/test-fixtures";
 *   const owner = makeUser({ isAdmin: true });
 *   const course = makeCourse({ userId: owner.id });
 */

export { withTestDb, hasTestDb } from "./db";
export { makeUser, makeAdmin, makeOperator, makeSuspended } from "./users";
export type { UserFixture } from "./users";
export { makeCourse, makeModule, makePage, makeBlock } from "./courses";
export { DEMO_USERS, seedDemoUsers } from "./demoUsers";
export type { DemoUserKey } from "./demoUsers";
