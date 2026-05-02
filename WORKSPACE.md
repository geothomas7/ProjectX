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
