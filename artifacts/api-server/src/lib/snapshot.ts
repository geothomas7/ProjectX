import { db, coursesTable, modulesTable, pagesTable, blocksTable, courseVersionsTable } from "@workspace/db";
import { eq, asc, desc } from "drizzle-orm";

const pendingSnapshots = new Map<string, NodeJS.Timeout>();
const lastSnapshot = new Map<string, number>();

export function scheduleSnapshot(opts: { courseId: string; userId: string; label: string; debounceMs?: number }): void {
  const debounce = opts.debounceMs ?? 30000;
  const key = opts.courseId;
  const existing = pendingSnapshots.get(key);
  if (existing) clearTimeout(existing);
  const last = lastSnapshot.get(key) || 0;
  const delay = Math.max(2000, debounce - (Date.now() - last));
  const t = setTimeout(async () => {
    pendingSnapshots.delete(key);
    lastSnapshot.set(key, Date.now());
    try { await snapshotCourse({ courseId: opts.courseId, userId: opts.userId, label: opts.label }); } catch { /* swallow */ }
  }, delay);
  pendingSnapshots.set(key, t);
}

export async function snapshotCourse(opts: {
  courseId: string;
  userId: string;
  label: string;
}): Promise<void> {
  const [course] = await db.select().from(coursesTable).where(eq(coursesTable.id, opts.courseId));
  if (!course) return;

  const modules = await db.select().from(modulesTable).where(eq(modulesTable.courseId, opts.courseId)).orderBy(asc(modulesTable.sortOrder));
  const fullModules = await Promise.all(modules.map(async (m) => {
    const pages = await db.select().from(pagesTable).where(eq(pagesTable.moduleId, m.id)).orderBy(asc(pagesTable.sortOrder));
    const pagesWithBlocks = await Promise.all(pages.map(async (p) => {
      const blocks = await db.select().from(blocksTable).where(eq(blocksTable.pageId, p.id)).orderBy(asc(blocksTable.sortOrder));
      return { ...p, blocks };
    }));
    return { ...m, pages: pagesWithBlocks };
  }));

  const [latest] = await db.select({ version: courseVersionsTable.version })
    .from(courseVersionsTable)
    .where(eq(courseVersionsTable.courseId, opts.courseId))
    .orderBy(desc(courseVersionsTable.version))
    .limit(1);
  const nextVersion = (latest?.version ?? 0) + 1;

  await db.insert(courseVersionsTable).values({
    courseId: opts.courseId,
    version: nextVersion,
    label: opts.label,
    snapshot: { course, modules: fullModules } as unknown as object,
    publishedBy: opts.userId,
  });
}

export async function restoreCourseSnapshot(opts: {
  courseId: string;
  userId: string;
  versionId: string;
}): Promise<boolean> {
  const [version] = await db.select().from(courseVersionsTable).where(eq(courseVersionsTable.id, opts.versionId));
  if (!version || version.courseId !== opts.courseId) return false;

  await snapshotCourse({ courseId: opts.courseId, userId: opts.userId, label: "Auto-snapshot before restore" });

  const snap = version.snapshot as { course: { title: string; description: string | null; courseBrief: unknown; template: string }; modules: Array<{ title: string; objective: string | null; sortOrder: number; status: string; pages: Array<{ title: string; sortOrder: number; blocks: Array<{ type: string; content: unknown; sortOrder: number }> }> }> };

  await db.update(coursesTable).set({
    title: snap.course.title,
    description: snap.course.description,
    courseBrief: snap.course.courseBrief as object,
    template: snap.course.template,
  }).where(eq(coursesTable.id, opts.courseId));

  await db.delete(modulesTable).where(eq(modulesTable.courseId, opts.courseId));

  for (const m of snap.modules) {
    const [createdMod] = await db.insert(modulesTable).values({
      courseId: opts.courseId,
      title: m.title,
      objective: m.objective,
      sortOrder: m.sortOrder,
      status: m.status,
    }).returning();
    for (const p of m.pages) {
      const [createdPage] = await db.insert(pagesTable).values({
        moduleId: createdMod.id,
        title: p.title,
        sortOrder: p.sortOrder,
      }).returning();
      for (const b of p.blocks) {
        await db.insert(blocksTable).values({
          pageId: createdPage.id,
          type: b.type,
          content: b.content as object,
          sortOrder: b.sortOrder,
        });
      }
    }
  }
  return true;
}
