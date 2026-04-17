import { Router, type IRouter } from "express";
import { db, pagesTable, modulesTable, coursesTable } from "@workspace/db";
import { eq, and, asc } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";

const router: IRouter = Router();
type AuthReq = typeof import("express").request & { userId: string };

router.post("/courses/:courseId/modules/:moduleId/pages", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const moduleId = Array.isArray(req.params.moduleId) ? req.params.moduleId[0] : req.params.moduleId;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, courseId), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const { title, sortOrder } = req.body;
  if (!title) {
    res.status(400).json({ error: "title is required" });
    return;
  }
  const [page] = await db.insert(pagesTable).values({ moduleId, title, sortOrder: sortOrder ?? 0 }).returning();
  res.json({ id: page.id, moduleId: page.moduleId, title: page.title, sortOrder: page.sortOrder, createdAt: page.createdAt });
});

router.patch("/courses/:courseId/modules/:moduleId/pages/:pageId", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const pageId = Array.isArray(req.params.pageId) ? req.params.pageId[0] : req.params.pageId;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, courseId), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const { title, sortOrder } = req.body;
  const updateData: Record<string, unknown> = {};
  if (title !== undefined) updateData.title = title;
  if (sortOrder !== undefined) updateData.sortOrder = sortOrder;
  const [page] = await db.update(pagesTable).set(updateData).where(eq(pagesTable.id, pageId)).returning();
  if (!page) {
    res.status(404).json({ error: "Page not found" });
    return;
  }
  res.json({ id: page.id, moduleId: page.moduleId, title: page.title, sortOrder: page.sortOrder, createdAt: page.createdAt });
});

router.delete("/courses/:courseId/modules/:moduleId/pages/:pageId", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const pageId = Array.isArray(req.params.pageId) ? req.params.pageId[0] : req.params.pageId;
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, courseId), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  await db.delete(pagesTable).where(eq(pagesTable.id, pageId));
  res.sendStatus(204);
});

export default router;
