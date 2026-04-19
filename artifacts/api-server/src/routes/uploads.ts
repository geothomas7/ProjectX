import { Router, type IRouter, type Request, type Response } from "express";
import { Readable } from "stream";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";
import { ObjectPermission, setObjectAclPolicy } from "../lib/objectAcl";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();
const storage = new ObjectStorageService();

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);

router.post("/uploads/url", requireAuth, async (req: Request, res: Response) => {
  const { contentType, size } = req.body ?? {};
  if (typeof contentType !== "string" || !ALLOWED.has(contentType.toLowerCase())) {
    res.status(400).json({ error: "Unsupported content type. Use PNG, JPEG, WebP, or GIF." });
    return;
  }
  if (typeof size !== "number" || size <= 0 || size > MAX_BYTES) {
    res.status(400).json({ error: `File size must be between 1 byte and ${MAX_BYTES} bytes.` });
    return;
  }
  try {
    const uploadURL = await storage.getObjectEntityUploadURL();
    const u = new URL(uploadURL);
    const m = u.pathname.match(/\/uploads\/([^/]+)$/);
    if (!m) {
      res.status(500).json({ error: "Could not derive object id from upload URL" });
      return;
    }
    const objectId = m[1];
    const src = `/api/objects/${objectId}`;
    res.json({ uploadURL, src });
  } catch (err) {
    req.log?.error?.({ err }, "uploads/url failed");
    res.status(500).json({ error: "Failed to generate upload URL" });
  }
});

// Called by the client after a successful PUT to the signed URL so we can
// assign ACL ownership + verify the actual uploaded bytes match our limits.
router.post("/uploads/finalize", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as Request & { userId: string }).userId;
  const { src } = req.body ?? {};
  if (typeof src !== "string" || !/^\/api\/objects\/[A-Za-z0-9_-]+$/.test(src)) {
    res.status(400).json({ error: "Invalid src" });
    return;
  }
  const id = src.replace(/^\/api\/objects\//, "");
  try {
    const file = await storage.getObjectEntityFile(`/objects/${id}`);
    const [metadata] = await file.getMetadata();
    const sizeNum = Number(metadata.size ?? 0);
    const ct = (metadata.contentType as string | undefined)?.toLowerCase() ?? "";
    if (sizeNum <= 0 || sizeNum > MAX_BYTES) {
      await file.delete().catch(() => {});
      res.status(400).json({ error: `Uploaded file size ${sizeNum} bytes exceeds limit ${MAX_BYTES}.` });
      return;
    }
    if (!ALLOWED.has(ct)) {
      await file.delete().catch(() => {});
      res.status(400).json({ error: `Uploaded content-type "${ct}" is not allowed.` });
      return;
    }
    await setObjectAclPolicy(file, { owner: userId, visibility: "private" });
    res.json({ src, ok: true });
  } catch (err) {
    if (err instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Upload not found. PUT may have failed." });
      return;
    }
    req.log?.error?.({ err }, "uploads/finalize failed");
    res.status(500).json({ error: "Failed to finalize upload" });
  }
});

router.get("/objects/:id", requireAuth, async (req: Request, res: Response) => {
  const id = req.params.id;
  const userId = (req as Request & { userId?: string }).userId;
  try {
    const file = await storage.getObjectEntityFile(`/objects/${id}`);
    const allowed = await storage.canAccessObjectEntity({
      userId,
      objectFile: file,
      requestedPermission: ObjectPermission.READ,
    });
    if (!allowed) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const [metadata] = await file.getMetadata();
    res.setHeader(
      "Content-Type",
      (metadata.contentType as string) || "application/octet-stream",
    );
    res.setHeader("Cache-Control", "private, max-age=3600");
    if (metadata.size) res.setHeader("Content-Length", String(metadata.size));
    Readable.from(file.createReadStream()).pipe(res);
  } catch (err) {
    if (err instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    req.log?.error?.({ err }, "object download failed");
    res.status(500).json({ error: "Failed to fetch object" });
  }
});

export default router;
