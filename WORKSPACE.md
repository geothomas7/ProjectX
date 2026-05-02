# CourseAI Workspace

Quick-reference guide for anyone signing in to a development copy of CourseAI — designers, QA, reviewers, or a fresh agent picking up the project.

For the full architecture overview see `PROJECT_OVERVIEW.md`. For day-to-day product/tech notes see `replit.md`.

---

## Test Credentials

Four canonical demo accounts are provisioned by the seed script below. **All four share the same password: `password123`**.

| Email | Plan | Role | What it demonstrates |
| --- | --- | --- | --- |
| `test@test-courseai.dev` | Free | — | Empty Free-tier dashboard. Use to verify upgrade prompts, course-cap dialogs, and AI-quota gating. |
| `demo@test-courseai.dev` | Pro | — | Pro-tier dashboard with three pre-built sample courses (HazCom, GDPR, Fire Safety). Use to demo the editor, preview, analytics, and SCORM export without burning Claude tokens. |
| `admin@test-courseai.dev` | Pro | `is_admin=true` | Full owner-level access to `/admin` (Dashboard, Users, Waitlist, AI Usage, Errors, Settings). |
| `operator@test-courseai.dev` | Pro | `is_operator=true` | Operator access to `/admin` — same pages as admin **except** `/admin/settings`, which is owner-only. |

The three sample courses on `demo@`:

1. **OSHA Hazard Communication for Warehouse Staff (California)** — published, 4 modules, ~25 min. Includes a graded quiz.
2. **GDPR Refresher for Office Staff** — ready, 3 modules, ~15 min.
3. **Fire Safety Onboarding** — draft (deliberately incomplete), 2 modules. Use this one to demo the "unfinished course" experience in the editor.

---

## Seeding

```bash
# Idempotent — safe to re-run any time
pnpm --filter @workspace/scripts tsx ./src/seed-demo-data.ts

# Full reset: deletes the four users + all their data (local DB and Clerk),
# then re-seeds from scratch
pnpm --filter @workspace/scripts tsx ./src/seed-demo-data.ts --wipe
```

The script:

1. Upserts the four user rows in the local Postgres database (matched by lowercased email — never duplicates).
2. Creates each user in Clerk via the Backend SDK using the same email/password, links the Clerk user id to `users.external_auth_id`, and skips users that already exist in Clerk.
3. Inserts the three sample courses under `demo@` (skipped if courses with the same title already exist).

### Requirements

- **`DATABASE_URL`** — auto-provisioned by the Replit Postgres add-on.
- **`CLERK_SECRET_KEY`** — auto-provisioned by Replit's Clerk integration. If it is missing, the script prints a clear remediation block and **continues seeding the local DB**, so you can still use the script in CI or against a Clerk-less environment. You'll then need to create the four users manually in the Clerk dashboard with the same emails + `password123` and re-run the script to link them.

### What `--wipe` actually deletes

The four seed users plus everything they own, in this order: `blocks → pages → modules → course_messages → course_versions → course_events → courses → ai_usage_events → platform_settings_audit → users`, followed by the matching Clerk users. The `course_events` (anonymous learner analytics keyed by `course_id`) and `platform_settings_audit` (admin-action log keyed by `user_id`) tables have no FK cascade, so they have to be cleaned up explicitly to avoid orphan rows surviving across wipes. The script only ever touches rows tied to the four seed accounts, so it is safe to run on a shared dev database.

---

## Development Workflows

The Replit workspace runs three workflows automatically:

| Workflow | Command |
| --- | --- |
| `artifacts/api-server: API Server` | `pnpm --filter @workspace/api-server run dev` |
| `artifacts/course-builder: web` | `pnpm --filter @workspace/course-builder run dev` |
| `artifacts/mockup-sandbox: Component Preview Server` | `pnpm --filter @workspace/mockup-sandbox run dev` |

After schema changes:

```bash
pnpm --filter db push        # apply Drizzle schema to dev DB
pnpm --filter db migrate     # run any ad-hoc SQL migrations under lib/db/migrations
```

Both steps run automatically after every task merge via `scripts/post-merge.sh`.

---

## Transactional Email (Resend)

CourseAI sends five transactional emails through Resend. The pipeline lives in `artifacts/api-server/src/lib/email/` (sender + HTML templates) and every send is recorded in the `email_log` table for audit.

| Trigger | Template | Fired from |
| --- | --- | --- |
| First sign-in (Clerk user upserted) | `welcome` | `lib/auth.ts` |
| Public/admin waitlist sign-up | `waitlist_confirmation` | `routes/admin/waitlist.ts` (POST) |
| Admin admits a waitlist entry | `waitlist_admitted` | `routes/admin/waitlist.ts` (`/admit`) |
| Course generation finishes | `course_generation_complete` | `routes/courses/index.ts` (`runGenerationLoop` finalizer) |
| Stripe `customer.subscription.created` / `invoice.paid` | `payment_confirmation` | `lib/webhookHandlers.ts` |

Configuration:

- `RESEND_API_KEY` — env var takes precedence; falls back to the `resend_api_key` row in `platform_settings` (set from `/admin/settings`).
- `RESEND_FROM` — optional override; defaults to `CourseAI <onboarding@resend.dev>` (Resend's free shared sender). For production, set this to a verified-domain address.
- Whenever `NODE_ENV !== "production"`, the sender short-circuits **every** send to a console preview (regardless of whether a key is configured) and writes a `status='console'` row to `email_log`. Dev/test environments cannot accidentally deliver real mail. Production with no key fails loudly (`status='failed'`) so monitoring catches it.
- Other `email_log.status` values: `sent` (Resend accepted), `duplicate` (idempotency-key dedupe — a prior row already exists for the same key, used by the Stripe webhook path on event redeliveries), and `claiming` (transient; a row stuck in `claiming` indicates the API process crashed mid-send).

### Sending a test email

In `/admin/settings`, the Resend card has a **Send test email** button next to **Test connection**. The button hits `POST /api/admin/settings/resend/send-test-email`, which renders the real **`welcome`** template (the same one a brand-new user receives) and sends to the signed-in admin's own email. The result toasts with either the Resend message id, the dev-fallback notice, or the error.

---

## Clerk Password Reset

Password reset is handled entirely by Clerk on the hosted sign-in page — there is **no custom reset flow** in the app codebase. The reset link is the standard one Clerk renders on `/sign-in` ("Forgot password?"), proxied through `CLERK_PROXY_PATH` (see `middlewares/clerkProxyMiddleware`).

To verify the flow end-to-end against a dev workspace:

1. Open `/sign-in`, click **Forgot password?**.
2. Enter a seeded test email (e.g. `test@test-courseai.dev`).
3. Clerk sends the reset email from its own infrastructure (NOT through Resend) to the address on file. In dev, Clerk's free instance delivers to verified inboxes only; for the seeded `*@test-courseai.dev` accounts you'll need to inspect the Clerk dashboard's "Recent emails" log to grab the reset link.
4. Set a new password on the Clerk-hosted page; user is redirected back to `/sign-in`.

Note: the seed script provisions all four accounts with `password123`. After a real reset the new password takes effect immediately and the seed script will NOT overwrite it on subsequent runs (Clerk returns 422 for password reuse on existing users, which the seed script handles by skipping the user).
