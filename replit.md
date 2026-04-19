# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## CourseAI App

AI-powered e-learning course authoring tool. Users describe a course → Claude generates a plan and content blocks (text, quiz, scenario, callout, accordion) → users edit via block editor → preview as learner → export as SCORM 1.2 ZIP.

### Architecture

- **Frontend**: `artifacts/course-builder` — React + Vite + wouter + TanStack Query + shadcn/ui
- **Backend**: `artifacts/api-server` — Express 5 + Drizzle ORM + Postgres
- **Auth**: Clerk hosted auth (Google + email/password). Server uses `@clerk/express` `clerkMiddleware()` + `getAuth()`; client uses `@clerk/react` `<SignIn>` / `<SignUp>` widgets. Sessions live in Clerk-managed cookies — no custom JWT.
- **AI**: Anthropic Claude (sonnet-4.5) via `@workspace/api-server/lib/claude.ts`
- **SCORM**: Vanilla JS player + manifest emitted by `lib/scorm.ts`, zipped with JSZip

### Required environment variables

- `DATABASE_URL` — Postgres connection (provided by Replit DB)
- `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY` — auto-provisioned by `setupClerkWhitelabelAuth()`. Manage users / providers / branding from the Auth pane in the workspace toolbar (no external Clerk dashboard).
- `ANTHROPIC_API_KEY` — required for plan/generate/review endpoints. Course CRUD works without it.

### Database setup

Schema lives in `lib/db/src/schema/`. After schema changes:
```
pnpm --filter @workspace/db run build   # rebuild dist/.d.ts so consumers typecheck
pnpm --filter @workspace/db run push    # push to dev DB
```
Tables: `users`, `courses`, `modules`, `pages`, `blocks`, `course_versions`. FK relations are enforced in application code (ownership checks in routes); database-level FK constraints are not currently declared on the schema.

### API codegen

OpenAPI spec at `lib/api-spec/openapi.yaml`. After spec changes:
```
pnpm --filter @workspace/api-spec run codegen
pnpm --filter @workspace/api-client-react run build
```
The generated `useXxx` hooks have overly-strict `queryKey` requirements; pass extra options as `{ query: { ... } as never }` to satisfy TS.

### Block Editor (Task #3 — complete)

Block components live in `artifacts/course-builder/src/components/blocks/`:
- `types.ts` — typed interfaces + safe converters for all 8 block types (text, callout, quiz, scenario, accordion, image, video, divider). `getOptionText()` handles both `string` and structured `{ text, feedback, correct }` option formats from Claude.
- `EditorBlock.tsx` — per-type inline editors: TextEditor (auto-save on blur), CalloutEditor, QuizEditor, ScenarioEditor, AccordionEditor, ImageEditor, VideoPlaceholder. Exports `DEFAULT_BLOCK_CONTENT` for new block creation.
- `PreviewBlock.tsx` — read-only renders of all 8 types; QuizPreview and ScenarioPreview are fully interactive (select option → show per-option feedback).

`Editor.tsx` features: three-panel layout (sidebar / canvas / AI placeholder), expandable module tree in sidebar, "+ Add Module" and "+ Add Page" buttons, auto-save indicator (Saving…/All changes saved), collapsible "Add block" row between every block pair, proper inline editing for all block types.

`Preview.tsx` features: public learner view, sticky header with progress bar, responsive collapsible sidebar, prev/next page navigation, "Course Complete" state on last page. All `any` types replaced with typed interfaces.

**Auth (Task #12 — Clerk hosted)**: `/auth/login` and `/auth/signup` host Clerk's `<SignIn>` / `<SignUp>` widgets (Google + email/password). `requireAuth` in `artifacts/api-server/src/lib/auth.ts` calls `getAuth(req)`, then maps the Clerk user → internal `users.id` UUID by `users.external_auth_id` (fast path) or by email backfill on first sign-in (claims any pre-existing email/password row). `users.password_hash` is now nullable (legacy rows keep their hashes; Clerk-only users have NULL). The Clerk Frontend API proxy is mounted at `/api/__clerk` **before** body parsers via `artifacts/api-server/src/middlewares/clerkProxyMiddleware.ts` (production-only). Browser sends Clerk session cookies automatically — no Authorization header needed.

### Authorization model

Every course-scoped route verifies the chain `course.userId === req.userId` before any read/write on nested resources (modules, pages, blocks). Pages and blocks routes verify the full parent chain to prevent IDOR.

### Image blocks (Task #15)

Images live in GCS via the object-storage skill, addressed as `/api/objects/<id>` (rewritten to local `media/` paths during SCORM export).

- **Routes** (`routes/uploads.ts`, `routes/images.ts`, all auth-gated):
  - `POST /api/uploads/url` → presigned PUT URL + `src` (claimed `contentType`/`size` validated against allowlist + 10 MB).
  - `POST /api/uploads/finalize` → re-reads stored object metadata, enforces real size + content-type, deletes invalid uploads, then `setObjectAclPolicy({ owner: userId, visibility: "private" })`. Client must call this after a successful PUT or the object is unreadable.
  - `POST /api/images/generate` → OpenAI `gpt-image-1`, server saves bytes via `objectStorageClient` and sets ACL inline.
  - `GET /api/objects/:id` → requires auth + `canAccessObjectEntity(READ)` against the stored ACL policy.
- **SCORM exporter** (`lib/scorm.ts`) walks image blocks and bundles bytes under `/media/img-N.<ext>`, rewriting both `src` and `url`. Downloader supports three sources: internal `/api/objects/<id>` (storage SDK), GCS direct URLs **restricted to the configured `PRIVATE_OBJECT_DIR` prefix**, and arbitrary HTTPS URLs **with SSRF guard** (DNS-resolves the hostname, blocks loopback/private/link-local/multicast IPv4+IPv6 ranges, disallows redirects, caps response at 10 MB).
- **Editor UI** (`components/blocks/EditorBlock.tsx → ImageEditor`): three tabs (Upload/Generate/URL), drag-drop, decorative checkbox, required-alt-text validation.

## Course Builder Refinements (Task 6)

The CourseAI app applies Replit-philosophy refinements:
- **Single-textarea Create page**: no audience/length pickers — Claude infers them
- **Inferred style line**: editable on Plan page; tone radio cards removed
- **In-page plan chat**: bottom-pinned input drives `POST /courses/:id/refine-plan`; messages stored in `course_messages`
- **Checkpoints**: `snapshotCourse()` runs on plan create, brief edit, title rename, and module-generation completion. History panel lists last 50 versions with one-click restore
- **Persistent course brief**: every Claude prompt receives `briefSystemPrefix(brief)`; brief is editable from Editor → ⋯ → "Edit course brief"
- **Ambient health badge**: replaces standalone Review screen. `GET /courses/:id/health` returns cached, `POST` runs check (5s debounce). `/course/:id/review` redirects to `/edit?panel=health`
- **Verifier asks human**: planning, module-gen and refine all emit `clarifying_question`; stored on `courses.pending_clarifying_question` and surfaced as banner on Plan and Editor
- **Branding**: lives on `users` table (logo_url, primary_color, accent_color); set once at `/settings/branding` and silently applied to every course

## Billing & Pro plan (Task #16)

Two-tier plan model: **Free** (3 courses, 5 AI generations/day, no SCORM export) vs **Pro** (everything unlimited, SCORM 1.2 download). Powered by Stripe + the `stripe-replit-sync` package.

- **Stripe integration**: connected via the `connector:stripe` Replit integration. `artifacts/api-server/src/lib/stripeClient.ts` wraps `getUncachableStripeClient()` and `getStripeSync()`. On API boot, `initStripe()` runs `runMigrations`, `findOrCreateManagedWebhook("https://$REPLIT_DOMAINS/api/stripe/webhook")`, and a non-blocking `syncBackfill`. Boot is non-fatal if Stripe isn't connected yet — billing endpoints return errors at request time instead.
- **Webhook**: mounted at `POST /api/stripe/webhook` in `app.ts` with `express.raw({ type: "application/json" })` **before** all body parsers. Delegates to `WebhookHandlers.processWebhook`, which calls `StripeSync.processWebhook` then `syncUserBillingState(customerId)` to denormalise `users.plan` / `subscription_status` / `current_period_end` from `stripe.subscriptions` (DISTINCT ON customer_id).
- **DB additions**: `users` gained `plan` (default `"free"`), `stripe_customer_id`, `stripe_subscription_id`, `subscription_status`, `current_period_end`. New `ai_usage_events` table (`user_id`, `event_type`, `created_at`) with index `(user_id, created_at)` powers the daily AI quota count.
- **Quota enforcement**: `lib/billing.ts` exports `enforceCourseQuota`, `enforceAiQuota`, `requirePro`, `recordAiUsage`, and `getBillingSnapshot`. Quota failures return 402 with `{error, message, limit, used, upgradeUrl: "/billing"}`. Applied to `POST /courses` (course + AI), `/courses/:id/{generate,review,refine-plan}` (AI), and `/courses/:id/export-scorm` (Pro-only).
- **API surface**: `GET /api/billing/me` (snapshot), `GET /api/billing/prices` (active recurring), `POST /api/billing/checkout` (`{priceId}` → hosted Checkout URL), `POST /api/billing/portal` (Customer Portal URL).
- **Frontend**: `/billing` page (`pages/Billing.tsx`) with usage meters, monthly/yearly Pro upgrade cards, manage-subscription button, and a 30s post-checkout polling loop. Dashboard header shows a Free/Pro badge linking to `/billing`; "New Course" turns into "Upgrade for more" via `<UpgradeDialog>` when Free users hit the 3-course cap. Publish page swaps the SCORM download button for an "Upgrade to download SCORM" CTA when `limits.scormDownload === false`.
- **Seed**: `pnpm --filter @workspace/scripts exec tsx src/seed-stripe-products.ts` (idempotent) creates the **CourseAI Pro** product and the $19/mo + $190/yr prices. Re-run safely after connecting Stripe.
- **Status — Stripe not yet connected**: the user dismissed the Stripe connector dialog during Task #16. Until they accept it, `/api/billing/checkout`, `/api/billing/portal` and the webhook will fail (the API logs a warning at boot and continues). All Free-tier gating (course cap, daily AI cap, SCORM lockout) and the `/billing` UI work without Stripe. **To activate Pro:** (1) connect the Stripe integration from the Tools panel, (2) restart `artifacts/api-server: API Server`, (3) run `pnpm --filter @workspace/scripts exec tsx src/seed-stripe-products.ts` to create the Pro product/prices.
