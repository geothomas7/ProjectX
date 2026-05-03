import { Router, type IRouter, type Request, type Response } from "express";
import { randomUUID } from "crypto";
import { eq, and } from "drizzle-orm";
import { db, coursesTable } from "@workspace/db";
import { objectStorageClient, ObjectStorageService } from "../lib/objectStorage";
import { setObjectAclPolicy } from "../lib/objectAcl";
import { requireAuth } from "../lib/auth";
import { enforceAiQuota, recordAiUsage } from "../lib/billing";
import { runImageTask } from "../lib/agent/imageClient";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const storage = new ObjectStorageService();

/**
 * POST /api/images/generate (Task #82).
 *
 * Thin wrapper around Agent X's POST /v1/images/generate: the gateway
 * runs all safety + provider work and returns base64 PNG bytes; api-
 * server stores them with the existing uploads/<uuid> path scheme and
 * sets per-user ACL. Refusals are forwarded as 200 + structured
 * `{ blocked, reason, userMessage }` so the editor can render the safe
 * refusal copy without treating it as a generic 500.
 */
router.post(
  "/images/generate",
  requireAuth,
  enforceAiQuota,
  async (req: Request, res: Response): Promise<void> => {
    const userId = (req as Request & { userId: string }).userId;
    const { prompt, size, courseId } = req.body ?? {};
    if (typeof prompt !== "string" || prompt.trim().length < 3) {
      res.status(400).json({ error: "Prompt must be at least 3 characters." });
      return;
    }
    if (prompt.length > 1000) {
      res.status(400).json({ error: "Prompt must be at most 1000 characters." });
      return;
    }
    if (typeof courseId !== "string" || !courseId) {
      res.status(400).json({ error: "courseId is required" });
      return;
    }
    const [course] = await db
      .select()
      .from(coursesTable)
      .where(and(eq(coursesTable.id, courseId), eq(coursesTable.userId, userId)));
    if (!course) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const sz: "1024x1024" | "1024x1536" | "1536x1024" =
      size === "1024x1536" || size === "1536x1024" ? size : "1024x1024";

    try {
      const result = await runImageTask({ userId, courseId, prompt, size: sz });
      if (result.blocked) {
        res.status(200).json({
          blocked: true,
          reason: result.reason,
          userMessage: result.userMessage,
        });
        return;
      }
      const first = result.images?.[0];
      if (!first?.b64) {
        res.status(502).json({ error: "Image generation returned no data" });
        return;
      }
      const buffer = Buffer.from(first.b64, "base64");
      const uuid = randomUUID();
      const objectId = `uploads/${uuid}`;
      const privateDir = storage.getPrivateObjectDir();
      const fullPath = `${privateDir.replace(/\/+$/, "")}/${objectId}`;
      const parts = fullPath.replace(/^\//, "").split("/");
      const bucketName = parts[0];
      const objectName = parts.slice(1).join("/");
      const bucket = objectStorageClient.bucket(bucketName);
      const file = bucket.file(objectName);
      await file.save(buffer, {
        contentType: "image/png",
        resumable: false,
        metadata: { contentType: "image/png" },
      });
      await setObjectAclPolicy(file, { owner: userId, visibility: "private" });
      await recordAiUsage(userId, "generate").catch(() => {});

      res.json({ blocked: false, src: `/api/objects/${objectId}`, prompt });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error({ err }, "image generation failed");
      res.status(502).json({ error: msg || "Image generation failed" });
    }
  },
);

export default router;
