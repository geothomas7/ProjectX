# Changelog

All notable changes to Project X are recorded here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- _(nothing yet)_

### Changed

- _(nothing yet)_

### Deprecated

- _(nothing yet)_

### Removed

- _(nothing yet)_

### Fixed

- _(nothing yet)_

### Security

- _(nothing yet)_

---

## v0.1.0 — Foundation — 2026-04-17

The first cut of Project X: a deployable shell with auth, a database, a landing page, and an empty dashboard. No AI features yet.

### Added

- React + Vite frontend artifact (`artifacts/course-builder`) with Tailwind CSS, shadcn/ui, and the brand tokens from PRD §9 (primary `#0F4C5C`, accent `#E8963E`, Inter font).
- Express API server artifact (`artifacts/api-server`) with the OpenAPI spec scaffold and codegen pipeline.
- Mockup sandbox artifact (`artifacts/mockup-sandbox`) for design exploration.
- Supabase integration: client wired up, env vars (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) documented.
- Database schema (PRD §3): `profiles`, `courses`, `modules`, `pages`, `blocks`, `course_versions` tables with RLS policies and the auto-create-profile trigger on `auth.users`.
- Email/password sign-up and login flows; `/auth/login` and `/auth/signup` pages; `AuthGuard` for protected routes.
- Marketing landing page at `/` (hero, three feature cards, CTA, footer) per PRD §5.1.
- Protected dashboard at `/dashboard` with the "My Courses" grid, status badges, and an empty state.
- Top navigation and shared page layout (logo + login/signup CTAs on landing; logo + user avatar dropdown on authenticated pages).

### Notes

- Anthropic API key not yet wired — AI generation is gated behind the queued task "Add the Anthropic API key so AI course generation works".
- Google OAuth, document upload, and any AI features are explicitly out of scope for this release.

[Unreleased]: #unreleased
[0.1.0]: #v010--foundation--2026-04-17
