# Contributing to CourseAI

Quick reference for day-to-day work on the codebase. For setup, repo layout, and the local-run guide, read [`README.md`](README.md) first.

---

## Where work happens

We do almost all development **inside the Replit project**, using the Replit Agent for most non-trivial changes. The GitHub repo is the source-of-truth backup, not the primary working surface.

- The Agent works directly on `main` in the Replit dev workspace.
- A "task" in the Replit task panel = a unit of work the Agent (or you) commits in one go.
- After a task is approved, the merge runs `scripts/post-merge.sh`, which applies any new schema or data migrations automatically.

**If you're running the app locally to reproduce a bug, pause Agent work for the duration.** Concurrent edits on `main` make "which commit am I actually testing?" impossible to answer. See the same note in the README.

---

## Branch model

There is **one long-lived branch: `main`**. We do not use `dev` / `staging` / `prod` branches today, because there is no `staging` or `prod` deployment yet — the app only runs in the Replit dev workspace. (The full branch layout described in [`MIGRATION.md`](MIGRATION.md) gets created on migration day, not before.)

Pushes to GitHub are manual: **Tools → Git → Commit & Push** in the Replit workspace.

---

## Common commands

Run from the repo root.

```bash
# Install everything
pnpm install

# Type-check the whole monorepo
pnpm -r typecheck

# Run tests
pnpm -r test

# Push schema changes to the connected Postgres
pnpm --filter @workspace/db push

# Apply ad-hoc SQL migrations (lib/db/migrations/*.sql)
pnpm --filter @workspace/db migrate

# Regenerate the API client + Zod schemas from the OpenAPI spec
pnpm --filter @workspace/api-spec codegen
```

To run a single artifact during local dev, see the **Run it locally** section of the README — every artifact requires `PORT` and `BASE_PATH` on its command line.

---

## Editing the database schema

1. Edit the relevant file under `lib/db/src/schema/` (one file per table).
2. Run `pnpm --filter @workspace/db push` against your local DB to apply it.
3. Commit the schema change. After merge, `scripts/post-merge.sh` runs the same `push` against the dev workspace DB automatically.
4. **For data backfills** that `drizzle-kit push` can't express (e.g. one-shot UPDATEs after a column rename), drop a numbered SQL file in `lib/db/migrations/` and let `lib/db/migrations/run.mjs` apply it on the next merge. Applied files are tracked in the `_app_migrations` table.

There are **no** generated migration files — `push` is the workflow.

---

## Editing the API contract

The OpenAPI spec in `lib/api-spec/openapi.yaml` is the source of truth.

1. Edit the spec.
2. Run `pnpm --filter @workspace/api-spec codegen` to regenerate `@workspace/api-zod` (server validation) and `@workspace/api-client-react` (browser hooks).
3. Update the route handler in `artifacts/api-server/src/routes/` and any UI consumer.

Don't hand-edit anything in `lib/api-zod/` or `lib/api-client-react/src/` — they're regenerated.

---

## Adding or changing AI behaviour

All LLM calls go through `artifacts/agent-x` — `api-server` has no provider keys of its own.

- Routing rules and model choice: `artifacts/agent-x/src/lib/router.ts`.
- Safety / guardrails: `artifacts/agent-x/src/lib/safety/`.
- Adding a new provider: implement it under `artifacts/agent-x/src/lib/providers/` and register it in the router.

Keep the gateway interface (`/v1/chat`, `/v1/embed`) stable — the rest of the app depends on it.

---

## Secrets and environment variables

- **Never commit secrets.** `.env` is in `.gitignore`; only `.env.example` lives in the repo, and it must contain dummy values only.
- On Replit, secrets go in the **Secrets** tool — not in any file.
- When you add a new env var anywhere in the code, **add it to `.env.example`** in the same commit, with a comment explaining (a) where the value comes from on Replit, and (b) what it gets swapped to off-Replit. The migration playbook depends on this file being complete.

---

## Tests

See [`TESTING.md`](TESTING.md) for the full strategy. Short version:

- Per-package unit tests: `pnpm --filter <package> test` (Vitest).
- Whole-repo run: `pnpm -r test`.
- E2E tests use Playwright + the Clerk testing fixtures from `lib/test-fixtures`.

Run the type-checker (`pnpm -r typecheck`) before pushing — CI does not exist yet, so this is the only safety net.

---

## Commit messages

No strict convention. Aim for one-line summaries that mention the area, e.g.:

```
api-server: stop double-charging on subscription renewal
course-builder: fix block reorder when accordion is open
agent-x: add gpt-image-1 to image.generate route
docs: expand README run-it-locally section
```

If a commit changes architecture, dependencies, or a major feature surface, **also update `replit.md`** in the same commit so the Agent's project memory stays accurate.

---

## Things to be careful with

- **`.replit`, `replit.nix`, `artifact.toml`** — these configure the Replit workspace. Edit through the artifacts skill (or the Replit UI), not by hand.
- **Brand files** (`DirectionA.tsx`, `DirectionB.tsx`, `DirectionC.tsx`, `BRAND.md`) — see the user-preference note at the top of `replit.md`.
- **`MIGRATION.md`** — keep this honest. If you add a new third-party dependency, add a row to the migration table and (if needed) a new section.
