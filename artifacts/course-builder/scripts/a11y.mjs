#!/usr/bin/env node
/**
 * Automated accessibility check for the running CourseAI app.
 *
 * Boots a Chromium-headless-shell session via Playwright, provisions a fresh
 * Clerk test user via the Backend API, signs that user in WITHOUT going
 * through Clerk's UI (and therefore without solving the Cloudflare Turnstile
 * captcha that bot-protection enforces on real signups), seeds a small course
 * directly in the database, then visits every route (public + authenticated)
 * and runs axe-core against the live DOM.
 *
 * Bot-protection bypass: `@clerk/testing` exchanges the dev-instance secret
 * key for a short-lived "testing token" and injects it into every request to
 * Clerk's Frontend API. The token is ONLY honoured by Clerk dev instances —
 * production keys (`pk_live_*` / `sk_live_*`) reject it — so real users
 * hitting the published app continue to get full Turnstile bot protection.
 * See `artifacts/course-builder/scripts/README.md` for the full posture.
 *
 * Exits non-zero on any serious or critical violation.
 *
 * Usage:
 *   pnpm --filter @workspace/course-builder a11y
 *   APP_URL=http://localhost:80 API_URL=http://localhost:80/api pnpm ... a11y
 */
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { clerk, clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { createClerkClient } from "@clerk/backend";
import { db, usersTable, coursesTable, modulesTable, pagesTable, blocksTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";

const APP_URL = process.env.APP_URL || "http://localhost:80";
// Course-builder is mounted under /course-builder/ in the workspace proxy.
// Most existing routes in this script were written without that prefix
// because the local dev workflow can also be hit at root; honour an
// explicit BASE_PATH override (e.g. "/course-builder") so the audit can
// run against the proxy too.
const BASE_PATH = (process.env.BASE_PATH || "").replace(/\/$/, "");

const PUBLISHABLE_KEY = process.env.VITE_CLERK_PUBLISHABLE_KEY;
const SECRET_KEY = process.env.CLERK_SECRET_KEY;

if (!PUBLISHABLE_KEY || !SECRET_KEY) {
  console.error(
    "FATAL: VITE_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY must be set (Replit auto-provisions both for the dev Clerk instance).",
  );
  process.exit(2);
}
if (!SECRET_KEY.startsWith("sk_test_") || !PUBLISHABLE_KEY.startsWith("pk_test_")) {
  // Hard-stop guard: testing tokens only work against dev instances; running
  // this against a production Clerk tenant would either fail outright (Clerk
  // rejects the token) or — worse — provision a real user. We positively
  // require the dev prefixes (rather than just rejecting `*_live_*`) so a
  // misconfigured env (empty / wrong / staging key) fails fast.
  console.error(
    "FATAL: a11y bypass requires Clerk dev keys (pk_test_*/sk_test_*). Refusing to run against any other instance.",
  );
  process.exit(2);
}

const TEST_EMAIL = `a11y-${randomBytes(6).toString("hex")}@a11y.test-courseai.dev`;
const TEST_PASSWORD = `Px-${randomBytes(12).toString("base64url")}-Aa1!`;
const TEST_FIRST_NAME = "A11y";
const TEST_LAST_NAME = "Tester";

const clerkBackend = createClerkClient({ secretKey: SECRET_KEY });

async function provisionClerkUser() {
  const user = await clerkBackend.users.createUser({
    emailAddress: [TEST_EMAIL],
    password: TEST_PASSWORD,
    firstName: TEST_FIRST_NAME,
    lastName: TEST_LAST_NAME,
    skipPasswordChecks: true,
    skipPasswordRequirement: false,
  });
  return user.id;
}

async function deleteClerkUser(clerkUserId) {
  if (!clerkUserId) return;
  try {
    await clerkBackend.users.deleteUser(clerkUserId);
  } catch (err) {
    console.warn("Clerk user cleanup warning:", err?.message ?? err);
  }
}

async function seedCourse(userId) {
  const [course] = await db.insert(coursesTable).values({
    userId,
    title: "Sample A11y Course",
    description: "A small course used by the a11y check.",
    status: "ready",
    template: "professional",
    courseBrief: {
      prompt: "test",
      audienceLevel: "beginner",
      courseLength: "quick",
      title: "Sample A11y Course",
      description: "A small course used by the a11y check.",
      estimatedDurationMinutes: 30,
      learningOutcomes: ["Outcome A", "Outcome B"],
      assessment: "none",
      recommendedTone: "professional",
      audience: "general",
    },
  }).returning();

  const [mod] = await db.insert(modulesTable).values({
    courseId: course.id,
    title: "Module 1",
    objective: "Learn the basics",
    sortOrder: 0,
    status: "ready",
  }).returning();

  const [page] = await db.insert(pagesTable).values({
    moduleId: mod.id,
    title: "Welcome",
    sortOrder: 0,
  }).returning();

  await db.insert(blocksTable).values({
    pageId: page.id,
    type: "text",
    content: { text: "Welcome to the sample course." },
    sortOrder: 0,
  });

  return course.id;
}

async function cleanupLocal(userId) {
  if (!userId) return;
  try {
    const userCourses = await db.select({ id: coursesTable.id }).from(coursesTable).where(eq(coursesTable.userId, userId));
    for (const c of userCourses) {
      const mods = await db.select({ id: modulesTable.id }).from(modulesTable).where(eq(modulesTable.courseId, c.id));
      for (const m of mods) {
        const pgs = await db.select({ id: pagesTable.id }).from(pagesTable).where(eq(pagesTable.moduleId, m.id));
        for (const p of pgs) {
          await db.delete(blocksTable).where(eq(blocksTable.pageId, p.id));
        }
        await db.delete(pagesTable).where(eq(pagesTable.moduleId, m.id));
      }
      await db.delete(modulesTable).where(eq(modulesTable.courseId, c.id));
    }
    await db.delete(coursesTable).where(eq(coursesTable.userId, userId));
    await db.delete(usersTable).where(eq(usersTable.id, userId));
  } catch (err) {
    console.warn("local DB cleanup warning:", err?.message ?? err);
  }
}

async function getLocalUserIdByEmail(email) {
  const [u] = await db.select().from(usersTable).where(eq(usersTable.email, email.toLowerCase()));
  return u?.id;
}

function isBlocking(v) {
  return v.impact === "serious" || v.impact === "critical";
}

async function audit(page, url, label, results) {
  const response = await page.goto(url, { waitUntil: "networkidle", timeout: 20000 });
  if (!response) {
    throw new Error(`navigation returned no response for ${url}`);
  }
  if (!response.ok() && response.status() !== 304) {
    throw new Error(`navigation to ${url} returned HTTP ${response.status()}`);
  }
  // give React a moment to render
  await page.waitForTimeout(400);
  const axeResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const violations = axeResults.violations;
  const blockers = violations.filter(isBlocking);
  results.push({ label, url, violations, blockers });
}

function appUrl(p) {
  return `${APP_URL}${BASE_PATH}${p}`;
}

async function main() {
  let clerkUserId;
  let localUserId;
  let browser;
  let exitCode = 0;
  try {
    console.log("→ Configuring @clerk/testing (fetches a dev-instance testing token)…");
    await clerkSetup({ publishableKey: PUBLISHABLE_KEY });

    console.log(`→ Provisioning Clerk test user ${TEST_EMAIL}…`);
    clerkUserId = await provisionClerkUser();

    console.log("→ Launching headless Chromium…");
    browser = await chromium.launch({ args: ["--no-sandbox"] });
    const context = await browser.newContext();
    // Inject the testing token on EVERY page in this context so Turnstile
    // is bypassed even if Clerk creates additional iframes/popups.
    await setupClerkTestingToken({ context });
    const page = await context.newPage();

    // Sign in programmatically. We must navigate to a page that loads Clerk
    // first; the public landing route does this via <ClerkProvider/>.
    console.log("→ Signing in via @clerk/testing (ticket strategy, no UI, no captcha)…");
    await page.goto(appUrl("/"), { waitUntil: "networkidle", timeout: 20000 });
    await clerk.loaded({ page });
    // Email/ticket strategy: the helper mints a one-shot signInToken via
    // Clerk's Backend API and exchanges it client-side for a session.
    // More robust than the password strategy because it doesn't depend on
    // the user's email being marked as verified by Clerk after Backend
    // SDK creation.
    await clerk.signIn({ page, emailAddress: TEST_EMAIL });

    // Hit /api/auth/me through the page (so the Clerk session cookie is
    // attached) to trigger requireAuth's upsert + external_auth_id link.
    // Going through fetch() rather than navigating to /dashboard is more
    // deterministic — AuthGuard would otherwise redirect to /auth/login if
    // the Clerk session hadn't fully committed by the time React renders.
    console.log("→ Triggering local user upsert via /auth/me…");
    // Navigate to /dashboard so the React app's useGetMe hook fires a
    // cookie-authenticated request to /api/auth/me. This triggers
    // requireAuth's upsert + external_auth_id link. We do this through
    // the app's own networking (rather than a manual fetch+Bearer in
    // page.evaluate) because the app's `__session` cookie path is what
    // @clerk/express's middleware actually consumes in dev.
    await page.goto(appUrl("/dashboard"), { waitUntil: "networkidle", timeout: 20000 });
    // Poll the DB for the upserted row. The cookie-authenticated request
    // is fire-and-forget from React Query, so we wait until the row
    // exists rather than racing it.
    for (let i = 0; i < 50; i++) {
      localUserId = await getLocalUserIdByEmail(TEST_EMAIL);
      if (localUserId) break;
      await page.waitForTimeout(200);
    }
    if (!localUserId) {
      throw new Error("local user row was not provisioned after navigating to /dashboard (requireAuth upsert did not run)");
    }

    console.log("→ Seeding sample course…");
    const courseId = await seedCourse(localUserId);

    const routes = [
      { label: "Landing (/)", url: appUrl("/") },
      { label: "Login (/auth/login)", url: appUrl("/auth/login") },
      { label: "Signup (/auth/signup)", url: appUrl("/auth/signup") },
      { label: "Not Found (/__missing__)", url: appUrl("/__missing__") },
      { label: "Dashboard (/dashboard)", url: appUrl("/dashboard") },
      { label: "Create (/create)", url: appUrl("/create") },
      { label: `Plan (/course/:id/plan)`, url: appUrl(`/course/${courseId}/plan`) },
      { label: `Generate (/course/:id/generate)`, url: appUrl(`/course/${courseId}/generate`) },
      { label: `Editor (/course/:id/edit)`, url: appUrl(`/course/${courseId}/edit`) },
      { label: `Publish (/course/:id/publish)`, url: appUrl(`/course/${courseId}/publish`) },
      { label: `Preview (/preview/:id)`, url: appUrl(`/preview/${courseId}`) },
    ];

    const results = [];
    for (const r of routes) {
      console.log(`  · ${r.label}`);
      try {
        await audit(page, r.url, r.label, results);
      } catch (err) {
        console.error(`    audit failed: ${err.message}`);
        results.push({ label: r.label, url: r.url, violations: [], blockers: [], error: err.message });
        exitCode = 1;
      }
    }

    console.log("\n=== Accessibility Report ===\n");
    let totalV = 0;
    let totalB = 0;
    for (const r of results) {
      totalV += r.violations.length;
      totalB += r.blockers.length;
      if (r.error) {
        console.log(`✗ ${r.label} — error: ${r.error}`);
        continue;
      }
      if (r.violations.length === 0) {
        console.log(`✓ ${r.label} — no violations`);
        continue;
      }
      const flag = r.blockers.length > 0 ? "✗" : "⚠";
      console.log(`${flag} ${r.label} — ${r.violations.length} violation(s) (${r.blockers.length} blocking)`);
      for (const v of r.violations) {
        const tag = isBlocking(v) ? `[${(v.impact || "n/a").toUpperCase()}]` : `(${v.impact || "minor"})`;
        console.log(`    ${tag} ${v.id}: ${v.help}`);
        if (v.nodes && v.nodes[0]) {
          const target = v.nodes[0].target?.[0] || "";
          if (target) console.log(`      target: ${target}`);
        }
        console.log(`      → ${v.helpUrl}`);
      }
    }
    console.log(
      `\nSummary: ${totalV} total violation(s) across ${results.length} route(s); ${totalB} serious/critical.\n`,
    );
    if (totalB > 0) exitCode = 1;

    if (exitCode === 0) console.log("PASS: no serious/critical accessibility violations.");
    else console.error("FAIL: serious/critical accessibility violations detected.");
  } catch (err) {
    console.error("a11y script error:", err);
    exitCode = 2;
  } finally {
    if (browser) await browser.close();
    await cleanupLocal(localUserId);
    await deleteClerkUser(clerkUserId);
  }
  process.exit(exitCode);
}

main();
