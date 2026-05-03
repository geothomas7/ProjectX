/**
 * Task #78 — extract readable text from intake-uploaded source documents
 * (PDF/DOCX) so the planner can use the actual content of the user's
 * reference materials, not just the file names.
 *
 * Per-file budget is intentionally tight: planner prompts are short and
 * we'd rather concatenate excerpts from multiple files than blow the
 * context on one giant PDF. See PER_FILE_CHAR_BUDGET / TOTAL_CHAR_BUDGET.
 */
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";

export const PER_FILE_CHAR_BUDGET = 8000;
export const TOTAL_CHAR_BUDGET = 32000;

export interface IntakeFileRef {
  src: string;          // "/api/objects/<id>"
  name: string;
  size: number;
  contentType: string;
}

export interface ExtractedFile extends IntakeFileRef {
  /** Extracted text after per-file truncation. Empty for images / failures. */
  text: string;
  /** True when we hit PER_FILE_CHAR_BUDGET and dropped trailing content. */
  truncated: boolean;
  /** Populated when extraction failed; UI/planner ignore content but list the file. */
  error?: string;
}

const PDF_MIME = "application/pdf";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const DOC_MIME = "application/msword";

const storage = new ObjectStorageService();

/**
 * Read an /api/objects/... reference into a Buffer. Returns null when the
 * upload has been deleted or the path is malformed (the planner just
 * skips that file rather than failing the whole submit).
 */
async function loadObjectBytes(src: string): Promise<Buffer | null> {
  const m = src.match(/^\/api\/objects\/(.+)$/);
  if (!m) return null;
  const objectId = decodeURIComponent(m[1]);
  try {
    const file = await storage.getObjectEntityFile(`/objects/${objectId}`);
    const [buf] = await file.download();
    return buf;
  } catch (err) {
    if (err instanceof ObjectNotFoundError) return null;
    throw err;
  }
}

async function extractPdfText(bytes: Buffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdfjsLib = pdfjs as unknown as {
    getDocument: (src: { data: Uint8Array; isEvalSupported?: boolean }) => {
      promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<{
          getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
        }>;
      }>;
    };
  };
  const data = new Uint8Array(bytes.byteLength);
  data.set(bytes);
  const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
  const out: string[] = [];
  let total = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((it) => (typeof it.str === "string" ? it.str : ""))
      .join(" ");
    out.push(pageText);
    total += pageText.length;
    // Stop walking pages once we've already exceeded the budget — saves
    // CPU on giant scanned PDFs we'd just throw away anyway.
    if (total > PER_FILE_CHAR_BUDGET) break;
  }
  return out.join("\n\n");
}

async function extractDocxText(bytes: Buffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer: bytes });
  return typeof result.value === "string" ? result.value : "";
}

function clamp(text: string, budget: number): { text: string; truncated: boolean } {
  // Normalise whitespace so the planner doesn't waste tokens on
  // pdfjs's per-glyph spacing artefacts.
  const normalised = text.replace(/\s+/g, " ").trim();
  if (normalised.length <= budget) return { text: normalised, truncated: false };
  return { text: normalised.slice(0, budget), truncated: true };
}

/**
 * Extract text for a single intake file. Images return "" — the planner
 * is told the image exists by name only.
 */
export async function extractIntakeFile(ref: IntakeFileRef): Promise<ExtractedFile> {
  const ct = ref.contentType.toLowerCase();
  try {
    if (ct !== PDF_MIME && ct !== DOCX_MIME && ct !== DOC_MIME) {
      // Images and unknown types — list-only.
      return { ...ref, text: "", truncated: false };
    }
    const bytes = await loadObjectBytes(ref.src);
    if (!bytes) return { ...ref, text: "", truncated: false, error: "missing" };

    let raw = "";
    if (ct === PDF_MIME) raw = await extractPdfText(bytes);
    else raw = await extractDocxText(bytes); // covers .doc/.docx best-effort

    const { text, truncated } = clamp(raw, PER_FILE_CHAR_BUDGET);
    return { ...ref, text, truncated };
  } catch (err) {
    return {
      ...ref,
      text: "",
      truncated: false,
      error: err instanceof Error ? err.message : "extraction failed",
    };
  }
}

/**
 * Walk an intake answers map, find every file_upload-style array, and
 * extract text for each file in order. Stops appending once the cumulative
 * TOTAL_CHAR_BUDGET is hit (later files keep their list entry but get
 * an empty text body so the prompt stays bounded).
 */
export async function extractIntakeFilesFromAnswers(
  answers: Record<string, unknown>,
): Promise<ExtractedFile[]> {
  const refs: IntakeFileRef[] = [];
  for (const v of Object.values(answers)) {
    if (!Array.isArray(v)) continue;
    for (const f of v) {
      if (
        f && typeof f === "object" &&
        typeof (f as Record<string, unknown>).src === "string" &&
        typeof (f as Record<string, unknown>).contentType === "string"
      ) {
        const o = f as Record<string, unknown>;
        refs.push({
          src: o.src as string,
          name: typeof o.name === "string" ? o.name : "file",
          size: typeof o.size === "number" ? o.size : 0,
          contentType: o.contentType as string,
        });
      }
    }
  }
  if (refs.length === 0) return [];

  // Run extractions in parallel — pdfjs and mammoth are CPU-bound but the
  // object-storage downloads dominate, so a small concurrency wins big.
  const extracted = await Promise.all(refs.map((r) => extractIntakeFile(r)));

  // Enforce the cumulative budget by zeroing out text on overflow files,
  // keeping the list entry so the user still sees them on Plan/Editor.
  let used = 0;
  for (const e of extracted) {
    if (used + e.text.length > TOTAL_CHAR_BUDGET) {
      e.text = "";
      e.truncated = true;
    } else {
      used += e.text.length;
    }
  }
  return extracted;
}

/**
 * Render extracted file text as a planner-prompt block. Returns "" when
 * there are no files (caller can omit the section entirely).
 */
export function renderExtractedFilesForPrompt(files: ExtractedFile[]): string {
  if (files.length === 0) return "";
  const lines: string[] = [];
  lines.push("Source materials uploaded by the user:");
  for (const f of files) {
    const header = `--- FILE: ${f.name} (${f.contentType}, ${f.size} bytes)`;
    if (f.error) {
      lines.push(`${header} — could not be read (${f.error})`);
      continue;
    }
    if (f.text.length === 0) {
      lines.push(`${header} — listed only (binary or over budget)`);
      continue;
    }
    lines.push(header + (f.truncated ? " — truncated" : ""));
    lines.push(f.text);
  }
  lines.push("--- END SOURCE MATERIALS ---");
  lines.push("");
  lines.push(
    "Use these source materials as the primary factual basis for the course where relevant. Cite them implicitly by topic — do not invent a citation format.",
  );
  return lines.join("\n");
}
