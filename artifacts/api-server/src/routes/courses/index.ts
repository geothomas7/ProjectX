import { Router, type IRouter } from "express";
import { db, coursesTable, modulesTable, pagesTable, blocksTable, courseMessagesTable, courseVersionsTable, usersTable } from "@workspace/db";
import { eq, and, asc, desc, lt } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { generateCoursePlan, generateModuleContent, generateQualityReview, refineCoursePlan } from "../../lib/claude";
import { buildScormPackage } from "../../lib/scorm";
import { snapshotCourse, restoreCourseSnapshot } from "../../lib/snapshot";
import { publishGenerationEvent, subscribeToGenerationEvents, requestAbort, shouldAbort, clearAbort } from "../../lib/generationEvents";
import {
  enforceAiQuota,
  enforceCourseQuota,
  recordAiUsage,
  requirePro,
} from "../../lib/billing";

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

router.post("/courses", requireAuth, enforceCourseQuota, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const { prompt } = req.body;
  if (!prompt) {
    res.status(400).json({ error: "prompt is required" });
    return;
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  const plan = await generateCoursePlan({ prompt, brief: user?.orgName ? { orgName: user.orgName } : undefined, userId });
  await recordAiUsage(userId, "generate");

  const courseBrief = {
    prompt,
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
    branding: user ? { logoUrl: user.logoUrl, primaryColor: user.primaryColor, accentColor: user.accentColor, orgName: user.orgName } : undefined,
  };

  const [course] = await db.insert(coursesTable).values({
    userId,
    title: plan.title,
    description: plan.description,
    status: "planning",
    courseBrief,
    template: "professional",
    pendingClarifyingQuestion: plan.clarifyingQuestion,
    pendingClarifyingOptions: plan.clarifyingOptions,
  }).returning();

  // Seed the chat thread with the clarifying question (with chip options)
  // so the Plan page renders chips inline with the conversation, not just
  // in the top banner.
  if (plan.clarifyingQuestion) {
    await db.insert(courseMessagesTable).values({
      courseId: course.id,
      role: "assistant",
      content: plan.clarifyingQuestion,
      kind: "clarifying_question",
      options: plan.clarifyingOptions,
    });
  }

  const moduleIds: string[] = [];
  for (let i = 0; i < plan.modules.length; i++) {
    const m = plan.modules[i];
    const [mod] = await db.insert(modulesTable).values({
      courseId: course.id,
      title: m.title,
      objective: m.objective,
      sortOrder: i,
      status: "queued",
    }).returning();
    moduleIds.push(mod.id);

    for (let j = 0; j < m.pages.length; j++) {
      await db.insert(pagesTable).values({
        moduleId: mod.id,
        title: m.pages[j].title,
        sortOrder: j,
      });
    }
  }

  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, course.id)).orderBy(asc(modulesTable.sortOrder));
  const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, modules[0]?.id || "")).orderBy(asc(pagesTable.sortOrder));

  const allPages = await Promise.all(modules.map(m => db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder))));

  await snapshotCourse({ courseId: course.id, userId, label: "Initial plan" });

  res.json({
    courseId: course.id,
    title: course.title,
    description: course.description || "",
    estimatedDurationMinutes: plan.estimatedDurationMinutes,
    learningOutcomes: plan.learningOutcomes,
    modules: modules.map((m, i) => ({
      id: m.id,
      title: m.title,
      objective: m.objective || "",
      pages: (allPages[i] || []).map(p => ({ id: p.id, title: p.title, description: "" })),
    })),
    assessment: plan.assessment,
    recommendedTone: plan.recommendedTone,
    inferredAudienceLevel: plan.inferredAudienceLevel,
    inferredCourseLength: plan.inferredCourseLength,
    inferredStyle: plan.inferredStyle,
    clarifyingQuestion: plan.clarifyingQuestion,
    clarifyingOptions: plan.clarifyingOptions,
  });
});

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

router.post("/courses/:id/generate", requireAuth, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }

  const { tone } = req.body;

  await db.update(coursesTable).set({ status: "generating" }).where(eq(coursesTable.id, id));

  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, id)).orderBy(asc(modulesTable.sortOrder));

  const brief = course.courseBrief as Record<string, unknown>;
  const outcomes = (brief.learningOutcomes as string[]) || [];
  const audienceLevel = (brief.audienceLevel as string) || "beginner";

  res.json({
    courseId: id,
    status: "generating",
    totalModules: modules.length,
    completedModules: 0,
  });

  // Clear any stale abort flag from a previous cancelled run.
  clearAbort(id);

  setImmediate(async () => {
    for (const mod of modules) {
      // Check for cancellation before starting each new module.
      if (shouldAbort(id)) {
        clearAbort(id);
        await db.update(coursesTable).set({ status: "planning" }).where(eq(coursesTable.id, id));
        publishGenerationEvent(id, { type: "cancelled" });
        return;
      }

      try {
        await db.update(modulesTable).set({ status: "generating" }).where(eq(modulesTable.id, mod.id));
        publishGenerationEvent(id, { type: "module-update", moduleId: mod.id, status: "generating" });
        const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, mod.id)).orderBy(asc(pagesTable.sortOrder));
        const result = await generateModuleContent({
          courseBrief: brief,
          module: { title: mod.title, objective: mod.objective || "", pages: pages.map(p => p.title) },
          outcomes,
          audienceLevel,
          tone: tone || "professional",
          userId,
          courseId: id,
        });
        const generatedPages = result.pages;
        if (result.clarifyingQuestion) {
          await db.update(coursesTable)
            .set({
              pendingClarifyingQuestion: result.clarifyingQuestion,
              pendingClarifyingOptions: result.clarifyingOptions,
            })
            .where(eq(coursesTable.id, id));
          await db.insert(courseMessagesTable).values({
            courseId: id,
            role: "assistant",
            content: result.clarifyingQuestion,
            kind: "clarifying_question",
            options: result.clarifyingOptions,
          });
          publishGenerationEvent(id, {
            type: "clarifying-question",
            question: result.clarifyingQuestion,
            options: result.clarifyingOptions,
          });
        }

        for (let pi = 0; pi < generatedPages.length; pi++) {
          const genPage = generatedPages[pi];
          const matchingPage = pages.find(p => p.title === genPage.title) || pages[pi];
          if (!matchingPage) continue;
          // Emit per-page progress before writing blocks so the UI updates immediately.
          // Use the planned page count (pages.length) as the denominator so the
          // X/Y fraction stays stable even when the model over/under-returns pages.
          publishGenerationEvent(id, {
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
        publishGenerationEvent(id, { type: "module-update", moduleId: mod.id, status: "ready" });
      } catch (err) {
        await db.update(modulesTable).set({ status: "queued" }).where(eq(modulesTable.id, mod.id));
        publishGenerationEvent(id, { type: "module-update", moduleId: mod.id, status: "queued" });
      }
    }
    // Check abort one final time: user may have cancelled while the last module was generating.
    if (shouldAbort(id)) {
      clearAbort(id);
      await db.update(coursesTable).set({ status: "planning" }).where(eq(coursesTable.id, id));
      publishGenerationEvent(id, { type: "cancelled" });
      return;
    }
    await db.update(coursesTable).set({ status: "review" }).where(eq(coursesTable.id, id));
    await snapshotCourse({ courseId: id, userId, label: "Modules generated" });
    publishGenerationEvent(id, { type: "complete" });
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

  const refined = await refineCoursePlan({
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

  if (!refined.clarifyingQuestion) {
    // Apply changes: update title/description, learningOutcomes in brief, replace modules/pages.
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
  }

  await db.insert(courseMessagesTable).values({
    courseId: id,
    role: "assistant",
    content: refined.clarifyingQuestion ?? refined.assistantMessage,
    kind: refined.clarifyingQuestion ? "clarifying_question" : "chat",
    options: refined.clarifyingQuestion ? refined.clarifyingOptions : null,
  });
  if (refined.clarifyingQuestion) {
    await db.update(coursesTable)
      .set({
        pendingClarifyingQuestion: refined.clarifyingQuestion,
        pendingClarifyingOptions: refined.clarifyingOptions,
      })
      .where(eq(coursesTable.id, id));
  } else {
    await db.update(coursesTable)
      .set({ pendingClarifyingQuestion: null, pendingClarifyingOptions: null })
      .where(eq(coursesTable.id, id));
  }

  res.json({
    ok: true,
    assistantMessage: refined.assistantMessage,
    clarifyingQuestion: refined.clarifyingQuestion,
    clarifyingOptions: refined.clarifyingOptions,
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
