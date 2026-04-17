import { Router, type IRouter } from "express";
import { db, pagesTable, modulesTable, coursesTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { scheduleSnapshot } from "../../lib/snapshot";

const router: IRouter = Router();
type AuthReq = typeof import("express").request & { userId: string };

async function verifyModuleOwnership(userId: string, courseId: string, moduleId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: modulesTable.id })
    .from(modulesTable)
    .innerJoin(coursesTable, eq(coursesTable.id, modulesTable.courseId))
    .where(
      and(
        eq(modulesTable.id, moduleId),
        eq(modulesTable.courseId, courseId),
        eq(coursesTable.userId, userId),
      ),
    );
  return !!row;
}

async function verifyPageOwnership(userId: string, courseId: string, moduleId: string, pageId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: pagesTable.id })
    .from(pagesTable)
    .innerJoin(modulesTable, eq(modulesTable.id, pagesTable.moduleId))
    .innerJoin(coursesTable, eq(coursesTable.id, modulesTable.courseId))
    .where(
      and(
        eq(pagesTable.id, pageId),
        eq(pagesTable.moduleId, moduleId),
        eq(modulesTable.courseId, courseId),
        eq(coursesTable.userId, userId),
      ),
    );
  return !!row;
}

router.post("/courses/:courseId/modules/:moduleId/pages", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const moduleId = Array.isArray(req.params.moduleId) ? req.params.moduleId[0] : req.params.moduleId;
  if (!(await verifyModuleOwnership(userId, courseId, moduleId))) {
    res.status(404).json({ error: "Module not found" });
    return;
  }
  const { title, sortOrder } = req.body;
  if (!title) {
    res.status(400).json({ error: "title is required" });
    return;
  }
  const [page] = await db.insert(pagesTable).values({ moduleId, title, sortOrder: sortOrder ?? 0 }).returning();
  scheduleSnapshot({ courseId, userId, label: "Page added" });
  res.json({ id: page.id, moduleId: page.moduleId, title: page.title, sortOrder: page.sortOrder, createdAt: page.createdAt });
});

router.patch("/courses/:courseId/modules/:moduleId/pages/:pageId", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const moduleId = Array.isArray(req.params.moduleId) ? req.params.moduleId[0] : req.params.moduleId;
  const pageId = Array.isArray(req.params.pageId) ? req.params.pageId[0] : req.params.pageId;
  if (!(await verifyPageOwnership(userId, courseId, moduleId, pageId))) {
    res.status(404).json({ error: "Page not found" });
    return;
  }
  const { title, sortOrder } = req.body;
  const updateData: Record<string, unknown> = {};
  if (title !== undefined) updateData.title = title;
  if (sortOrder !== undefined) updateData.sortOrder = sortOrder;
  const [page] = await db.update(pagesTable).set(updateData).where(eq(pagesTable.id, pageId)).returning();
  scheduleSnapshot({ courseId, userId, label: "Page renamed" });
  res.json({ id: page.id, moduleId: page.moduleId, title: page.title, sortOrder: page.sortOrder, createdAt: page.createdAt });
});

router.delete("/courses/:courseId/modules/:moduleId/pages/:pageId", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const courseId = Array.isArray(req.params.courseId) ? req.params.courseId[0] : req.params.courseId;
  const moduleId = Array.isArray(req.params.moduleId) ? req.params.moduleId[0] : req.params.moduleId;
  const pageId = Array.isArray(req.params.pageId) ? req.params.pageId[0] : req.params.pageId;
  if (!(await verifyPageOwnership(userId, courseId, moduleId, pageId))) {
    res.status(404).json({ error: "Page not found" });
    return;
  }
  await db.delete(pagesTable).where(eq(pagesTable.id, pageId));
  scheduleSnapshot({ courseId, userId, label: "Page deleted" });
  res.sendStatus(204);
});

export default router;
