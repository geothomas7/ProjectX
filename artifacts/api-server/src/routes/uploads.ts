import { Router, type IRouter, type Request, type Response } from "express";
import { Readable } from "stream";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";
import { ObjectPermission, setObjectAclPolicy } from "../lib/objectAcl";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();
const storage = new ObjectStorageService();

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);
// Multi-segment id: "uploads/<uuid>" — must round-trip exactly through GCS path.
const OBJECT_ID_RE = /^[A-Za-z0-9/_-]+$/;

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
    // The signed URL pathname is /<bucket>/<privateDir>/uploads/<uuid>.
    // The matching read entity is /objects/uploads/<uuid> so getObjectEntityFile
    // resolves it back to <privateDir>/uploads/<uuid>.
    const m = u.pathname.match(/\/uploads\/([^/]+)$/);
    if (!m) {
      res.status(500).json({ error: "Could not derive object id from upload URL" });
      return;
    }
    const objectId = `uploads/${m[1]}`;
    const src = `/api/objects/${objectId}`;
    res.json({ uploadURL, src });
  } catch (err) {
    req.log?.error?.({ err }, "uploads/url failed");
    res.status(500).json({ error: "Failed to generate upload URL" });
  }
});

function parseSrcToObjectId(src: string): string | null {
  const m = src.match(/^\/api\/objects\/(.+)$/);
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  if (!OBJECT_ID_RE.test(id) || id.includes("..")) return null;
  return id;
}

// Called by the client after a successful PUT to the signed URL so we can
// assign ACL ownership + verify the actual uploaded bytes match our limits.
router.post("/uploads/finalize", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as Request & { userId: string }).userId;
  const { src } = req.body ?? {};
  if (typeof src !== "string") {
    res.status(400).json({ error: "Invalid src" });
    return;
  }
  const id = parseSrcToObjectId(src);
  if (!id) {
    res.status(400).json({ error: "Invalid src" });
    return;
  }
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

// Wildcard so multi-segment object ids ("uploads/<uuid>") resolve correctly.
router.get(/^\/objects\/(.+)$/, requireAuth, async (req: Request, res: Response) => {
  const userId = (req as Request & { userId?: string }).userId;
  const raw = (req.params as unknown as Record<string, string>)[0] ?? "";
  const id = decodeURIComponent(raw);
  if (!OBJECT_ID_RE.test(id) || id.includes("..")) {
    res.status(400).json({ error: "Invalid object id" });
    return;
  }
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
