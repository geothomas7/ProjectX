import { Router, type IRouter } from "express";
import { db, coursesTable, modulesTable, pagesTable, blocksTable, courseMessagesTable, courseVersionsTable, usersTable } from "@workspace/db";
import { eq, and, asc, desc, lt } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { generateCoursePlan, generateModuleContent, generateQualityReview, refineCoursePlan } from "../../lib/claude";
import { buildScormPackage } from "../../lib/scorm";
import { snapshotCourse, restoreCourseSnapshot } from "../../lib/snapshot";
import { publishGenerationEvent, subscribeToGenerationEvents, requestAbort, shouldAbort, clearAbort, tryAcquireGenerationLock, releaseGenerationLock } from "../../lib/generationEvents";
import { runAgentTurn, snapshotIfMutating } from "../../lib/agent/proxy";
import { generateIntakeQuestionnaire, type IntakeQuestionnaire, type IntakeQuestion } from "../../lib/intakeClient";
import { ObjectStorageService, ObjectNotFoundError } from "../../lib/objectStorage";
import { extractIntakeFilesFromAnswers, renderExtractedFilesForPrompt, type ExtractedFile } from "../../lib/intakeFileText";
import { registerIntakeUpload, claimIntakeUpload, UploadClaimError } from "../../lib/intakeUploadRegistry";
import { setObjectAclPolicy } from "../../lib/objectAcl";
import {
  enforceAiQuota,
  enforceCourseQuota,
  recordAiUsage,
  requirePro,
} from "../../lib/billing";
import { sendEmailAsync } from "../../lib/email/resend";

const router: IRouter = Router();

type AuthReq = typeof import("express").request & { userId: string };

router.get("/courses", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courses = await db.select().from(coursesTable).where(eq(coursesTable.userId, userId)).orderBy(asc(coursesTable.createdAt));
  res.json(courses.map(c => ({
    id: c.id,
    userId: c.userId,
    title: c.title,
    description: c.description,
    status: c.status,
    template: c.template,
    courseBrief: c.courseBrief,
    courseHealth: c.courseHealth,
    pendingClarifyingQuestion: c.pendingClarifyingQuestion,
    pendingClarifyingOptions: c.pendingClarifyingOptions,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    publishedAt: c.publishedAt,
  })));
});

/**
 * Task #73 — start the structured intake flow.
 *
 * The user submits a single freeform prompt on /create. Instead of jumping
 * straight to course planning (the old behaviour), we:
 *   1. Create the course in `awaiting_intake` so the Plan/Generate pages
 *      know not to show stale content yet.
 *   2. Call Agent X /v1/agent/intake to design a 6–12 question form.
 *   3. Persist the questionnaire as a `course_messages` row of kind
 *      `intake_questionnaire`. The form lives there as the canonical
 *      source so a refresh on /course/:id/intake just reads it back.
 *
 * The course brief is intentionally THIN at this point — only the
 * freeform prompt — because we don't yet know the answers. The plan
 * stage runs in POST /courses/:id/intake/submit once the user submits.
 */
router.post("/courses", requireAuth, enforceCourseQuota, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const { prompt } = req.body;
  if (typeof prompt !== "string" || !prompt.trim()) {
    res.status(400).json({ error: "prompt is required" });
    return;
  }
  const trimmed = prompt.trim();

  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));

  const [course] = await db.insert(coursesTable).values({
    userId,
    title: titleFromPrompt(trimmed),
    description: null,
    status: "awaiting_intake",
    courseBrief: {
      prompt: trimmed,
      branding: user ? { logoUrl: user.logoUrl, primaryColor: user.primaryColor, accentColor: user.accentColor, orgName: user.orgName } : undefined,
    },
    template: "professional",
  }).returning();

  let questionnaire: IntakeQuestionnaire;
  try {
    questionnaire = await generateIntakeQuestionnaire({
      userId,
      courseId: course.id,
      prompt: trimmed,
    });
  } catch (err) {
    // Roll the course back so the user can retry without polluting their
    // course list with an empty draft. We log so ops can spot intake outages.
    await db.delete(coursesTable).where(eq(coursesTable.id, course.id));
    req.log?.error?.({ err }, "intake generation failed");
    res.status(502).json({ error: "Failed to generate intake questionnaire. Please try again." });
    return;
  }

  // The questionnaire is the source of truth — store the parsed JSON in
  // resultMetadata so /intake/submit can re-validate answers against it.
  // `content` is human-readable for chat-thread display and audit trails.
  await db.insert(courseMessagesTable).values({
    courseId: course.id,
    role: "assistant",
    content: `Generated kickoff intake (${questionnaire.questions.length} questions).`,
    kind: "intake_questionnaire",
    resultMetadata: questionnaire as unknown as Record<string, unknown>,
  });

  res.json({
    courseId: course.id,
    status: "awaiting_intake",
    questionnaire,
  });
});

/**
 * GET /courses/:id/intake — fetch the persisted questionnaire so a refresh
 * (or hard navigation) on /course/:id/intake re-renders the same form.
 * Returns 404 if no intake row exists (e.g. course was created before
 * Task #73 or already moved past the intake step).
 */
router.get("/courses/:id/intake", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const [row] = await db
    .select()
    .from(courseMessagesTable)
    .where(and(eq(courseMessagesTable.courseId, id), eq(courseMessagesTable.kind, "intake_questionnaire")))
    .orderBy(desc(courseMessagesTable.createdAt))
    .limit(1);
  if (!row || !row.resultMetadata) {
    res.status(404).json({ error: "No intake questionnaire on this course" });
    return;
  }
  // Pull out any answers that were already submitted, so the form can pre-fill
  // (and the UI can decide whether to send the user straight to /plan).
  const [ans] = await db
    .select()
    .from(courseMessagesTable)
    .where(and(eq(courseMessagesTable.courseId, id), eq(courseMessagesTable.kind, "intake_answers")))
    .orderBy(desc(courseMessagesTable.createdAt))
    .limit(1);

  res.json({
    courseId: id,
    status: course.status,
    questionnaire: row.resultMetadata,
    answers: ans?.resultMetadata ?? null,
    submittedAt: ans?.createdAt ?? null,
  });
});

/**
 * POST /courses/:id/intake/submit — fold the user's answers into the planning
 * prompt, run course.plan, materialise modules + pages, and flip the course
 * to `planning`. Response shape mirrors the legacy planCourse response so the
 * /plan page can keep using the same hooks.
 */
router.post("/courses/:id/intake/submit", requireAuth, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { answers } = req.body ?? {};
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    res.status(400).json({ error: "answers object is required" });
    return;
  }
  // An empty {} is allowed — Task #77's "Skip" button posts it to mean
  // "decide every field for me". Required-question validation is also
  // bypassed in that case (the planner takes over).

  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  if (course.status !== "awaiting_intake") {
    res.status(409).json({ error: `Cannot submit intake for course in status "${course.status}"` });
    return;
  }

  const [intakeRow] = await db
    .select()
    .from(courseMessagesTable)
    .where(and(eq(courseMessagesTable.courseId, id), eq(courseMessagesTable.kind, "intake_questionnaire")))
    .orderBy(desc(courseMessagesTable.createdAt))
    .limit(1);
  const questionnaire = intakeRow?.resultMetadata as unknown as IntakeQuestionnaire | undefined;
  if (!questionnaire?.questions) {
    res.status(404).json({ error: "No intake questionnaire on this course" });
    return;
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  const briefBranding = user
    ? { logoUrl: user.logoUrl, primaryColor: user.primaryColor, accentColor: user.accentColor, orgName: user.orgName }
    : undefined;

  const baseBrief = (course.courseBrief as Record<string, unknown>) ?? {};
  const originalPrompt = (baseBrief.prompt as string) ?? "";

  // Task #78 — extract text from any PDF/DOCX uploads so the planner reads
  // the actual source material, not just the file names. We persist the
  // metadata (without the extracted text bodies) in courseBrief.intakeFiles
  // so Plan/Editor can render a "Source materials" sidebar with download
  // links. The bodies themselves stay out of the brief — they can be 30KB
  // and the brief travels with every course-list response.
  let extractedFiles: ExtractedFile[] = [];
  try {
    extractedFiles = await extractIntakeFilesFromAnswers(answers as Record<string, unknown>);
  } catch (err) {
    req.log?.warn?.({ err }, "intake file extraction failed; continuing without source-material text");
  }
  const filesPromptBlock = renderExtractedFilesForPrompt(extractedFiles);
  const combinedPrompt =
    buildPlanningPromptFromIntake(originalPrompt, questionnaire.questions, answers as Record<string, unknown>) +
    (filesPromptBlock ? "\n\n" + filesPromptBlock : "");

  // Persist answers BEFORE the plan call so we can recover from a flaky
  // model failure: the user can retry without re-typing.
  await db.insert(courseMessagesTable).values({
    courseId: id,
    role: "user",
    content: "Submitted intake answers.",
    kind: "intake_answers",
    // Store JUST the answers map so GET /intake can return it directly
    // and the client schema (`IntakeBundleAnswers = Record<id, unknown>`)
    // matches what the server emits. The questionnaire is already on its
    // own row (kind=intake_questionnaire) — no need to duplicate it.
    resultMetadata: answers as Record<string, unknown>,
  });

  const planResult = await generateCoursePlan({
    prompt: combinedPrompt,
    brief: user?.orgName ? { orgName: user.orgName } : undefined,
    userId,
    courseId: id,
  });
  await recordAiUsage(userId, "generate");

  const plan = planResult.kind === "result" ? planResult.plan : planResult.partial;
  const clarifyingQuestion = planResult.kind === "clarifying_question" ? planResult.question : null;
  const clarifyingOptions = planResult.kind === "clarifying_question" ? planResult.options : null;

  const courseBrief = {
    ...baseBrief,
    prompt: originalPrompt,
    intakeAnswers: answers,
    // Task #78 — strip extracted text bodies; only file metadata + flags
    // live in the brief so Plan/Editor can render a "Source materials"
    // sidebar with download links. Bodies can be 30KB and the brief
    // ships with every course-list response.
    intakeFiles: extractedFiles.map((f) => ({
      src: f.src,
      name: f.name,
      size: f.size,
      contentType: f.contentType,
      extractedChars: f.text.length,
      truncated: f.truncated,
      error: f.error ?? null,
    })),
    audienceLevel: plan.inferredAudienceLevel,
    courseLength: plan.inferredCourseLength,
    style: plan.inferredStyle,
    title: plan.title,
    description: plan.description,
    estimatedDurationMinutes: plan.estimatedDurationMinutes,
    learningOutcomes: plan.learningOutcomes,
    assessment: plan.assessment,
    recommendedTone: plan.recommendedTone,
    audience: plan.audience,
    branding: briefBranding,
  };

  await db
    .update(coursesTable)
    .set({
      title: plan.title,
      description: plan.description,
      status: "planning",
      courseBrief,
      pendingClarifyingQuestion: clarifyingQuestion,
      pendingClarifyingOptions: clarifyingOptions,
    })
    .where(eq(coursesTable.id, id));

  if (clarifyingQuestion) {
    await db.insert(courseMessagesTable).values({
      courseId: id,
      role: "assistant",
      content: clarifyingQuestion,
      kind: "clarifying_question",
      options: clarifyingOptions,
    });
  }

  for (let i = 0; i < plan.modules.length; i++) {
    const m = plan.modules[i];
    const [mod] = await db.insert(modulesTable).values({
      courseId: id,
      title: m.title,
      objective: m.objective,
      sortOrder: i,
      status: "queued",
    }).returning();
    for (let j = 0; j < m.pages.length; j++) {
      await db.insert(pagesTable).values({
        moduleId: mod.id,
        title: m.pages[j].title,
        sortOrder: j,
      });
    }
  }

  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, id)).orderBy(asc(modulesTable.sortOrder));
  const allPages = await Promise.all(
    modules.map((m) => db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder))),
  );

  await snapshotCourse({ courseId: id, userId, label: "Initial plan" });

  res.json({
    courseId: id,
    title: plan.title,
    description: plan.description || "",
    estimatedDurationMinutes: plan.estimatedDurationMinutes,
    learningOutcomes: plan.learningOutcomes,
    modules: modules.map((m, i) => ({
      id: m.id,
      title: m.title,
      objective: m.objective || "",
      pages: (allPages[i] || []).map((p) => ({ id: p.id, title: p.title, description: "" })),
    })),
    assessment: plan.assessment,
    recommendedTone: plan.recommendedTone,
    inferredAudienceLevel: plan.inferredAudienceLevel,
    inferredCourseLength: plan.inferredCourseLength,
    inferredStyle: plan.inferredStyle,
    clarifyingQuestion,
    clarifyingOptions,
  });
});

/**
 * Build the planner's user message by merging the original freeform prompt
 * with the intake answers. We render answers as a Markdown-ish block keyed
 * by the question label so the planner can read it like a brief, not a
 * JSON dump. Subjective questions answered with "Decide for me" are passed
 * through as an explicit instruction so the planner knows to choose.
 */
function buildPlanningPromptFromIntake(
  originalPrompt: string,
  questions: IntakeQuestion[],
  answers: Record<string, unknown>,
): string {
  // Task #77 — when the user clicks "Skip — let AI decide everything" the
  // client posts {} as the answers map. Treat that as an explicit blanket
  // delegation: list the questions we WOULD have asked so the planner
  // knows what dimensions it has to make a call on, and instruct it to
  // decide every field itself.
  const isSkipped = Object.keys(answers).length === 0;
  const lines: string[] = [];
  lines.push(`Original prompt:\n"${originalPrompt}"`);
  lines.push("");
  if (isSkipped) {
    lines.push(
      "The user chose to SKIP the intake questionnaire. Treat every field below as decide_for_me: true and pick sensible defaults for each based on the original prompt. Call out the choices you made in the plan description so the user can override them later.",
    );
    lines.push("");
    lines.push("Fields the user delegated to you:");
    for (const q of questions) {
      lines.push(`- ${q.label}  (decide_for_me: true)`);
    }
    return lines.join("\n");
  }
  lines.push("Intake answers (the user filled in a structured questionnaire):");
  for (const q of questions) {
    const a = answers[q.id];
    const rendered = renderAnswer(q, a);
    if (rendered === null) continue;
    lines.push(`- ${q.label}\n    ${rendered}`);
  }
  lines.push("");
  lines.push(
    "Use the original prompt and the intake answers together when drafting the course plan. Any answer containing the token DECIDE_FOR_ME (decide_for_me: true) was explicitly delegated to you — pick a sensible default based on the audience and topic, and call out the choice you made in the plan description.",
  );
  return lines.join("\n");
}

function renderAnswer(q: IntakeQuestion, a: unknown): string | null {
  if (a === undefined || a === null) return q.required ? "(no answer)" : null;
  if (typeof a === "object" && a !== null && (a as Record<string, unknown>).decideForMe === true) {
    // Preserve the structured signal end-to-end. The planner is instructed
    // (in the appended directive below) to treat any line containing the
    // exact token DECIDE_FOR_ME as an explicit ask to make a sensible
    // default — rather than reading the literal string "Decide for me" as
    // the user's preference.
    return `DECIDE_FOR_ME (decide_for_me: true) — pick a sensible default for this field.`;
  }
  if (Array.isArray(a)) {
    if (a.length === 0) return null;
    if (q.type === "file_upload") {
      return a
        .map((f) => {
          const obj = f as Record<string, unknown>;
          const name = (obj.name as string) || (obj.src as string) || "file";
          return `file: ${name}`;
        })
        .join("; ");
    }
    if (q.type === "link_input") {
      return a.filter((x) => typeof x === "string" && x.length > 0).join(", ");
    }
    return a.map((x) => String(x)).join(", ");
  }
  if (typeof a === "string") {
    const s = a.trim();
    return s.length === 0 ? (q.required ? "(no answer)" : null) : s;
  }
  return JSON.stringify(a);
}

// =============================================================================
// Intake file uploads — same signed-URL flow as /uploads/url, but the allow-
// list extends to PDF/DOCX so users can attach source materials. Kept
// course-scoped so an admin reviewing access logs can see exactly which
// course an upload was for.
// =============================================================================

const INTAKE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
const INTAKE_ALLOWED_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);
const INTAKE_OBJECT_ID_RE = /^[A-Za-z0-9/_-]+$/;
const intakeStorage = new ObjectStorageService();

router.post("/courses/:id/intake/uploads/url", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { contentType, size } = req.body ?? {};
  if (typeof contentType !== "string" || !INTAKE_ALLOWED_MIME.has(contentType.toLowerCase())) {
    res.status(400).json({ error: "Unsupported content type. Use PDF, DOCX, PNG, JPEG, WebP or GIF." });
    return;
  }
  if (typeof size !== "number" || size <= 0 || size > INTAKE_UPLOAD_MAX_BYTES) {
    res.status(400).json({ error: `File size must be between 1 byte and ${INTAKE_UPLOAD_MAX_BYTES} bytes.` });
    return;
  }
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  try {
    const uploadURL = await intakeStorage.getObjectEntityUploadURL();
    const u = new URL(uploadURL);
    const m = u.pathname.match(/\/uploads\/([^/]+)$/);
    if (!m) {
      res.status(500).json({ error: "Could not derive object id from upload URL" });
      return;
    }
    const objectId = `uploads/${m[1]}`;
    const src = `/api/objects/${objectId}`;
    // Task #79 — bind this signed URL to the requesting user + course so
    // a different user (or even the same user against a different course)
    // can't race to /finalize first and steal ownership of the upload.
    registerIntakeUpload(objectId, userId, id);
    res.json({ uploadURL, src });
  } catch (err) {
    req.log?.error?.({ err }, "intake upload-url failed");
    res.status(500).json({ error: "Failed to generate upload URL" });
  }
});

router.post("/courses/:id/intake/uploads/finalize", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { src } = req.body ?? {};
  if (typeof src !== "string") {
    res.status(400).json({ error: "Invalid src" });
    return;
  }
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const m = src.match(/^\/api\/objects\/(.+)$/);
  if (!m) {
    res.status(400).json({ error: "Invalid src" });
    return;
  }
  const objectId = decodeURIComponent(m[1]);
  if (!INTAKE_OBJECT_ID_RE.test(objectId) || objectId.includes("..")) {
    res.status(400).json({ error: "Invalid src" });
    return;
  }
  // Task #79 — verify this objectId was signed for *this* user and *this*
  // course. Reject with 403 on any mismatch so a leaked signed URL can't
  // be hijacked. Single-use: claim consumes the registry entry.
  try {
    claimIntakeUpload(objectId, userId, id);
  } catch (err) {
    if (err instanceof UploadClaimError) {
      req.log?.warn?.({ objectId, userId, courseId: id, code: err.code }, "intake upload claim rejected");
      res.status(403).json({ error: "Upload not authorized for this user/course" });
      return;
    }
    throw err;
  }
  try {
    const file = await intakeStorage.getObjectEntityFile(`/objects/${objectId}`);
    const [metadata] = await file.getMetadata();
    const sizeNum = Number(metadata.size ?? 0);
    const ct = (metadata.contentType as string | undefined)?.toLowerCase() ?? "";
    if (sizeNum <= 0 || sizeNum > INTAKE_UPLOAD_MAX_BYTES) {
      await file.delete().catch(() => {});
      res.status(400).json({ error: `Uploaded file size ${sizeNum} bytes exceeds limit ${INTAKE_UPLOAD_MAX_BYTES}.` });
      return;
    }
    if (!INTAKE_ALLOWED_MIME.has(ct)) {
      await file.delete().catch(() => {});
      res.status(400).json({ error: `Uploaded content-type "${ct}" is not allowed.` });
      return;
    }
    await setObjectAclPolicy(file, { owner: userId, visibility: "private" });
    res.json({ src, ok: true, size: sizeNum, contentType: ct });
  } catch (err) {
    if (err instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Upload not found. PUT may have failed." });
      return;
    }
    req.log?.error?.({ err }, "intake upload finalize failed");
    res.status(500).json({ error: "Failed to finalize upload" });
  }
});

function titleFromPrompt(prompt: string): string {
  // Provisional title shown in the dashboard until the planner names it.
  // Truncate on a word boundary so the dashboard card looks clean.
  const flat = prompt.replace(/\s+/g, " ").trim();
  if (flat.length <= 60) return flat;
  const cut = flat.slice(0, 60);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 30 ? cut.slice(0, lastSpace) : cut) + "…";
}

router.get("/courses/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, id)).orderBy(asc(modulesTable.sortOrder));
  const modulesWithPages = await Promise.all(modules.map(async (m) => {
    const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder));
    return {
      id: m.id,
      courseId: m.courseId,
      title: m.title,
      objective: m.objective,
      sortOrder: m.sortOrder,
      status: m.status,
      createdAt: m.createdAt,
      pages: pages.map(p => ({ id: p.id, moduleId: p.moduleId, title: p.title, sortOrder: p.sortOrder, createdAt: p.createdAt })),
    };
  }));
  res.json({
    id: course.id,
    title: course.title,
    description: course.description,
    status: course.status,
    template: course.template,
    courseBrief: course.courseBrief,
    courseHealth: course.courseHealth,
    pendingClarifyingQuestion: course.pendingClarifyingQuestion,
    pendingClarifyingOptions: course.pendingClarifyingOptions,
    createdAt: course.createdAt,
    updatedAt: course.updatedAt,
    publishedAt: course.publishedAt,
    modules: modulesWithPages,
  });
});

router.patch("/courses/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { title, description, status, template, courseBrief } = req.body;
  const [existing] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!existing) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const updateData: Record<string, unknown> = {};
  if (title !== undefined) updateData.title = title;
  if (description !== undefined) updateData.description = description;
  if (status !== undefined) updateData.status = status;
  if (template !== undefined) updateData.template = template;
  if (courseBrief !== undefined) updateData.courseBrief = courseBrief;
  const [updated] = await db.update(coursesTable).set(updateData).where(eq(coursesTable.id, id)).returning();
  if (title !== undefined || courseBrief !== undefined) {
    await snapshotCourse({ courseId: id, userId, label: title !== undefined ? `Renamed to "${title}"` : "Brief edited" });
  }
  res.json({
    id: updated.id,
    userId: updated.userId,
    title: updated.title,
    description: updated.description,
    status: updated.status,
    template: updated.template,
    courseBrief: updated.courseBrief,
    courseHealth: updated.courseHealth,
    pendingClarifyingQuestion: updated.pendingClarifyingQuestion,
    pendingClarifyingOptions: updated.pendingClarifyingOptions,
    createdAt: updated.createdAt,
    updatedAt: updated.updatedAt,
    publishedAt: updated.publishedAt,
  });
});

router.delete("/courses/:id", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [existing] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!existing) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  await db.delete(coursesTable).where(eq(coursesTable.id, id));
  res.sendStatus(204);
});

/**
 * Drives the per-module generation loop. Used by both the initial
 * `POST /courses/:id/generate` and `POST /courses/:id/resume-generation`.
 * Iterates only over modules whose status is NOT `ready`/`edited`, so
 * resuming after a clarifying-question pause naturally picks up where it
 * left off without re-doing work.
 *
 * On a clarifying question from the model:
 *   - persists the question + options on the course
 *   - inserts an assistant chat message with the chips
 *   - emits a `clarifying-question` SSE event
 *   - **breaks the loop** so the frontend can collect an answer
 * The course remains in `generating` status while paused so the SSE
 * connection stays open and the cancel button still works. The
 * `resume-generation` endpoint re-enters this function with the recorded
 * answer appended to the course brief.
 */
async function runGenerationLoop(opts: {
  courseId: string;
  userId: string;
  tone: string;
}): Promise<void> {
  const { courseId, userId, tone } = opts;
  const [course] = await db.select().from(coursesTable).where(eq(coursesTable.id, courseId));
  if (!course) return;
  const brief = course.courseBrief as Record<string, unknown>;
  const outcomes = (brief.learningOutcomes as string[]) || [];
  const audienceLevel = (brief.audienceLevel as string) || "beginner";

  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, courseId)).orderBy(asc(modulesTable.sortOrder));
  const remaining = modules.filter(m => m.status !== "ready" && m.status !== "edited");

  for (const mod of remaining) {
    if (shouldAbort(courseId)) {
      clearAbort(courseId);
      await db.update(coursesTable).set({ status: "planning" }).where(eq(coursesTable.id, courseId));
      publishGenerationEvent(courseId, { type: "cancelled" });
      return;
    }

    try {
      await db.update(modulesTable).set({ status: "generating" }).where(eq(modulesTable.id, mod.id));
      publishGenerationEvent(courseId, { type: "module-update", moduleId: mod.id, status: "generating" });
      const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, mod.id)).orderBy(asc(pagesTable.sortOrder));
      const result = await generateModuleContent({
        courseBrief: brief,
        module: { title: mod.title, objective: mod.objective || "", pages: pages.map(p => p.title) },
        outcomes,
        audienceLevel,
        tone,
        userId,
        courseId,
      });

      if (result.kind === "clarifying_question") {
        // Pause: revert the in-progress module so the resume picks it up
        // again, persist the question, and break out of the loop.
        await db.update(modulesTable).set({ status: "queued" }).where(eq(modulesTable.id, mod.id));
        publishGenerationEvent(courseId, { type: "module-update", moduleId: mod.id, status: "queued" });
        await db.update(coursesTable)
          .set({
            pendingClarifyingQuestion: result.question,
            pendingClarifyingOptions: result.options,
          })
          .where(eq(coursesTable.id, courseId));
        await db.insert(courseMessagesTable).values({
          courseId,
          role: "assistant",
          content: result.question,
          kind: "clarifying_question",
          options: result.options,
        });
        publishGenerationEvent(courseId, {
          type: "clarifying-question",
          question: result.question,
          options: result.options,
        });
        return;
      }

      const generatedPages = result.pages;
      for (let pi = 0; pi < generatedPages.length; pi++) {
        const genPage = generatedPages[pi];
        const matchingPage = pages.find(p => p.title === genPage.title) || pages[pi];
        if (!matchingPage) continue;
        // Emit per-page progress before writing blocks so the UI updates immediately.
        // Use the planned page count (pages.length) as the denominator so the
        // X/Y fraction stays stable even when the model over/under-returns pages.
        publishGenerationEvent(courseId, {
          type: "page-update",
          moduleId: mod.id,
          pageIndex: pi + 1,
          pageCount: pages.length || generatedPages.length,
          pageTitle: genPage.title,
        });
        for (let i = 0; i < genPage.blocks.length; i++) {
          const block = genPage.blocks[i];
          await db.insert(blocksTable).values({
            pageId: matchingPage.id,
            type: block.type,
            content: block.content,
            sortOrder: i,
          });
        }
      }

      await db.update(modulesTable).set({ status: "ready" }).where(eq(modulesTable.id, mod.id));
      publishGenerationEvent(courseId, { type: "module-update", moduleId: mod.id, status: "ready" });
    } catch (err) {
      await db.update(modulesTable).set({ status: "queued" }).where(eq(modulesTable.id, mod.id));
      publishGenerationEvent(courseId, { type: "module-update", moduleId: mod.id, status: "queued" });
    }
  }
  // Check abort one final time: user may have cancelled while the last module was generating.
  if (shouldAbort(courseId)) {
    clearAbort(courseId);
    await db.update(coursesTable).set({ status: "planning" }).where(eq(coursesTable.id, courseId));
    publishGenerationEvent(courseId, { type: "cancelled" });
    return;
  }
  await db.update(coursesTable).set({ status: "review" }).where(eq(coursesTable.id, courseId));
  await snapshotCourse({ courseId, userId, label: "Modules generated" });
  publishGenerationEvent(courseId, { type: "complete" });

  // Course-generation-complete email (Task #47). Fetch the user's email
  // here rather than threading it through every callsite — generation is
  // long-running so a single extra SELECT is negligible. Fire-and-forget
  // because the SSE 'complete' event has already gone out.
  try {
    const [u] = await db
      .select({ email: usersTable.email, fullName: usersTable.fullName })
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    if (u?.email) {
      sendEmailAsync({
        to: u.email,
        template: "course_generation_complete",
        data: {
          courseTitle: course.title,
          courseId,
          fullName: u.fullName,
        },
        userId,
      });
    }
  } catch {
    // Email failure must not break the generation finalizer.
  }
}

router.post("/courses/:id/generate", requireAuth, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }

  const { tone } = req.body;
  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, id)).orderBy(asc(modulesTable.sortOrder));

  // Acquire the per-course lock BEFORE we mutate course.status so a
  // simultaneous `generate` doesn't race past us.
  if (!tryAcquireGenerationLock(id)) {
    res.status(409).json({ error: "Generation already in progress for this course" });
    return;
  }

  await db.update(coursesTable).set({ status: "generating" }).where(eq(coursesTable.id, id));

  res.json({
    courseId: id,
    status: "generating",
    totalModules: modules.length,
    completedModules: 0,
  });

  // Clear any stale abort flag from a previous cancelled run.
  clearAbort(id);

  setImmediate(() => {
    runGenerationLoop({ courseId: id, userId, tone: tone || "professional" })
      .catch(() => {
        // Loop swallows per-module errors already; this guard catches anything
        // that escapes (e.g. a fatal DB error). Surface as a cancelled state so
        // the UI doesn't spin forever.
        publishGenerationEvent(id, { type: "cancelled" });
        void db.update(coursesTable).set({ status: "planning" }).where(eq(coursesTable.id, id));
      })
      .finally(() => {
        // Release the lock UNLESS the loop paused on a clarifying question —
        // in that case the course still has `pendingClarifyingQuestion` set
        // and the resume endpoint needs to take over. We detect the paused
        // case by re-reading the row.
        void releaseLockIfNotPaused(id);
      });
  });
});

/** Releases the generation lock unless the course is paused on a clarifying question. */
async function releaseLockIfNotPaused(courseId: string): Promise<void> {
  try {
    const [row] = await db.select({ q: coursesTable.pendingClarifyingQuestion }).from(coursesTable).where(eq(coursesTable.id, courseId));
    if (!row?.q) releaseGenerationLock(courseId);
  } catch {
    // If the read fails, release the lock to avoid a permanently stuck course.
    releaseGenerationLock(courseId);
  }
}

/**
 * Resume a generation that paused on a clarifying question. Records the
 * user's answer in the chat thread + appends it to the course brief so the
 * model has it on the next attempt, clears the pending question, and
 * re-enters the loop. Safe to call only when there's a pending question.
 */
router.post("/courses/:id/resume-generation", requireAuth, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  if (!course.pendingClarifyingQuestion) {
    res.status(409).json({ error: "No pending clarifying question to resume from" });
    return;
  }
  const { answer, tone } = req.body as { answer?: string; tone?: string };
  const trimmed = typeof answer === "string" ? answer.trim() : "";
  if (!trimmed) {
    res.status(400).json({ error: "answer is required" });
    return;
  }

  // The initial `generate` call holds the lock across the pause; we hand off
  // ownership here. If a stale lock from a different process state is held,
  // release-then-acquire serialises any double-resume requests onto a single
  // loop invocation. (Two simultaneous resumes will see the second 409 below
  // because pendingClarifyingQuestion has already been cleared by the first.)
  releaseGenerationLock(id);
  if (!tryAcquireGenerationLock(id)) {
    res.status(409).json({ error: "Generation already in progress for this course" });
    return;
  }

  // Persist the answer in the chat thread and on the course brief so future
  // model calls see it as part of the persistent course memory.
  await db.insert(courseMessagesTable).values({
    courseId: id,
    role: "user",
    content: trimmed,
    kind: "chat",
  });
  const brief = (course.courseBrief as Record<string, unknown>) ?? {};
  const prevAnswers = Array.isArray((brief as { clarifyingAnswers?: unknown }).clarifyingAnswers)
    ? ((brief as { clarifyingAnswers?: unknown[] }).clarifyingAnswers as { question: string; answer: string }[])
    : [];
  const updatedBrief: Record<string, unknown> = {
    ...brief,
    clarifyingAnswers: [
      ...prevAnswers,
      { question: course.pendingClarifyingQuestion, answer: trimmed },
    ],
  };
  await db.update(coursesTable)
    .set({
      pendingClarifyingQuestion: null,
      pendingClarifyingOptions: null,
      courseBrief: updatedBrief,
      status: "generating",
    })
    .where(eq(coursesTable.id, id));

  res.json({ ok: true });

  clearAbort(id);
  setImmediate(() => {
    runGenerationLoop({
      courseId: id,
      userId,
      tone: tone || (updatedBrief.recommendedTone as string | undefined) || "professional",
    })
      .catch(() => {
        publishGenerationEvent(id, { type: "cancelled" });
        void db.update(coursesTable).set({ status: "planning" }).where(eq(coursesTable.id, id));
      })
      .finally(() => {
        void releaseLockIfNotPaused(id);
      });
  });
});

// Cancel an in-progress generation — sets the abort flag; the generation loop checks it between modules.
router.post("/courses/:id/cancel-generation", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  if (course.status !== "generating") {
    res.status(409).json({ error: "Course is not currently generating" });
    return;
  }
  requestAbort(id);
  // If the loop is paused on a clarifying question (no live iteration to
  // observe the abort flag), there's no `.finally` to release the lock.
  // Proactively release it here, clear the pending question + options, and
  // flip status back to "planning" so the UI exits the waiting state.
  if (course.pendingClarifyingQuestion) {
    await db.update(coursesTable)
      .set({ status: "planning", pendingClarifyingQuestion: null, pendingClarifyingOptions: null })
      .where(eq(coursesTable.id, id));
    releaseGenerationLock(id);
    clearAbort(id);
    publishGenerationEvent(id, { type: "cancelled" });
  }
  res.json({ ok: true });
});

// SSE: stream live generation progress (per-module status + clarifying questions)
router.get("/courses/:id/generate-events", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db
    .select()
    .from(coursesTable)
    .where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }

  const unsubscribe = subscribeToGenerationEvents(id, res);

  // Send initial snapshot so the client doesn't need to also call the modules endpoint.
  const initialModules = await db
    .select({ id: modulesTable.id, status: modulesTable.status, title: modulesTable.title })
    .from(modulesTable)
    .where(eq(modulesTable.courseId, id))
    .orderBy(asc(modulesTable.sortOrder));
  res.write(
    `data: ${JSON.stringify({
      type: "snapshot",
      modules: initialModules,
      pendingClarifyingQuestion: course.pendingClarifyingQuestion,
      pendingClarifyingOptions: course.pendingClarifyingOptions,
    })}\n\n`,
  );

  req.on("close", () => {
    unsubscribe();
    try {
      res.end();
    } catch {
      // ignore
    }
  });
});

router.post("/courses/:id/review", requireAuth, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, id)).orderBy(asc(modulesTable.sortOrder));
  const allContent: unknown[] = [];
  for (const m of modules) {
    const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder));
    for (const p of pages) {
      const blocks = await db.select().from(blocksTable).where(eq(blocksTable.pageId, p.id)).orderBy(asc(blocksTable.sortOrder));
      allContent.push({ module: m.title, page: p.title, blocks });
    }
  }
  const brief = course.courseBrief as Record<string, unknown>;
  const outcomes = (brief.learningOutcomes as string[]) || [];
  const report = await generateQualityReview({ courseBrief: brief, outcomes, content: allContent, userId, courseId: id });
  await recordAiUsage(userId, "review");
  res.json(report);
});

router.get("/courses/:id/export-scorm", requireAuth, requirePro, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, id)).orderBy(asc(modulesTable.sortOrder));
  const fullModules = await Promise.all(modules.map(async (m) => {
    const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder));
    const pagesWithBlocks = await Promise.all(pages.map(async (p) => {
      const blocks = await db.select().from(blocksTable).where(eq(blocksTable.pageId, p.id)).orderBy(asc(blocksTable.sortOrder));
      return { ...p, blocks };
    }));
    return { ...m, pages: pagesWithBlocks };
  }));

  const brief = course.courseBrief as Record<string, unknown>;
  const zipBuffer = await buildScormPackage({
    courseId: course.id,
    courseTitle: course.title,
    modules: fullModules,
    passThreshold: 80,
    primaryColor: "#0F4C5C",
    accentColor: "#E8963E",
  });

  const safeTitle = course.title.replace(/[^a-z0-9]/gi, "-").toLowerCase();
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${safeTitle}-scorm.zip"`);
  res.send(zipBuffer);
});

// === Messages ===
router.get("/courses/:id/messages", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) { res.status(404).json({ error: "Course not found" }); return; }
  const messages = await db.select().from(courseMessagesTable).where(eq(courseMessagesTable.courseId, id)).orderBy(asc(courseMessagesTable.createdAt));
  res.json(messages);
});

router.post("/courses/:id/messages", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) { res.status(404).json({ error: "Course not found" }); return; }
  const { role, content, kind, options } = req.body;
  if (!role || !content) { res.status(400).json({ error: "role and content are required" }); return; }
  const sanitizedOptions = Array.isArray(options)
    ? options.filter((s): s is string => typeof s === "string").slice(0, 4)
    : null;
  const [msg] = await db.insert(courseMessagesTable).values({
    courseId: id,
    role,
    content,
    kind: kind || "chat",
    options: sanitizedOptions && sanitizedOptions.length > 0 ? sanitizedOptions : null,
  }).returning();
  res.json(msg);
});

// === Universal agent orchestrator (Task #46) ===
// One endpoint for the universal chat panel. The orchestrator (in
// lib/agent/orchestrator.ts) classifies the user message into an intent and
// routes to the right underlying wrapper (refine, rewrite, review, …),
// persisting both turns to course_messages with intent + result_metadata.
router.post("/courses/:id/agent", requireAuth, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { message, context } = req.body ?? {};
  if (!message || typeof message !== "string") {
    res.status(400).json({ error: "message is required" });
    return;
  }
  try {
    const out = await runAgentTurn({
      courseId: id,
      userId,
      message,
      context: context && typeof context === "object" ? context : undefined,
    });
    // Best-effort usage record — Agent X already wrote per-call rows for
    // every model invocation it made; this `refine` tick is the legacy
    // quota counter the user-visible per-day quota reads from.
    await recordAiUsage(userId, "refine");
    // Schedule a course-version snapshot when the orchestrator mutated
    // plan/blocks (refined plan, rewrote block, added quiz). Lifted up
    // here from the old in-process orchestrator so Agent X stays
    // unaware of api-server's snapshot/lock infrastructure.
    snapshotIfMutating({ courseId: id, userId, result: out });
    res.json(out);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Agent turn failed";
    if (msg === "Course not found") {
      res.status(404).json({ error: msg });
      return;
    }
    res.status(502).json({ error: msg });
  }
});

// === Refine plan ===
router.post("/courses/:id/refine-plan", requireAuth, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { message } = req.body;
  if (!message) { res.status(400).json({ error: "message is required" }); return; }
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) { res.status(404).json({ error: "Course not found" }); return; }

  await db.insert(courseMessagesTable).values({ courseId: id, role: "user", content: message, kind: "chat" });
  const thread = await db.select().from(courseMessagesTable).where(eq(courseMessagesTable.courseId, id)).orderBy(asc(courseMessagesTable.createdAt));

  const brief = course.courseBrief as Record<string, unknown>;
  const modulesCur = await db.select().from(modulesTable).where(eq(modulesTable.courseId, id)).orderBy(asc(modulesTable.sortOrder));
  const modulesWithPages = await Promise.all(modulesCur.map(async (m) => {
    const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder));
    return { title: m.title, objective: m.objective || "", pages: pages.map(p => ({ title: p.title, description: "" })) };
  }));

  const refineResult = await refineCoursePlan({
    courseBrief: brief,
    currentPlan: {
      title: course.title,
      description: course.description || "",
      learningOutcomes: (brief.learningOutcomes as string[]) || [],
      modules: modulesWithPages,
      recommendedTone: (brief.recommendedTone as string) || "professional",
    },
    message,
    thread: thread.slice(0, -1).map(t => ({ role: t.role, content: t.content })),
    userId,
    courseId: id,
  });
  await recordAiUsage(userId, "refine");

  // Tagged-union normalisation. Refine never produces a partial plan when
  // it asks for clarification (per the prompt), so we either apply changes
  // or only persist the question.
  if (refineResult.kind === "result") {
    const refined = refineResult.refined;
    const newBrief = { ...brief, title: refined.title, description: refined.description, learningOutcomes: refined.learningOutcomes, recommendedTone: refined.recommendedTone };
    await db.update(coursesTable).set({ title: refined.title, description: refined.description, courseBrief: newBrief }).where(eq(coursesTable.id, id));
    await db.delete(modulesTable).where(eq(modulesTable.courseId, id));
    for (let i = 0; i < refined.modules.length; i++) {
      const m = refined.modules[i];
      const [createdMod] = await db.insert(modulesTable).values({ courseId: id, title: m.title, objective: m.objective, sortOrder: i, status: "queued" }).returning();
      for (let j = 0; j < m.pages.length; j++) {
        await db.insert(pagesTable).values({ moduleId: createdMod.id, title: m.pages[j].title, sortOrder: j });
      }
    }
    await snapshotCourse({ courseId: id, userId, label: "Plan refined via chat" });

    await db.insert(courseMessagesTable).values({
      courseId: id,
      role: "assistant",
      content: refined.assistantMessage,
      kind: "chat",
      options: null,
    });
    await db.update(coursesTable)
      .set({ pendingClarifyingQuestion: null, pendingClarifyingOptions: null })
      .where(eq(coursesTable.id, id));

    res.json({
      ok: true,
      assistantMessage: refined.assistantMessage,
      clarifyingQuestion: null,
      clarifyingOptions: null,
    });
    return;
  }

  // Clarifying-question branch: persist the question, surface chips.
  await db.insert(courseMessagesTable).values({
    courseId: id,
    role: "assistant",
    content: refineResult.question,
    kind: "clarifying_question",
    options: refineResult.options,
  });
  await db.update(coursesTable)
    .set({
      pendingClarifyingQuestion: refineResult.question,
      pendingClarifyingOptions: refineResult.options,
    })
    .where(eq(coursesTable.id, id));

  res.json({
    ok: true,
    assistantMessage: refineResult.assistantMessage,
    clarifyingQuestion: refineResult.question,
    clarifyingOptions: refineResult.options,
  });
});

// === Versions ===
// Audit trail: cursor-paginated newest-first list of every checkpoint for the
// course. Joins to users so the panel can show who published each version, and
// derives lightweight summary stats from the stored snapshot.
router.get("/courses/:id/versions", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) { res.status(404).json({ error: "Course not found" }); return; }

  const cursorRaw = req.query.cursor;
  const limitRaw = req.query.limit;
  const limit = Math.min(100, Math.max(1, Number.parseInt(typeof limitRaw === "string" ? limitRaw : "20", 10) || 20));
  // Cursor is the version number of the last item on the previous page; rows
  // are ordered DESC by version so the next page is `version < cursor`.
  const cursorVersion = typeof cursorRaw === "string" && cursorRaw.length > 0
    ? Number.parseInt(cursorRaw, 10)
    : null;

  const conditions = cursorVersion !== null && Number.isFinite(cursorVersion)
    ? and(eq(courseVersionsTable.courseId, id), lt(courseVersionsTable.version, cursorVersion))
    : eq(courseVersionsTable.courseId, id);

  // Fetch one extra row to detect whether more pages exist without a count query.
  const rows = await db
    .select({
      id: courseVersionsTable.id,
      courseId: courseVersionsTable.courseId,
      version: courseVersionsTable.version,
      label: courseVersionsTable.label,
      publishedAt: courseVersionsTable.publishedAt,
      snapshot: courseVersionsTable.snapshot,
      publisherEmail: usersTable.email,
      publisherName: usersTable.fullName,
    })
    .from(courseVersionsTable)
    .leftJoin(usersTable, eq(courseVersionsTable.publishedBy, usersTable.id))
    .where(conditions)
    .orderBy(desc(courseVersionsTable.version))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? String(pageRows[pageRows.length - 1].version) : null;

  const items = pageRows.map((r) => {
    // Compute summary stats from the snapshot. Snapshot shape is
    // { course, modules: [{ pages: [{ blocks: [...] }] }] } — guarded with
    // shallow defaults so older / partial snapshots don't crash the panel.
    const snap = (r.snapshot ?? {}) as { modules?: Array<{ pages?: Array<{ blocks?: unknown[] }> }> };
    const modules = Array.isArray(snap.modules) ? snap.modules : [];
    let pageCount = 0;
    let blockCount = 0;
    for (const m of modules) {
      const pages = Array.isArray(m.pages) ? m.pages : [];
      pageCount += pages.length;
      for (const p of pages) {
        if (Array.isArray(p.blocks)) blockCount += p.blocks.length;
      }
    }
    return {
      id: r.id,
      courseId: r.courseId,
      version: r.version,
      label: r.label,
      publishedAt: r.publishedAt,
      publisherEmail: r.publisherEmail,
      publisherName: r.publisherName,
      summary: {
        moduleCount: modules.length,
        pageCount,
        blockCount,
      },
    };
  });

  res.json({ items, nextCursor });
});

router.get("/courses/:id/versions/:vid", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const vid = Array.isArray(req.params.vid) ? req.params.vid[0] : req.params.vid;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) { res.status(404).json({ error: "Course not found" }); return; }
  const [v] = await db.select().from(courseVersionsTable).where(and(eq(courseVersionsTable.id, vid), eq(courseVersionsTable.courseId, id)));
  if (!v) { res.status(404).json({ error: "Version not found" }); return; }
  res.json({ id: v.id, courseId: v.courseId, version: v.version, label: v.label, publishedAt: v.publishedAt, snapshot: v.snapshot });
});

router.post("/courses/:id/versions/:vid/restore", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const vid = Array.isArray(req.params.vid) ? req.params.vid[0] : req.params.vid;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) { res.status(404).json({ error: "Course not found" }); return; }
  const ok = await restoreCourseSnapshot({ courseId: id, userId, versionId: vid });
  if (!ok) { res.status(404).json({ error: "Version not found" }); return; }
  res.json({ ok: true });
});

// === Health ===
router.get("/courses/:id/health", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) { res.status(404).json({ error: "Course not found" }); return; }
  res.json(course.courseHealth || { score: 0, warningCount: 0, failureCount: 0, lastCheckedAt: null, checks: [], summary: "Not yet checked." });
});

const lastHealthRun = new Map<string, number>();
router.post("/courses/:id/health", requireAuth, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const last = lastHealthRun.get(id) || 0;
  if (Date.now() - last < 5000) {
    const [c] = await db.select().from(coursesTable).where(eq(coursesTable.id, id));
    res.json(c?.courseHealth || { score: 0, warningCount: 0, failureCount: 0, lastCheckedAt: null, checks: [], summary: "Debounced." });
    return;
  }
  lastHealthRun.set(id, Date.now());
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) { res.status(404).json({ error: "Course not found" }); return; }
  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, id)).orderBy(asc(modulesTable.sortOrder));
  const allContent: unknown[] = [];
  for (const m of modules) {
    const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder));
    for (const p of pages) {
      const blocks = await db.select().from(blocksTable).where(eq(blocksTable.pageId, p.id)).orderBy(asc(blocksTable.sortOrder));
      allContent.push({ module: m.title, page: p.title, blocks });
    }
  }
  const brief = course.courseBrief as Record<string, unknown>;
  const outcomes = (brief.learningOutcomes as string[]) || [];
  const report = await generateQualityReview({ courseBrief: brief, outcomes, content: allContent, userId, courseId: id });
  await recordAiUsage(userId, "health");
  const health = {
    score: (report.score as number) ?? 0,
    warningCount: (report.warningCount as number) ?? 0,
    failureCount: (report.failureCount as number) ?? 0,
    lastCheckedAt: new Date().toISOString(),
    checks: (report.checks as object[]) ?? [],
    summary: (report.summary as string) ?? "",
  };
  await db.update(coursesTable).set({ courseHealth: health }).where(eq(coursesTable.id, id));
  res.json(health);
});

export default router;
