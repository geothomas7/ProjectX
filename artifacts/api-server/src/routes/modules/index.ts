import { Router, type IRouter } from "express";
import { db, modulesTable, pagesTable, coursesTable } from "@workspace/db";
import { eq, and, asc } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { scheduleSnapshot } from "../../lib/snapshot";

const router: IRouter = Router();
type AuthReq = typeof import("express").request & { userId: string };

router.get("/courses/:courseId/modules", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, courseId), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, courseId)).orderBy(asc(modulesTable.sortOrder));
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
  res.json(modulesWithPages);
});

router.post("/courses/:courseId/modules", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, courseId), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const { title, objective, sortOrder } = req.body;
  if (!title) {
    res.status(400).json({ error: "title is required" });
    return;
  }
  const [mod] = await db.insert(modulesTable).values({ courseId, title, objective, sortOrder: sortOrder ?? 0, status: "queued" }).returning();
  scheduleSnapshot({ courseId, userId, label: "Module added" });
  res.json({ id: mod.id, courseId: mod.courseId, title: mod.title, objective: mod.objective, sortOrder: mod.sortOrder, status: mod.status, createdAt: mod.createdAt });
});

router.patch("/courses/:courseId/modules/:moduleId", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const moduleId = Array.isArray(req.params.moduleId) ? req.params.moduleId[0] : req.params.moduleId;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, courseId), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const { title, objective, sortOrder, status } = req.body;
  const updateData: Record<string, unknown> = {};
  if (title !== undefined) updateData.title = title;
  if (objective !== undefined) updateData.objective = objective;
  if (sortOrder !== undefined) updateData.sortOrder = sortOrder;
  if (status !== undefined) updateData.status = status;
  const [mod] = await db.update(modulesTable).set(updateData).where(and(eq(modulesTable.id, moduleId), eq(modulesTable.courseId, courseId))).returning();
  if (!mod) {
    res.status(404).json({ error: "Module not found" });
    return;
  }
  scheduleSnapshot({ courseId, userId, label: "Module updated" });
  res.json({ id: mod.id, courseId: mod.courseId, title: mod.title, objective: mod.objective, sortOrder: mod.sortOrder, status: mod.status, createdAt: mod.createdAt });
});

router.delete("/courses/:courseId/modules/:moduleId", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const moduleId = Array.isArray(req.params.moduleId) ? req.params.moduleId[0] : req.params.moduleId;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, courseId), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  await db.delete(modulesTable).where(and(eq(modulesTable.id, moduleId), eq(modulesTable.courseId, courseId)));
  scheduleSnapshot({ courseId, userId, label: "Module deleted" });
  res.sendStatus(204);
});

export default router;
