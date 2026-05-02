# a11y rerun + triage (task #55)

Re-running `pnpm --filter @workspace/course-builder a11y` after wiring
in the Clerk testing-token bypass. Comparison is against the
pre-task state, where `scripts/a11y.mjs` POSTed to a deleted
`/api/auth/signup` endpoint and silently dropped every authenticated
route.

## Outcome

```
Summary: 0 total violation(s) across 11 route(s); 0 serious/critical.
PASS: no serious/critical accessibility violations.
```

## Per-route status

| Route                       | Auth-gated | Pre-task status                   | Post-task status |
| --------------------------- | :--------: | --------------------------------- | ---------------- |
| `/`                         |     no     | audited, 0 violations             | **0 violations** |
| `/auth/login`               |     no     | audited, 0 violations             | **0 violations** |
| `/auth/signup`              |     no     | audited, 0 violations             | **0 violations** |
| `/__missing__` (404)        |     no     | audited, 0 violations             | **0 violations** |
| `/dashboard`                |   **yes**  | silently skipped (signup 404)     | **0 violations** |
| `/create`                   |   **yes**  | silently skipped                  | **0 violations** |
| `/course/:id/plan`          |   **yes**  | silently skipped                  | **0 violations** |
| `/course/:id/generate`      |   **yes**  | silently skipped                  | **0 violations** |
| `/course/:id/edit`          |   **yes**  | silently skipped                  | **0 violations** |
| `/course/:id/publish`       |   **yes**  | silently skipped                  | **0 violations** |
| `/preview/:id`              |     no     | reachable but unseeded (404 path) | **0 violations** |

## Triage of issues surfaced during the rerun

| # | Symptom                                                                                  | Root cause                                                                                                                  | Resolution                                                                                                  | In-scope for #55? |
| - | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | :---------------: |
| 1 | `clerk.signIn({ password })` returned but `Clerk.session` stayed `null`.                 | Clerk Backend SDK creates users with unverified emails by default; password sign-in sits in `needs_first_factor`.           | Switched to ticket strategy (`clerk.signIn({ emailAddress })`) which mints a one-shot signInToken.          | yes (test-only)   |
| 2 | `/api/auth/me` with a Bearer token returned `401 "Failed to verify session"`.            | `@clerk/express` middleware in dev expects the `__session` cookie path; the cookie is not on `localhost` for our setup.     | Trigger upsert by navigating to `/dashboard` so the React app's `useGetMe` hook fires the cookie request.    | yes (test-only)   |
| 3 | `runTest()` UI flow blocked at the `/create` submit step with `ANTHROPIC_API_KEY required`. | Course generation calls Anthropic via Replit AI Integrations; the key isn't configured in this dev environment.            | Out of scope — captured as a finding. Editor / publish / preview UI coverage will pre-seed the course via DB instead. | no (real product issue) |

No real product accessibility violations were uncovered by the rerun.
The single non-a11y product finding (#3) is documented in follow-up
task #68 ("Cover the editor, publish, and preview UI flows with
end-to-end tests"), which will pre-seed via DB to side-step the AI
dependency.
