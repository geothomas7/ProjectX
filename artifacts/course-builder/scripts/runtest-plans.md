# `runTest({ testClerkAuth: true })` plans for auth-gated flows

These plans cover the five Clerk-gated happy paths that Cloudflare
Turnstile previously blocked from automated UI testing (task #55).
They are designed to be copy-pasted into a `runTest()` callback by an
agent / contributor; each is independent and uses a fresh browser
context so they can be run in parallel.

The app is mounted under `/course-builder/` in the workspace proxy —
all paths below are relative to that base.

> **Auth model.** Every plan starts with `[Clerk Auth] Sign in as …`.
> The Replit testing subagent honours `testClerkAuth: true` by minting
> a Clerk dev-instance Testing Token and injecting it into the browser
> context so the sign-up/sign-in UI never renders Turnstile. This
> matches the bypass `scripts/a11y.mjs` uses (see `README.md`).

---

## Plan A — Sign up → land on dashboard

```js
await runTest({
  testClerkAuth: true,
  testPlan: `
    1. [New Context] Create a new browser context.
    2. [Clerk Auth] Sign in as {firstName: "Alice", lastName: "Author", email: \`alice-\${nanoid(6)}@a11y.test-courseai.dev\`}. Note as \${user_email}.
    3. [Browser] Navigate to /course-builder/.
    4. [Verify] Within 10s the app navigates the user to /course-builder/dashboard (signed-in users skip the landing page) OR the landing CTA reads "Go to dashboard".
    5. [Browser] Navigate to /course-builder/dashboard.
    6. [Verify] URL contains /dashboard. Either an empty-state CTA "Create your first course" is visible, or a list of courses is rendered. NO "Sign in" / "Login" UI is visible. NO Cloudflare Turnstile widget is visible at any point.
  `,
});
```

## Plan B — Create a new course from `/create`

```js
await runTest({
  testClerkAuth: true,
  testPlan: `
    1. [New Context] Create a new browser context.
    2. [Clerk Auth] Sign in as {firstName: "Bob", lastName: "Builder", email: \`bob-\${nanoid(6)}@a11y.test-courseai.dev\`}.
    3. [Browser] Navigate to /course-builder/create.
    4. [Verify] URL is /course-builder/create. Textarea data-testid="input-prompt" and button data-testid="button-submit-plan" are visible.
    5. [Browser] Type "A 30-minute primer on accessible web design for new product designers" into data-testid="input-prompt".
    6. [Browser] Click data-testid="button-submit-plan".
    7. [Verify] Within 60s the URL transitions to /course-builder/course/<uuid>/plan or /generate. Capture the uuid as \${course_id}.
  `,
  relevantTechnicalDocumentation: \`
    Course generation calls OpenAI via Replit AI Integrations. If the test
    times out at step 7, check that the api-server has an AI provider key
    configured (OPENAI_API_KEY or ANTHROPIC_API_KEY).
  \`,
});
```

## Plan C — Open the editor for an existing course

```js
await runTest({
  testClerkAuth: true,
  testPlan: `
    1. [New Context] Create a new browser context.
    2. [Clerk Auth] Sign in as {firstName: "Carol", lastName: "Curator", email: \`carol-\${nanoid(6)}@a11y.test-courseai.dev\`}.
    3. [DB] Insert a row into "users" with external_auth_id = (the Clerk user id from step 2's sign-in), email = the test email, full_name = "Carol Curator". Capture the new user id as \${user_id}.
    4. [DB] Insert a row into "courses" with user_id = \${user_id}, title = "Editor Smoke Course", description = "Seeded by Plan C", status = "ready", template = "professional". Capture id as \${course_id}.
    5. [DB] Insert one "modules" row (course_id=\${course_id}, position=0, title="Intro"), one "pages" row (module_id=…, position=0, title="Welcome"), and one "blocks" row (page_id=…, position=0, type="text", content_json={ text: "Hello" }).
    6. [Browser] Navigate to /course-builder/course/\${course_id}/edit.
    7. [Verify] Page does NOT redirect to /auth/login. Title "Editor Smoke Course" appears in the header / breadcrumb. The "Welcome" page renders with the seeded text block.
  `,
});
```

## Plan D — Publish a course

```js
await runTest({
  testClerkAuth: true,
  testPlan: `
    1. [New Context] Create a new browser context.
    2. [Clerk Auth] Sign in as {firstName: "Dan", lastName: "Distributor", email: \`dan-\${nanoid(6)}@a11y.test-courseai.dev\`}.
    3. [DB] Seed a user + course + module/page/block as in Plan C steps 3-5. Capture \${course_id}.
    4. [Browser] Navigate to /course-builder/course/\${course_id}/publish.
    5. [Verify] Page does NOT redirect to /auth/login. A publish-related primary action (button with text matching /publish|share|generate scorm/i) is visible.
    6. [Browser] Click the primary publish action.
    7. [Verify] Within 30s either a success toast appears, the button enters a loading/published state, or a published-URL / SCORM-download UI becomes visible. (Either is acceptable — we only need to confirm the flow is reachable, not the publishing implementation.)
  `,
});
```

## Plan E — View the public `/preview/:id` page

```js
await runTest({
  testClerkAuth: true,
  testPlan: `
    1. [New Context] Create a new browser context.
    2. [Clerk Auth] Sign in as {firstName: "Eve", lastName: "Editor", email: \`eve-\${nanoid(6)}@a11y.test-courseai.dev\`}.
    3. [DB] Seed a user + course + module/page/block as in Plan C steps 3-5. Set course.title = "Preview Smoke Course". Capture \${course_id}.
    4. [Browser] Navigate to /course-builder/preview/\${course_id}.
    5. [Verify] Page renders the course (NOT a 404, NOT /auth/login). The title "Preview Smoke Course" is visible. The seeded block content "Hello" appears somewhere on the page.
    6. [New Context] Open a SECOND browser context with NO Clerk auth.
    7. [Browser] In the unauth context, navigate to /course-builder/preview/\${course_id}.
    8. [Verify] The preview is publicly accessible — same content renders, no /auth/login redirect.
  `,
});
```

---

### How to invoke

These plans live as documentation rather than executable test files
because Replit's testing subagent is invoked by the agent at runtime
(`runTest()` is not a CLI). To run a plan, an agent — or a human in
the Replit chat — pastes the plan into a `runTest({ … })` call. They
all require `testClerkAuth: true`; the dev Clerk keys
(`VITE_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`) must be set in the
environment as documented in `../.env.example` and `README.md`.
