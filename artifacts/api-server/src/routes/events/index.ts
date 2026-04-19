import { Router, type IRouter, type Request } from "express";
import {
  db,
  courseEventsTable,
  coursesTable,
  modulesTable,
  pagesTable,
  blocksTable,
} from "@workspace/db";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { requireAuth } from "../../lib/auth";

const router: IRouter = Router();
type AuthReq = Request & { userId: string };

const VALID_EVENT_TYPES = new Set([
  "view",
  "page_view",
  "quiz_answer",
  "course_complete",
]);

// Naive in-memory rate limit: max 60 events per session per minute. The
// public endpoint is anonymous, so we key on sessionId (sent by the client).
// A single learner clicking through a course fires at most a handful of
// events per second, so this leaves plenty of headroom for legitimate use
// while shutting down obvious abuse from a single tab.
const SESSION_BUCKET_MS = 60_000;
const SESSION_BUCKET_LIMIT = 60;
const sessionBuckets = new Map<string, { windowStart: number; count: number }>();

function rateLimit(sessionId: string): boolean {
  const now = Date.now();
  const bucket = sessionBuckets.get(sessionId);
  if (!bucket || now - bucket.windowStart > SESSION_BUCKET_MS) {
    sessionBuckets.set(sessionId, { windowStart: now, count: 1 });
    return true;
  }
  bucket.count += 1;
  if (bucket.count > SESSION_BUCKET_LIMIT) return false;
  return true;
}

// Periodically prune stale buckets so the map can't grow unbounded.
setInterval(() => {
  const cutoff = Date.now() - SESSION_BUCKET_MS * 5;
  for (const [k, v] of sessionBuckets) {
    if (v.windowStart < cutoff) sessionBuckets.delete(k);
  }
}, SESSION_BUCKET_MS * 5).unref?.();

router.post("/events", async (req, res): Promise<void> => {
  const { sessionId, courseId, pageId, eventType, payload } = (req.body ?? {}) as {
    sessionId?: string;
    courseId?: string;
    pageId?: string | null;
    eventType?: string;
    payload?: Record<string, unknown>;
  };

  if (
    typeof sessionId !== "string" ||
    sessionId.length < 8 ||
    sessionId.length > 128
  ) {
    res.status(400).json({ error: "Invalid sessionId" });
    return;
  }
  if (typeof courseId !== "string" || !courseId) {
    res.status(400).json({ error: "Invalid courseId" });
    return;
  }
  if (typeof eventType !== "string" || !VALID_EVENT_TYPES.has(eventType)) {
    res.status(400).json({ error: "Invalid eventType" });
    return;
  }

  if (!rateLimit(sessionId)) {
    res.status(429).json({ error: "Too many events" });
    return;
  }

  // Confirm the course exists. We deliberately don't surface 404 vs 403
  // distinctions here — the public preview is anonymous, but we still
  // refuse to log events against unknown course ids so a script can't
  // fill the table with garbage rows.
  const [course] = await db
    .select({ id: coursesTable.id })
    .from(coursesTable)
    .where(eq(coursesTable.id, courseId));
  if (!course) {
    res.status(204).send();
    return;
  }

  await db.insert(courseEventsTable).values({
    sessionId,
    courseId,
    pageId: pageId ?? null,
    eventType,
    payload: (payload ?? {}) as Record<string, unknown>,
  });

  res.status(204).send();
});

// === Owner-only analytics ===

router.get("/courses/:id/analytics", requireAuth, async (req, res): Promise<void> => {
  const userId = (req as AuthReq).userId;
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const rangeRaw = (Array.isArray(req.query.range) ? req.query.range[0] : req.query.range) as string | undefined;
  const range: "7d" | "30d" | "all" = rangeRaw === "7d" || rangeRaw === "all" ? rangeRaw : "30d";

  const [course] = await db
    .select()
    .from(coursesTable)
    .where(and(eq(coursesTable.id, id), eq(coursesTable.userId, userId)));
  if (!course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }

  const since =
    range === "all"
      ? new Date(0)
      : new Date(Date.now() - (range === "7d" ? 7 : 30) * 24 * 60 * 60 * 1000);

  // Pull all events for the course in range. For dashboards covering
  // anything below ~10⁵ events this is fine; if the table grows we can
  // push the aggregations into SQL, but keeping it in JS keeps the code
  // straightforward and avoids 4 separate round-trips.
  const events = await db
    .select()
    .from(courseEventsTable)
    .where(and(eq(courseEventsTable.courseId, id), gte(courseEventsTable.createdAt, since)))
    .orderBy(asc(courseEventsTable.createdAt));

  // Course outline — used for drop-off ordering and page titles.
  const modules = await db
    .select()
    .from(modulesTable)
    .where(eq(modulesTable.courseId, id))
    .orderBy(asc(modulesTable.sortOrder));
  const orderedPages: { pageId: string; pageTitle: string; moduleTitle: string }[] = [];
  for (const m of modules) {
    const pages = await db
      .select()
      .from(pagesTable)
      .where(eq(pagesTable.moduleId, m.id))
      .orderBy(asc(pagesTable.sortOrder));
    for (const p of pages) {
      orderedPages.push({ pageId: p.id, pageTitle: p.title, moduleTitle: m.title });
    }
  }
  const pageTitleById = new Map(orderedPages.map(p => [p.pageId, p.pageTitle]));

  // Aggregations
  const viewSessions = new Set<string>();
  const startedSessions = new Set<string>();
  const completedSessions = new Set<string>();
  const sessionPages = new Map<string, Set<string>>();
  const sessionQuiz = new Map<string, { correct: number; total: number }>();
  const sessionFirst = new Map<string, Date>();
  const sessionLast = new Map<string, { ts: Date; pageId: string | null }>();

  for (const e of events) {
    if (e.eventType === "view") viewSessions.add(e.sessionId);
    if (e.eventType === "page_view") {
      startedSessions.add(e.sessionId);
      const set = sessionPages.get(e.sessionId) ?? new Set<string>();
      if (e.pageId) set.add(e.pageId);
      sessionPages.set(e.sessionId, set);
    }
    if (e.eventType === "course_complete") completedSessions.add(e.sessionId);
    if (e.eventType === "quiz_answer") {
      const q = sessionQuiz.get(e.sessionId) ?? { correct: 0, total: 0 };
      q.total += 1;
      const payload = (e.payload ?? {}) as { correct?: boolean };
      if (payload.correct) q.correct += 1;
      sessionQuiz.set(e.sessionId, q);
    }
    const first = sessionFirst.get(e.sessionId);
    if (!first || e.createdAt < first) sessionFirst.set(e.sessionId, e.createdAt);
    const last = sessionLast.get(e.sessionId);
    if (!last || e.createdAt >= last.ts) {
      sessionLast.set(e.sessionId, {
        ts: e.createdAt,
        pageId: e.pageId ?? last?.pageId ?? null,
      });
    }
  }

  // Treat any session that produced any event as a "view" — handles the
  // case where a learner is deep-linked to a specific page and the
  // initial "view" event was lost.
  for (const sid of sessionFirst.keys()) viewSessions.add(sid);

  const dropOff = orderedPages.map(p => {
    let reached = 0;
    for (const visited of sessionPages.values()) {
      if (visited.has(p.pageId)) reached += 1;
    }
    const startedCount = startedSessions.size;
    return {
      pageId: p.pageId,
      moduleTitle: p.moduleTitle,
      pageTitle: p.pageTitle,
      reached,
      reachedRate: startedCount > 0 ? reached / startedCount : 0,
    };
  });

  // Average quiz score = mean across sessions with at least one answer.
  let scoreSum = 0;
  let scoreSessions = 0;
  for (const q of sessionQuiz.values()) {
    if (q.total > 0) {
      scoreSum += q.correct / q.total;
      scoreSessions += 1;
    }
  }
  const averageQuizScore = scoreSessions > 0 ? scoreSum / scoreSessions : null;

  // Recent sessions: 20 most recent by first-seen.
  const recentSessions = Array.from(sessionFirst.entries())
    .sort((a, b) => b[1].getTime() - a[1].getTime())
    .slice(0, 20)
    .map(([sid, startedAt]) => {
      const last = sessionLast.get(sid);
      const q = sessionQuiz.get(sid) ?? { correct: 0, total: 0 };
      const lastPageId = last?.pageId ?? null;
      return {
        sessionId: sid,
        startedAt: startedAt.toISOString(),
        lastPageId,
        lastPageTitle: lastPageId ? (pageTitleById.get(lastPageId) ?? null) : null,
        durationSeconds: last ? Math.max(0, Math.round((last.ts.getTime() - startedAt.getTime()) / 1000)) : 0,
        quizCorrect: q.correct,
        quizTotal: q.total,
        completed: completedSessions.has(sid),
      };
    });

  res.json({
    range,
    views: viewSessions.size,
    started: startedSessions.size,
    completed: completedSessions.size,
    completionRate: startedSessions.size > 0 ? completedSessions.size / startedSessions.size : 0,
    averageQuizScore,
    sessionsWithQuiz: scoreSessions,
    dropOff,
    recentSessions,
  });
});

export default router;

// Avoid "unused import" warnings for symbols kept for future use.
void desc; void blocksTable; void sql;
