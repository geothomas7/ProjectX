import { afterEach, describe, expect, test } from "vitest";
import {
  UploadClaimError,
  __resetIntakeUploadRegistryForTests,
  claimIntakeUpload,
  registerIntakeUpload,
} from "./intakeUploadRegistry";

afterEach(() => {
  __resetIntakeUploadRegistryForTests();
});

function expectClaimError(fn: () => unknown, code: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(UploadClaimError);
  expect((caught as UploadClaimError).code).toBe(code);
}

describe("intakeUploadRegistry (regression test for Task #79)", () => {
  test("happy path: same user + course consumes the registration once", () => {
    registerIntakeUpload("obj-1", "user-1", "course-1");
    expect(() => claimIntakeUpload("obj-1", "user-1", "course-1")).not.toThrow();
    // Single-use semantics: a leaked objectId can't be re-finalised.
    expectClaimError(
      () => claimIntakeUpload("obj-1", "user-1", "course-1"),
      "unknown",
    );
  });

  test("cross-user finalize attempt is rejected (route maps this to HTTP 403)", () => {
    registerIntakeUpload("obj-2", "user-1", "course-1");
    expectClaimError(
      () => claimIntakeUpload("obj-2", "attacker", "course-1"),
      "user_mismatch",
    );
    // Critical: a failed cross-user attempt must NOT consume the entry,
    // so the legitimate owner can still claim it afterwards.
    expect(() => claimIntakeUpload("obj-2", "user-1", "course-1")).not.toThrow();
  });

  test("same user but a different course is also rejected", () => {
    registerIntakeUpload("obj-3", "user-1", "course-1");
    expectClaimError(
      () => claimIntakeUpload("obj-3", "user-1", "other-course"),
      "course_mismatch",
    );
  });

  test("claim of an unknown objectId is rejected", () => {
    expectClaimError(
      () => claimIntakeUpload("never-registered", "user-1", "course-1"),
      "unknown",
    );
  });
});
