import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import crypto from "node:crypto";
import {
  db,
  scormJobsTable,
  scormConverterLeadsTable,
  type ScormJob,
} from "@workspace/db";
import { ObjectStorageService } from "../lib/objectStorage";
import { logger } from "../lib/logger";
import {
  isSupportedContentType,
  isOfficeContentType,
  officeToPdf,
  renderPdfToPngs,
  extensionFor,
} from "../lib/scormConverter/render";
import {
  buildScormZipBuffer,
  type PackageSlide,
  type ScormVersion,
} from "../lib/scormConverter/packager";
import {
  CreateScormJobBody,
  RequestScormDownloadBody,
} from "@workspace/api-zod";
import { z } from "zod";

const router: IRouter = Router();
const storage = new ObjectStorageService();

const MAX_BYTES = 50 * 1024 * 1024; // 50 MB
const TTL_MS = 24 * 60 * 60 * 1000;

function publicJob(job: ScormJob): {
  id: string;
  status: ScormJob["status"];
  originalFilename: string;
  pageCount: number | null;
  thumbnailURLs: string[];
  courseTitle: string | null;
  errorMessage: string | null;
  createdAt: string;
  expiresAt: string;
} {
  return {
    id: job.id,
    status: job.status,
    originalFilename: job.originalFilename,
    pageCount: job.pageCount,
    // Spec: only expose the first 3 thumbnails over the unauthenticated proxy.
    // The rest of the deck is bundled inside the gated SCORM zip download, so
    // there's no reason to stream every page through the public preview.
    thumbnailURLs: (job.thumbnailObjectIds ?? [])
      .slice(0, 3)
      .map((id) => `/api/scorm/objects/${encodeURIComponent(id)}`),
    courseTitle: job.courseTitle,
    errorMessage: job.errorMessage,
    createdAt: job.createdAt.toISOString(),
    expiresAt: job.expiresAt.toISOString(),
  };
}

// Upload flow: the client POSTs metadata to /scorm/jobs (filename, MIME,
// size), receives a presigned `uploadURL` for object storage, PUTs the
// bytes directly to that URL, then calls /scorm/jobs/:id/process to start
// conversion. There is intentionally NO multipart endpoint — pushing 50MB
// PowerPoints through this Node process would block the event loop and
// inflate egress costs.
async function createScormJobHandler(req: Request, res: Response): Promise<void> {
  const parsed = CreateScormJobBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }
  const { filename, contentType, sizeBytes } = parsed.data;
  if (!isSupportedContentType(contentType, filename)) {
    res
      .status(400)
      .json({ error: "Unsupported file type. Use PDF, PPT, PPTX, DOC, or DOCX." });
    return;
  }
  if (sizeBytes > MAX_BYTES) {
    res
      .status(400)
      .json({ error: `File exceeds ${MAX_BYTES / (1024 * 1024)}MB limit.` });
    return;
  }

  let uploadURL: string;
  let sourceObjectId: string;
  try {
    uploadURL = await storage.getObjectEntityUploadURL();
    const u = new URL(uploadURL);
    const m = u.pathname.match(/\/uploads\/([^/]+)$/);
    if (!m) throw new Error("Could not derive object id from upload URL");
    sourceObjectId = `uploads/${m[1]}`;
  } catch (err) {
    req.log?.error?.({ err }, "scorm upload URL failed");
    res.status(500).json({ error: "Could not allocate upload URL" });
    return;
  }

  const expiresAt = new Date(Date.now() + TTL_MS);
  const [row] = await db
    .insert(scormJobsTable)
    .values({
      status: "awaiting_upload",
      originalFilename: filename,
      contentType,
      sizeBytes,
      sourceObjectId,
      expiresAt,
    })
    .returning();

  res.json({
    jobId: row.id,
    uploadURL,
    sourceObjectId,
    expiresAt: expiresAt.toISOString(),
  });
}

router.post("/scorm/jobs", createScormJobHandler);

const JobIdParam = z.object({ jobId: z.string().min(1) });

router.get("/scorm/jobs/:jobId", async (req: Request, res: Response) => {
  const parsed = JobIdParam.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid jobId" });
    return;
  }
  const [job] = await db
    .select()
    .from(scormJobsTable)
    .where(eq(scormJobsTable.id, parsed.data.jobId));
  if (!job) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(publicJob(job));
});

router.post(
  "/scorm/jobs/:jobId/process",
  async (req: Request, res: Response) => {
    const parsed = JobIdParam.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid jobId" });
      return;
    }
    const [job] = await db
      .select()
      .from(scormJobsTable)
      .where(eq(scormJobsTable.id, parsed.data.jobId));
    if (!job) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (job.status === "ready") {
      res.json(publicJob(job));
      return;
    }
    if (
      job.status === "processing" ||
      job.status === "converting" ||
      job.status === "packaging"
    ) {
      res.json(publicJob(job));
      return;
    }
    if (job.status === "expired") {
      res.status(409).json({ error: "Job expired" });
      return;
    }
    // Conditional transition: only kick off conversion if we win the race.
    // We move awaiting_upload -> uploaded here so the lifecycle reflects the
    // fact that the client has finished its presigned PUT and handed control
    // back to the server. runConversion then advances uploaded -> converting
    // -> packaging -> ready.
    const claimed = await db
      .update(scormJobsTable)
      .set({ status: "uploaded", errorMessage: null })
      .where(
        and(
          eq(scormJobsTable.id, job.id),
          inArray(scormJobsTable.status, ["awaiting_upload", "failed"]),
        ),
      )
      .returning({ id: scormJobsTable.id });
    if (claimed.length > 0) {
      void runConversion(job.id).catch((err) => {
        logger.error({ err, jobId: job.id }, "scorm conversion crashed");
      });
    }
    const [updated] = await db
      .select()
      .from(scormJobsTable)
      .where(eq(scormJobsTable.id, job.id));
    res.json(publicJob(updated));
  },
);

router.post(
  "/scorm/jobs/:jobId/download",
  async (req: Request, res: Response) => {
    const idParsed = JobIdParam.safeParse(req.params);
    if (!idParsed.success) {
      res.status(400).json({ error: "Invalid jobId" });
      return;
    }
    const bodyParsed = RequestScormDownloadBody.safeParse(req.body);
    if (!bodyParsed.success) {
      res.status(400).json({ error: "Invalid body" });
      return;
    }
    const { email, courseTitle, scormVersion } = bodyParsed.data;
    const [job] = await db
      .select()
      .from(scormJobsTable)
      .where(eq(scormJobsTable.id, idParsed.data.jobId));
    if (!job) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (job.status !== "ready") {
      res.status(409).json({ error: `Job is ${job.status}` });
      return;
    }

    await db.insert(scormConverterLeadsTable).values({
      email,
      jobId: job.id,
      originalFilename: job.originalFilename,
      courseTitle,
      scormVersion,
      fileType: job.contentType,
      source: "scorm-converter",
    });

    const filename = `${slugify(courseTitle)}-scorm-${scormVersion}.zip`;
    const token = signDownloadToken({
      jobId: job.id,
      v: scormVersion,
      t: courseTitle,
      exp: job.expiresAt.getTime(),
    });
    const downloadURL = `/api/scorm/jobs/${encodeURIComponent(
      job.id,
    )}/zip?v=${encodeURIComponent(scormVersion)}&t=${encodeURIComponent(
      courseTitle,
    )}&k=${encodeURIComponent(token)}`;
    res.json({
      downloadURL,
      filename,
      scormVersion,
      expiresAt: job.expiresAt.toISOString(),
    });
  },
);

// Streams the persisted zip from object storage. The package is built once
// during the conversion stage and stored, then auto-deleted after 24h by the
// cleanup sweeper.
router.get("/scorm/jobs/:jobId/zip", async (req: Request, res: Response) => {
  const idParsed = JobIdParam.safeParse(req.params);
  if (!idParsed.success) {
    res.status(400).end();
    return;
  }
  const vRaw = Array.isArray(req.query.v) ? req.query.v[0] : req.query.v;
  const v = vRaw === "2004" ? "2004" : "1.2";
  const tRaw = Array.isArray(req.query.t) ? req.query.t[0] : req.query.t;
  const courseTitle = String(tRaw ?? "Course").slice(0, 200);
  const kRaw = Array.isArray(req.query.k) ? req.query.k[0] : req.query.k;
  const [job] = await db
    .select()
    .from(scormJobsTable)
    .where(eq(scormJobsTable.id, idParsed.data.jobId));
  if (!job || job.status !== "ready") {
    res.status(404).end();
    return;
  }
  const expected = signDownloadToken({
    jobId: job.id,
    v,
    t: courseTitle,
    exp: job.expiresAt.getTime(),
  });
  if (
    typeof kRaw !== "string" ||
    !timingSafeEqStr(kRaw, expected) ||
    Date.now() > job.expiresAt.getTime()
  ) {
    res.status(403).end();
    return;
  }

  // We persist a placeholder zip during the packaging stage (so the storage
  // requirement + 24h cleanup hold), but the user picks their course title
  // AFTER packaging, in the email-gate modal. Repackage on download using the
  // already-rendered slide PNGs from object storage so the manifest + viewer
  // reflect the title they entered.
  //
  // Note: `thumbnailObjectIds` is the FULL slide list (server-side). The
  // public `thumbnailURLs` field on /scorm/jobs/:id is sliced to 3 for the
  // preview proxy, but the underlying column always holds every page so the
  // download path can rebuild the complete deck.
  const slides: PackageSlide[] = [];
  for (let i = 0; i < (job.thumbnailObjectIds?.length ?? 0); i++) {
    const id = job.thumbnailObjectIds[i];
    try {
      const f = await storage.getObjectEntityFile(`/objects/${id}`);
      const [b] = await f.download();
      slides.push({
        index: i,
        filename: `page-${String(i + 1).padStart(4, "0")}.png`,
        png: b,
        width: 0,
        height: 0,
      });
    } catch (err) {
      logger.warn({ err, id, jobId: job.id }, "scorm zip: missing slide");
    }
  }
  if (!slides.length) {
    res.status(500).end();
    return;
  }

  const buf = await buildScormZipBuffer({
    courseTitle,
    scormVersion: v as ScormVersion,
    slides,
  });

  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Length", String(buf.length));
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${slugify(courseTitle)}-scorm-${v}.zip"`,
  );
  res.end(buf);
});

// Admin-only lead capture stats. Set SCORM_ADMIN_TOKEN to enable; requests
// must include `Authorization: Bearer <token>`. Returns counts for the last
// 24h, last 7d, and all time so the team can monitor funnel health without
// touching the database directly.
//
// Equivalent SQL (run via the Database tool against the prod replica):
//   SELECT
//     COUNT(*) FILTER (WHERE created_at >= now() - interval '1 day')  AS day,
//     COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days') AS week,
//     COUNT(*) AS all_time
//   FROM scorm_converter_leads;
router.get("/scorm/admin/leads/stats", async (req: Request, res: Response) => {
  const adminToken = process.env.SCORM_ADMIN_TOKEN;
  if (!adminToken) {
    res.status(404).end();
    return;
  }
  const auth = req.header("authorization") || "";
  const provided = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (
    provided.length !== adminToken.length ||
    !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(adminToken))
  ) {
    res.status(401).end();
    return;
  }
  const result = await db.execute<{
    day: string | number;
    week: string | number;
    all_time: string | number;
  }>(sql`
    SELECT
      COUNT(*) FILTER (WHERE created_at >= now() - interval '1 day')  AS day,
      COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days') AS week,
      COUNT(*) AS all_time
    FROM scorm_converter_leads
  `);
  const row = result.rows?.[0] ?? result[0];
  res.json({
    day: Number(row?.day ?? 0),
    week: Number(row?.week ?? 0),
    allTime: Number(row?.all_time ?? 0),
  });
});

// Public, unauthenticated thumbnail proxy — slides need to be visible in the
// /converter UI before the user has gated their email. Restricted to object
// ids that appear in some non-expired job's thumbnail list, so it cannot be
// used as an arbitrary read proxy for the bucket.
router.get(
  "/scorm/objects/:objectId",
  async (req: Request, res: Response) => {
    const id = decodeURIComponent(req.params.objectId);
    if (!/^[A-Za-z0-9/_.-]+$/.test(id) || id.includes("..")) {
      res.status(400).end();
      return;
    }
    const owner = await db
      .select({ id: scormJobsTable.id })
      .from(scormJobsTable)
      .where(
        and(
          sql`${scormJobsTable.thumbnailObjectIds} @> ${JSON.stringify([id])}::jsonb`,
          sql`${scormJobsTable.status} <> 'expired'`,
        ),
      )
      .limit(1);
    if (owner.length === 0) {
      res.status(404).end();
      return;
    }
    try {
      const file = await storage.getObjectEntityFile(`/objects/${id}`);
      const response = await storage.downloadObject(file, 60 * 60);
      res.status(response.status);
      response.headers.forEach((v, k) => res.setHeader(k, v));
      const reader = response.body?.getReader();
      if (!reader) {
        res.end();
        return;
      }
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) res.write(Buffer.from(value));
      }
      res.end();
    } catch {
      res.status(404).end();
    }
  },
);

// One per process. If neither env secret is set, fall back to a random
// secret generated at boot — this still rotates the gate token every
// restart but never falls back to a hard-coded value an attacker could
// reproduce from the source.
const RUNTIME_DOWNLOAD_SECRET = crypto.randomBytes(32).toString("hex");
function downloadSecret(): string {
  return (
    process.env.SCORM_DOWNLOAD_SECRET ||
    process.env.SESSION_SECRET ||
    RUNTIME_DOWNLOAD_SECRET
  );
}

function signDownloadToken(parts: {
  jobId: string;
  v: string;
  t: string;
  exp: number;
}): string {
  const payload = `${parts.jobId}|${parts.v}|${parts.t}|${parts.exp}`;
  return crypto
    .createHmac("sha256", downloadSecret())
    .update(payload)
    .digest("base64url");
}

function timingSafeEqStr(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "course"
  );
}

async function uploadBuffer(buf: Buffer, contentType: string): Promise<string> {
  const uploadURL = await storage.getObjectEntityUploadURL();
  const u = new URL(uploadURL);
  const m = u.pathname.match(/\/uploads\/([^/]+)$/);
  if (!m) throw new Error("Could not derive object id");
  const objectId = `uploads/${m[1]}`;
  const putRes = await fetch(uploadURL, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: new Uint8Array(buf),
  });
  if (!putRes.ok) {
    throw new Error(`Upload failed: ${putRes.status}`);
  }
  return objectId;
}

async function runConversion(jobId: string): Promise<void> {
  const [job] = await db
    .select()
    .from(scormJobsTable)
    .where(eq(scormJobsTable.id, jobId));
  if (!job) return;

  try {
    // Stage 1: converting (download + rasterise to PNGs)
    await db
      .update(scormJobsTable)
      .set({ status: "converting" })
      .where(eq(scormJobsTable.id, jobId));

    const file = await storage.getObjectEntityFile(
      `/objects/${job.sourceObjectId}`,
    );
    const [sourceBuf] = await file.download();

    let pdfBuf: Buffer = sourceBuf;
    if (isOfficeContentType(job.contentType, job.originalFilename)) {
      const ext = extensionFor(job.originalFilename) || "pptx";
      pdfBuf = await officeToPdf(sourceBuf, ext);
    }

    const pages = await renderPdfToPngs(pdfBuf);
    if (!pages.length) {
      throw new Error("Source produced 0 pages");
    }

    const thumbObjectIds: string[] = [];
    for (const page of pages) {
      const objectId = await uploadBuffer(page.png, "image/png");
      thumbObjectIds.push(objectId);
    }

    // Stage 2: packaging (build SCORM 1.2 + 2004 zips and persist them)
    await db
      .update(scormJobsTable)
      .set({
        status: "packaging",
        pageCount: pages.length,
        thumbnailObjectIds: thumbObjectIds,
      })
      .where(eq(scormJobsTable.id, jobId));

    const slides: PackageSlide[] = pages.map((p, i) => ({
      index: i,
      filename: `page-${String(i + 1).padStart(4, "0")}.png`,
      png: p.png,
      width: 0,
      height: 0,
    }));

    const placeholderTitle = job.originalFilename.replace(/\.[^.]+$/, "") || "Course";
    const zip12 = await buildScormZipBuffer({
      courseTitle: placeholderTitle,
      scormVersion: "1.2",
      slides,
    });
    const zip2004 = await buildScormZipBuffer({
      courseTitle: placeholderTitle,
      scormVersion: "2004",
      slides,
    });
    const pkgId12 = await uploadBuffer(zip12, "application/zip");
    const pkgId2004 = await uploadBuffer(zip2004, "application/zip");

    // Stage 3: ready
    await db
      .update(scormJobsTable)
      .set({
        status: "ready",
        scormPackageObjectIds: { v1_2: pkgId12, v2004: pkgId2004 },
        errorMessage: null,
      })
      .where(eq(scormJobsTable.id, jobId));
  } catch (err) {
    logger.error({ err, jobId }, "scorm conversion failed");
    await db
      .update(scormJobsTable)
      .set({
        status: "failed",
        errorMessage: err instanceof Error ? err.message : String(err),
      })
      .where(eq(scormJobsTable.id, jobId));
  }
}

export default router;
