import { Router, type IRouter, type Request, type Response } from "express";
import OpenAI from "openai";
import { randomUUID } from "crypto";
import { eq, and } from "drizzle-orm";
import { db, coursesTable } from "@workspace/db";
import { objectStorageClient, ObjectStorageService } from "../lib/objectStorage";
import { setObjectAclPolicy } from "../lib/objectAcl";
import { requireAuth } from "../lib/auth";
import { enforceAiQuota, recordAiUsage } from "../lib/billing";

const router: IRouter = Router();
const storage = new ObjectStorageService();

let _openai: OpenAI | null = null;
function getClient(): OpenAI {
  if (_openai) return _openai;
  const baseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const apiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (!baseURL || !apiKey) {
    throw new Error("OpenAI integration not configured");
  }
  _openai = new OpenAI({ baseURL, apiKey });
  return _openai;
}

router.post("/images/generate", requireAuth, enforceAiQuota, async (req: Request, res: Response) => {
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
  // Owner-only: only the course owner can spend quota / store images for it.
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
    const client = getClient();
    const result = await client.images.generate({
      model: "gpt-image-1",
      prompt,
      size: sz,
      n: 1,
    });
    const b64 = result.data?.[0]?.b64_json;
    if (!b64) {
      res.status(502).json({ error: "Image generation returned no data" });
      return;
    }
    const buffer = Buffer.from(b64, "base64");

    // Same path scheme as user uploads so reads/exports are uniform.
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
    await recordAiUsage(userId, "image_generate").catch(() => {});

    res.json({ src: `/api/objects/${objectId}`, prompt });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log?.error?.({ err }, "image generation failed");
    res.status(500).json({ error: msg || "Image generation failed" });
  }
});

export default router;
