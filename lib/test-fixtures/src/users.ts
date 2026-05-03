import { randomUUID } from "node:crypto";

export interface UserFixture {
  id: string;
  email: string;
  externalAuthId: string | null;
  fullName: string | null;
  orgName: string | null;
  plan: "free" | "pro";
  isAdmin: boolean;
  isOperator: boolean;
  suspended: boolean;
  suspendedReason: string | null;
  deletedAt: Date | null;
  createdAt: Date;
}

const DEFAULTS: UserFixture = {
  id: "",
  email: "",
  externalAuthId: null,
  fullName: null,
  orgName: null,
  plan: "free",
  isAdmin: false,
  isOperator: false,
  suspended: false,
  suspendedReason: null,
  deletedAt: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
};

export function makeUser(overrides: Partial<UserFixture> = {}): UserFixture {
  const id = overrides.id ?? randomUUID();
  const email = overrides.email ?? `user-${id.slice(0, 8)}@example.invalid`;
  return { ...DEFAULTS, ...overrides, id, email };
}

export const makeAdmin = (overrides: Partial<UserFixture> = {}): UserFixture =>
  makeUser({ isAdmin: true, isOperator: true, ...overrides });

export const makeOperator = (overrides: Partial<UserFixture> = {}): UserFixture =>
  makeUser({ isAdmin: false, isOperator: true, ...overrides });

export const makeSuspended = (
  reason = "policy violation",
  overrides: Partial<UserFixture> = {},
): UserFixture => makeUser({ suspended: true, suspendedReason: reason, ...overrides });
