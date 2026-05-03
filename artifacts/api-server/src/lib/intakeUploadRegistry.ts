/**
 * Task #79 — bind intake signed upload URLs to the requesting user/course
 * so a malicious caller who learns another user's signed PUT URL cannot
 * race to finalize first and claim the file as their own.
 *
 * The flow:
 *   1. POST /intake/uploads/url issues a signed PUT URL and calls
 *      `registerIntakeUpload(objectId, userId, courseId)`.
 *   2. The browser PUTs the file directly to GCS.
 *   3. POST /intake/uploads/finalize calls `claimIntakeUpload(objectId,
 *      userId, courseId)` — which throws if the registry has no entry,
 *      the entry has expired, or the userId / courseId don't match.
 *
 * Implementation choice — in-memory Map vs. DB:
 *   We deliberately keep this in process memory. The registry only needs
 *   to live as long as the signed URL TTL (15 minutes), and uploads are
 *   typically finalized within seconds of being signed. Worst case after a
 *   server restart the user gets a 403 and re-uploads, which is preferable
 *   to a hijack. If we ever scale to multiple api-server replicas this
 *   should move to Redis/DB; today there is one replica.
 */

const TTL_MS = 15 * 60 * 1000; // matches the 900s GCS signed-URL TTL.

interface Entry {
  userId: string;
  courseId: string;
  expiresAt: number;
}

const registry = new Map<string, Entry>();

/**
 * Drop expired entries opportunistically. Cheap because the map is small
 * (only entries within the 15-min window) and we only sweep on writes.
 */
function sweep(now: number): void {
  for (const [k, v] of registry) {
    if (v.expiresAt <= now) registry.delete(k);
  }
}

export function registerIntakeUpload(objectId: string, userId: string, courseId: string): void {
  const now = Date.now();
  sweep(now);
  registry.set(objectId, { userId, courseId, expiresAt: now + TTL_MS });
}

export type UploadClaimErrorCode =
  | "unknown"
  | "expired"
  | "user_mismatch"
  | "course_mismatch";

export class UploadClaimError extends Error {
  // Plain field assignment instead of TS parameter properties so the file
  // runs under node's --experimental-strip-types (no full TS transform).
  readonly code: UploadClaimErrorCode;
  constructor(code: UploadClaimErrorCode, message: string) {
    super(message);
    this.name = "UploadClaimError";
    this.code = code;
  }
}

/**
 * Look up an issued upload and, if it matches the caller, consume it
 * (single-use semantics so a leaked entry can't be re-finalized later).
 * Throws UploadClaimError on any mismatch — the caller turns those into
 * a 403 response.
 */
export function claimIntakeUpload(objectId: string, userId: string, courseId: string): void {
  const now = Date.now();
  const entry = registry.get(objectId);
  if (!entry) {
    throw new UploadClaimError("unknown", "Upload not registered for this user/course");
  }
  if (entry.expiresAt <= now) {
    registry.delete(objectId);
    throw new UploadClaimError("expired", "Upload registration expired; please re-upload");
  }
  if (entry.userId !== userId) {
    throw new UploadClaimError("user_mismatch", "Upload belongs to another user");
  }
  if (entry.courseId !== courseId) {
    throw new UploadClaimError("course_mismatch", "Upload belongs to another course");
  }
  // Single-use: consume on success so a leaked objectId can't be re-claimed.
  registry.delete(objectId);
}

/** Test-only — clear the in-memory registry between tests. */
export function __resetIntakeUploadRegistryForTests(): void {
  registry.clear();
}
