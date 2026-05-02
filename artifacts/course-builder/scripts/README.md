# Course-builder scripts

## `a11y.mjs` — accessibility audit

Boots Playwright, provisions a fresh Clerk test user, signs in **without
solving Clerk's Cloudflare Turnstile bot challenge**, seeds a small course,
and runs axe-core against every public + authenticated route.

```bash
pnpm --filter @workspace/course-builder a11y
# Audit against the workspace proxy path:
BASE_PATH=/course-builder pnpm --filter @workspace/course-builder a11y
```

### How the captcha bypass works (and why prod is still protected)

`@clerk/testing` exchanges your **dev-instance** Clerk secret key for a
short-lived "testing token" and injects it into every request the browser
makes to Clerk's Frontend API. When Clerk sees that token, it skips the
Turnstile challenge for that single session.

Two hard guarantees keep production safe:

1. **Dev-instance only.** Clerk's backend rejects testing tokens issued
   against `sk_live_*` keys. Real users hitting the published app go
   through full bot protection regardless of any client-side flag.
2. **Hard guard in this script.** `a11y.mjs` refuses to run unless
   *both* `VITE_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` start with
   the dev prefixes (`pk_test_*` / `sk_test_*`). Anything else — live
   keys, staging keys, empty / misconfigured env — exits with code 2
   before touching Clerk.

You do **not** need to weaken bot protection in the Clerk dashboard — leave
"Bot sign-up protection" ON.

### Required env

| Variable                      | Source                              |
| ----------------------------- | ----------------------------------- |
| `VITE_CLERK_PUBLISHABLE_KEY`  | Auto-provisioned by Replit's Clerk integration. Must be a `pk_test_*`. |
| `CLERK_SECRET_KEY`            | Auto-provisioned. Must be a `sk_test_*`. |
| `APP_URL` (optional)          | Defaults to `http://localhost:80`.  |
| `BASE_PATH` (optional)        | Path prefix the artifact is mounted under, e.g. `/course-builder`. |

### Cleanup

The script deletes its provisioned Clerk user **and** the local DB rows it
seeded in a `finally` block, so a crashed run won't leave orphans.

## `runTest()` for UI-driven E2E

When you write `runTest()` plans for auth-gated flows, pass
`testClerkAuth: true`. The Replit testing subagent uses the same Clerk
testing-token mechanism (no Turnstile, dev keys only) and lets test plans
say "Sign in as `<email>`" without scripting Clerk's UI.

Concrete plans for the five auth-gated happy paths that the captcha
previously blocked (sign up → dashboard, create, editor, publish,
preview) live in [`runtest-plans.md`](./runtest-plans.md). See also
`.local/skills/testing/clerk-auth.md`.

## Most recent rerun + triage

See [`a11y-triage.md`](./a11y-triage.md) for the per-route comparison
against the pre-task state and the triage of issues surfaced during
the rerun.
