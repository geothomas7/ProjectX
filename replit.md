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
- **Auth**: Custom JWT in httpOnly cookie (`auth_token`, 7d). No third-party auth provider.
- **AI**: Anthropic Claude (sonnet-4.5) via `@workspace/api-server/lib/claude.ts`
- **SCORM**: Vanilla JS player + manifest emitted by `lib/scorm.ts`, zipped with JSZip

### Required environment variables

- `DATABASE_URL` — Postgres connection (provided by Replit DB)
- `SESSION_SECRET` — 32+ byte random hex for JWT signing. **Server fails to start if missing.** Generate with `openssl rand -hex 32`.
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

**Auth fix**: Login/Signup now use `window.location.href` for redirect after successful auth to ensure the JWT cookie is read before React mounts, avoiding a race condition where `AuthGuard` saw `user=null` and redirected to `/auth/login`.

### Authorization model

Every course-scoped route verifies the chain `course.userId === req.userId` before any read/write on nested resources (modules, pages, blocks). Pages and blocks routes verify the full parent chain to prevent IDOR.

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
