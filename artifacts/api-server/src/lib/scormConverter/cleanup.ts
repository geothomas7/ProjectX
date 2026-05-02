import { db, scormJobsTable, ObjectStorageService } from "./deps";
import { eq, lt } from "drizzle-orm";
import { logger } from "../logger";

const storage = new ObjectStorageService();

/**
 * Delete every job whose `expires_at` has passed. We delete the source +
 * thumbnail + zip objects from object storage first, then mark the row as
 * `expired` so the lead row remains for analytics. Object deletes are
 * best-effort — a missing object should not block the row update.
 */
export async function runScormCleanup(): Promise<void> {
  const now = new Date();
  const expired = await db
    .select()
    .from(scormJobsTable)
    .where(lt(scormJobsTable.expiresAt, now));

  for (const job of expired) {
    if (job.status === "expired") continue;
    const objectIds: string[] = [job.sourceObjectId];
    for (const id of job.thumbnailObjectIds ?? []) objectIds.push(id);
    const pkg = job.scormPackageObjectIds ?? {};
    if (pkg.v1_2) objectIds.push(pkg.v1_2);
    if (pkg.v2004) objectIds.push(pkg.v2004);
    for (const id of objectIds) {
      try {
        const file = await storage.getObjectEntityFile(`/objects/${id}`);
        await file.delete({ ignoreNotFound: true });
      } catch (err) {
        logger.debug({ err, id, jobId: job.id }, "scorm cleanup: object delete failed");
      }
    }
    await db
      .update(scormJobsTable)
      .set({
        status: "expired",
        thumbnailObjectIds: [],
        scormPackageObjectIds: {},
      })
      .where(eq(scormJobsTable.id, job.id));
  }
}

let timer: NodeJS.Timeout | null = null;
export function startScormCleanupScheduler(intervalMs = 60 * 60 * 1000): void {
  if (timer) return;
  timer = setInterval(() => {
    runScormCleanup().catch((err) =>
      logger.warn({ err }, "scorm cleanup tick failed"),
    );
  }, intervalMs);
  // Don't keep the process alive just for the cleaner.
  timer.unref?.();
  // Fire once shortly after boot so dev gets a fast first sweep.
  setTimeout(() => {
    runScormCleanup().catch((err) =>
      logger.warn({ err }, "scorm cleanup initial run failed"),
    );
  }, 30_000).unref?.();
}
