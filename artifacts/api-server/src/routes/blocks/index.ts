import { Router, type IRouter } from "express";
import { db, blocksTable, pagesTable, modulesTable, coursesTable } from "@workspace/db";
import { eq, and, asc, gte, gt, lt, sql } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";
import { scheduleSnapshot } from "../../lib/snapshot";
import { rewriteBlock } from "../../lib/claude";
import { enforceAiQuota, recordAiUsage } from "../../lib/billing";
import { denseReorder, resolveDestinationIndex } from "../../lib/blocks/reorder";

const router: IRouter = Router();
type AuthReq = typeof import("express").request & { userId: string };

async function verifyPageAccess(userId: string, pageId: string): Promise<{ ok: boolean; courseId?: string }> {
  const [page] = await db.select().from(pagesTable).where(eq(pagesTable.id, pageId));
  if (!page) return { ok: false };
  const [mod] = await db.select().from(modulesTable).where(eq(modulesTable.id, page.moduleId));
  if (!mod) return { ok: false };
  const [course] = await db.select().from(coursesTable).where(and(eq(coursesTable.id, mod.courseId), eq(coursesTable.userId, userId)));
  return { ok: !!course, courseId: course?.id };
}

router.get("/pages/:pageId/blocks", async (req, res): Promise<void> => {
  const pageId = Array.isArray(req.params.pageId) ? req.params.pageId[0] : req.params.pageId;
  const [page] = await db.select().from(pagesTable).where(eq(pagesTable.id, pageId));
  if (!page) {
    res.status(404).json({ error: "Page not found" });
    return;
  }
  const blocks = await db.select().from(blocksTable).where(eq(blocksTable.pageId, pageId)).orderBy(asc(blocksTable.sortOrder));
  res.json(blocks.map(b => ({
    id: b.id,
    pageId: b.pageId,
    type: b.type,
    content: b.content,
    sortOrder: b.sortOrder,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  })));
});

router.post("/pages/:pageId/blocks", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const pageId = Array.isArray(req.params.pageId) ? req.params.pageId[0] : req.params.pageId;
  const access = await verifyPageAccess(userId, pageId); const hasAccess = access.ok;
  if (!hasAccess) {
    res.status(404).json({ error: "Page not found" });
    return;
  }
  const { type, content, sortOrder } = req.body;
  if (!type || content == null) {
    res.status(400).json({ error: "type and content are required" });
    return;
  }
  const insertAt = sortOrder ?? 0;
  if (insertAt >= 0) {
    await db.update(blocksTable)
      .set({ sortOrder: sql`${blocksTable.sortOrder} + 1` })
      .where(and(eq(blocksTable.pageId, pageId), gte(blocksTable.sortOrder, insertAt)));
  }
  const [block] = await db.insert(blocksTable).values({ pageId, type, content, sortOrder: insertAt }).returning();
  if (access.courseId) scheduleSnapshot({ courseId: access.courseId, userId, label: "Block added" });
  res.json({ id: block.id, pageId: block.pageId, type: block.type, content: block.content, sortOrder: block.sortOrder, createdAt: block.createdAt, updatedAt: block.updatedAt });
});

router.patch("/blocks/:blockId", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const blockId = Array.isArray(req.params.blockId) ? req.params.blockId[0] : req.params.blockId;
  const [block] = await db.select().from(blocksTable).where(eq(blocksTable.id, blockId));
  if (!block) {
    res.status(404).json({ error: "Block not found" });
    return;
  }
  const access = await verifyPageAccess(userId, block.pageId); const hasAccess = access.ok;
  if (!hasAccess) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const { content } = req.body;
  if (content == null) {
    res.status(400).json({ error: "content is required" });
    return;
  }
  // Accessibility gate for image blocks: src present requires either alt text
  // or an explicit decorative=true flag.
  if (block.type === "image" && content && typeof content === "object") {
    const c = content as Record<string, unknown>;
    const src = typeof c.src === "string" ? c.src.trim() : "";
    const alt = typeof c.alt === "string" ? c.alt.trim() : "";
    const decorative = c.decorative === true;
    if (src && !alt && !decorative) {
      res.status(400).json({
        error: "Alt text is required for images. Provide `alt` or mark the image as `decorative: true`.",
      });
      return;
    }
  }
  const [updated] = await db.update(blocksTable).set({ content }).where(eq(blocksTable.id, blockId)).returning();
  if (access.courseId) scheduleSnapshot({ courseId: access.courseId, userId, label: "Block edited" });
  res.json({ id: updated.id, pageId: updated.pageId, type: updated.type, content: updated.content, sortOrder: updated.sortOrder, createdAt: updated.createdAt, updatedAt: updated.updatedAt });
});

router.delete("/blocks/:blockId", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const blockId = Array.isArray(req.params.blockId) ? req.params.blockId[0] : req.params.blockId;
  const [block] = await db.select().from(blocksTable).where(eq(blocksTable.id, blockId));
  if (!block) {
    res.status(404).json({ error: "Block not found" });
    return;
  }
  const access = await verifyPageAccess(userId, block.pageId); const hasAccess = access.ok;
  if (!hasAccess) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  await db.delete(blocksTable).where(eq(blocksTable.id, blockId));
  if (access.courseId) scheduleSnapshot({ courseId: access.courseId, userId, label: "Block deleted" });
  res.sendStatus(204);
});

router.post("/blocks/:blockId/move", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const blockId = Array.isArray(req.params.blockId) ? req.params.blockId[0] : req.params.blockId;
  const [block] = await db.select().from(blocksTable).where(eq(blocksTable.id, blockId));
  if (!block) {
    res.status(404).json({ error: "Block not found" });
    return;
  }
  const access = await verifyPageAccess(userId, block.pageId); const hasAccess = access.ok;
  if (!hasAccess) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const { direction, targetIndex } = req.body as { direction?: "up" | "down"; targetIndex?: number };

  // Validate: exactly one of `direction` or `targetIndex` must be provided.
  const hasDirection = direction === "up" || direction === "down";
  const hasTargetIndex = typeof targetIndex === "number" && Number.isFinite(targetIndex);
  if (hasDirection === hasTargetIndex) {
    res.status(400).json({ error: "Provide exactly one of `direction` or `targetIndex`." });
    return;
  }

  // All read+write happens inside a single transaction. Both branches compute
  // the desired final order and densely renumber every block (0..n-1) so that
  // concurrent reorders cannot leave duplicate or sparse sort_order values.
  await db.transaction(async (tx) => {
    // SELECT ... FOR UPDATE the entire page's blocks so concurrent
    // /move requests serialize on this page. Without the row lock,
    // two READ COMMITTED txns can read the same `allBlocks` snapshot
    // and produce duplicate sort_order values (regression caught by
    // src/integration/blockReorderConcurrency.integration.test.ts).
    const allBlocks = await tx.select().from(blocksTable)
      .where(eq(blocksTable.pageId, block.pageId))
      .orderBy(asc(blocksTable.sortOrder))
      .for("update");
    // Pure index-math is delegated to lib/blocks/reorder so the dense
    // 0..n-1 invariant is unit-tested independently of the DB layer
    // (regression for Task #14 — concurrent reorders must never leave
    // duplicate or sparse sort_order values).
    const dest = resolveDestinationIndex({
      blocks: allBlocks.map((b) => ({ id: b.id, sortOrder: b.sortOrder })),
      blockId,
      direction: hasDirection ? direction : undefined,
      targetIndex: hasTargetIndex ? (targetIndex as number) : undefined,
    });
    if (dest === null) return;
    const updates = denseReorder(
      allBlocks.map((b) => ({ id: b.id, sortOrder: b.sortOrder })),
      blockId,
      dest,
    );
    for (const u of updates) {
      await tx.update(blocksTable).set({ sortOrder: u.sortOrder }).where(eq(blocksTable.id, u.id));
    }
  });

  if (access.courseId) scheduleSnapshot({ courseId: access.courseId, userId, label: "Block reordered" });
  res.json({ ok: true });
});

/**
 * AI rewrite for a single block. Routed to the cheap/small model via the
 * gateway (see TASK_TYPE_RULES["block.rewrite"]). The model returns a new
 * `content` JSON object with the same shape as the existing block.
 */
router.post("/blocks/:blockId/rewrite", requireAuth, enforceAiQuota, async (req, res): Promise<void> => {
  const userId = (req as unknown as AuthReq).userId;
  const blockId = Array.isArray(req.params.blockId) ? req.params.blockId[0] : req.params.blockId;
  const [block] = await db.select().from(blocksTable).where(eq(blocksTable.id, blockId));
  if (!block) {
    res.status(404).json({ error: "Block not found" });
    return;
  }
  const access = await verifyPageAccess(userId, block.pageId);
  if (!access.ok) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const { instruction } = req.body;
  if (!instruction || typeof instruction !== "string") {
    res.status(400).json({ error: "instruction is required" });
    return;
  }
  try {
    const result = await rewriteBlock({
      block: { type: block.type, content: block.content as Record<string, unknown> },
      instruction,
      userId,
      courseId: access.courseId,
    });
    await recordAiUsage(userId, "generate");

    // The model may, instead of producing a rewrite, ask a clarifying
    // question. In that case we don't mutate the block — the caller
    // displays the chips and re-fires `rewrite` with the chosen answer
    // appended to the original instruction.
    if (result.kind === "clarifying_question") {
      res.json({
        kind: "clarifying_question",
        question: result.question,
        options: result.options,
      });
      return;
    }

    const [updated] = await db.update(blocksTable).set({ content: result.content }).where(eq(blocksTable.id, blockId)).returning();
    if (access.courseId) scheduleSnapshot({ courseId: access.courseId, userId, label: "Block rewritten by AI" });
    res.json({
      kind: "result",
      block: {
        id: updated.id,
        pageId: updated.pageId,
        type: updated.type,
        content: updated.content,
        sortOrder: updated.sortOrder,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
      },
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "AI rewrite failed" });
  }
});

export default router;
