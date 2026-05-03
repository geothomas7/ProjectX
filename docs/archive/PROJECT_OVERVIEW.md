# CourseAI — Project Overview (Archived)

> **Superseded by [`README.md`](../../README.md), [`CONTRIBUTING.md`](../../CONTRIBUTING.md), and [`replit.md`](../../replit.md).** This document is a historical handoff snapshot from around Task #22 and is kept only for reference. It predates the `agent-x` AI gateway, the current artifact list, the migration playbook, and the current Stripe/Clerk/Resend wiring. **Do not treat anything below as current** — the live docs above are the source of truth.

---

## 1. Product Vision

**CourseAI** is an AI-powered e-learning course authoring tool — "Canva for L&D". The core loop:

1. User types a free-form course description ("Train new sales reps on our CRM").
2. Claude AI infers audience level, tone, course length, and generates a complete plan (modules, pages, learning outcomes).
3. User refines the plan via a chat interface or one-click edits.
4. Claude generates full content for each module as typed content blocks (text, quiz, scenario, callout, accordion, image, video, divider).
5. User edits blocks inline, previews the course as a learner, then exports a SCORM 1.2 ZIP to upload to any LMS.

---

## 2. Monorepo Structure

```
/
├── artifacts/
│   ├── api-server/          # Express 5 backend (Node 24, TypeScript, esbuild)
│   └── course-builder/      # React + Vite frontend (wouter, TanStack Query, shadcn/ui)
├── lib/
│   ├── db/                  # Drizzle ORM schema + DB client
│   ├── api-spec/            # OpenAPI 3.1 spec (source of truth)
│   ├── api-client-react/    # Orval-generated React query hooks
│   └── api-zod/             # Zod validation schemas from OpenAPI spec
└── scripts/                 # Seed scripts (Stripe products, etc.)
```

Managed by **pnpm workspaces** with a shared `tsconfig.base.json`. TypeScript composite project references link `api-server` → `lib/db`. Every package is `"type": "module"` (ESM throughout).

---

## 3. Technology Choices

| Layer | Technology | Why |
|---|---|---|
| Monorepo | pnpm workspaces | Native hoisting, workspace protocol, fast |
| Language | TypeScript 5.9 | Full type safety across client/server/db |
| Frontend | React + Vite + wouter | Lightweight routing; Vite for fast dev |
| UI components | shadcn/ui + Tailwind | Accessible, unstyled primitives |
| Server | Express 5 | Async middleware, mature ecosystem |
| Database | PostgreSQL + pgvector | Relational + vector search in one DB |
| ORM | Drizzle | Schema-as-code, minimal overhead, composite TS refs |
| Auth | Clerk hosted | Google + email, no JWT plumbing needed |
| AI | Anthropic Claude | Via AI gateway (Sonnet for rich tasks, Haiku for rewrites) |
| Payments | Stripe via `stripe-replit-sync` | Managed webhook, backfill sync |
| SCORM | Custom builder in JSZip | No external deps; plain HTML/JS player |
| Schema push | Raw SQL at boot | `drizzle-kit push` hangs in non-TTY; raw SQL is idempotent |

---

## 4. Database Schema

All tables live in `lib/db/src/schema/`. Drizzle definitions are the source of truth; never modify the DB directly.

### `users`
```
id                  uuid PK default gen_random_uuid()
external_auth_id    text UNIQUE           -- Clerk user ID
email               text UNIQUE
password_hash       text NULLABLE         -- NULL for Clerk-only users
name                text NULLABLE
org_name            text NULLABLE
logo_url            text NULLABLE         -- Branding
primary_color       text NULLABLE
accent_color        text NULLABLE
plan                text default 'free'   -- 'free' | 'pro'
stripe_customer_id  text NULLABLE
stripe_subscription_id text NULLABLE
subscription_status text NULLABLE
current_period_end  timestamp NULLABLE
created_at          timestamptz
```

### `courses`
```
id                          uuid PK
user_id                     uuid → users.id
title                       text
description                 text NULLABLE
status                      text  -- 'draft'|'planning'|'generating'|'ready'|'error'
course_brief                jsonb -- AI memory: audience, tone, outcomes, decisions
pending_clarifying_question text NULLABLE
health_score                integer NULLABLE
health_warning_count        integer NULLABLE
health_failure_count        integer NULLABLE
health_checked_at           timestamp NULLABLE
created_at, updated_at      timestamptz
```

### `modules`
```
id          uuid PK
course_id   uuid → courses.id (CASCADE DELETE)
title       text
objective   text NULLABLE
sort_order  integer
status      text  -- 'pending'|'generating'|'ready'|'error'
created_at, updated_at
```

### `pages`
```
id          uuid PK
module_id   uuid → modules.id (CASCADE DELETE)
title       text
sort_order  integer
created_at, updated_at
```

### `blocks`
```
id          uuid PK
page_id     uuid → pages.id (CASCADE DELETE)
type        text  -- 'text'|'callout'|'quiz'|'scenario'|'accordion'|'image'|'video'|'divider'
content     jsonb -- heterogeneous per block type (see Block Types below)
sort_order  integer
created_at, updated_at
```

### `course_versions`
```
id          uuid PK
course_id   uuid → courses.id (CASCADE DELETE)
user_id     uuid
snapshot    jsonb  -- full course tree (modules + pages + blocks)
label       text NULLABLE
created_at  timestamptz
```

### `course_messages`
```
id          uuid PK
course_id   uuid
role        text  -- 'user'|'assistant'
content     text
kind        text NULLABLE  -- 'clarifying_question' etc.
created_at  timestamptz
```

### `ai_usage_events`
```
id              uuid PK
user_id         uuid → users.id (CASCADE)
kind            text NULLABLE        -- legacy quota bucket: 'generate'|'refine'|'review'|'health'
course_id       uuid NULLABLE
task_type       text NULLABLE        -- gateway: 'course.plan'|'course.module'|'course.review'|'course.refine'|'block.rewrite'|'embed'
route           text NULLABLE        -- 'rule'|'embedding'|'explicit'
provider        text NULLABLE        -- 'anthropic'|'local-hash'
model_id        text NULLABLE        -- 'claude-sonnet-4-5'|'claude-haiku-4-5'|'local-hash-256'
input_tokens    integer NULLABLE
output_tokens   integer NULLABLE
cost_usd        double precision NULLABLE
latency_ms      integer NULLABLE
status          text NULLABLE        -- 'ok'|'ok_estimated_tokens'|'error'
error_code      text NULLABLE
created_at      timestamptz
INDEX: (user_id, created_at), (task_type, created_at)
```
> **Dual-purpose table**: rows with `kind IS NOT NULL` and `task_type IS NULL` are legacy quota ticks (one per user-initiated AI action). Rows with `task_type IS NOT NULL` are per-call gateway metering rows. The quota query (`getAiUsageToday`) counts only quota rows (`WHERE task_type IS NULL`) to preserve pre-gateway semantics.

### `routing_examples`
```
id              uuid PK
task_type       text NOT NULL
example_prompt  text NOT NULL
embedding       vector(256) NOT NULL   -- local-hash embedding for nearest-neighbour routing
created_at      timestamptz
UNIQUE INDEX: (task_type, example_prompt)
```
> Seeded with 18 examples at server boot. Used by the AI router's embedding-fallback path.

---

## 5. Backend — API Server

**Entry point**: `artifacts/api-server/src/index.ts`
**App config**: `artifacts/api-server/src/app.ts`

### Startup sequence
1. `initStripe()` — fetches Stripe credentials (non-fatal; logs warn and continues if unavailable).
2. `seedRoutingExamples()` — runs idempotent DDL:
   - `CREATE EXTENSION IF NOT EXISTS vector`
   - `CREATE TABLE IF NOT EXISTS routing_examples`
   - `ALTER TABLE ai_usage_events ADD COLUMN IF NOT EXISTS ...` (all gateway columns)
   - Seeds 18 routing examples via `ON CONFLICT DO NOTHING`
3. Server starts on `PORT` env var.

### Middleware stack (in order)
```
clerkMiddleware()               -- Clerk session parsing
clerkProxyMiddleware             -- /api/__clerk proxy (production only)
express.raw (stripe webhook)    -- raw body for /api/stripe/webhook
express.json + express.urlencoded
cors
all API routes (/api/*)
```

### Routes

#### Auth — `src/routes/auth/`
- `POST /api/auth/sync` — upserts the Clerk user into `users` (by `external_auth_id` or email backfill), returns `{ userId }`.

#### Courses — `src/routes/courses/`
- `GET /api/courses` — list user's courses
- `POST /api/courses` — create course + run AI plan (enforces free-tier course cap + AI quota)
- `GET /api/courses/:id` — fetch course with modules + pages
- `PATCH /api/courses/:id` — update title/description/brief
- `DELETE /api/courses/:id`
- `POST /api/courses/:id/generate` — generate all module content with Claude (AI quota)
- `GET /api/courses/:id/review` — run quality review (Pro)
- `POST /api/courses/:id/refine-plan` — chat-based plan refinement (AI quota)
- `GET /api/courses/:id/export-scorm` — build and return SCORM ZIP (Pro-only)
- `GET /api/courses/:id/versions` — list checkpoint history
- `POST /api/courses/:id/restore/:versionId` — restore a snapshot
- `GET /api/courses/:id/health` — return cached health score
- `POST /api/courses/:id/health` — run AI health check (5s debounce)
- `GET /api/courses/:id/messages` — chat thread
- `POST /api/courses/:id/messages` — append user message

#### Modules — `src/routes/modules/`
- `POST /api/courses/:id/modules` — add module
- `PATCH /api/modules/:id` — update title/objective
- `DELETE /api/modules/:id`
- `POST /api/modules/:id/move` — reorder (direction: up|down)

#### Pages — `src/routes/pages/`
- `POST /api/modules/:id/pages` — add page
- `PATCH /api/pages/:id` — update title
- `DELETE /api/pages/:id`
- `POST /api/pages/:id/move` — reorder

#### Blocks — `src/routes/blocks/`
- `GET /api/pages/:id/blocks` — list blocks on a page
- `POST /api/pages/:id/blocks` — add block (inserts at sortOrder, shifts others)
- `PATCH /api/blocks/:id` — update block content
- `DELETE /api/blocks/:id`
- `POST /api/blocks/:id/move` — reorder (direction: up|down)
- `POST /api/blocks/:id/rewrite` — **AI block rewrite** (auth + AI quota + ownership check; routes to Haiku model)

#### Billing — `src/routes/billing/`
- `GET /api/billing/me` — plan snapshot (usage, limits, period)
- `GET /api/billing/prices` — active Stripe prices
- `POST /api/billing/checkout` — create Stripe Checkout session → returns URL
- `POST /api/billing/portal` — create Customer Portal session → returns URL
- `POST /api/stripe/webhook` — Stripe webhook handler

#### Admin — `src/routes/admin/`
- `GET /api/admin/ai-usage/summary?days=N` — aggregate usage by user/task/model for last N days (gated: `requireAuth` + `ADMIN_USER_IDS` env var check)

#### Health — `src/routes/health.ts`
- `GET /api/health` — returns `{ ok: true }`

---

## 6. AI Layer

### Overview

All AI calls flow through the gateway. No route or library calls Anthropic SDK directly.

```
Route handler
  └── claude.ts (task-specific prompt builder + response parser)
        └── aiGateway.runTask() (meters, logs, routes)
              └── aiRouter.route() (decides provider + model)
                    └── TASK_TYPE_RULES lookup (or embedding fallback)
              └── callProvider() → Anthropic SDK
              └── logUsage() → ai_usage_events row (best-effort)
```

### `aiGateway.ts`
- **`runTask(opts)`**: resolves route, calls provider, measures latency, computes cost from local price table (never trusts provider headers), writes `ai_usage_events` row for success and failure. Returns `{ text, decision, inputTokens, outputTokens, costUsd, latencyMs, status }`.
- **`embed(text, opts)`**: wraps `localEmbed()` through gateway metering. Used for embedding-fallback routing.
- ANTHROPIC_API_KEY is required at call time. If missing, throws a clear error message. Course CRUD works without it.

### `aiRouter.ts`
Route resolution order:
1. **Explicit override** (`modelOverride` param) — for testing or A/B.
2. **Rules table** (`TASK_TYPE_RULES`) — always hits for known task types:
   - `course.plan` → `claude-sonnet-4-5`
   - `course.module` → `claude-sonnet-4-5`
   - `course.review` → `claude-sonnet-4-5`
   - `course.refine` → `claude-sonnet-4-5`
   - `block.rewrite` → `claude-haiku-4-5` (cheap model for short rewrites)
   - `embed` → `local-hash-256` (free, deterministic)
3. **Embedding nearest-neighbour** — for free-text prompts with no task type; classifies against `routing_examples` via pgvector `<=>` cosine distance.

### `aiPricing.ts`
USD per 1M tokens for each model. Used by the gateway to compute `cost_usd` locally. To update pricing, edit `MODEL_PRICES` here.

### `aiEmbedding.ts`
Local deterministic 256-dim embedding: bag-of-words tokenisation → dual-hash into sparse vector → L2 normalise. Zero dependencies, zero cost. Sufficient for routing classification; swap to a real embedding provider by replacing `localEmbed()` and re-seeding `routing_examples`.

### `claude.ts`
Task-specific prompt builders and JSON response parsers. Each function calls `runTask()` with a typed task type:
- `generateCoursePlan()` → `course.plan`
- `generateModuleContent()` → `course.module`
- `refineCoursePlan()` → `course.refine`
- `generateQualityReview()` → `course.review`
- `rewriteBlock()` → `block.rewrite`

All functions accept `userId` + optional `courseId` for metering. All prompts include a `briefSystemPrefix(brief)` block that injects the persistent course brief as a system-level memory so Claude stays consistent across sessions.

The `clarifying_question` field: Claude may return a single short question when a critical detail is genuinely ambiguous. This is stored on `courses.pending_clarifying_question` and surfaced as a banner in the UI. If set, plan refinement does NOT apply changes — it waits for the user's answer.

### SCORM Export (`lib/scorm.ts`)
Generates a SCORM 1.2 ZIP containing:
- `imsmanifest.xml` — course metadata + SCO list
- `index.html` — vanilla JS player shell
- `content.json` — all course content (modules → pages → blocks)
- `scorm_api.js` — SCORM 1.2 API bridge (completion tracking)

No build step; pure string generation + JSZip. Pro-only endpoint.

---

## 7. Auth Architecture

**Provider**: Clerk hosted auth (Google OAuth + email/password). Managed via Replit's Clerk integration (no external Clerk dashboard needed).

**Server side**:
- `clerkMiddleware()` parses session cookies on every request.
- `requireAuth` middleware in `lib/auth.ts` calls `getAuth(req)` → Clerk user ID, then looks up or creates the `users` row:
  - Fast path: `WHERE external_auth_id = clerkUserId`
  - Backfill path: if not found, look up by email (claims pre-existing email/password row on first Clerk sign-in, sets `external_auth_id`)
- Session lives in Clerk-managed cookies. No custom JWT, no `Authorization` header.

**Client side**:
- `@clerk/react` `<ClerkProvider>` wraps the app.
- `/auth/login` and `/auth/signup` pages host `<SignIn>` / `<SignUp>` widgets.
- `AuthContext.tsx` (`useAuth`) calls `POST /api/auth/sync` on Clerk session change to ensure the server-side `users` row exists, then holds `{ userId, isLoaded, isSignedIn }`.

**Required env vars**:
- `CLERK_SECRET_KEY`
- `CLERK_PUBLISHABLE_KEY`
- `VITE_CLERK_PUBLISHABLE_KEY`

All three are auto-provisioned by Replit's Clerk integration.

---

## 8. Billing Architecture

**Model**: Free vs Pro tier.

| Feature | Free | Pro |
|---|---|---|
| Courses | 3 | Unlimited |
| AI generations/day | 5 | Unlimited |
| SCORM download | ✗ | ✓ |

**Enforcement** (in `lib/billing.ts`):
- `enforceCourseQuota` — applied to `POST /api/courses`
- `enforceAiQuota` — applied to generate, review, refine, health, block-rewrite endpoints
- `requirePro` — applied to SCORM export endpoint
- Quota failures return HTTP 402 with `{ error, message, limit, used, upgradeUrl: "/billing" }`.

**Quota semantics**: one quota tick = one user-initiated AI action (not one internal LLM call). `recordAiUsage(userId, kind)` inserts a row with `kind` set and `task_type NULL`. `getAiUsageToday()` counts only those rows (`WHERE task_type IS NULL`). Gateway per-call rows always set `task_type` so they are excluded from the daily count.

**Stripe integration**:
- Connected via Replit's `connector:stripe` integration.
- `stripeClient.ts` wraps `getStripeSync()` from `stripe-replit-sync`.
- On boot: `runMigrations()`, `findOrCreateManagedWebhook()`, `syncBackfill()` (non-blocking).
- Webhook at `POST /api/stripe/webhook` (raw body, before json middleware): calls `syncUserBillingState()` which denormalises `plan/subscription_status/current_period_end` from Stripe into `users`.
- **Status**: Stripe integration was not connected during development. All Free-tier gating works without Stripe. Pro upgrade requires connecting the Stripe integration from Replit's Tools panel, then restarting the server, then running the seed script.

**Seed**: `pnpm --filter @workspace/scripts exec tsx src/seed-stripe-products.ts` — creates "CourseAI Pro" product + $19/mo and $190/yr prices (idempotent).

---

## 9. Frontend Pages

All pages live in `artifacts/course-builder/src/pages/`.

### Landing (`/`)
Marketing page. "Get started free" → `/auth/signup`.

### Dashboard (`/dashboard`)
Lists user's courses as cards. Shows Free/Pro badge linking to `/billing`. Enforces course cap via `<UpgradeDialog>` when free user hits 3 courses. "New Course" button → `/course/new`.

### Create (`/course/new`)
Single textarea — no audience/length pickers. Claude infers everything. Submits to `POST /api/courses`, then redirects to `/course/:id/plan`.

### Plan (`/course/:id/plan`)
- Shows the AI-generated course outline (title, description, learning outcomes, modules + pages).
- Editable "inferred style" line (tone label).
- Bottom-pinned chat input drives `POST /courses/:id/refine-plan` — Claude refines the plan in place.
- Chat thread renders above the input.
- Clarifying question banner (when `pending_clarifying_question` is set).
- "Generate Course" button → `POST /courses/:id/generate` → redirects to `/course/:id/edit`.

### Editor (`/course/:id/edit`)
Three-panel layout:
- **Left sidebar**: module/page tree, "+ Add Module" / "+ Add Page" buttons, collapsible panels.
- **Centre canvas**: active page's blocks rendered as `<EditorBlock>` components. "+ Add block" button between every block pair. Auto-save on blur.
- **Right panel**: AI placeholder (block.rewrite endpoint hooks here — sends `POST /api/blocks/:id/rewrite` with an instruction).

Features:
- Auto-save indicator ("Saving… / All changes saved").
- Health badge in header — shows score from last health check; click → health panel.
- "Edit course brief" in ⋯ menu.
- Checkpoint history panel (last 50 versions, one-click restore via `POST /courses/:id/restore/:versionId`).
- Version polling: after a restore, polls for the new snapshot (5s interval, 15s toast duration).
- Undo toast: after restore, a toast appears with an "Undo" action (re-restores the previous version). Loop suppression via `suppressNextVersionRef` prevents "undo the undo" spirals.

### Preview (`/preview/:id`)
Learner-facing read-only view:
- Sticky header with course title + progress bar.
- Collapsible sidebar (module/page tree).
- Previous/Next page navigation.
- "Course Complete" state on last page.
- All block types rendered via `<PreviewBlock>`: quizzes and scenarios are fully interactive (select option → show per-option feedback).

### Billing (`/billing`)
- Usage meters (courses used, AI calls today).
- Monthly/yearly Pro upgrade cards (Stripe Checkout).
- "Manage subscription" → Stripe Customer Portal.
- 30-second polling loop after checkout (waits for webhook to flip `plan = 'pro'`).

### Branding (`/settings/branding`)
- Logo URL, primary colour, accent colour.
- Stored on `users` table; applied to every course automatically.

### Publish (`/course/:id/publish`)
- Shows SCORM download button (Pro) or "Upgrade to download SCORM" CTA (Free).
- Share link (preview URL).

---

## 10. Block Types

Defined in `artifacts/course-builder/src/components/blocks/types.ts`. Each block has a `type` string and a typed `content` object stored as JSONB.

| Type | Content shape | Interactive in preview? |
|---|---|---|
| `text` | `{ html: string }` | No |
| `callout` | `{ variant: 'info'|'warning'|'tip'|'important', title: string, body: string }` | No |
| `quiz` | `{ question, type: 'multiple_choice'|'true_false', options: [{text, correct, feedback}], explanation }` | Yes — select option → feedback |
| `scenario` | `{ situation, question, options: [{text, feedback, correct}] }` | Yes — select option → feedback |
| `accordion` | `{ title, body }` | Expand/collapse |
| `image` | `{ url, alt, caption }` | No |
| `video` | `{ url, title }` | Placeholder (no embed yet) |
| `divider` | `{}` | No |

---

## 11. Checkpointing & Undo

**Snapshots** are taken at key moments:
- After course plan creation (first AI call)
- After successful `generate` (module content written)
- After each block edit/add/delete/move (debounced, labeled)
- After plan refinement

`snapshotCourse(courseId, userId, label)` in `lib/snapshot.ts` serialises the full course tree (modules → pages → blocks) into `course_versions`. `restoreCourseSnapshot(courseId, versionId)` deserialises it back (deletes and re-inserts all descendant rows in a transaction).

**Undo toast**: after a restore, the frontend polls `GET /courses/:id/versions` every 5s. When it detects a new version, it shows a toast with an "Undo" action button for 15 seconds. `suppressNextVersionRef` prevents the Undo from triggering itself.

---

## 12. Required Environment Variables

| Variable | Required | Source | Notes |
|---|---|---|---|
| `DATABASE_URL` | Always | Replit DB | Auto-provisioned |
| `CLERK_SECRET_KEY` | Always | Replit Clerk integration | Auto-provisioned |
| `CLERK_PUBLISHABLE_KEY` | Always | Replit Clerk integration | Auto-provisioned |
| `VITE_CLERK_PUBLISHABLE_KEY` | Always | Replit Clerk integration | Auto-provisioned |
| `PORT` | Always | Replit | Auto-set per artifact |
| `ANTHROPIC_API_KEY` | For AI | Manual secret | Course CRUD works without it; plan/generate/review/rewrite fail with a clear message |
| `ADMIN_USER_IDS` | Optional | Manual secret | Comma-separated user UUIDs; gates `GET /api/admin/ai-usage/summary` |

---

## 13. Development Workflow

```bash
# Start both servers (Replit workflows do this automatically):
pnpm --filter @workspace/api-server run dev
pnpm --filter @workspace/course-builder run dev

# After schema changes:
pnpm --filter @workspace/db run push          # pushes to dev DB (interactive)
pnpm --filter @workspace/db exec tsc --build  # rebuilds d.ts for TS references

# After OpenAPI spec changes:
pnpm --filter @workspace/api-spec run codegen
pnpm --filter @workspace/api-client-react run build

# Full typecheck:
pnpm run typecheck

# Seed Stripe products (after connecting Stripe integration):
pnpm --filter @workspace/scripts exec tsx src/seed-stripe-products.ts
```

**Schema push note**: `drizzle-kit push` hangs waiting for confirmation in non-TTY environments. The workaround is to run raw idempotent SQL via `executeSql` or to use `pnpm --filter @workspace/db run push-force` (which passes `--force`). All new table/column DDL is also applied at server boot in `seedRoutingExamples()` so environments without a migration toolchain still get the correct schema.

---

## 14. Known Limitations & Pending Work

### Anthropic API key not set
`ANTHROPIC_API_KEY` is absent in the dev environment. The gateway throws a clear error on first use with a helpful message. Course CRUD, auth, billing, and preview all work without it.

### Stripe not connected
The Stripe integration was not connected during development. Free-tier gating works without it. To activate Pro, the user must connect Stripe from Replit's Tools panel, restart the API server, and run the seed script.

### No migration toolchain
There is no formal migration runner. Schema evolution is handled by:
1. Drizzle schema files as the canonical definition.
2. Idempotent DDL applied at server boot in `seedRoutingExamples()`.
3. Manual `executeSql` calls for one-off migrations during development.

If a new column needs a NOT NULL constraint with no default, a two-step migration is needed (add nullable → backfill → add constraint).

### TypeScript errors in pre-existing files
Two pre-existing type errors exist that are not related to any recent work:
- `src/index.ts:43` — Stripe `WebhookEndpoint.webhook` property mismatch
- `src/lib/stripeClient.ts:41` — `data` typed as `unknown`

These do not affect runtime behaviour. They pre-date Task #22 and are in the Stripe integration layer.

### Circular import (non-blocking)
`aiRouter.ts` imports `embed()` from `aiGateway.ts`, and `aiGateway.ts` imports `route()` from `aiRouter.ts`. This is a circular import that works in Node ESM (the `embed()` call in `aiRouter` uses the `rule` branch and never triggers the embedding fallback, so no infinite loop). Should be decoupled in a future refactor.

---

## 15. Task History

| Task | Description | Status |
|---|---|---|
| #1 | Project scaffolding (monorepo, Express, Vite, Drizzle) | ✅ Done |
| #2 | Course CRUD API + frontend pages | ✅ Done |
| #3 | Block editor (8 block types, inline editors, preview) | ✅ Done |
| #5 | Anthropic API key setup | ⏳ Pending (external) |
| #6 | Course builder refinements (single-textarea create, plan chat, checkpoints, brief, health badge, clarifying questions, branding) | ✅ Done |
| #12 | Clerk hosted auth (Google + email, session sync, ownership checks) | ✅ Done |
| #16 | Stripe billing (Free/Pro tiers, SCORM paywall, Checkout/Portal, webhook sync) | ✅ Done |
| #20 | Undo toast after checkpoint restore (version polling, suppress loop) | ✅ Done |
| #21 | Plan-chat e2e (refine-plan route, thread rendering, clarifying question flow) | ✅ Done |
| #22 | AI gateway, model router & embeddings foundation (routing rules, usage metering, cost logging, block.rewrite endpoint, admin usage summary, pgvector routing_examples) | ✅ Done |

---

## 16. Proposed Follow-up Tasks (not yet started)

| # | Title | Category |
|---|---|---|
| #26 | Named checkpoints (user-visible restore points with custom labels) | next_steps |
| #27 | Diff view (show what changed between two versions) | next_steps |
| #28 | Cmd+Z undo (keyboard shortcut for one-step undo) | next_steps |

---

## 17. File Map (Key Files)

```
artifacts/api-server/src/
  index.ts                         Server entry point; startup sequence
  app.ts                           Express app, middleware stack
  lib/
    auth.ts                        requireAuth middleware; Clerk → users row
    billing.ts                     Quota enforcement, Stripe helpers, plan checks
    claude.ts                      Prompt builders; all call runTask()
    aiGateway.ts                   Single chokepoint for all AI calls; meters + logs
    aiRouter.ts                    TASK_TYPE_RULES; route decision logic
    aiPricing.ts                   MODEL_PRICES; computeCostUsd()
    aiEmbedding.ts                 localEmbed(); vectorLiteral()
    seedRoutingExamples.ts         Boot-time DDL + routing_examples seed (idempotent)
    scorm.ts                       SCORM 1.2 package builder (JSZip)
    snapshot.ts                    snapshotCourse(); restoreCourseSnapshot()
    logger.ts                      pino logger
    stripeClient.ts                Stripe SDK wrapper; getStripeSync()
  routes/
    auth/index.ts                  POST /api/auth/sync
    courses/index.ts               Full course lifecycle + AI endpoints
    modules/index.ts               Module CRUD + reorder
    pages/index.ts                 Page CRUD + reorder
    blocks/index.ts                Block CRUD + reorder + /rewrite
    billing/index.ts               Stripe checkout/portal/webhook
    admin/index.ts                 GET /api/admin/ai-usage/summary

artifacts/course-builder/src/
  App.tsx                          Route definitions (wouter)
  contexts/AuthContext.tsx         useAuth(); Clerk session sync
  pages/
    Landing.tsx                    Marketing home
    Dashboard.tsx                  Course list + quota status
    Create.tsx                     Single-textarea course creation
    Plan.tsx                       AI plan + chat refinement
    Editor.tsx                     Block editor (three-panel)
    Preview.tsx                    Learner view
    Billing.tsx                    Subscription management
    Branding.tsx                   Logo + colour settings
    Publish.tsx                    SCORM export + share
  components/
    blocks/
      types.ts                     Typed interfaces for all 8 block types
      EditorBlock.tsx              Per-type inline editors
      PreviewBlock.tsx             Interactive learner renders
    UpgradeDialog.tsx              Free-tier cap upgrade prompt
    GlobalUpgradeListener.tsx      Listens for 402 responses globally

lib/
  db/src/schema/
    users.ts                       users table
    courses.ts                     courses, modules, pages, blocks, course_versions, course_messages
    aiUsageEvents.ts               ai_usage_events (dual-purpose: quota + gateway metering)
    routingExamples.ts             routing_examples (pgvector seed table)
  api-spec/openapi.yaml            OpenAPI 3.1 — source of truth for API shape
```
