# Overview

CourseAI is an AI-powered e-learning authoring tool designed to streamline course creation. Authors describe a course, and the system leverages AI (Anthropic Claude) to generate a structured plan and block-based content. Authors can then refine this content using a block editor, preview it as a learner, and export it as a SCORM 1.2 ZIP file or share it via a public link. The project aims to make course creation accessible and efficient, targeting L&D team leads and indie educators.

## User Preferences

I prefer clear, concise explanations. When making changes, prioritize iterative development and ask for confirmation before implementing major architectural shifts or adding new external dependencies. For any new feature, outline the proposed changes and their impact before execution. Do not make changes to files related to brand identity (`DirectionA.tsx`, `DirectionB.tsx`, `DirectionC.tsx`, `BRAND.md`) or their corresponding routes until a brand direction is explicitly selected.

## System Architecture

CourseAI is a pnpm workspace monorepo built with TypeScript, Node.js 24, and pnpm.

**Frontend:**
- Developed using React, Vite, Wouter for routing, TanStack Query for data fetching, and shadcn/ui for UI components.
- Features a three-panel block editor with inline editing for 8 block types (text, callout, quiz, scenario, accordion, image, video, divider), drag-and-drop reordering, keyboard shortcuts, and checkpoint history.
- Image blocks support uploads, AI generation via OpenAI `gpt-image-1`, and external URLs with SSRF protection.
- Public learner preview with sticky header, responsive sidebar, navigation, and analytics event tracking.
- Course analytics dashboard provides metrics like views, completion rates, quiz scores, and page drop-off charts.

**Backend:**
- Built with Express 5, using PostgreSQL and Drizzle ORM for data persistence.
- All tables use `varchar` UUID primary keys with `gen_random_uuid()` defaults, with application-level enforcement of referential integrity.
- **Database migration workflow:** schema changes flow through `drizzle-kit push` (no generated migration files). Ad-hoc data backfills that don't fit the `push` model — one-shot UPDATEs after a token rename, seeding lookup rows, etc. — go in `lib/db/migrations/*.sql` and are applied by the runner at `lib/db/migrations/run.mjs`, which tracks applied files in the `_app_migrations` table. Both steps are wired into `scripts/post-merge.sh` so they run automatically after every task merge in dev and on every deploy in prod.
- **Migration off Replit:** see `MIGRATION.md` for the full playbook (env-var inventory in `.env.example`, target stack, per-component steps, rollback notes). The provider-interface refactor is intentionally deferred until closer to migration day.
- Auth is handled by Clerk (Google and email/password), integrating with `@clerk/express` and `@clerk/react`.
- AI functionalities are powered by Anthropic Claude (claude-sonnet-4-5) via the internal AI gateway service `artifacts/agent-x` (routing rules in `artifacts/agent-x/src/lib/router.ts`) for intelligent model routing, pricing, and usage logging. `api-server` has no provider keys of its own — everything goes through Agent X.
- SCORM 1.2 export functionality is implemented using JSZip, creating a vanilla JS player within the ZIP.
- Branding elements (`logo_url`, `primary_color`, `accent_color`) are user-configurable and applied to course exports.
- Generation progress is streamed in real-time, providing per-module status updates and clarifying questions as they arise.

**Core Features:**
- **AI-Powered Content Generation:** Claude generates course plans and module content from a user brief.
- **Block Editor:** Intuitive interface for authors to edit and arrange content blocks.
- **SCORM Export:** Generates SCORM 1.2 compliant ZIP files for course distribution.
- **Auth System:** Secure user authentication and management via Clerk.
- **Billing:** Two-tier Free/Pro plan model integrated with Stripe for quotas and subscriptions.
- **AI Gateway:** Centralized service for all AI interactions, handling model routing, pricing, and usage tracking.
- **Checkpoint System:** Automatic snapshots of course content at key stages, with one-click restore functionality.
- **Branding:** User-defined branding (logo, colors) applied to the platform and course exports.

**UI/UX Design:**
- Brand Direction C — "Warm Professional" — is the approved platform brand. Slate blue (`#2B4B6F`) primary on warm stone (`#F6F5F3`) background with warm amber (`#C47A2E`) decorative accent and dark amber (`#7A4800`) for amber text-on-surface. Typography is DM Sans (display, applied to all `h1`–`h6`) plus Inter (body). Tokens live in `artifacts/course-builder/src/index.css`; the Clerk auth surfaces use the same palette via `clerkAppearance` in `App.tsx`. The historical Direction A and B drafts remain in `BRAND.md` and on the canvas for reference.
- Per-user branding overrides on `/settings/branding` are unchanged — the rollout only changes the platform default and the fallback used when no override is set.
- The platform is designed for accessibility and mobile responsiveness.

## Repo + GitHub

For repo layout, the local-run guide for the support person, and the "first push from Replit to GitHub" callout, see [`README.md`](README.md). Day-to-day workflow (branching, schema changes, OpenAPI codegen, commit conventions) lives in [`CONTRIBUTING.md`](CONTRIBUTING.md). The migration-off-Replit playbook is [`MIGRATION.md`](MIGRATION.md), and every env var is documented in [`.env.example`](.env.example).

## External Dependencies

- **Database:** PostgreSQL
- **ORM:** Drizzle ORM
- **Authentication:** Clerk (hosted auth service, `@clerk/express`, `@clerk/react`)
- **AI Services:** Anthropic Claude (via internal AI gateway), OpenAI (for image generation)
- **Object Storage:** Google Cloud Storage (GCS) via Replit object-storage skill
- **Billing:** Stripe (`stripe-replit-sync`)
- **UI Components:** shadcn/ui
- **Data Fetching:** TanStack Query
- **Routing:** Wouter
- **Build Tool:** Vite, esbuild
- **API Codegen:** Orval (from OpenAPI spec)