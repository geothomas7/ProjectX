# CourseAI — Course Builder Web App

The CourseAI authoring frontend (React + Vite). Lets users describe a course,
have Claude AI plan and write it, edit blocks, preview as a learner, and export
SCORM 1.2.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm --filter @workspace/course-builder dev` | Start the Vite dev server |
| `pnpm --filter @workspace/course-builder build` | Production build |
| `pnpm --filter @workspace/course-builder serve` | Preview the production build |
| `pnpm --filter @workspace/course-builder typecheck` | TypeScript type check |
| `pnpm --filter @workspace/course-builder a11y` | **Automated accessibility check** |

## Accessibility check (`pnpm a11y`)

Runs [axe-core](https://github.com/dequelabs/axe-core) against the **running
app** via Playwright + `@axe-core/playwright` and exits non-zero on any
serious or critical violation. The script lives at `scripts/a11y.mjs` and:

1. Signs up a temporary test user via `POST /api/auth/signup` and grabs the
   `auth_token` cookie.
2. Seeds a small course (one module + one page + one text block) directly via
   `@workspace/db` so the authenticated routes have real data.
3. Launches headless Chromium (`chromium-headless-shell`) with the auth cookie
   pre-loaded.
4. Visits each route, lets it render, and runs `AxeBuilder` with the
   `wcag2a`, `wcag2aa`, `wcag21a`, and `wcag21aa` rule sets.
5. Prints a per-route report and exits `1` if any violation has impact
   `serious` or `critical`. Cleans up the seeded user/course on exit.

### Routes covered

Public:

- `/` — Landing
- `/auth/login`
- `/auth/signup`
- `/__missing__` — Not Found

Authenticated (signed-in cookie + seeded course):

- `/dashboard`
- `/create`
- `/course/:id/plan`
- `/course/:id/generate` — Generation progress
- `/course/:id/edit` — Block editor
- `/course/:id/publish`
- `/preview/:id` — Learner preview

### Prerequisites

The script needs the dev servers running and Chromium installed:

```bash
# one-time
pnpm exec playwright install chromium-headless-shell

# the API + web workflows must be running (they normally are via the
# Replit workflows runner). The script defaults to APP_URL=http://localhost:80
# and API_URL=http://localhost:80/api which match the artifact proxy.
```

### Running it

```bash
pnpm --filter @workspace/course-builder a11y
```

Override URLs if needed:

```bash
APP_URL=http://localhost:80 API_URL=http://localhost:80/api \
  pnpm --filter @workspace/course-builder a11y
```

Expected pass output:

```
=== Accessibility Report ===
✓ Landing (/) — no violations
✓ Login (/auth/login) — no violations
✓ Signup (/auth/signup) — no violations
✓ Not Found (/__missing__) — no violations
✓ Dashboard (/dashboard) — no violations
✓ Create (/create) — no violations
✓ Plan (/course/:id/plan) — no violations
✓ Generate (/course/:id/generate) — no violations
✓ Editor (/course/:id/edit) — no violations
✓ Publish (/course/:id/publish) — no violations
✓ Preview (/preview/:id) — no violations

Summary: 0 total violation(s) across 11 route(s); 0 serious/critical.
PASS: no serious/critical accessibility violations.
```

If a regression introduces a serious/critical violation, the script lists the
rule, impact, target selector, and a link to the deque docs, then exits `1`
so CI fails.

### Runtime axe-core in DEV

In addition to the headless check, `@axe-core/react` is wired into
`src/main.tsx` (DEV-only). Violations are reported in the browser console
while you develop.

## A11y conventions enforced in the codebase

- `useDocumentTitle()` hook on every page sets a meaningful `<title>`.
- Every page renders inside a `<main id="main-content">` landmark; a global
  skip link in `App.tsx` jumps to it.
- All icon-only `<Button>`s carry `aria-label`; decorative icons use
  `aria-hidden="true"`.
- Form fields use `<Label htmlFor>` or `aria-label` (sr-only when the visual
  label is implicit).
- Loading states use `role="status"` with sr-only text for screen readers.
- Mobile breakpoints (`sm:` / `md:`) on padding, typography, and the Editor
  sidebar (collapses into a Sheet drawer below `md`).
