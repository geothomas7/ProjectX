import { Router, type IRouter } from "express";
import { db, coursesTable, modulesTable, pagesTable, blocksTable } from "@workspace/db";
import { eq, and, asc } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { generateCoursePlan, generateModuleContent, generateQualityReview } from "../../lib/claude";
import { buildScormPackage } from "../../lib/scorm";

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
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    publishedAt: c.publishedAt,
  })));
});

router.post("/courses", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const { prompt, audienceLevel, courseLength } = req.body;
  if (!prompt || !audienceLevel || !courseLength) {
    res.status(400).json({ error: "prompt, audienceLevel, and courseLength are required" });
    return;
  }

  const plan = await generateCoursePlan({ prompt, audienceLevel, courseLength });

  const courseBrief = {
    prompt,
    audienceLevel,
    courseLength,
    title: plan.title,
    description: plan.description,
    estimatedDurationMinutes: plan.estimatedDurationMinutes,
    learningOutcomes: plan.learningOutcomes,
    assessment: plan.assessment,
    recommendedTone: plan.recommendedTone,
    audience: plan.audience,
  };

  const [course] = await db.insert(coursesTable).values({
    userId,
    title: plan.title,
    description: plan.description,
    status: "planning",
    courseBrief,
    template: "professional",
  }).returning();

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
    userId: course.userId,
    title: course.title,
    description: course.description,
    status: course.status,
    template: course.template,
    courseBrief: course.courseBrief,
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
  res.json({
    id: updated.id,
    userId: updated.userId,
    title: updated.title,
    description: updated.description,
    status: updated.status,
    template: updated.template,
    courseBrief: updated.courseBrief,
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

router.post("/courses/:id/generate", requireAuth, async (req, res): Promise<void> => {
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

  setImmediate(async () => {
    for (const mod of modules) {
      try {
        await db.update(modulesTable).set({ status: "generating" }).where(eq(modulesTable.id, mod.id));
        const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, mod.id)).orderBy(asc(pagesTable.sortOrder));
        const generatedPages = await generateModuleContent({
          courseBrief: brief,
          module: { title: mod.title, objective: mod.objective || "", pages: pages.map(p => p.title) },
          outcomes,
          audienceLevel,
          tone: tone || "professional",
        });

        for (const genPage of generatedPages) {
          const matchingPage = pages.find(p => p.title === genPage.title) || pages[generatedPages.indexOf(genPage)];
          if (!matchingPage) continue;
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
      } catch (err) {
        await db.update(modulesTable).set({ status: "queued" }).where(eq(modulesTable.id, mod.id));
      }
    }
    await db.update(coursesTable).set({ status: "review" }).where(eq(coursesTable.id, id));
  });
});

router.post("/courses/:id/review", requireAuth, async (req, res): Promise<void> => {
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
  const report = await generateQualityReview({ courseBrief: brief, outcomes, content: allContent });
  res.json(report);
});

router.get("/courses/:id/export-scorm", requireAuth, async (req, res): Promise<void> => {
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

export default router;
