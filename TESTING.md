# Testing

This monorepo uses **Vitest** for unit and pure-logic tests inside each
artifact. The runner is the same everywhere; configuration is shared via
the `@workspace/test-config` package so adding a test in a new artifact
is a two-line change.

## Running tests

```bash
# Run every test in every artifact (the standard CI command)
pnpm test

# Run tests for one artifact only
pnpm --filter @workspace/api-server test
pnpm --filter @workspace/agent-x   test

# Watch mode for local development
pnpm --filter @workspace/api-server exec vitest

# Run the accessibility audit (requires the dev workflows running)
pnpm test:a11y
```

`pnpm test` exits non-zero if any artifact's suite fails.

## Where tests live

Tests live next to the source as `*.test.ts`. Vitest is configured to
discover `src/**/*.test.ts` only. There is no separate `tests/` tree.

```
artifacts/api-server/
  src/lib/
    blocks/
      reorder.ts
      reorder.test.ts          <- pure-logic regression test for #14
    intakeUploadRegistry.ts
    intakeUploadRegistry.test.ts
artifacts/agent-x/
  src/lib/
    router.ts
    router.test.ts
    pricing.ts
    pricing.test.ts
```

## What each layer covers today

| Layer | Tooling | Status |
|---|---|---|
| Pure-logic unit tests | Vitest in api-server, agent-x | ✅ Live |
| Accessibility audit  | `scripts/a11y.mjs` (Playwright + axe) | ✅ Live (manual / `pnpm test:a11y`) |
| Database integration tests | Vitest + ephemeral PG | 🚧 Planned (see follow-ups) |
| End-to-end browser tests | Playwright | 🚧 Planned |
| SCORM Cloud conformance | external API | 🚧 Optional / planned |

The seed pure-logic suite already pins these regressions:
- **Task #14** — block reorder dense-renumbering math (`reorder.test.ts`)
- **Task #79** — intake upload user/course binding (`intakeUploadRegistry.test.ts`)
- **Task #72 routing contract** — Agent X model routing rules (`router.test.ts`)
- **Cost accounting** — token → USD math (`pricing.test.ts`)

## Adding a new test

1. Drop a `*.test.ts` file next to the code under test.
2. Import from `vitest`:
   ```ts
   import { describe, expect, test } from "vitest";
   ```
3. Run `pnpm --filter <pkg> test` to verify locally.
4. The root `pnpm test` will pick it up automatically — no further wiring needed.

## Conventions

- **Prefer pure helpers**. Extract pure functions out of route handlers
  and test those (see `lib/blocks/reorder.ts`). It is much faster than
  spinning up a database and stays useful even after the route changes.
- **Gate optional integrations** with `process.env.X` and call
  `test.skip("…")` with a clear message when the var is missing, so
  laptops without the secret still pass.
- **No real network calls** in unit tests. Stub at the HTTP boundary if
  you need to exercise a fetch path.

## Env vars used by tests

| Var | Used by | Required? |
|---|---|---|
| `DATABASE_URL` | future DB-integration suite | Optional today |
| `ANTHROPIC_API_KEY` (legacy alias for OpenRouter routing) | future AI e2e | Optional |
| `SCORM_CLOUD_API_KEY` | future SCORM conformance check | Optional |
| `VITE_CLERK_PUBLISHABLE_KEY` + `CLERK_SECRET_KEY` | `pnpm test:a11y` | Required for a11y |

Tests that need an unset variable should `test.skip(...)` with a
message — never fail loudly when an optional integration is missing.
