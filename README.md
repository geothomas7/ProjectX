# CourseAI

AI-powered e-learning authoring tool. Authors describe a course in plain English, Claude drafts a structured plan and block-based content, and the result exports as a SCORM 1.2 ZIP for any LMS.

> **Status — read this first.** This codebase is a **dev workspace**. It runs only inside our Replit project on `*.worf.replit.dev` URLs. There is no public `*.replit.app` deployment, no staging, no production. When the team is ready to launch, follow [`MIGRATION.md`](MIGRATION.md) to move it to a real host (Vercel + Railway + Neon are the documented targets).

---

## Who this README is for

Two audiences:

1. **The support person** running the app locally to reproduce a customer issue or take a quick look at the data. You are not expected to write code. Skip to **[Run it locally](#run-it-locally)**.
2. **A new engineer** picking up the codebase. Read top to bottom, then jump to [`CONTRIBUTING.md`](CONTRIBUTING.md) for day-to-day workflow.

---

## What's in the repo

This is a **pnpm monorepo**. Workspaces are configured in [`pnpm-workspace.yaml`](pnpm-workspace.yaml).

### Artifacts (the runnable services) — `artifacts/`

| Folder | What it is | Default port (in Replit) |
|---|---|---|
| `artifacts/course-builder` | The author-facing web app. React 19 + Vite, Wouter routing, TanStack Query, shadcn/ui on Tailwind 4. Sign-in via Clerk. | assigned by Replit |
| `artifacts/api-server` | The backend. Express 5, Drizzle ORM on Postgres, Clerk session auth, Stripe billing, SCORM 1.2 export, image uploads to Replit Object Storage. | assigned by Replit |
| `artifacts/agent-x` | Internal AI gateway. Every LLM call from `api-server` goes here. Today it routes to OpenRouter via the Replit AI Integrations proxy. Routing rules live in `artifacts/agent-x/src/lib/router.ts`. | `9000` |
| `artifacts/scorm-converter` | Standalone "Free SCORM Converter" web app — separate marketing-style tool, shares no auth with the main builder. | assigned by Replit |
| `artifacts/mockup-sandbox` | Vite preview server used only on the design canvas to iframe individual UI components. Not part of the product. | assigned by Replit |

### Shared libraries — `lib/`

- `lib/api-spec` — OpenAPI source of truth for the API.
- `lib/api-zod` — Generated Zod schemas (server-side validation).
- `lib/api-client-react` — Generated React Query hooks (browser).
- `lib/db` — Drizzle schema, `drizzle-kit push` config, and the ad-hoc SQL migration runner (`lib/db/migrations/run.mjs`). See [`replit.md`](replit.md) for the migration workflow.
- `lib/test-config`, `lib/test-fixtures` — Shared Vitest config and Clerk test fixtures.

### Scripts — `scripts/`

One-off TypeScript scripts run with `tsx`:

- `scripts/src/seed-demo-data.ts` — seeds a demo author, a sample course, and Clerk users (uses `CLERK_SECRET_KEY`).
- `scripts/src/seed-stripe-products.ts` — creates the Free / Pro products + prices in Stripe.
- `scripts/post-merge.sh` — runs `drizzle-kit push` + `lib/db/migrations/run.mjs` after every task merge. **Don't invoke directly** — Replit runs it for you on merge.

### Other docs at the repo root

- [`MIGRATION.md`](MIGRATION.md) — full step-by-step playbook for moving CourseAI off Replit. **Read this before changing infra.**
- [`.env.example`](.env.example) — every environment variable read anywhere, with comments explaining where each value comes from on Replit and what to swap it to off-Replit.
- [`replit.md`](replit.md) — agent-facing project memory (architecture, conventions, brand decisions). Kept up to date as the codebase changes.
- [`TESTING.md`](TESTING.md), [`WORKSPACE.md`](WORKSPACE.md), [`PROJECT_OVERVIEW.md`](PROJECT_OVERVIEW.md) — deeper notes on testing, workspace conventions, and historical product spec.

---

## Run it locally

Use this section if you've cloned the repo from GitHub onto a laptop and want it running.

### What you need first

- **Node.js 24+** (`node --version`)
- **pnpm 9+** (`npm install -g pnpm`)
- A **Postgres** database you can write to. The easiest is a free [Neon](https://neon.tech) project — copy its pooled connection string.
- A **Clerk** account (free tier is fine) — you'll need the **Secret key** and **Publishable key** from Clerk Dashboard → API Keys.
- Optional, only needed for what you're testing:
  - **Stripe** test-mode key (only for billing flows)
  - **OpenRouter** API key (only for AI generation — see [`.env.example`](.env.example) for the exact `AI_INTEGRATIONS_OPENROUTER_*` vars)
  - **Resend** API key (only for sending real email — in `NODE_ENV=development` the server logs the email instead)

### Steps

```bash
# 1. Install everything
pnpm install

# 2. Copy the env template and fill it in
cp .env.example .env
# Open .env in any editor and set at least:
#   DATABASE_URL, CLERK_SECRET_KEY, VITE_CLERK_PUBLISHABLE_KEY,
#   PORT (per service — see below), BASE_PATH (per service — see below)

# 3. Push the database schema
pnpm --filter @workspace/db push

# 4. (Optional) seed demo data
pnpm --filter @workspace/scripts exec tsx ./src/seed-demo-data.ts
```

Then start whichever service you need. **Every service requires `PORT`** on its command line. The two Vite-based web apps (`course-builder` and `scorm-converter`) **also require `BASE_PATH`**. Anything missing throws a clear error on startup.

```bash
# API server (the backend) — needs PORT only
PORT=8080 pnpm --filter @workspace/api-server dev

# Course builder (the web UI) — needs PORT and BASE_PATH; point your browser here
PORT=5173 BASE_PATH=/ pnpm --filter @workspace/course-builder dev

# Agent X (the AI gateway) — needs PORT only; only needed if you're testing AI generation
PORT=9000 pnpm --filter @workspace/agent-x dev

# SCORM converter (separate tool) — needs PORT and BASE_PATH
PORT=5174 BASE_PATH=/ pnpm --filter @workspace/scorm-converter dev

# Mockup sandbox (design canvas previews; almost never needed locally)
PORT=5175 BASE_PATH=/ pnpm --filter @workspace/mockup-sandbox dev
```

If a startup error mentions `PORT environment variable is required` or `BASE_PATH environment variable is required`, you forgot to set one of them on the command above.

### Quick "is it working?" checks

- API server: `curl http://localhost:8080/api/healthz` → `200 OK`.
- Course builder: open `http://localhost:5173`, click sign-in, complete the Clerk flow.
- Generate a course end-to-end → confirms Agent X + the Postgres connection work.

### Troubleshooting

- **`DATABASE_URL` not set / connection refused** — your `.env` isn't being read, or Postgres isn't reachable. The CLI doesn't auto-load `.env`; either `export $(grep -v '^#' .env | xargs)` first or use a process manager like `dotenv-cli`.
- **Stripe init warning at boot** — safe to ignore unless you're testing billing. The API server logs a warning and keeps running; billing endpoints will return a clear error at request time.
- **Agent X returns 401** — `AGENT_X_INTERNAL_TOKEN` must match between `api-server` and `agent-x` in your `.env`.

---

## Working in the Replit dev workspace

Most day-to-day work happens **inside** the Replit project, not on a laptop:

- The five workflows (one per artifact) are already wired up — they read `PORT` / `BASE_PATH` from the Replit artifact runner automatically, so you don't set them yourself.
- Secrets live in the Replit **Secrets** tool, not in a `.env` file.
- Database changes go through the Database tool (built-in Postgres), and `scripts/post-merge.sh` runs `drizzle-kit push` + the SQL migration runner after every task merge.

**Important rule for the support person:** when you're running the app locally for a debugging session, **don't ask the Replit Agent to make code changes at the same time.** Agent edits land on the same `main` branch you'd be pulling from, which makes "what version am I actually running?" hard to answer. Pause Agent work, do your local session, then resume.

---

## First push from Replit to GitHub

Use this exactly once, when you connect the repo to GitHub for the first time.

1. In the Replit workspace: **Tools → Git**.
2. Click **Connect to GitHub**, authorise the GitHub app, pick (or create) the destination repository.
3. Click **Commit & Push**. Replit pushes the current `main` branch.
4. On GitHub, set `main` as the default branch.

After that, **Replit does not auto-push** — every subsequent push is a manual click on **Commit & Push** in the Git pane. Fetch / pull works the same way.

If you ever need to wipe and re-push from scratch, talk to engineering first — there's no "undo" for force-pushing a public history.

---

## Where to look when something is wrong

| Symptom | Start here |
|---|---|
| App won't boot | Check the workflow logs in Replit, or stdout when running locally. The most common cause is a missing env var — see [`.env.example`](.env.example). |
| AI calls fail | Look at `agent-x` logs first, then `api-server`. Agent X is the gateway; the rest of the app never talks to a model directly. |
| SCORM export missing branding | `users.logo_url` / `users.primary_color` / `users.accent_color` in the DB. Settings → Branding sets them. |
| Billing flow broken | `artifacts/api-server/src/lib/stripeClient.ts` (credential lookup) and `routes/billing/`. |
| "Where does X env var come from?" | `.env.example` — every variable is annotated. |
| Migration questions | [`MIGRATION.md`](MIGRATION.md). |
| Day-to-day workflow / commit conventions | [`CONTRIBUTING.md`](CONTRIBUTING.md). |
