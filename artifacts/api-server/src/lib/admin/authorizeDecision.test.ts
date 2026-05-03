import { describe, expect, test } from "vitest";
import { decideTargetMutation, type Caller, type Target } from "./authorizeDecision";

const owner: Caller = { id: "owner-1", isAdmin: true };
const operator: Caller = { id: "op-1", isAdmin: false };

const plainUser: Target = { id: "user-1", isAdmin: false, isOperator: false };
const otherOperator: Target = { id: "op-2", isAdmin: false, isOperator: true };
const otherAdmin: Target = { id: "admin-2", isAdmin: true, isOperator: false };

describe("decideTargetMutation (regression test for Task #53)", () => {
  test("missing target → 404", () => {
    expect(decideTargetMutation(owner, null)).toEqual({
      kind: "deny",
      status: 404,
      error: "User not found",
    });
  });

  test("owner can act on plain users, other operators, and other admins", () => {
    for (const target of [plainUser, otherOperator, otherAdmin]) {
      expect(decideTargetMutation(owner, target).kind).toBe("ok");
    }
  });

  test("operator can act on plain users", () => {
    expect(decideTargetMutation(operator, plainUser).kind).toBe("ok");
  });

  test("operator CANNOT touch another operator (#53 lockout defence)", () => {
    const r = decideTargetMutation(operator, otherOperator);
    expect(r).toEqual({ kind: "deny", status: 403, error: "Owner-only target" });
  });

  test("operator CANNOT touch any admin (#53 lockout defence)", () => {
    const r = decideTargetMutation(operator, otherAdmin);
    expect(r).toEqual({ kind: "deny", status: 403, error: "Owner-only target" });
  });

  test("self-target is blocked unless allowSelf=true", () => {
    const selfAsTarget: Target = { id: owner.id, isAdmin: true, isOperator: false };
    expect(decideTargetMutation(owner, selfAsTarget)).toEqual({
      kind: "deny",
      status: 400,
      error: "Cannot perform this action on yourself",
    });
    expect(decideTargetMutation(owner, selfAsTarget, { allowSelf: true }).kind).toBe("ok");
  });

  test("requireOwnerForPrivileged blocks operator privilege-grant attempts", () => {
    // Operator trying to grant operator to a plain user → 403.
    const r = decideTargetMutation(operator, plainUser, { requireOwnerForPrivileged: true });
    expect(r).toEqual({ kind: "deny", status: 403, error: "Owner-only action" });
    // But owner doing the same is fine.
    expect(
      decideTargetMutation(owner, plainUser, { requireOwnerForPrivileged: true }).kind,
    ).toBe("ok");
  });
});
