/**
 * Idempotent demo seed script. Creates four canonical test accounts
 * (Free / Pro / Admin / Operator) with matching Clerk users and a
 * handful of pre-built courses under the Pro account so designers,
 * QA, and reviewers can sign in immediately.
 *
 *   pnpm --filter @workspace/scripts tsx ./src/seed-demo-data.ts
 *   pnpm --filter @workspace/scripts tsx ./src/seed-demo-data.ts --wipe
 *
 * Re-running the script without `--wipe` is a no-op for users that
 * already exist (matched by email, lowercased) — it never duplicates
 * rows. Re-running with `--wipe` deletes the four users and their
 * owned data first (locally and in Clerk) and then re-seeds from
 * scratch.
 *
 * Clerk provisioning is best-effort: if `CLERK_SECRET_KEY` is missing
 * or the API call fails we log a clear remediation step and keep
 * seeding the local database, so the script is still useful in CI
 * where Clerk credentials may not be wired up.
 */
import { createClerkClient } from "@clerk/backend";
import {
  db,
  pool,
  usersTable,
  coursesTable,
  modulesTable,
  pagesTable,
  blocksTable,
  aiUsageEventsTable,
  courseMessagesTable,
  courseVersionsTable,
  courseEventsTable,
  platformSettingsAuditTable,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

type Role = "free" | "pro" | "admin" | "operator";

interface SeedUser {
  email: string;
  password: string;
  fullName: string;
  role: Role;
}

const SEED_PASSWORD = "password123";

const SEED_USERS: SeedUser[] = [
  {
    email: "test@test-courseai.dev",
    password: SEED_PASSWORD,
    fullName: "Test Free",
    role: "free",
  },
  {
    email: "demo@test-courseai.dev",
    password: SEED_PASSWORD,
    fullName: "Demo Pro",
    role: "pro",
  },
  {
    email: "admin@test-courseai.dev",
    password: SEED_PASSWORD,
    fullName: "Demo Admin",
    role: "admin",
  },
  {
    email: "operator@test-courseai.dev",
    password: SEED_PASSWORD,
    fullName: "Demo Operator",
    role: "operator",
  },
];

const SEED_EMAILS = SEED_USERS.map((u) => u.email.toLowerCase());

// ---------------------------------------------------------------------------
// Sample course payloads for the Pro demo account. Hand-authored, no Claude
// calls. Block content shapes mirror what the editor produces today (text /
// callout / heading / quiz). Keep these small and self-contained — adding
// more modules slows the script and makes diffs noisy.
// ---------------------------------------------------------------------------

interface SampleBlock {
  type: string;
  content: Record<string, unknown>;
}
interface SamplePage {
  title: string;
  blocks: SampleBlock[];
}
interface SampleModule {
  title: string;
  objective: string;
  pages: SamplePage[];
}
interface SampleCourse {
  title: string;
  description: string;
  status: "draft" | "ready" | "published";
  estimatedMinutes: number;
  audience: string;
  outcomes: string[];
  modules: SampleModule[];
}

const SAMPLE_COURSES: SampleCourse[] = [
  {
    title:
      "OSHA Hazard Communication for Warehouse Staff (California)",
    description:
      "California-specific HazCom refresher covering chemical labels, SDS access, and right-to-know obligations on the warehouse floor.",
    status: "published",
    estimatedMinutes: 25,
    audience: "Warehouse associates and forklift operators in California",
    outcomes: [
      "Identify GHS pictograms and signal words on chemical containers",
      "Locate and interpret a Safety Data Sheet (SDS) within 60 seconds",
      "Describe Cal/OSHA right-to-know obligations specific to California",
      "Report a spill or unlabeled container using the on-site procedure",
    ],
    modules: [
      {
        title: "Why HazCom Matters",
        objective: "Set context and stakes for the rest of the course.",
        pages: [
          {
            title: "Welcome",
            blocks: [
              { type: "heading", content: { text: "HazCom in Plain English", level: 1 } },
              {
                type: "text",
                content: {
                  text: "Every container of chemicals in this warehouse — from cleaning supplies to forklift battery acid — is covered by the Hazard Communication Standard. This refresher takes about 25 minutes and ends with a short knowledge check.",
                },
              },
              {
                type: "callout",
                content: {
                  variant: "info",
                  text: "California operates under Cal/OSHA, which is stricter than federal OSHA. Where the two differ, Cal/OSHA wins.",
                },
              },
            ],
          },
        ],
      },
      {
        title: "Reading Labels",
        objective: "Decode GHS pictograms, signal words, and hazard statements.",
        pages: [
          {
            title: "The Six Required Label Elements",
            blocks: [
              { type: "heading", content: { text: "What's on every label", level: 2 } },
              {
                type: "text",
                content: {
                  text: "GHS-compliant labels always include: product identifier, signal word, hazard statement(s), pictogram(s), precautionary statement(s), and supplier identification.",
                },
              },
            ],
          },
          {
            title: "Pictogram Quick Reference",
            blocks: [
              {
                type: "text",
                content: {
                  text: "The nine pictograms you'll see most often: Health Hazard, Flame, Exclamation Mark, Gas Cylinder, Corrosion, Exploding Bomb, Flame Over Circle, Skull and Crossbones, and Environment.",
                },
              },
            ],
          },
        ],
      },
      {
        title: "Safety Data Sheets",
        objective: "Find and use SDS information quickly.",
        pages: [
          {
            title: "The 16-Section SDS",
            blocks: [
              {
                type: "text",
                content: {
                  text: "Every SDS has 16 standardized sections. For day-to-day use you'll most often jump to: Section 4 (First Aid), Section 6 (Accidental Release), and Section 8 (Exposure Controls / PPE).",
                },
              },
              {
                type: "callout",
                content: {
                  variant: "warning",
                  text: "If you can't find the SDS for a chemical you're about to use, stop and ask your supervisor. Cal/OSHA requires SDS access during every shift.",
                },
              },
            ],
          },
        ],
      },
      {
        title: "Knowledge Check",
        objective: "Confirm retention with a short graded quiz.",
        pages: [
          {
            title: "Quiz",
            blocks: [
              {
                type: "quiz",
                content: {
                  question:
                    "You spot a drum with a faded label and no pictogram. What's the correct first action?",
                  options: [
                    "Move it to the back so it's out of the way",
                    "Stop, isolate the drum, and notify your supervisor",
                    "Open it carefully to identify the contents",
                    "Re-label it with whatever you think is inside",
                  ],
                  correctIndex: 1,
                  explanation:
                    "Unlabeled or unidentified containers are an immediate stop-work condition under Cal/OSHA HazCom rules.",
                },
              },
            ],
          },
        ],
      },
    ],
  },
  {
    title: "GDPR Refresher for Office Staff",
    description:
      "Annual refresher on the six GDPR principles, lawful bases, and what to do when a customer makes a Subject Access Request.",
    status: "ready",
    estimatedMinutes: 15,
    audience: "Non-engineering office staff in the EU/UK",
    outcomes: [
      "Recall the six GDPR principles in plain language",
      "Recognise the six lawful bases for processing personal data",
      "Route a Subject Access Request to the DPO within 24 hours",
    ],
    modules: [
      {
        title: "The Six Principles",
        objective: "Reground the team in lawful, fair, and transparent processing.",
        pages: [
          {
            title: "Plain-English Principles",
            blocks: [
              { type: "heading", content: { text: "GDPR in six lines", level: 2 } },
              {
                type: "text",
                content: {
                  text: "1. Lawful, fair, transparent. 2. Purpose-limited. 3. Data-minimised. 4. Accurate. 5. Storage-limited. 6. Secure. If a request can't be mapped to one of these six, escalate.",
                },
              },
            ],
          },
        ],
      },
      {
        title: "Lawful Bases",
        objective: "Pick the right lawful basis when collecting personal data.",
        pages: [
          {
            title: "The Six Bases",
            blocks: [
              {
                type: "text",
                content: {
                  text: "Consent, Contract, Legal Obligation, Vital Interests, Public Task, Legitimate Interests. 'Legitimate Interests' is the most over-used — it requires a written balancing test.",
                },
              },
              {
                type: "callout",
                content: {
                  variant: "info",
                  text: "Marketing emails to existing customers usually rely on Legitimate Interests + the soft opt-in. Cold outreach almost always needs Consent.",
                },
              },
            ],
          },
        ],
      },
      {
        title: "Subject Access Requests",
        objective: "Handle a SAR end-to-end without missing the 30-day deadline.",
        pages: [
          {
            title: "What to do in the first 24 hours",
            blocks: [
              {
                type: "text",
                content: {
                  text: "Forward the request to the DPO inbox the same day. Do not delete anything related to the requester. The 30-day clock starts the moment a recognisable SAR lands in any of our channels.",
                },
              },
              {
                type: "quiz",
                content: {
                  question:
                    "A customer emails support saying 'send me everything you have on me.' Is this a Subject Access Request?",
                  options: ["No, they need to use a form", "Yes — forward to the DPO today"],
                  correctIndex: 1,
                  explanation:
                    "GDPR doesn't require any specific format. Any clear request for personal data, by any channel, counts.",
                },
              },
            ],
          },
        ],
      },
    ],
  },
  {
    title: "Fire Safety Onboarding",
    description:
      "Day-one fire safety briefing for new hires. Covers extinguisher classes and evacuation routes.",
    status: "draft",
    estimatedMinutes: 10,
    audience: "All new hires, first week",
    outcomes: [
      "Identify the four most common extinguisher classes",
      "Locate the two nearest evacuation routes from any desk",
    ],
    modules: [
      {
        title: "Extinguisher Classes",
        objective: "Learn which extinguisher to grab for which fire.",
        pages: [
          {
            title: "Classes A through K",
            blocks: [
              { type: "heading", content: { text: "Match the class to the fuel", level: 2 } },
              {
                type: "text",
                content: {
                  text: "Class A: ordinary combustibles (paper, wood). Class B: flammable liquids. Class C: live electrical. Class K: kitchen oils.",
                },
              },
            ],
          },
        ],
      },
      {
        title: "Evacuation",
        objective: "Walk the two nearest evacuation routes from your desk.",
        pages: [
          {
            title: "Pick your routes (draft — finish me!)",
            blocks: [
              {
                type: "callout",
                content: {
                  variant: "warning",
                  text: "This module is intentionally incomplete so you can demo the 'unfinished course' state in the editor. Add evacuation map images here before publishing.",
                },
              },
            ],
          },
        ],
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// Clerk helpers — every call wrapped so a missing/expired CLERK_SECRET_KEY
// downgrades to a warning instead of crashing the script.
// ---------------------------------------------------------------------------

function getClerk() {
  const secret = process.env.CLERK_SECRET_KEY;
  if (!secret) return null;
  return createClerkClient({ secretKey: secret });
}

function clerkUnavailableHelp(action: string, email: string, password: string) {
  console.warn(
    `\n  Clerk ${action} skipped for ${email}. Either set CLERK_SECRET_KEY or create the user manually:\n` +
      `    1. Open the Clerk dashboard → Users → "+ Create user"\n` +
      `    2. Email: ${email}\n` +
      `    3. Password: ${password}\n` +
      `    4. Re-run this script — it will pick up the existing Clerk user by email and link it.\n`,
  );
}

async function clerkFindByEmail(
  clerk: ReturnType<typeof createClerkClient>,
  email: string,
): Promise<{ id: string } | null> {
  try {
    const list = await clerk.users.getUserList({ emailAddress: [email], limit: 1 });
    return list.data[0] ?? null;
  } catch (err) {
    console.warn(`  Clerk lookup failed for ${email}: ${(err as Error).message}`);
    return null;
  }
}

async function clerkUpsertUser(
  clerk: ReturnType<typeof createClerkClient>,
  user: SeedUser,
): Promise<string | null> {
  const existing = await clerkFindByEmail(clerk, user.email);
  if (existing) {
    console.log(`  Clerk user already exists: ${user.email} (${existing.id})`);
    return existing.id;
  }
  try {
    const created = await clerk.users.createUser({
      emailAddress: [user.email],
      password: user.password,
      firstName: user.fullName.split(" ")[0],
      lastName: user.fullName.split(" ").slice(1).join(" ") || undefined,
      skipPasswordChecks: true,
    });
    console.log(`  Clerk user created: ${user.email} (${created.id})`);
    return created.id;
  } catch (err) {
    console.warn(`  Clerk createUser failed for ${user.email}: ${(err as Error).message}`);
    clerkUnavailableHelp("createUser", user.email, user.password);
    return null;
  }
}

async function clerkDeleteByEmail(
  clerk: ReturnType<typeof createClerkClient>,
  email: string,
): Promise<void> {
  const existing = await clerkFindByEmail(clerk, email);
  if (!existing) return;
  try {
    await clerk.users.deleteUser(existing.id);
    console.log(`  Clerk user deleted: ${email}`);
  } catch (err) {
    console.warn(`  Clerk delete failed for ${email}: ${(err as Error).message}`);
  }
}

// ---------------------------------------------------------------------------
// Local DB seed
// ---------------------------------------------------------------------------

async function upsertLocalUser(
  user: SeedUser,
  externalAuthId: string | null,
): Promise<string> {
  // Email is stored lowercased everywhere in the app. Match that on insert
  // so the requireAuth backfill path resolves to the same row.
  const email = user.email.toLowerCase();

  const existing = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.email, email))
    .limit(1);

  const role = user.role;
  const plan = role === "free" ? "free" : "pro";
  const isAdmin = role === "admin";
  const isOperator = role === "operator";

  if (existing.length > 0) {
    const id = existing[0].id;
    await db
      .update(usersTable)
      .set({
        fullName: user.fullName,
        plan,
        isAdmin,
        isOperator,
        suspended: false,
        suspendedReason: null,
        deletedAt: null,
        // Only set external_auth_id if Clerk provisioning succeeded; never
        // wipe an existing one (the user may have signed in already and we
        // don't want to break their session).
        ...(externalAuthId ? { externalAuthId } : {}),
      })
      .where(eq(usersTable.id, id));
    console.log(`  Updated user row: ${email} (${id})`);
    return id;
  }

  const [row] = await db
    .insert(usersTable)
    .values({
      email,
      fullName: user.fullName,
      externalAuthId: externalAuthId ?? null,
      plan,
      isAdmin,
      isOperator,
    })
    .returning({ id: usersTable.id });
  console.log(`  Inserted user row: ${email} (${row.id})`);
  return row.id;
}

async function userHasCourseTitled(
  userId: string,
  title: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: coursesTable.id })
    .from(coursesTable)
    .where(eq(coursesTable.userId, userId))
    .limit(50);
  if (rows.length === 0) return false;
  // Inline title match (cheap; max 50 rows): saves a second filtered query.
  const titles = await db
    .select({ id: coursesTable.id, title: coursesTable.title })
    .from(coursesTable)
    .where(eq(coursesTable.userId, userId));
  return titles.some((c) => c.title === title);
}

async function insertSampleCourse(
  userId: string,
  course: SampleCourse,
): Promise<void> {
  if (await userHasCourseTitled(userId, course.title)) {
    console.log(`  Course already exists, skipping: "${course.title}"`);
    return;
  }

  const [insertedCourse] = await db
    .insert(coursesTable)
    .values({
      userId,
      title: course.title,
      description: course.description,
      status: course.status,
      template: "professional",
      courseBrief: {
        title: course.title,
        description: course.description,
        learningOutcomes: course.outcomes,
        recommendedTone: "professional",
        audience: course.audience,
        estimatedDurationMinutes: course.estimatedMinutes,
      },
      publishedAt: course.status === "published" ? new Date() : null,
    })
    .returning({ id: coursesTable.id });

  for (let mi = 0; mi < course.modules.length; mi++) {
    const m = course.modules[mi];
    const [mod] = await db
      .insert(modulesTable)
      .values({
        courseId: insertedCourse.id,
        title: m.title,
        objective: m.objective,
        sortOrder: mi,
        status: course.status === "draft" ? "queued" : "done",
      })
      .returning({ id: modulesTable.id });

    for (let pi = 0; pi < m.pages.length; pi++) {
      const p = m.pages[pi];
      const [page] = await db
        .insert(pagesTable)
        .values({
          moduleId: mod.id,
          title: p.title,
          sortOrder: pi,
        })
        .returning({ id: pagesTable.id });

      for (let bi = 0; bi < p.blocks.length; bi++) {
        await db.insert(blocksTable).values({
          pageId: page.id,
          type: p.blocks[bi].type,
          content: p.blocks[bi].content,
          sortOrder: bi,
        });
      }
    }
  }

  console.log(
    `  Created course "${course.title}" (${course.modules.length} modules, status=${course.status})`,
  );
}

// ---------------------------------------------------------------------------
// Wipe path — delete in dependency order. Drizzle/Postgres has no
// cascading FKs declared in this codebase, so we walk the tree
// explicitly. Ordering: blocks → pages → modules → courses → ai_usage_events
// → course_messages → course_versions → users.
// ---------------------------------------------------------------------------

async function wipeUsers(
  clerk: ReturnType<typeof createClerkClient> | null,
): Promise<void> {
  console.log("Wipe: deleting four seed users + owned data...");

  const userRows = await db
    .select({ id: usersTable.id, email: usersTable.email })
    .from(usersTable)
    .where(inArray(usersTable.email, SEED_EMAILS));

  if (userRows.length === 0) {
    console.log("  No matching local users to wipe.");
  }

  const userIds = userRows.map((u) => u.id);

  if (userIds.length > 0) {
    const courseRows = await db
      .select({ id: coursesTable.id })
      .from(coursesTable)
      .where(inArray(coursesTable.userId, userIds));
    const courseIds = courseRows.map((c) => c.id);

    if (courseIds.length > 0) {
      const moduleRows = await db
        .select({ id: modulesTable.id })
        .from(modulesTable)
        .where(inArray(modulesTable.courseId, courseIds));
      const moduleIds = moduleRows.map((m) => m.id);

      if (moduleIds.length > 0) {
        const pageRows = await db
          .select({ id: pagesTable.id })
          .from(pagesTable)
          .where(inArray(pagesTable.moduleId, moduleIds));
        const pageIds = pageRows.map((p) => p.id);

        if (pageIds.length > 0) {
          await db.delete(blocksTable).where(inArray(blocksTable.pageId, pageIds));
        }
        await db.delete(pagesTable).where(inArray(pagesTable.moduleId, moduleIds));
      }
      await db.delete(modulesTable).where(inArray(modulesTable.courseId, courseIds));
      await db
        .delete(courseMessagesTable)
        .where(inArray(courseMessagesTable.courseId, courseIds));
      await db
        .delete(courseVersionsTable)
        .where(inArray(courseVersionsTable.courseId, courseIds));
      // Public learner analytics events are keyed by course_id (not user_id)
      // so we wipe them alongside the course tree, otherwise reseeding
      // would surface ghost views/quiz answers under brand-new course ids
      // that happen to collide. They have no FK constraint, so the orphan
      // would otherwise live forever.
      await db
        .delete(courseEventsTable)
        .where(inArray(courseEventsTable.courseId, courseIds));
    }

    await db.delete(coursesTable).where(inArray(coursesTable.userId, userIds));
    await db
      .delete(aiUsageEventsTable)
      .where(inArray(aiUsageEventsTable.userId, userIds));
    // Owner-only settings audit log references user_id with no FK; clear
    // the rows the seed users wrote so the seeded admin doesn't show any
    // history from a previous wipe cycle.
    await db
      .delete(platformSettingsAuditTable)
      .where(inArray(platformSettingsAuditTable.userId, userIds));
    await db.delete(usersTable).where(inArray(usersTable.id, userIds));

    console.log(`  Deleted ${userRows.length} local user(s) + cascaded data.`);
  }

  if (clerk) {
    for (const u of SEED_USERS) {
      await clerkDeleteByEmail(clerk, u.email);
    }
  } else {
    console.warn(
      "  Skipping Clerk wipe — CLERK_SECRET_KEY not set. Delete the users manually if you need a clean slate.",
    );
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const wipe = process.argv.includes("--wipe");
  const clerk = getClerk();

  if (!clerk) {
    console.warn(
      "CLERK_SECRET_KEY not set — Clerk provisioning will be skipped. Local DB will still be seeded.",
    );
  }

  if (wipe) {
    await wipeUsers(clerk);
    console.log("");
  }

  console.log("Seeding four demo accounts...\n");

  const userIdByEmail = new Map<string, string>();

  for (const u of SEED_USERS) {
    console.log(`User: ${u.email} (${u.role})`);
    let externalAuthId: string | null = null;
    if (clerk) {
      externalAuthId = await clerkUpsertUser(clerk, u);
    } else {
      clerkUnavailableHelp("createUser", u.email, u.password);
    }
    const userId = await upsertLocalUser(u, externalAuthId);
    userIdByEmail.set(u.email.toLowerCase(), userId);
    console.log("");
  }

  const demoUserId = userIdByEmail.get("demo@test-courseai.dev");
  if (demoUserId) {
    console.log("Seeding sample courses for demo@test-courseai.dev...\n");
    for (const course of SAMPLE_COURSES) {
      await insertSampleCourse(demoUserId, course);
    }
    console.log("");
  }

  console.log("Done.");
  console.log("\nTest credentials (all use password: password123):");
  for (const u of SEED_USERS) {
    console.log(`  ${u.email.padEnd(32)} → ${u.role}`);
  }
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });
