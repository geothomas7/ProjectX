import { useState, useEffect } from "react";
import { useParams } from "wouter";
import { useGetCourse, useListBlocks } from "@workspace/api-client-react";
import type { Block, ModuleWithPages, Page } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { ChevronLeft, ChevronRight, Menu, X, BookOpen } from "lucide-react";
import { PreviewBlock } from "@/components/blocks/PreviewBlock";

interface FlatPage {
  id: string;
  title: string;
  moduleId: string;
  moduleTitle: string;
}

export default function Preview() {
  const params = useParams();
  const id = params.id!;

  const { data: course, isLoading: isCourseLoading } = useGetCourse(id);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    if (course && !activePageId) {
      const first = course.modules?.[0]?.pages?.[0];
      if (first) setActivePageId(first.id);
    }
  }, [course, activePageId]);

  const { data: blocks = [], isLoading: isBlocksLoading } = useListBlocks(activePageId ?? "", {
    query: { enabled: !!activePageId } as never,
  });

  if (isCourseLoading) {
    return <div className="min-h-screen flex items-center justify-center">Loading course...</div>;
  }
  if (!course) {
    return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Course not found.</div>;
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
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setSidebarOpen(!sidebarOpen)}>
            {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </Button>
          <span className="font-bold text-base hidden sm:block truncate max-w-xs">{course.title}</span>
        </div>
        <div className="flex items-center gap-3 flex-1 justify-end max-w-md">
          <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
            {currentIndex + 1} / {totalPages}
          </span>
          <Progress value={progress} className="h-2 w-full max-w-[180px]" />
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Sidebar */}
        <aside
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
        <main className="flex-1 flex flex-col overflow-hidden bg-background">
          <ScrollArea className="flex-1">
            <div className="max-w-3xl mx-auto w-full px-6 py-10 md:px-12 md:py-14">
              <h1 className="text-3xl md:text-4xl font-bold mb-8 text-foreground">
                {allPages[currentIndex]?.title ?? ""}
              </h1>

              {isBlocksLoading ? (
                <div className="space-y-4 animate-pulse">
                  {[1, 2, 3].map(i => <div key={i} className="h-4 bg-muted rounded" />)}
                </div>
              ) : blocks.length === 0 ? (
                <div className="text-center py-20 text-muted-foreground border-2 border-dashed rounded-xl">
                  This page has no content yet.
                </div>
              ) : (
                <div className="space-y-8 pb-20">
                  {blocks.map((block: Block) => (
                    <PreviewBlock key={block.id} block={block} />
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
              <div className="text-sm font-semibold text-success flex items-center gap-2">
                🎉 Course Complete
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
