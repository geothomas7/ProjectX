import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useGetCourse, useListModules, useResumeGeneration, getGetCourseQueryKey, getListCourseMessagesQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, CircleDashed, Loader2, ArrowRight, AlertTriangle, X } from "lucide-react";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { ClarifyingChips } from "@/components/ClarifyingChips";
import { useToast } from "@/hooks/use-toast";

const apiBase = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function Generate() {
  const params = useParams();
  const id = params.id!;
  const [, setLocation] = useLocation();

  const { data: course, refetch: refetchCourse } = useGetCourse(id, {
    query: { refetchInterval: 10000 } as never,
  });
  useDocumentTitle(course ? `${course.title} · Generating` : "Generating");

  // Polling acts as a fallback; SSE pushes faster updates and triggers refetches.
  const { data: modules = [], isLoading, isError, refetch } = useListModules(id, {
    query: { refetchInterval: 10000 } as never,
  });

  // Live status overrides applied from SSE — merged on top of polled module list.
  const [liveStatus, setLiveStatus] = useState<Record<string, string>>({});
  // Per-module page-writing progress: { [moduleId]: { pageIndex, pageCount, pageTitle } }
  const [pageProgress, setPageProgress] = useState<Record<string, { pageIndex: number; pageCount: number; pageTitle: string }>>({});
  const [isCancelling, setIsCancelling] = useState(false);
  const [isCancelled, setIsCancelled] = useState(false);

  useEffect(() => {
    if (!id) return;
    const url = `${apiBase}/api/courses/${id}/generate-events`;
    const es = new EventSource(url, { withCredentials: true });
    es.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data);
        if (data.type === "module-update" && data.moduleId) {
          setLiveStatus((s) => ({ ...s, [data.moduleId]: data.status }));
          // Clear page progress when the module finishes.
          if (data.status === "ready" || data.status === "queued") {
            setPageProgress((p) => { const next = { ...p }; delete next[data.moduleId]; return next; });
          }
        } else if (data.type === "page-update" && data.moduleId) {
          setPageProgress((p) => ({
            ...p,
            [data.moduleId]: { pageIndex: data.pageIndex, pageCount: data.pageCount, pageTitle: data.pageTitle },
          }));
        } else if (data.type === "snapshot" && Array.isArray(data.modules)) {
          const next: Record<string, string> = {};
          for (const m of data.modules) next[m.id] = m.status;
          setLiveStatus(next);
          // Clear stale page progress on snapshot (sent on reconnect) to avoid
          // showing outdated "Writing page X/Y" after a transient disconnect.
          setPageProgress({});
          if (data.pendingClarifyingQuestion) {
            refetchCourse();
          }
        } else if (data.type === "clarifying-question") {
          refetchCourse();
        } else if (data.type === "complete") {
          refetch();
          refetchCourse();
          es.close();
        } else if (data.type === "cancelled") {
          es.close();
          setIsCancelled(true);
          setIsCancelling(false);
          // Return to the plan page after a short pause so the user sees the message.
          setTimeout(() => setLocation(`/course/${id}/plan`), 2000);
        }
      } catch {
        // ignore malformed payloads
      }
    };
    es.onerror = () => {
      // Browser auto-reconnects; polling continues regardless.
    };
    return () => {
      es.close();
    };
  }, [id, refetch, refetchCourse, setLocation]);

  async function handleCancel() {
    if (isCancelling || isCancelled) return;
    setIsCancelling(true);
    try {
      const res = await fetch(`${apiBase}/api/courses/${id}/cancel-generation`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        // 409 means already finished; reset button state.
        setIsCancelling(false);
      }
      // On success the SSE `cancelled` event drives the redirect — no action needed here.
    } catch {
      setIsCancelling(false);
    }
  }

  // Merge live SSE status on top of polled module list.
  const mergedModules = modules.map((m) => ({
    ...m,
    status: (m.id && liveStatus[m.id]) || m.status,
  }));

  const isAllDone = mergedModules.length > 0 && mergedModules.every(m => m.status === 'ready' || m.status === 'edited');
  const isInProgress = !isAllDone && !isCancelled && mergedModules.some(m => m.status === 'generating' || m.status === 'queued');

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'ready':
      case 'edited':
        return <CheckCircle2 className="w-5 h-5 text-success" aria-label="Ready" />;
      case 'generating':
        return <Loader2 className="w-5 h-5 text-warning animate-spin" aria-label="Generating" />;
      case 'queued':
      default:
        return <CircleDashed className="w-5 h-5 text-muted-foreground" aria-label="Queued" />;
    }
  };

  const getStatusBg = (status: string) => {
    switch (status) {
      case 'ready':
      case 'edited':
        return 'bg-success/5 border-success/20';
      case 'generating':
        return 'bg-warning/5 border-warning/20';
      case 'queued':
      default:
        return 'bg-muted/30 border-muted';
    }
  };

  const isWaiting = !!course?.pendingClarifyingQuestion;
  // Resume the paused generation loop with the user's answer. We deliberately
  // route through `resume-generation` (not `refine-plan`) so the loop picks
  // up where it left off without re-doing already-`ready` modules and so
  // the answer is recorded on the course brief for future model calls.
  const resumeGeneration = useResumeGeneration();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const handlePickClarifyingChip = async (option: string) => {
    if (resumeGeneration.isPending) return;
    try {
      await resumeGeneration.mutateAsync({ id, data: { answer: option } });
      // Refetch course (clears the pending question + banner) and the chat
      // history so the answer shows up if the user navigates back to /plan.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(id) }),
        queryClient.invalidateQueries({ queryKey: getListCourseMessagesQueryKey(id) }),
      ]);
      refetchCourse();
    } catch (err: unknown) {
      toast({ title: "Couldn't send answer", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
    }
  };
  const queuedModules = mergedModules.filter(m => m.status === 'queued');
  const generatingModules = mergedModules.filter(m => m.status === 'generating');
  const readyModules = mergedModules.filter(m => m.status === 'ready' || m.status === 'edited');

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      <header className="bg-card border-b px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-bold text-base sm:text-xl truncate">{course?.title || "Generating Course..."}</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            {isCancelled ? "Generation cancelled — returning to plan…" : "Our AI is writing your course content"}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isInProgress && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleCancel}
              disabled={isCancelling}
              className="gap-2 text-destructive border-destructive/30 hover:bg-destructive/5"
              aria-label="Cancel generation"
            >
              {isCancelling ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <X className="w-4 h-4" aria-hidden="true" />
              )}
              {isCancelling ? "Cancelling…" : "Cancel generation"}
            </Button>
          )}
          {isAllDone && (
            <Button onClick={() => setLocation(`/course/${id}/edit`)} className="bg-primary gap-2">
              Continue to Editor <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </header>

      {isCancelled && (
        <div className="bg-amber-50 border-b border-amber-300 px-4 sm:px-6 py-3 flex items-center gap-3" role="status" aria-live="polite">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <div className="font-semibold text-amber-900 text-sm">Generation cancelled</div>
            <div className="text-sm text-amber-800">Any modules that finished are saved. Returning you to the plan page now…</div>
          </div>
          <Button size="sm" variant="outline" onClick={() => setLocation(`/course/${id}/plan`)}>Back to plan</Button>
        </div>
      )}

      {isWaiting && !isCancelled && (
        <div className="bg-amber-50 border-b border-amber-300 px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-start gap-3" data-testid="banner-generate-waiting" role="alert">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1 space-y-2 min-w-0">
            <div>
              <div className="font-semibold text-amber-900 text-sm">Waiting on you</div>
              <div className="text-sm text-amber-800">{course?.pendingClarifyingQuestion}</div>
            </div>
            <ClarifyingChips
              options={course?.pendingClarifyingOptions ?? null}
              onPick={handlePickClarifyingChip}
              disabled={resumeGeneration.isPending}
              ariaLabel="Suggested answers"
              testIdPrefix="chip-generate-clarifying"
            />
          </div>
          <Button size="sm" variant="outline" onClick={() => setLocation(`/course/${id}/plan`)} className="shrink-0">Answer in chat →</Button>
        </div>
      )}

      <main id="main-content" className="flex-1 p-4 sm:p-6 max-w-6xl mx-auto w-full" aria-busy={!isAllDone}>
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {isAllDone
            ? "All modules ready. You can continue to the editor."
            : `${readyModules.length} of ${modules.length} modules ready, ${generatingModules.length} generating, ${queuedModules.length} queued.`}
        </div>
        {isError && modules.length === 0 ? (
          <div role="alert" className="text-center py-20 max-w-md mx-auto">
            <h2 className="text-xl font-bold mb-2">We couldn’t check generation progress</h2>
            <p className="text-muted-foreground mb-6">
              Something went wrong reaching the server. Check your connection and try again.
            </p>
            <Button onClick={() => refetch()}>Try again</Button>
          </div>
        ) : isLoading && modules.length === 0 ? (
          <div role="status" className="flex justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-primary" aria-hidden="true" />
            <span className="sr-only">Loading modules…</span>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 h-full items-start">
            {/* Queued Column */}
            <div className="bg-muted/10 rounded-xl p-4 border border-dashed">
              <h2 className="font-bold mb-4 flex items-center justify-between text-muted-foreground">
                Queued <Badge variant="secondary">{queuedModules.length}</Badge>
              </h2>
              <div className="space-y-3">
                {queuedModules.map((m, i) => (
                  <Card key={m.id || i} className={`border ${getStatusBg(m.status)} shadow-sm`}>
                    <CardContent className="p-4 flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-sm">{m.title}</h3>
                        <p className="text-xs text-muted-foreground mt-1">{m.pages?.length || 0} pages</p>
                      </div>
                      {getStatusIcon(m.status)}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>

            {/* Generating Column */}
            <div className="bg-warning/5 rounded-xl p-4 border border-warning/10">
              <h2 className="font-bold mb-4 flex items-center justify-between text-warning">
                Generating <Badge variant="outline" className="text-warning border-warning/30 bg-warning/10">{generatingModules.length}</Badge>
              </h2>
              <div className="space-y-3">
                {generatingModules.map((m, i) => {
                  const progress = m.id ? pageProgress[m.id] : undefined;
                  return (
                    <Card key={m.id || i} className={`border ${getStatusBg(m.status)} shadow-sm`}>
                      <CardContent className="p-4 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="font-semibold text-sm">{m.title}</h3>
                          {progress ? (
                            <p className="text-xs text-warning mt-1 truncate" aria-live="polite">
                              Writing page {progress.pageIndex}/{progress.pageCount} · {progress.pageTitle}
                            </p>
                          ) : (
                            <p className="text-xs text-muted-foreground mt-1">{m.pages?.length || 0} pages</p>
                          )}
                        </div>
                        {getStatusIcon(m.status)}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>

            {/* Ready Column */}
            <div className="bg-success/5 rounded-xl p-4 border border-success/10">
              <h2 className="font-bold mb-4 flex items-center justify-between text-success">
                Ready for Review <Badge variant="outline" className="text-success border-success/30 bg-success/10">{readyModules.length}</Badge>
              </h2>
              <div className="space-y-3">
                {readyModules.map((m, i) => (
                  <Card key={m.id || i} className={`border ${getStatusBg(m.status)} shadow-sm`}>
                    <CardContent className="p-4 flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-sm">{m.title}</h3>
                        <p className="text-xs text-muted-foreground mt-1">{m.pages?.length || 0} pages</p>
                      </div>
                      {getStatusIcon(m.status)}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}