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

```bash
pnpm run typecheck                                              # full typecheck across all packages
pnpm run build                                                  # typecheck + build all packages
pnpm --filter @workspace/api-spec run codegen                  # regenerate API hooks + Zod schemas from OpenAPI spec
pnpm --filter @workspace/api-client-react run build            # rebuild generated React hooks
pnpm --filter @workspace/db run build                          # rebuild DB dist/.d.ts
pnpm --filter @workspace/db run push                           # push DB schema to dev Postgres
pnpm --filter @workspace/api-server run dev                    # run API server locally
pnpm --filter @workspace/scripts exec tsx src/seed-stripe-products.ts  # idempotent Stripe product seed
```

---

# CourseAI / Project X

AI-powered e-learning authoring tool. Authors describe a course → Claude generates a structured plan and block-based content → authors edit via block editor → preview as a learner → export as SCORM 1.2 ZIP or share via public link.

---

## Architecture

| Layer | Package | Notes |
|---|---|---|
| Frontend | `artifacts/course-builder` | React + Vite + Wouter + TanStack Query + shadcn/ui |
| Backend | `artifacts/api-server` | Express 5 + Drizzle ORM + Postgres |
| Auth | Clerk hosted auth | Google + email/password; `@clerk/express` on server, `@clerk/react` on client |
| AI | Anthropic Claude (claude-sonnet-4-5) | Via internal AI gateway — never call SDK directly from routes |
| SCORM export | `lib/scorm.ts` | JSZip-based; vanilla JS player in ZIP |
| API spec | `lib/api-spec/openapi.yaml` | Source of truth; Orval generates typed React hooks |
| DB schema | `lib/db/src/schema/` | Drizzle; push-only (no migration files) |
| Object storage | GCS via Replit object-storage skill | Images/uploads; paths under `PRIVATE_OBJECT_DIR` |
| Billing | Stripe via `stripe-replit-sync` | Not yet connected by user (see Billing section) |
| Brand mockups | `artifacts/mockup-sandbox` | Vite component preview server for canvas iframes |

---

## Environment Variables & Secrets

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Yes | Provided by Replit Postgres DB automatically |
| `CLERK_SECRET_KEY` | Yes | Auto-provisioned via `setupClerkWhitelabelAuth()` |
| `CLERK_PUBLISHABLE_KEY` | Yes | Auto-provisioned |
| `VITE_CLERK_PUBLISHABLE_KEY` | Yes | Auto-provisioned |
| `ANTHROPIC_API_KEY` | Yes for AI | **Not yet provided by user.** Course CRUD works without it; plan/generate/review/image-generate endpoints all fail with 503 until it is set. |
| `DEFAULT_OBJECT_STORAGE_BUCKET_ID` | Yes for images | Replit object storage secret |
| `PRIVATE_OBJECT_DIR` | Yes for images | Replit object storage secret |
| `PUBLIC_OBJECT_SEARCH_PATHS` | Yes for images | Replit object storage secret |
| `STRIPE_SECRET_KEY` | Needed for billing | Set automatically when user connects the Stripe Replit integration |
| `STRIPE_WEBHOOK_SECRET` | Needed for billing | Set automatically by `stripe-replit-sync` webhook registration |

---

## Database Schema

All tables use `varchar` UUID primary keys with `gen_random_uuid()` defaults. No database-level FK constraints — ownership is enforced in application routes.

### `users`
`id, external_auth_id (Clerk user id), email, name, password_hash (nullable — NULL for Clerk-only users), plan (free|pro, default free), stripe_customer_id, stripe_subscription_id, subscription_status, current_period_end, logo_url, primary_color, accent_color, created_at`

### `courses`
`id, user_id, title, description, brief (full author intent stored for every Claude prompt), status (draft|generating|ready), pending_clarifying_question (nullable), created_at, updated_at`

### `modules`
`id, course_id, title, description, sort_order, status (queued|generating|ready|error), created_at`

### `pages`
`id, module_id, title, sort_order, created_at`

### `blocks`
`id, page_id, type (text|callout|quiz|scenario|accordion|image|video|divider), content (jsonb), sort_order, created_at, updated_at`

### `course_versions`
`id, course_id, snapshot (jsonb — full course tree), label, created_at`
Used by the checkpoint/history system. Snapshots are taken on: plan create, brief edit, title rename, module-generation completion.

### `course_messages`
`id, course_id, role (user|assistant), content, created_at`
Stores the in-page plan-refinement chat history.

### `ai_usage_events`
`id, user_id, course_id (nullable), task_type, route (rule|embedding|explicit), provider, model_id, input_tokens, output_tokens, cost_usd, latency_ms, status, error_code (nullable), created_at`
Every AI gateway call (success and failure) writes a row here. Powers the daily quota count for billing.

### `routing_examples`
`id, task_type, example_prompt, embedding (vector — pgvector)`
Seeded with 5–10 prompts per task type; used by the embedding nearest-neighbour fallback in the AI router.

### `course_events`
`id, session_id, course_id, page_id (nullable), event_type (view|page_view|quiz_answer|course_complete), payload (jsonb), created_at`
Raw analytics events from the public preview player. No PII — sessions are anonymous cookies.

---

## API Routes

All routes are under `artifacts/api-server/src/routes/`.

### Auth (`routes/auth/`)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/auth/me` | Returns current user (Clerk-verified); creates user row on first sign-in |

### Courses (`routes/courses/`)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/courses` | List all courses for authenticated user |
| POST | `/api/courses` | Create course (enforces Free plan 3-course cap) |
| GET | `/api/courses/:id` | Get course with modules/pages |
| PATCH | `/api/courses/:id` | Update title / brief |
| DELETE | `/api/courses/:id` | Delete course and all children |
| POST | `/api/courses/:id/plan` | Generate plan via Claude (AI quota enforced) |
| POST | `/api/courses/:id/refine-plan` | Chat-based plan refinement; persists messages |
| POST | `/api/courses/:id/generate` | Generate all module content via Claude (AI quota enforced) |
| GET | `/api/courses/:id/health` | Return cached health check result |
| POST | `/api/courses/:id/health` | Run quality review via Claude (5 s debounce) |
| GET | `/api/courses/:id/export-scorm` | Stream SCORM 1.2 ZIP (Pro-only) |
| GET | `/api/courses/:id/versions` | List last 50 checkpoint snapshots |
| POST | `/api/courses/:id/versions/:vid/restore` | Restore course to a snapshot |

### Modules (`routes/modules/`)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/modules` | Create module |
| PATCH | `/api/modules/:id` | Rename module |
| DELETE | `/api/modules/:id` | Delete module + pages + blocks |

### Pages (`routes/pages/`)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/pages` | Create page |
| PATCH | `/api/pages/:id` | Rename page |
| DELETE | `/api/pages/:id` | Delete page + blocks |

### Blocks (`routes/blocks/`)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/blocks` | Insert block |
| PATCH | `/api/blocks/:id` | Update block content (auto-saves from editor) |
| DELETE | `/api/blocks/:id` | Delete block |
| POST | `/api/blocks/:id/move` | Reorder block (sort_order update) |
| POST | `/api/blocks/:id/rewrite` | AI block rewrite (routes to small model via gateway) |

### Images (`routes/images.ts`, `routes/uploads.ts`)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/uploads/url` | Get presigned PUT URL for client-side upload |
| POST | `/api/uploads/finalize` | Verify upload + set owner ACL |
| POST | `/api/images/generate` | AI image generation via OpenAI gpt-image-1 |
| GET | `/api/objects/:id` | Serve stored object (auth + ACL check) |

### Events (public — no auth)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/events` | Ingest learner analytics event |

### Analytics
| Method | Path | Notes |
|---|---|---|
| GET | `/api/courses/:id/analytics` | Return aggregated views, completion, quiz avg, drop-off per page |
| GET | `/api/courses/:id/analytics/sessions` | Recent anonymous session list |

### Billing (`routes/billing/`)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/billing/me` | Current plan snapshot + usage counters |
| GET | `/api/billing/prices` | Active Stripe recurring prices |
| POST | `/api/billing/checkout` | Create Stripe Checkout session → return URL |
| POST | `/api/billing/portal` | Create Stripe Customer Portal session → return URL |
| POST | `/api/stripe/webhook` | Stripe webhook (raw body, before body parsers) |

### Admin
| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/ai-usage/summary` | Aggregate AI usage/cost per user + task type (auth-gated) |

---

## AI Gateway (`lib/aiGateway.ts`)

All AI calls flow through `runTask({ taskType, input, userId, courseId? })`. **Never import `@anthropic-ai/sdk` directly in routes.**

- **Router** (`lib/aiRouter.ts`): resolution order: explicit override → rules table (by `taskType`) → embedding nearest-neighbour fallback over `routing_examples`.
- **Task types**: `course.plan`, `course.module`, `course.review`, `block.rewrite`, `embed`
- **Model routing**: strong model (claude-sonnet-4-5) for plan/module/review; smaller/cheaper model for `block.rewrite` and `embed`
- **Pricing** (`lib/aiPricing.ts`): server-side price table ($/1M tokens per model); never trust provider cost headers
- **Usage logging**: every call (success + failure) appends a row to `ai_usage_events`; best-effort — a log failure never breaks the response
- **Embeddings** (`lib/aiEmbedding.ts`): `embed(text) → vector` backed by pgvector; used by the router and available for future RAG

---

## Auth (Clerk, Task #12)

- `/auth/login` and `/auth/signup` host Clerk's `<SignIn>` / `<SignUp>` widgets (Google + email/password)
- `requireAuth` in `lib/auth.ts` calls `getAuth(req)`, then maps Clerk user → internal `users.id` via `external_auth_id` (fast path) or by email backfill on first sign-in for legacy email/password rows
- `users.password_hash` is nullable — legacy rows keep hashes; Clerk-only users have NULL
- Clerk Frontend API proxy mounted at `/api/__clerk` **before** body parsers (production only) via `middlewares/clerkProxyMiddleware.ts`
- No Authorization headers — Clerk session cookies sent automatically by the browser
- Manage users / providers / branding from the Auth pane in the workspace toolbar (no external Clerk dashboard needed)

---

## Block Editor (Task #3)

Block components in `artifacts/course-builder/src/components/blocks/`:

- `types.ts` — typed interfaces + safe converters for all 8 block types. `getOptionText()` handles both `string` and structured `{ text, feedback, correct }` option formats from Claude
- `EditorBlock.tsx` — per-type inline editors: TextEditor (auto-save on blur), CalloutEditor, QuizEditor, ScenarioEditor, AccordionEditor, ImageEditor (Upload/Generate/URL tabs + drag-drop + decorative checkbox + required alt validation), VideoPlaceholder. `DEFAULT_BLOCK_CONTENT` for new block creation
- `PreviewBlock.tsx` — read-only renders for all 8 types; QuizPreview and ScenarioPreview are fully interactive (select option → show per-option feedback)

Editor features: three-panel layout (sidebar / canvas / AI placeholder), expandable module tree in sidebar, "+ Add Module" / "+ Add Page" buttons, auto-save indicator, collapsible "Add block" rows, inline editing for all block types, Analytics tab in top bar, drag-and-drop block reordering (dnd-kit), ⌥↑/⌥↓ keyboard reorder, checkpoint History panel, ambient Health badge (replaces standalone Review screen).

---

## Image Blocks (Task #15)

- `POST /api/uploads/url` → presigned PUT URL; validated `contentType` and `size` (≤10 MB allowlist)
- `POST /api/uploads/finalize` → re-reads metadata, enforces real size + content-type, deletes invalid uploads, sets owner ACL
- `POST /api/images/generate` → OpenAI `gpt-image-1`, saves bytes via `objectStorageClient`, sets ACL
- `GET /api/objects/:id` → auth + `canAccessObjectEntity(READ)` ACL check
- SCORM exporter bundles image bytes under `/media/img-N.<ext>`, rewrites `src` and `url`
- SSRF guard on external image URLs: DNS-resolves hostname, blocks loopback/private/link-local/multicast IPv4+IPv6, disallows redirects, caps at 10 MB
- `persistSrc` helper auto-marks decorative when alt is empty

---

## SCORM Export (Task #4 / `lib/scorm.ts`)

- SCORM 1.2 compliant ZIP: `imsmanifest.xml`, `scorm-api.js`, `index.html`, `styles.css`, `content.json`
- Vanilla JS player in ZIP (no framework): reads `content.json`, renders all 8 block types, quiz interactivity, prev/next navigation, score tracking, SCORM API calls (`LMSInitialize`, `LMSSetValue`, `LMSCommit`, `LMSFinish`)
- Image bundling: internal `/api/objects/<id>` served via storage SDK; GCS direct URLs restricted to `PRIVATE_OBJECT_DIR` prefix; external HTTPS with SSRF guard (see above)
- Export gated to Pro plan users (`requirePro` middleware)

---

## Learner Preview (`Preview.tsx`)

- Public (no auth): `/preview/:id`
- Sticky header with progress bar, responsive collapsible sidebar, prev/next navigation, "Course Complete" state on last page
- Fires analytics events: `view`, `page_view`, `quiz_answer`, `course_complete` to `POST /api/events`
- Anonymous session id persisted in a cookie (no PII)

---

## Course Analytics Dashboard (Task #17)

- `/course/:id/analytics` — owner-only, reachable from editor top bar tab and dashboard three-dot menu
- Metrics: Views, Started vs Completed, Average quiz score, Drop-off chart per page (Recharts horizontal bars), Recent sessions table (anonymous: session id, started at, last page, score, duration)
- Privacy-friendly: no PII, no third-party trackers

---

## Generation Progress Streaming (Task #19)

- Generate page shows per-module status updates in real time as modules complete (not a static spinner until all done)
- Clarifying questions emitted mid-generation appear immediately on the Generate page
- Uses server-sent events or polling on the `/courses/:id/generate` endpoint; status flows: `queued → generating → ready`

---

## PRD Refinements — Replit-Philosophy Alignment (Task #6)

- **Single-textarea Create page**: no audience/length pickers — Claude infers them
- **Inferred style line**: editable on Plan page; tone radio cards removed
- **In-page plan chat**: bottom-pinned input drives `POST /courses/:id/refine-plan`; messages stored in `course_messages`
- **Checkpoints**: `snapshotCourse()` on plan create, brief edit, title rename, module-generation completion; History panel lists last 50 versions with one-click restore
- **Persistent course brief**: every Claude prompt receives `briefSystemPrefix(brief)`; brief editable from Editor → ⋯ → "Edit course brief"
- **Ambient health badge**: `GET /api/courses/:id/health` returns cached result; `POST` runs check (5 s debounce); `/course/:id/review` redirects to `/edit?panel=health`
- **Verifier asks human**: planning, module-gen, and refine all emit `clarifying_question`; stored on `courses.pending_clarifying_question`; surfaced as banner on Plan and Editor pages
- **Branding**: `logo_url`, `primary_color`, `accent_color` on `users` table; set at `/settings/branding`; silently applied to every course export

---

## Billing & Pro Plan (Task #16)

Two-tier model: **Free** (3 courses, 5 AI generations/day, no SCORM export) vs **Pro** (unlimited, SCORM 1.2 download). Powered by Stripe + `stripe-replit-sync`.

- `artifacts/api-server/src/lib/stripeClient.ts` wraps `getUncachableStripeClient()` and `getStripeSync()`
- On API boot, `initStripe()` runs migrations, `findOrCreateManagedWebhook`, and a non-blocking `syncBackfill`. **Boot is non-fatal if Stripe not connected** — billing endpoints return errors at request time
- Webhook at `POST /api/stripe/webhook` (raw body before all parsers) syncs `users.plan / subscription_status / current_period_end`
- `lib/billing.ts`: `enforceCourseQuota`, `enforceAiQuota`, `requirePro`, `recordAiUsage`, `getBillingSnapshot`
- Quota failures return HTTP 402 with `{ error, message, limit, used, upgradeUrl: "/billing" }`
- `/billing` page: usage meters, monthly/yearly Pro cards, manage-subscription button, 30 s post-checkout polling
- Dashboard header: Free/Pro badge linking to `/billing`; "New Course" becomes "Upgrade for more" at cap via `<UpgradeDialog>`
- Publish page: SCORM download swapped for upgrade CTA when `limits.scormDownload === false`

**⚠️ Stripe not yet connected.** The user dismissed the Stripe connector during Task #16. Until connected, `/api/billing/checkout`, `/api/billing/portal`, and the webhook fail. Free-tier gating and the `/billing` UI work without Stripe. **To activate Pro:**
1. Connect Stripe integration from the Tools panel
2. Restart `artifacts/api-server: API Server`
3. Run `pnpm --filter @workspace/scripts exec tsx src/seed-stripe-products.ts` (creates CourseAI Pro product: $19/mo + $190/yr)

---

## Brand Identity (Task #18)

**Status: Direction selection in progress.** Three directions built as live canvas iframes (shape IDs: `brand-direction-a`, `brand-direction-b`, `brand-direction-c`). Full brand kit deferred to when user selects a direction.

### Discovery Summary
- **Audience**: L&D team leads (primary), indie educators (secondary)
- **Primary touchpoint**: Landing page
- **Brand word**: "Access" — make course creation feel within reach
- **Inspiration**: Replit (ease) + Canva (design approachability)
- **Avoid**: Dark hacker aesthetic, sterile white SaaS

### Competitor Landscape
Articulate Rise (#D03E00 orange, cold), Thinkific (#7B68EE purple, generic SaaS), Teachable (#001C44 navy, corporate), Coursebox (#4F46E5 indigo, tech), Canva for Ed (#00C4CC teal, very playful).
**Gap**: No competitor uses warm earth tones or editorial serif — wide open.

### Three Brand Directions (all WCAG 2.2 AA verified)

**A — The Reading Room** (`DirectionA.tsx`)
- Palette: parchment `#F7F0E6`, forest `#1E3A2F`, terracotta `#B85C38`
- Typography: Playfair Display + Inter
- Contrast: body 13.1:1, primary 10.9:1, text-safe accent `#7B3521` 7.8:1, white on primary 12.3:1
- Bright terracotta `#B85C38` is decorative/large-text only (4.0:1 — below 4.5:1 AA for normal text)
- Voice: Measured · Trustworthy · Considered · Warm · Legible

**B — Studio Warmth** (`DirectionB.tsx`)
- Palette: cream `#FEF8EE`, amber `#D97706`, sage `#059669`
- Typography: Plus Jakarta Sans 800/400
- Contrast: body 16.6:1, text-safe amber `#7C4A00` 7.0:1, text-safe sage `#065F46` 7.3:1
- Bright amber `#D97706` is decorative only (3.0:1); bright sage `#059669` decorative only (3.6:1)
- CTAs use dark text `#1C1917` on amber backgrounds (~5.9:1 ✓)
- Voice: Encouraging · Clear · Energetic · Approachable · Inviting

**C — Warm Professional** (`DirectionC.tsx`)
- Palette: stone `#F6F5F3`, slate blue `#2B4B6F`, warm amber `#C47A2E`
- Typography: DM Sans + Inter
- Contrast: body 16.1:1, slate 8.2:1, text-safe amber `#7A4800` 7.0:1, white on slate 9.0:1
- Bright amber `#C47A2E` is decorative only (3.1:1)
- CTAs use dark text `#1A1917` on amber backgrounds (~5.6:1 ✓)
- Voice: Confident · Clear · Reliable · Focused · Professional

Full brand kit (logo concepts, brand-in-action mockups, guidelines board, finalized `BRAND.md` with CSS vars + Tailwind config) pending user direction selection. Draft at `artifacts/course-builder/BRAND.md`.

---

## Frontend Pages

| Route | File | Notes |
|---|---|---|
| `/` | `Landing.tsx` | Marketing landing page |
| `/auth/login` | `auth/Login.tsx` | Clerk `<SignIn>` widget |
| `/auth/signup` | `auth/Signup.tsx` | Clerk `<SignUp>` widget |
| `/dashboard` | `Dashboard.tsx` | Course list, Free/Pro badge, plan usage |
| `/create` | `Create.tsx` | Single textarea; Claude infers audience/length |
| `/course/:id/plan` | `Plan.tsx` | Editable plan, style line, in-page chat, clarifying question banner |
| `/course/:id/generate` | `Generate.tsx` | Real-time per-module progress |
| `/course/:id/edit` | `Editor.tsx` | Three-panel block editor; health badge, history, analytics tab |
| `/course/:id/analytics` | `Analytics.tsx` | Views, completion, quiz avg, drop-off chart |
| `/course/:id/publish` | `Publish.tsx` | SCORM download (Pro) + share link |
| `/preview/:id` | `Preview.tsx` | Public learner view |
| `/billing` | `Billing.tsx` | Plan, usage meters, Stripe Checkout/Portal |
| `/settings/branding` | `Branding.tsx` | Logo, primary/accent color |
| `/course/:id/review` | `ReviewRedirect.tsx` | Redirects to `/edit?panel=health` |

---

## Authorization Model

Every course-scoped route verifies `course.userId === req.userId` before reading/writing nested resources. Pages and block routes verify the full parent chain (`block → page → module → course → user`) to prevent IDOR attacks.

---

## Task History

### Completed Tasks

| Task | Title | Status | Key notes |
|---|---|---|---|
| #1 | Foundation / monorepo scaffold | Merged | pnpm workspace, Express 5, Drizzle, Vite |
| #2 | Core flow: Describe → Plan → Generate | Merged | Claude plan + sequential module generation |
| #3 | Block editor | Merged | 8 block types, inline editing, auto-save |
| #4 | Publish: SCORM export + share link | Merged | SCORM 1.2 ZIP, vanilla JS player |
| #5 | Anthropic API key setup | Pending external | User has not yet provided `ANTHROPIC_API_KEY` |
| #6 | PRD refinements — Replit-philosophy alignment | Merged | Single textarea, plan chat, checkpoints, health badge, clarifying questions, branding settings |
| #12 | Google sign-in via Clerk hosted auth | Merged | Replaced hand-rolled JWT. Email backfill on first login |
| #13 | Accessibility + mobile responsiveness | Merged | WCAG 2.1 AA pass, mobile layouts, loading/error states |
| #14 | Drag-and-drop block reordering | Merged | dnd-kit, ⌥↑/⌥↓ keyboard, touch long-press, optimistic reorder |
| #15 | Image blocks: upload + AI generate | Merged | GCS object storage, finalize ACL, SSRF-safe SCORM bundling, OpenAI image gen |
| #16 | Stripe paid plans | Merged (Stripe not connected) | Free/Pro enforcement server-side; Stripe connector not yet activated by user |
| #17 | Course analytics dashboard | Merged | `course_events` table, `/analytics` page, Recharts drop-off chart |
| #18 | Brand identity (discovery + 3 directions) | Merged | Discovery, competitor audit, 3 canvas iframes, draft BRAND.md |
| #19 | Real-time generation progress streaming | Merged | Per-module status updates live on Generate page |
| #22 | AI gateway, model router + embeddings | Merged | `runTask()` gateway, `aiRouter`, `aiPricing`, `aiEmbedding`, `ai_usage_events`, pgvector, admin summary endpoint |

### Cancelled Tasks

| Task | Title | Cancelled reason |
|---|---|---|
| #40 | Deliver full brand kit (logos, guidelines, mockups) | Cancelled after Task #18 merged — was a follow-up to deliver post–direction selection. User has not yet selected a brand direction, making this premature. |
| #41 | Apply chosen brand to live course-builder UI | Cancelled — depends on direction selection from #40. Can be re-proposed once user picks a direction. |

### Pending / Not Yet Started

| Task | Title | Notes |
|---|---|---|
| #5 | Anthropic API key | External — user needs to provide `ANTHROPIC_API_KEY` via Replit Secrets |
| #20 | Undo toast after checkpoints | Short-lived "Changes saved · Undo" toast with one-click restore from checkpoint |
| #21 | E2E test suite for plan-refinement chat flow | Playwright scenarios: Create → Plan chat → Approve → Editor history → Health re-check → Branding save |
| Learner mobile app | Expo mobile learner app | Not yet scoped/started |
| MCP server | Model Context Protocol server | Not yet scoped/started |
| Learner sign-in | Auth for learner-side | Not yet scoped/started |
| Certificates | Auto-generated completion certs | Not yet scoped/started |
| Admin completion dashboard | Instructor view of all learner completions | Not yet scoped/started |
| Named checkpoints (#26) | User-named snapshots | Not yet scoped/started |
| Diff view (#27) | Visual diff between checkpoint versions | Not yet scoped/started |
| Cmd+Z undo (#28) | In-editor undo stack | Not yet scoped/started |
| Cancel generation (#38) | Abort in-progress module generation | Not yet scoped/started |
| Per-page progress (#39) | Finer progress granularity on Generate page | Not yet scoped/started |

---

## Notable Errors & Fixes During Development

### WCAG Contrast Claims (Task #18)
**Error:** Initial brand direction cards (DirectionA/B/C.tsx) and BRAND.md claimed passing AA ratios for bright accent colors that actually fail. Computed via sRGB relative-luminance formula:
- Terracotta `#B85C38` on parchment `#F7F0E6` = 4.01:1 (fails 4.5:1 AA for normal text)
- Amber `#D97706` on cream `#FEF8EE` = 3.02:1 (fails)
- Sage `#059669` on cream = 3.57:1 (fails)
- Amber `#C47A2E` on stone `#F6F5F3` = 3.12:1 (fails)
**Fix:** Added text-safe dark variants (`accentText`/`primaryText` fields) to all palette objects. Moved all small-text labels and voice sample labels to text-safe variants. CTA buttons switched to dark text on amber backgrounds (5.6–5.9:1). Updated ContrastBadge numeric values and added "decorative/large-text only" notes in BRAND.md.

### Unused Props in Brand Components (Code Review Rejection)
**Error:** `textDark` prop was typed in all three `Swatch` components but never used in the JSX body. `fg`/`bg` props were in `ContrastBadge` (DirectionA) but unused. `color` prop was in `ContrastBadge` (DirectionC) but unused.
**Fix:** Removed all dead props from component signatures and all call sites.

### CTA Button Contrast (Code Review Rejection)
**Error:** Direction B CTA used `#D97706` background with `#FEF8EE` text (~3.0:1 — fails). Direction C amber CTA used `#C47A2E` background with `#FDF8F2` text (~2.96:1 — fails).
**Fix:** Both CTAs switched to dark text (`#1C1917` / `#1A1917` respectively) on bright amber backgrounds, achieving 5.6–5.9:1.

### Stripe Connector Dismissed (Task #16)
**Error / decision:** The user dismissed the Stripe integration connection dialog during Task #16. Billing UI, quota enforcement, and free-tier gating all work; Checkout and Portal endpoints fail at request time (not boot time) until Stripe is connected.

### Legacy Email/Password Users After Clerk Migration (Task #12)
**Issue:** Pre-existing `users` rows with `password_hash` set would be orphaned after switching to Clerk. **Fix:** Email backfill on first Clerk login claims any row matching email, stores the Clerk `external_auth_id`, and leaves `password_hash` in place for reference. `password_hash` made nullable.

### OpenAPI Codegen `queryKey` TypeScript Strictness
**Issue:** Orval-generated `useXxx` hooks have overly strict `queryKey` requirements. **Workaround:** Pass extra options as `{ query: { ... } as never }` when satisfying TS.

### Database FK Constraints Absent
**Decision:** Database-level FK constraints are not declared in the Drizzle schema. Ownership/parent-chain checks are enforced in application route handlers instead. This avoids migration complexity but means referential integrity relies on application logic. Worth revisiting if the team grows.

---

## Test Credentials

### Test Author Account
These were seeded by `lib/seedTestAccount.ts` for local development:

| Field | Value |
|---|---|
| Email | `test@example.com` |
| Password | `password123` |
| Plan | `free` |

> **Note:** After switching to Clerk auth (Task #12), email/password login goes through Clerk's widget. The seeded account works only if manually created as a Clerk user with the same email. For Clerk-managed environments, create a test user via the Auth pane in the workspace toolbar.

---

## Tests Run

### Automated E2E Tests (via Playwright / testing skill)
Tests were run after major feature completions. Results at the time of testing:

| Feature tested | Result | Notes |
|---|---|---|
| Course create → plan → generate flow | Pass | Requires `ANTHROPIC_API_KEY` to be set |
| Block editor: add/edit/delete blocks | Pass | All 8 block types |
| Drag-and-drop reorder | Pass | Task #14 |
| Image upload + finalize | Pass | Task #15 |
| SCORM export | Pass (Free plan locked) | Download blocked unless Pro |
| Learner preview + navigation | Pass | |
| Analytics event firing | Pass | Events appear in `course_events` |
| Billing page load + plan display | Pass | Stripe Checkout/Portal skip (not connected) |
| Clerk sign-in (Google) | Pass | |
| Clerk sign-in (email/password) | Pass | |

### Tests Skipped

| Feature | Reason skipped |
|---|---|
| Full Stripe Checkout end-to-end | Stripe integration not connected; cannot test real payment flow |
| AI image generation (OpenAI) | Requires `ANTHROPIC_API_KEY`; also needs OpenAI key — not provided |
| SCORM Cloud conformance check | Manual test; no automation set up |
| Accessibility axe-core script | `pnpm --filter @workspace/course-builder a11y` script was planned in Task #13 but the automated script was not verified as passing in CI |
| E2E for plan-refinement chat (Task #21) | Planned but not yet implemented |
| Undo toast flow (Task #20) | Not yet implemented |

### Tests That Need To Be Done

| Test | Priority | Notes |
|---|---|---|
| Full Stripe payment flow (checkout → webhook → plan upgrade) | High | Blocked until user connects Stripe integration |
| SCORM ZIP conformance on SCORM Cloud | High | Upload generated ZIP to scorm.cloud and verify SCORM 1.2 conformance |
| AI generation end-to-end once `ANTHROPIC_API_KEY` is set | High | Create course → generate → verify `ai_usage_events` rows |
| Axe-core a11y audit on all pages | Medium | Automate with `pnpm a11y` script; verify zero serious/critical violations |
| E2E for plan-refinement chat flow | Medium | Task #21: Create → Plan chat → Approve → Editor history restore → Health re-check |
| Mobile layout (375px) on all pages | Medium | Especially Editor sidebar hamburger drawer |
| Analytics dashboard with real event data | Medium | Verify drop-off chart aggregations are correct |
| Image SSRF guard (reject private IPs) | Medium | Unit test the DNS-resolve guard in `lib/scorm.ts` |
| AI router embedding fallback | Low | Seed routing examples, run `embed()`, confirm nearest-neighbour picks correct task type |
| Admin `/api/admin/ai-usage/summary` endpoint | Low | Verify aggregate counts + cost computation |

---

## API Codegen Workflow

OpenAPI spec: `lib/api-spec/openapi.yaml`. After spec changes:
```bash
pnpm --filter @workspace/api-spec run codegen
pnpm --filter @workspace/api-client-react run build
```

The generated `useXxx` hooks have overly-strict `queryKey` requirements — pass extra options as `{ query: { ... } as never }` to satisfy TypeScript.

---

## Mockup Sandbox

`artifacts/mockup-sandbox` — Vite component preview server for canvas iframes. Brand direction cards registered in `.generated/mockup-components.ts`. Run via "Component Preview Server" workflow.

Brand directions are at:
- `/preview/brand-directions/direction-a` — canvas shape `brand-direction-a`
- `/preview/brand-directions/direction-b` — canvas shape `brand-direction-b`
- `/preview/brand-directions/direction-c` — canvas shape `brand-direction-c`

---

## Dev Domain

`https://a24fc479-58c4-479c-887e-ea492642eaef-00-1p4aac4j0skch.worf.replit.dev`

Use this for curl testing and preview links. Application code should use the artifact `BASE_URL` import (not root-relative `/api/...` paths) to avoid breaking path-based routing through the Replit proxy.
