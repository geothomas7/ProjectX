import type { Response } from "express";

type Subscriber = {
  res: Response;
  heartbeat: NodeJS.Timeout;
};

const channels = new Map<string, Set<Subscriber>>();

export type GenerationEvent =
  | { type: "module-update"; moduleId: string; status: string }
  | { type: "page-update"; moduleId: string; pageIndex: number; pageCount: number; pageTitle: string }
  | { type: "clarifying-question"; question: string; options: string[] | null }
  | { type: "complete" }
  | { type: "cancelled" }
  | { type: "snapshot"; modules: Array<{ id: string; status: string; title: string }>; pendingClarifyingQuestion: string | null; pendingClarifyingOptions: string[] | null };

// In-memory abort flags — survive only as long as the process.
const abortFlags = new Set<string>();

export function requestAbort(courseId: string): void {
  abortFlags.add(courseId);
}

export function shouldAbort(courseId: string): boolean {
  return abortFlags.has(courseId);
}

export function clearAbort(courseId: string): void {
  abortFlags.delete(courseId);
}

// In-memory per-course generation lock. Prevents two concurrent
// `runGenerationLoop` invocations for the same course — e.g. a user
// double-clicks the clarifying chip and triggers two `resume-generation`
// requests, or `generate` is fired while a paused loop is mid-resume.
// Process-local only: a multi-process deployment would need a Redis lock
// instead, but we currently run a single instance.
const generationLocks = new Set<string>();

export function tryAcquireGenerationLock(courseId: string): boolean {
  if (generationLocks.has(courseId)) return false;
  generationLocks.add(courseId);
  return true;
}

export function releaseGenerationLock(courseId: string): void {
  generationLocks.delete(courseId);
}

export function publishGenerationEvent(courseId: string, event: GenerationEvent): void {
  const subs = channels.get(courseId);
  if (!subs) return;
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const sub of subs) {
    try {
      sub.res.write(payload);
    } catch {
      // ignore broken pipe; cleanup happens on close
    }
  }
}

export function subscribeToGenerationEvents(courseId: string, res: Response): () => void {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  res.write(": connected\n\n");

  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      // ignore
    }
  }, 15000);

  const sub: Subscriber = { res, heartbeat };
  let set = channels.get(courseId);
  if (!set) {
    set = new Set();
    channels.set(courseId, set);
  }
  set.add(sub);

  return () => {
    clearInterval(heartbeat);
    const s = channels.get(courseId);
    if (s) {
      s.delete(sub);
      if (s.size === 0) channels.delete(courseId);
    }
  };
}
