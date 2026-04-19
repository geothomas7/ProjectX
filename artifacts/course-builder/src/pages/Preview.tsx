import { useState, useEffect, useMemo, useRef } from "react";
import { useParams } from "wouter";
import { useGetCourse, useListBlocks, useTrackEvent } from "@workspace/api-client-react";
import type { Block, ModuleWithPages, Page, TrackEventRequestEventType } from "@workspace/api-client-react";

const SESSION_COOKIE = "courseai_session";

function getOrCreateSessionId(): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(new RegExp(`(?:^|; )${SESSION_COOKIE}=([^;]+)`));
  if (match) return decodeURIComponent(match[1]);
  const id = (typeof crypto !== "undefined" && "randomUUID" in crypto) ? crypto.randomUUID() : `s_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const oneYear = 60 * 60 * 24 * 365;
  document.cookie = `${SESSION_COOKIE}=${encodeURIComponent(id)}; path=/; max-age=${oneYear}; SameSite=Lax`;
  return id;
}
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { ChevronLeft, ChevronRight, Menu, X, BookOpen } from "lucide-react";
import { PreviewBlock } from "@/components/blocks/PreviewBlock";
import { useDocumentTitle } from "@/hooks/use-document-title";

function CompleteIndicator({ onMount }: { onMount: () => void }) {
  useEffect(() => { onMount(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return (
    <div className="text-sm font-semibold text-success flex items-center gap-2" data-testid="course-complete">
      🎉 Course Complete
    </div>
  );
}

interface FlatPage {
  id: string;
  title: string;
  moduleId: string;
  moduleTitle: string;
}

export default function Preview() {
  const params = useParams();
  const id = params.id!;

  const { data: course, isLoading: isCourseLoading, isError: isCourseError, refetch: refetchCourse } = useGetCourse(id);
  useDocumentTitle(course ? `${course.title} · Preview` : "Preview");
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const sessionId = useMemo(() => getOrCreateSessionId(), []);
  const trackEvent = useTrackEvent();
  const trackedView = useRef(false);
  const trackedCompleted = useRef(false);
  const seenPages = useRef<Set<string>>(new Set());

  const fireEvent = (
    eventType: TrackEventRequestEventType,
    extra?: { pageId?: string; payload?: Record<string, unknown> },
  ) => {
    if (!sessionId || !id) return;
    trackEvent.mutate({
      data: {
        sessionId,
        courseId: id,
        eventType,
        ...(extra?.pageId ? { pageId: extra.pageId } : {}),
        ...(extra?.payload ? { payload: extra.payload } : {}),
      },
    });
  };

  useEffect(() => {
    if (course && !activePageId) {
      const first = course.modules?.[0]?.pages?.[0];
      if (first) setActivePageId(first.id);
    }
  }, [course, activePageId]);

  useEffect(() => {
    if (!course || trackedView.current) return;
    trackedView.current = true;
    fireEvent("view");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course?.id, sessionId]);

  useEffect(() => {
    if (!activePageId) return;
    if (!seenPages.current.has(activePageId)) {
      seenPages.current.add(activePageId);
      fireEvent("page_view", { pageId: activePageId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePageId]);

  const { data: blocks = [], isLoading: isBlocksLoading } = useListBlocks(activePageId ?? "", {
    query: { enabled: !!activePageId } as never,
  });

  if (isCourseLoading) {
    return (
      <main id="main-content" role="status" className="min-h-screen flex items-center justify-center text-muted-foreground">
        <span className="sr-only">Loading course…</span>
        <span aria-hidden="true">Loading course…</span>
      </main>
    );
  }
  if (!course) {
    return (
      <main id="main-content" role={isCourseError ? "alert" : undefined} className="min-h-screen flex flex-col items-center justify-center p-8 text-center gap-3">
        <h1 className="text-2xl font-bold">{isCourseError ? "We couldn’t load this course" : "Course not found"}</h1>
        <p className="text-muted-foreground">
          {isCourseError
            ? "Something went wrong reaching the server. Check your connection and try again."
            : "This course may have been removed or the link is incorrect."}
        </p>
        {isCourseError && (
          <Button onClick={() => refetchCourse()} className="mt-2">Try again</Button>
        )}
      </main>
    );
  }

  const allPages: FlatPage[] = [];
  (course.modules ?? []).forEach((mod: ModuleWithPages) => {
    (mod.pages ?? []).forEach((page: Page) => {
      allPages.push({ id: page.id, title: page.title, moduleId: mod.id, moduleTitle: mod.title });
    });
  });

  const currentIndex = allPages.findIndex(p => p.id === activePageId);
  const totalPages = allPages.length;
  const progress = totalPages > 0 ? ((currentIndex + 1) / totalPages) * 100 : 0;
  const prevPage = currentIndex > 0 ? allPages[currentIndex - 1] : null;
  const nextPage = currentIndex < totalPages - 1 ? allPages[currentIndex + 1] : null;

  const navigate = (pageId: string) => {
    setActivePageId(pageId);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Top Navbar */}
      <header className="h-14 bg-card border-b flex items-center justify-between px-4 shrink-0 sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            aria-label={sidebarOpen ? "Close course outline" : "Open course outline"}
            aria-expanded={sidebarOpen}
          >
            {sidebarOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </Button>
          <span className="font-bold text-base hidden sm:block truncate max-w-xs">{course.title}</span>
        </div>
        <div className="flex items-center gap-3 flex-1 justify-end max-w-md">
          <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
            {currentIndex + 1} / {totalPages}
          </span>
          <Progress
            value={progress}
            aria-label={`Course progress: ${Math.round(progress)} percent`}
            className="h-2 w-full max-w-[180px]"
          />
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Sidebar */}
        <aside
          aria-label="Course outline"
          className={`absolute md:relative inset-y-0 left-0 w-72 bg-surface border-r z-20 flex flex-col transform transition-transform duration-200 ease-in-out ${
            sidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
          }`}
        >
          <div className="p-4 font-semibold text-xs uppercase tracking-wide text-muted-foreground flex items-center gap-2 border-b shrink-0">
            <BookOpen className="w-3.5 h-3.5" /> Course Outline
          </div>
          <ScrollArea className="flex-1">
            <div className="p-4 space-y-6">
              {(course.modules ?? []).map((mod: ModuleWithPages, mIdx: number) => (
                <div key={mod.id}>
                  <h3 className="font-bold text-xs mb-2 text-foreground uppercase tracking-wide">
                    Module {mIdx + 1}: {mod.title}
                  </h3>
                  <div className="space-y-0.5 ml-2 pl-3 border-l-2 border-muted">
                    {(mod.pages ?? []).map((page: Page) => {
                      const isActive = activePageId === page.id;
                      return (
                        <button
                          key={page.id}
                          className={`w-full text-left px-3 py-2 text-sm rounded-md transition-colors ${
                            isActive
                              ? "bg-primary/10 text-primary font-bold"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground"
                          }`}
                          onClick={() => navigate(page.id)}
                          aria-current={isActive ? "page" : undefined}
                        >
                          {page.title}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </aside>

        {/* Mobile backdrop */}
        {sidebarOpen && (
          <div
            className="absolute inset-0 bg-background/80 backdrop-blur-sm z-10 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Main Content */}
        <main id="main-content" className="flex-1 flex flex-col overflow-hidden bg-background">
          <ScrollArea className="flex-1">
            <div className="max-w-3xl mx-auto w-full px-4 sm:px-6 md:px-12 py-8 md:py-14">
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold mb-8 text-foreground">
                {allPages[currentIndex]?.title ?? ""}
              </h1>

              {isBlocksLoading ? (
                <div role="status" aria-live="polite" className="space-y-4 animate-pulse">
                  {[1, 2, 3].map(i => <div key={i} className="h-4 bg-muted rounded" />)}
                  <span className="sr-only">Loading page content…</span>
                </div>
              ) : blocks.length === 0 ? (
                <div className="text-center py-20 text-muted-foreground border-2 border-dashed rounded-xl">
                  This page has no content yet.
                </div>
              ) : (
                <div className="space-y-8 pb-20">
                  {blocks.map((block: Block) => (
                    <PreviewBlock
                      key={block.id}
                      block={block}
                      onQuizAnswer={({ blockId, correct, selectedIndex }) =>
                        fireEvent("quiz_answer", {
                          pageId: activePageId ?? undefined,
                          payload: { blockId, correct, selectedIndex },
                        })
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          </ScrollArea>

          {/* Bottom Navigation */}
          <div className="bg-card border-t p-4 shrink-0 flex justify-between items-center">
            <Button
              variant="outline"
              disabled={!prevPage}
              onClick={() => prevPage && navigate(prevPage.id)}
              className="gap-2"
            >
              <ChevronLeft className="w-4 h-4" /> Previous
            </Button>
            {nextPage ? (
              <Button
                className="gap-2 bg-primary"
                onClick={() => navigate(nextPage.id)}
              >
                Next <ChevronRight className="w-4 h-4" />
              </Button>
            ) : (
              <CompleteIndicator
                onMount={() => {
                  if (!trackedCompleted.current) {
                    trackedCompleted.current = true;
                    fireEvent("course_complete");
                  }
                }}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
