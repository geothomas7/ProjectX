# Testing

This monorepo runs three layers of tests:

| Layer | Tool | Where | Command |
|---|---|---|---|
| Unit / pure-logic | **Vitest** | `artifacts/*/src/**/*.test.ts` | `pnpm test` |
| End-to-end (HTTP / browser) | **Playwright** | `artifacts/*/e2e/**/*.spec.ts` | `pnpm test:e2e` |
| Accessibility | axe + Playwright | `artifacts/course-builder/scripts/a11y.mjs` | `pnpm test:a11y` |

CI (`.github/workflows/test.yml`) runs the unit and e2e layers on every
push and PR, plus a sibling `a11y` job that boots the course-builder
dev server and runs the axe audit. The a11y job is opt-in — it only
runs when `secrets.A11Y_ENABLED == '1'` because Clerk dev keys are
required and forked-PR builds don't have access to repo secrets.
Locally, run it on demand with `pnpm test:a11y`.

---

## Running tests

```bash
# Vitest unit suites in every artifact (api-server, agent-x,
# course-builder, scorm-converter). Fast — no network, no DB by default.
pnpm test

# A single artifact only
pnpm --filter @workspace/api-server test
pnpm --filter @workspace/agent-x   test
pnpm --filter @workspace/course-builder  test
pnpm --filter @workspace/scorm-converter test

# Watch mode while you work on a file
pnpm --filter @workspace/api-server exec vitest

# Playwright e2e (smoke layer). Most specs require BASE_URL pointing at
# a running dev server; specs that don't have it set will print "skipped".
pnpm test:e2e

# Accessibility audit against the running course-builder dev server
pnpm test:a11y
```

`pnpm test` exits non-zero if any artifact's vitest suite fails.
`pnpm test:e2e` exits non-zero if any non-skipped Playwright spec fails.

---

## Where tests live

Tests live next to the source as `*.test.ts`. Vitest is configured to
discover `src/**/*.test.ts` only — there is no separate `tests/` tree.
End-to-end specs live under each artifact's `e2e/` directory.

```
artifacts/api-server/
  src/lib/
    admin/
      authorizeDecision.ts        <- pure helper extracted from routes/admin/users.ts
      authorizeDecision.test.ts   <- regression for #53 (operator-led owner lockout)
    blocks/
      reorder.ts                  <- pure helper extracted from routes/blocks/index.ts
      reorder.test.ts             <- regression for #14 (concurrent reorder)
    email/
      idempotency.integration.test.ts <- DB-backed; skipped when DATABASE_URL unset
    intakeUploadRegistry.test.ts  <- regression for #79

artifacts/agent-x/
  src/lib/
    router.test.ts                <- routing rules + explicit override
    pricing.test.ts               <- token → USD math
  e2e/
    health.spec.ts                <- /v1/routing public health check

artifacts/course-builder/
  src/lib/
    utils.test.ts                 <- cn() class-merger
    landingForm.test.ts           <- waitlist zod schema
  e2e/
    smoke.spec.ts                 <- landing page smoke + skip-link

artifacts/scorm-converter/
  src/lib/
    utils.test.ts
  e2e/
    scorm-roundtrip.spec.ts       <- gated; requires SCORM_FIXTURE_PPTX
```

---

## What each layer guarantees today

**Vitest (always-on):**
- Block reorder dense `0..n-1` math + concurrent-safety property (#14)
- Admin role boundary decision — operator cannot touch admin/operator,
  privilege grants are owner-only (#53)
- Stripe webhook signature verification — valid sig parses, wrong
  secret rejected, tampered body rejected, expired timestamp rejected (#59)
- Auth gating — `requireAuth` 401s without a session, `requireAdmin`
  401/403s correctly, `requireAdminOrOperator` admits operators only,
  `ADMIN_USER_IDS` env fallback works (#63)
- Intake upload user/course binding (#79)
- SCORM round-trip — real `buildScormZipBuffer` for both 1.2 and 2004:
  zip is valid, manifest references slide PNGs, byte-for-byte payload
  preservation (#67)
- Agent X model routing rules + explicit override priority
- Token → USD cost math
- Class-merger utility (course-builder, scorm-converter)
- Waitlist form zod schema

**Vitest (DB-gated, `DATABASE_URL` required):**
- Email idempotency `ON CONFLICT (idempotency_key)` invariant (#59)

**Playwright e2e (env-gated):**
- course-builder landing + skip-link smoke (`BASE_URL`)
- course-builder protected-route auth gate — `/dashboard`, `/editor`
  must show an auth surface for anonymous visitors (`BASE_URL`, #63)
- agent-x `/v1/routing` HTTP health (`AGENT_X_BASE_URL`)
- scorm-converter round-trip end-to-end (`BASE_URL` + `SCORM_FIXTURE_PPTX`)

**Accessibility:**
- `pnpm test:a11y` runs the existing axe-on-Playwright audit against
  the course-builder dev server. CI runs the same audit in a sibling
  `a11y` job that boots the dev server and waits on it; the job is
  gated on `secrets.A11Y_ENABLED == '1'` because Clerk dev keys are
  required and PRs from forks don't have access to repo secrets.

---

## Adding a new test

1. Drop a `*.test.ts` file next to the code under test, or a
   `*.spec.ts` file under `artifacts/<name>/e2e/`.
2. Import from `vitest` (unit) or `@playwright/test` (e2e):
   ```ts
   import { describe, expect, test } from "vitest";
   import { test, expect } from "@playwright/test";
   ```
3. Run `pnpm --filter <pkg> test` (unit) or `pnpm test:e2e` (e2e).
4. The root `pnpm test` and `pnpm test:e2e` will pick it up
   automatically — no further wiring needed.

---

## Conventions

- **Prefer pure helpers**. Extract pure logic out of route handlers
  and test those (see `lib/blocks/reorder.ts`, `lib/admin/authorizeDecision.ts`).
  It is much faster than spinning up a database, and the same helper is
  imported by the route — so the test really does cover production.
- **Gate optional integrations** with `describe.skipIf` / `test.skip`
  and a clear message, so developers without the secret/DB still see
  green and CI can flip them on by setting the env var.
- **No real network calls** in unit tests. Stub at the HTTP boundary
  (`vi.mock`) if you need to exercise a fetch path.
- **Mock `@workspace/db` in unit tests** that import a module which
  transitively pulls it in — the DB module throws at import time when
  `DATABASE_URL` is unset, which would otherwise break CI runs without
  a database. See `artifacts/agent-x/src/lib/router.test.ts` for the
  pattern.

---

## Env vars used by tests

| Var | Used by | Required? |
|---|---|---|
| `DATABASE_URL` | `email/idempotency.integration.test.ts` | Optional — test skips without it |
| `BASE_URL` | course-builder + scorm-converter e2e | Optional — specs skip without it |
| `AGENT_X_BASE_URL` | agent-x e2e | Optional — must include the `/agent-x` path prefix; spec skips when unset |
| `SCORM_FIXTURE_PPTX` | scorm-converter round-trip | Optional — spec skips without it |
| `VITE_CLERK_PUBLISHABLE_KEY` + `CLERK_SECRET_KEY` | `pnpm test:a11y` | Required for a11y |

Tests that need an unset variable should `test.skip(...)` with a
message — never fail loudly when an optional integration is missing.

---

## CI

`.github/workflows/test.yml` runs `pnpm install`, `pnpm test`, and
`pnpm test:e2e` on Node 22. Playwright HTML reports upload as
build artifacts on failure for inspection. The sibling `a11y` job
runs when `secrets.A11Y_ENABLED == '1'`.

To flip gated specs from "skipped" to "actually running", set the
matching secrets in repo settings:

| Secret | Activates |
|---|---|
| `E2E_BASE_URL` | course-builder smoke + onboarding/editor/publish/agent-chat |
| `E2E_API_BASE_URL` | scorm-converter round-trip + cross-artifact API checks |
| `CLERK_TESTING_TOKEN` | every spec that needs an authenticated browser |
| `ANTHROPIC_API_KEY` | the agent-chat spec (LLM round-trip) |
| `SCORM_FIXTURE_PPTX` | the SCORM round-trip spec |
| `AGENT_X_BASE_URL` | the agent-x `/v1/routing` health spec |
| `A11Y_ENABLED` + `VITE_CLERK_PUBLISHABLE_KEY` + `CLERK_SECRET_KEY` | the a11y job |
