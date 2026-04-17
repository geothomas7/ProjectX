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

Runs [axe-core](https://github.com/dequelabs/axe-core) against every public
route's rendered markup and **exits non-zero on any serious or critical
violation**. The script lives at `scripts/a11y.mjs` and:

1. Renders each route's top-level component server-side via
   `react-dom/server.renderToStaticMarkup`, with mocked Wouter and React-Query
   providers (no network calls fire).
2. Loads the resulting HTML into a `jsdom` window.
3. Runs `axe.run()` with the WCAG 2.1 A/AA + best-practice rule sets.
4. Prints a per-route report and exits `1` if any violation has impact
   `serious` or `critical`.

### Routes covered

- `/` (Landing)
- `/login`
- `/signup`
- 404 (Not Found)

Authenticated routes (`/dashboard`, `/course/:id/...`, `/preview/:id`) are not
exercised here because they require a session; for those, runtime axe-core
checks are wired into `main.tsx` via `@axe-core/react` (DEV mode only) and
violations are reported in the browser console.

### Running it

```bash
pnpm --filter @workspace/course-builder a11y
```

Expected pass output:

```
=== Accessibility Report ===
✓ Landing (/) — no violations
✓ Login (/login) — no violations
✓ Signup (/signup) — no violations
✓ Not Found — no violations

Summary: 0 total violation(s) across 4 page(s); 0 serious/critical.
PASS: no serious/critical accessibility violations.
```

If a regression introduces a serious/critical violation, the script lists the
rule, impact, and a link to the deque docs, then exits `1` so CI fails.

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
