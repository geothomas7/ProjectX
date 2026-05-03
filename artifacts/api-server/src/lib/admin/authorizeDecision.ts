/**
 * Pure decision function for admin/users mutation authorization.
 *
 * Mirrors the rules enforced inline by `authorizeTargetMutation` in
 * `routes/admin/users.ts`. Extracted into a pure function so the
 * operator-led-owner-lockout regression (Task #53) can be pinned by
 * unit tests without spinning up the route + DB.
 *
 * Rules (defends against operator-led owner lockout):
 *   - You cannot destructively act on yourself unless `allowSelf=true`.
 *   - Only an owner (`isAdmin`) may modify another admin or another
 *     operator. Operators are limited to plain users.
 *   - Only an owner may change `is_operator` (privilege grant), enforced
 *     via `requireOwnerForPrivileged=true`.
 */

export interface Caller {
  id: string;
  isAdmin: boolean;
}

export interface Target {
  id: string;
  isAdmin: boolean;
  isOperator: boolean;
}

export type AuthzDecision =
  | { kind: "ok" }
  | { kind: "deny"; status: 400 | 403 | 404; error: string };

export function decideTargetMutation(
  caller: Caller,
  target: Target | null,
  opts: { allowSelf?: boolean; requireOwnerForPrivileged?: boolean } = {},
): AuthzDecision {
  if (!target) return { kind: "deny", status: 404, error: "User not found" };

  if (!opts.allowSelf && target.id === caller.id) {
    return { kind: "deny", status: 400, error: "Cannot perform this action on yourself" };
  }

  // Operators may not touch admins or other operators.
  if (
    !caller.isAdmin &&
    (target.isAdmin || target.isOperator) &&
    target.id !== caller.id
  ) {
    return { kind: "deny", status: 403, error: "Owner-only target" };
  }

  if (opts.requireOwnerForPrivileged && !caller.isAdmin) {
    return { kind: "deny", status: 403, error: "Owner-only action" };
  }

  return { kind: "ok" };
}
