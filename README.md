# CourseAI

AI-powered e-learning authoring tool. Authors describe a course in plain English, Claude drafts a structured plan and block-based content, and the result exports as a SCORM 1.2 ZIP for any LMS.

> **Status — read this first.** This codebase is a **dev workspace**. It runs only inside our Replit project on `*.worf.replit.dev` URLs. There is no public `*.replit.app` deployment, no staging, no production. When the team is ready to launch, follow [`MIGRATION.md`](MIGRATION.md) to move it to a real host (Vercel + Railway + Neon are the documented targets).

> **First push from Replit to GitHub** — do this **once**, the first time you connect the repo:
>
> 1. In the Replit workspace, open **Tools → Git**.
> 2. Click **Connect to GitHub**, authorise the GitHub app, pick or create the destination repo.
> 3. Click **Commit & Push**. Replit pushes the current `main` branch.
> 4. On GitHub, set `main` as the default branch.
>
> After that, **Replit does not auto-push** — every subsequent push is a manual click on **Commit & Push** in the Git pane. Fetch / pull works the same way. If you ever need to wipe and re-push history, talk to engineering first; there's no undo for a force-push.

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
| `artifacts/agent-x` | Internal AI gateway. Every LLM call from `api-server` goes here. The router (`artifacts/agent-x/src/lib/router.ts`) chooses between **OpenAI direct** and **OpenRouter** per request — text generation routes to Anthropic Claude (claude-sonnet-4-5) via OpenRouter, image generation routes to **OpenAI `gpt-image-1`** directly. Both keys reach the gateway via the Replit AI Integrations proxy. | `9000` |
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
- [`TESTING.md`](TESTING.md) — testing strategy and how to run the suites.
- [`WORKSPACE.md`](WORKSPACE.md) — Replit-workspace specifics: seeded demo accounts, Resend transactional email, Clerk password reset.
- [`docs/archive/`](docs/archive/) — historical snapshots (e.g. the original `PROJECT_OVERVIEW.md`). Reference only; superseded by the docs above.

---

## Run it locally

Use this section if you've cloned the repo from GitHub onto a laptop and want it running.

### What you need first

- **Node.js 24+** (`node --version`)
- **pnpm 9+** (`npm install -g pnpm`)
- A **Postgres** database you can write to. The easiest is a free [Neon](https://neon.tech) project — copy its pooled connection string.
- A **Clerk** account (free tier is fine) — see "Set up a Clerk dev project" below for the step-by-step.
- Optional, only needed for what you're testing:
  - **Stripe** test-mode key (only for billing flows)
  - **OpenRouter** API key (only for AI generation — see [`.env.example`](.env.example) for the exact `AI_INTEGRATIONS_OPENROUTER_*` vars)
  - **Resend** API key (only for sending real email — in `NODE_ENV=development` the server logs the email instead)

### Set up a Clerk dev project

You need your own Clerk dev project for local runs — don't re-use the team's Replit-workspace Clerk project (its allowed origins won't include `localhost`).

1. Go to **[dashboard.clerk.com](https://dashboard.clerk.com)** and sign in (or create a free account).
2. Click **+ Create application** in the top-right of the dashboard home.
3. Name it something like `CourseAI – Local`. Under **Sign-in options**, tick **Email** and **Google** (those are the two CourseAI ships with). Click **Create application**.
4. Clerk drops you on the **API Keys** page. Copy the two values you'll need:
   - **Publishable key** (`pk_test_…`) → goes into `VITE_CLERK_PUBLISHABLE_KEY` in your `.env.local`.
   - **Secret key** (`sk_test_…`) → goes into `CLERK_SECRET_KEY` in your `.env.local`. Treat this like a password.
5. In the left sidebar, open **Domains**. Under **Development**, confirm `http://localhost:5173` is in the allowed list (it usually is by default). If you used a different port for `course-builder`, add it here, then **Save**.
6. Open **User & Authentication → Email, Phone, Username** and confirm **Email address** is required and **Verify at sign-up** is on (or off, your choice — for local repros, off is faster).
7. Open **User & Authentication → Social Connections**, click **Google**, and use the Clerk-hosted dev credentials toggle (the default for dev projects). No Google Cloud setup needed for local.
8. Save your `.env.local`, restart `course-builder`, open `http://localhost:5173`, and sign in. The first sign-in with the email you put in `OWNER_EMAIL` is auto-promoted to admin.

If Clerk shows an "origin not allowed" error in the browser console, you missed step 5.

### Steps

```bash
# 1. Install everything
pnpm install

# 2. Copy the env template and fill it in
cp .env.example .env.local
# Open .env.local in any editor. Walk top-to-bottom through .env.example
# and fill in real values for everything NOT flagged "Replit-only".
# At minimum, you need:
#   [x] DATABASE_URL              — your Postgres connection string
#   [x] CLERK_SECRET_KEY          — Clerk Dashboard → API Keys
#   [x] VITE_CLERK_PUBLISHABLE_KEY — Clerk Dashboard → API Keys
#   [x] AGENT_X_INTERNAL_TOKEN    — any random string; same value
#                                   on api-server and agent-x
#   [x] OWNER_EMAIL               — your email; auto-promoted to admin
#   [x] SCORM_ADMIN_TOKEN, SCORM_DOWNLOAD_SECRET, SESSION_SECRET
#                                  — `openssl rand -hex 32` for each
# Optional (only if you're testing that area):
#   [ ] AI_INTEGRATIONS_OPENROUTER_*  — for AI text generation
#   [ ] AI_INTEGRATIONS_OPENAI_*      — for AI image generation (gpt-image-1)
#   [ ] STRIPE_WEBHOOK_SECRET         — for billing flows
#   [ ] RESEND_API_KEY, RESEND_FROM   — only if you want real emails
#   [ ] PUBLIC_OBJECT_SEARCH_PATHS, PRIVATE_OBJECT_DIR — see "Known
#                                       limitations locally" below

# 3. Push the database schema
pnpm --filter @workspace/db push

# 4. (Optional) seed demo data
pnpm --filter @workspace/scripts exec tsx ./src/seed-demo-data.ts
```

Then start whichever service you need.

**Important: load `.env.local` first.** None of the Node services auto-read `.env.local` — pnpm/Node doesn't do that by itself. Pick one of:

```bash
# Option A — load it into the current shell once, then run any service:
set -a; source .env.local; set +a

# Option B — install dotenv-cli once, then prefix every command:
npm install -g dotenv-cli
# then run services like:
dotenv -e .env.local -- pnpm --filter @workspace/api-server dev
```

**The easy way — start everything at once:**

```bash
pnpm dev
```

This boots all four services in one terminal with labelled, color-coded output:

| Label   | Artifact                       | Default port | Default `BASE_PATH` |
| ------- | ------------------------------ | ------------ | ------------------- |
| `api`   | `@workspace/api-server`        | `8080`       | n/a                 |
| `course`| `@workspace/course-builder`    | `5173`       | `/`                 |
| `agent` | `@workspace/agent-x`           | `9000`       | n/a                 |
| `scorm` | `@workspace/scorm-converter`   | `5174`       | `/`                 |

Override any port or base path by exporting the matching env var before running (e.g. `COURSE_PORT=3000 pnpm dev`, or `API_PORT`, `AGENT_PORT`, `SCORM_PORT`, `COURSE_BASE_PATH`, `SCORM_BASE_PATH`). The mockup sandbox is intentionally not included — it's a design tool that's almost never needed locally.

If one service crashes on startup, `pnpm dev` tears the rest down so you don't end up with a half-running app.

**Or, if you'd rather start each service by hand** (every service requires `PORT`; the Vite-based artifacts also require `BASE_PATH`; anything missing throws a clear error on startup):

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

### How the local app talks to itself

Inside Replit, every artifact sits behind a path-based proxy (`/`, `/agent-x`, `/scorm-converter`, etc.) and the browser only ever talks to one host. **Locally you do not have that proxy.** Each service is a separate HTTP server on its own port, and the browser talks to all of them directly.

What that means in practice:

- The course-builder UI builds API URLs from Vite's `import.meta.env.BASE_URL` (which is whatever you set `BASE_PATH` to). For local dev, **set `BASE_PATH=/` for `course-builder`** so the UI calls `http://localhost:5173/api/...` and you can stand up a simple proxy or run the API on the same port via a dev rewrite. The simplest local setup is to leave `BASE_PATH=/` everywhere and add a tiny `vite.config` proxy entry that forwards `/api` to `http://localhost:8080` — or just point the browser at the API directly when debugging single endpoints with `curl`.
- `api-server` reaches Agent X using `AGENT_X_BASE_URL` (default `http://127.0.0.1:9000/agent-x`). Agent X mounts its routes under `/agent-x`, so **don't drop the `/agent-x` suffix** when you set this — it's not optional.
- `BASE_PATH` ends up as Vite's build `base`, so changing it also changes asset URLs (`/agent-x/assets/...`). If you change `BASE_PATH` mid-session, restart the Vite dev server or you'll get 404s on chunks.
- CORS: in dev, both Vite servers allow all hosts (`server.allowedHosts: true` in `vite.config.ts`), so you don't need to whitelist anything yourself.

### Known limitations locally

Some things only work cleanly inside the Replit dev workspace. If you hit one of these locally, it's expected — don't spend time debugging it:

| Feature | What happens locally | Why / workaround |
|---|---|---|
| **Image uploads + AI image generation + SCORM download URLs** | Returns errors or 404s unless you point at an actual storage backend. | The api-server uses `@google-cloud/storage` configured to talk to the Replit object-storage sidecar at `http://127.0.0.1:1106`. Off Replit, that host doesn't exist. Workaround: stand up an S3-compatible backend (e.g. MinIO) and replace `objectStorage.ts` — see `MIGRATION.md` §5. For most support repros, skip uploads. |
| **Stripe billing (checkout, webhooks, plan flips)** | **Not supported locally.** The credential lookup goes through the Replit Stripe Connector, and Stripe's webhooks can't reach `http://localhost`. `api-server` logs a Stripe init warning at boot — that's expected. | **Do all billing testing inside the Replit dev workspace**, where the Connector and the managed webhook endpoint already work. Don't try to wire a tunnel from your laptop. |
| **AI text/image generation** | Fails unless you provide AI Integrations env vars. | The Replit AI Integrations proxy isn't reachable off Replit. Set `AI_INTEGRATIONS_OPENROUTER_*` to a real OpenRouter key + `https://openrouter.ai/api/v1`, and `AI_INTEGRATIONS_OPENAI_*` to a real OpenAI key + `https://api.openai.com/v1`. |
| **Email (Resend)** | In `NODE_ENV=development` the api-server **stubs** sending and logs the email body to stdout. | Intentional — search the api-server logs for the email contents during a flow you're testing. |
| **Replit-only env vars** (`REPLIT_DOMAINS`, `REPL_ID`, `REPLIT_CONNECTORS_HOSTNAME`, etc.) | Either ignored or treated as "feature off". | Documented in `.env.example` with the "Replit-only" tag — leave blank locally. |
| **Cross-artifact path routing** (`/agent-x`, `/scorm-converter`) | No automatic mounting — each artifact is its own server. | See "How the local app talks to itself" above. |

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
