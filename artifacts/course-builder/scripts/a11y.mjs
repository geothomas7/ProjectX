#!/usr/bin/env node
/**
 * Automated accessibility check for the running CourseAI app.
 *
 * Boots a Chromium-headless-shell session via Playwright, signs up a temporary
 * test user, seeds a small course directly in the database, then visits every
 * route (public + authenticated) and runs axe-core against the live DOM.
 *
 * Exits non-zero on any serious or critical violation.
 *
 * Usage:
 *   pnpm --filter @workspace/course-builder a11y
 *   APP_URL=http://localhost:80 API_URL=http://localhost:80/api pnpm ... a11y
 */
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { db, usersTable, coursesTable, modulesTable, pagesTable, blocksTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";

const APP_URL = process.env.APP_URL || "http://localhost:80";
const API_URL = process.env.API_URL || `${APP_URL}/api`;

const TEST_EMAIL = `a11y-${randomBytes(6).toString("hex")}@example.test`;
const TEST_PASSWORD = "Passw0rd!2024";

async function signUp() {
  const res = await fetch(`${API_URL}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD, fullName: "A11y Tester" }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`signup failed: ${res.status} ${text}`);
  }
  const setCookie = res.headers.get("set-cookie") || "";
  const match = setCookie.match(/auth_token=([^;]+)/);
  if (!match) throw new Error(`no auth_token cookie returned. set-cookie=${setCookie}`);
  return match[1];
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

async function cleanup(userId) {
  if (!userId) return;
  try {
    // Cascade-delete dependent rows in case the schema doesn't enforce ON DELETE CASCADE.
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
    console.warn("cleanup warning:", err.message);
  }
}

async function getUserId() {
  const [u] = await db.select().from(usersTable).where(eq(usersTable.email, TEST_EMAIL.toLowerCase()));
  return u?.id;
}

function isBlocking(v) {
  return v.impact === "serious" || v.impact === "critical";
}

async function audit(page, url, label, results) {
  // Hard-fail if navigation itself errors. Don't run axe on a stale DOM.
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

async function main() {
  let userId;
  let browser;
  let exitCode = 0;
  try {
    console.log(`→ Signing up test user ${TEST_EMAIL}…`);
    const token = await signUp();
    userId = await getUserId();
    if (!userId) throw new Error("could not look up created user id");

    console.log("→ Seeding sample course…");
    const courseId = await seedCourse(userId);

    console.log("→ Launching headless Chromium…");
    browser = await chromium.launch({ args: ["--no-sandbox"] });
    const context = await browser.newContext();
    await context.addCookies([
      { name: "auth_token", value: token, url: APP_URL, httpOnly: true, sameSite: "Lax" },
    ]);
    const page = await context.newPage();

    const routes = [
      { label: "Landing (/)", url: `${APP_URL}/` },
      { label: "Login (/auth/login)", url: `${APP_URL}/auth/login` },
      { label: "Signup (/auth/signup)", url: `${APP_URL}/auth/signup` },
      { label: "Not Found (/__missing__)", url: `${APP_URL}/__missing__` },
      { label: "Dashboard (/dashboard)", url: `${APP_URL}/dashboard` },
      { label: "Create (/create)", url: `${APP_URL}/create` },
      { label: `Plan (/course/:id/plan)`, url: `${APP_URL}/course/${courseId}/plan` },
      { label: `Generate (/course/:id/generate)`, url: `${APP_URL}/course/${courseId}/generate` },
      { label: `Editor (/course/:id/edit)`, url: `${APP_URL}/course/${courseId}/edit` },
      { label: `Publish (/course/:id/publish)`, url: `${APP_URL}/course/${courseId}/publish` },
      { label: `Preview (/preview/:id)`, url: `${APP_URL}/preview/${courseId}` },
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
    await cleanup(userId);
  }
  process.exit(exitCode);
}

main();
