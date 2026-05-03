/**
 * Task #79 — verifies that an intake upload signed for one user/course
 * cannot be hijacked by a different user (or by the same user against a
 * different course). The route handler maps every UploadClaimError to a
 * 403 response, so asserting the registry throws the right error code is
 * equivalent to asserting the HTTP status.
 *
 * Runs with node's built-in test runner: `pnpm --filter @workspace/api-server run test`.
 */
import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  registerIntakeUpload,
  claimIntakeUpload,
  UploadClaimError,
  __resetIntakeUploadRegistryForTests,
} from "./intakeUploadRegistry.ts";

test("happy path: same user + course consumes the registration", () => {
  __resetIntakeUploadRegistryForTests();
  registerIntakeUpload("uploads/abc", "user-A", "course-1");
  // No throw on first claim.
  claimIntakeUpload("uploads/abc", "user-A", "course-1");
  // Single-use: a second claim must fail (entry consumed).
  assert.throws(
    () => claimIntakeUpload("uploads/abc", "user-A", "course-1"),
    (err: unknown) => err instanceof UploadClaimError && err.code === "unknown",
  );
});

test("cross-user finalize attempt is rejected (would be HTTP 403)", () => {
  __resetIntakeUploadRegistryForTests();
  // user-A signs an upload URL for their own course-1.
  registerIntakeUpload("uploads/victim-object", "user-A", "course-1");

  // Attacker (user-B) somehow learns the signed PUT URL and races to
  // call /intake/uploads/finalize first. The route must reject — the
  // registry surfaces this as UploadClaimError("user_mismatch") which
  // the route maps to 403.
  assert.throws(
    () => claimIntakeUpload("uploads/victim-object", "user-B", "course-2"),
    (err: unknown) =>
      err instanceof UploadClaimError && err.code === "user_mismatch",
  );

  // The registration must NOT have been consumed by the failed attempt —
  // the legitimate owner can still finalize their upload.
  claimIntakeUpload("uploads/victim-object", "user-A", "course-1");
});

test("same user, different course is also rejected", () => {
  __resetIntakeUploadRegistryForTests();
  registerIntakeUpload("uploads/x", "user-A", "course-1");
  assert.throws(
    () => claimIntakeUpload("uploads/x", "user-A", "course-2"),
    (err: unknown) =>
      err instanceof UploadClaimError && err.code === "course_mismatch",
  );
});

test("claim of an unknown objectId is rejected", () => {
  __resetIntakeUploadRegistryForTests();
  assert.throws(
    () => claimIntakeUpload("uploads/never-signed", "user-A", "course-1"),
    (err: unknown) =>
      err instanceof UploadClaimError && err.code === "unknown",
  );
});
