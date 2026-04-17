# Project X — AI Course Authoring Tool

"Canva for L&D." Describe a course in plain English; AI plans it, generates the content, and exports a SCORM 1.2 package ready for any LMS.

## Repo layout

This is a pnpm monorepo. The runnable pieces live under `artifacts/`:

- `artifacts/course-builder` — React + Vite web app (the main authoring UI).
- `artifacts/api-server` — Express API server (planning, generation, SCORM export).
- `artifacts/mockup-sandbox` — Design sandbox for component exploration.

Shared libraries live under `lib/` (OpenAPI spec, generated API client, etc.).

## Documentation

- [`docs/ROADMAP.md`](docs/ROADMAP.md) — What's in flight, what's queued, decisions log, and Phase 2 candidates.
- [`docs/CHANGELOG.md`](docs/CHANGELOG.md) — Release notes per version (Keep a Changelog format).

The original product research lives in [`attached_assets/`](attached_assets/) and is referenced from the roadmap.
