import { spawn } from "child_process";
import { mkdtemp, readFile, writeFile, rm, readdir } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { createCanvas, type Canvas } from "@napi-rs/canvas";

const PDF_MIME = new Set(["application/pdf"]);
const OFFICE_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "application/vnd.oasis.opendocument.presentation",
  "application/vnd.oasis.opendocument.text",
]);

const SUPPORTED_EXTS = new Set([
  "pdf",
  "ppt",
  "pptx",
  "doc",
  "docx",
  "odp",
  "odt",
]);
const OFFICE_EXTS = new Set(["ppt", "pptx", "doc", "docx", "odp", "odt"]);

export function extensionFor(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : "";
}

/**
 * Accept the upload if either the MIME or the filename extension matches
 * a supported document type. Browsers report inconsistent MIME types for
 * legacy `.ppt` / `.doc` (often `application/octet-stream` or empty), so
 * the extension fallback is the source of truth in that case.
 */
export function isSupportedContentType(ct: string, filename?: string): boolean {
  const c = (ct || "").toLowerCase();
  if (PDF_MIME.has(c) || OFFICE_MIMES.has(c)) return true;
  if (filename) {
    return SUPPORTED_EXTS.has(extensionFor(filename));
  }
  return false;
}

export function isOfficeContentType(ct: string, filename?: string): boolean {
  const c = (ct || "").toLowerCase();
  if (OFFICE_MIMES.has(c)) return true;
  if (PDF_MIME.has(c)) return false;
  if (filename) {
    return OFFICE_EXTS.has(extensionFor(filename));
  }
  return false;
}

/**
 * Convert an Office document to PDF using a one-shot LibreOffice (soffice)
 * subprocess. Each call spawns its own profile dir to avoid lock contention
 * when multiple jobs run concurrently.
 *
 * TODO(perf): switch to a long-lived `unoserver` daemon so we don't pay
 * LibreOffice's ~2s cold-start per upload.
 */
export async function officeToPdf(
  inputBytes: Buffer,
  ext: string,
): Promise<Buffer> {
  const work = await mkdtemp(path.join(tmpdir(), "scorm-libre-"));
  const profile = path.join(work, "profile");
  const inputPath = path.join(work, `input.${ext || "bin"}`);
  try {
    await writeFile(inputPath, inputBytes);
    await runSoffice(["--headless",
      `-env:UserInstallation=file://${profile}`,
      "--convert-to", "pdf",
      "--outdir", work,
      inputPath,
    ]);
    const files = await readdir(work);
    const pdfName = files.find((f) => f.toLowerCase().endsWith(".pdf"));
    if (!pdfName) {
      throw new Error("LibreOffice did not produce a PDF");
    }
    return await readFile(path.join(work, pdfName));
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

function runSoffice(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn("soffice", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (b) => {
      stderr += b.toString();
    });
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("soffice timed out"));
    }, 120_000);
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`soffice exited ${code}: ${stderr.slice(0, 500)}`));
    });
  });
}

export interface RenderedPage {
  index: number;
  png: Buffer;
  width: number;
  height: number;
}

/**
 * Rasterise every page of `pdfBytes` to PNG using pdfjs-dist with the
 * @napi-rs/canvas backend. We cap the longer edge at MAX_EDGE so giant
 * source decks don't blow memory. Pages are rendered sequentially.
 */
export async function renderPdfToPngs(pdfBytes: Buffer): Promise<RenderedPage[]> {
  const MAX_EDGE = 1600;
  const TARGET_DPI_SCALE = 2; // 144dpi-ish at default 72dpi base
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdfjsLib = pdfjs as unknown as {
    getDocument: (src: { data: Uint8Array; isEvalSupported?: boolean }) => {
      promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<unknown>;
      }>;
    };
  };

  const data = new Uint8Array(pdfBytes.byteLength);
  data.set(pdfBytes);
  const loadingTask = pdfjsLib.getDocument({ data, isEvalSupported: false });
  const doc = await loadingTask.promise;

  const out: RenderedPage[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = (await doc.getPage(i)) as unknown as {
      getViewport: (opts: { scale: number }) => {
        width: number;
        height: number;
      };
      render: (opts: {
        canvasContext: unknown;
        viewport: unknown;
        canvas?: unknown;
      }) => { promise: Promise<void> };
    };
    let scale = TARGET_DPI_SCALE;
    let viewport = page.getViewport({ scale });
    const longest = Math.max(viewport.width, viewport.height);
    if (longest > MAX_EDGE) {
      scale = scale * (MAX_EDGE / longest);
      viewport = page.getViewport({ scale });
    }
    const w = Math.ceil(viewport.width);
    const h = Math.ceil(viewport.height);
    const canvas: Canvas = createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;
    const png = await canvas.encode("png");
    out.push({ index: i, png: Buffer.from(png), width: w, height: h });
  }
  return out;
}
