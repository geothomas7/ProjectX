import { useState, useEffect } from "react";
import { useParams, Link } from "wouter";
import { useGetCourse, useListBlocks } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { ChevronLeft, ChevronRight, Menu, X, PlayCircle, BookOpen, CheckCircle } from "lucide-react";
import type { Block } from "@workspace/api-client-react";

function QuizBlock({ block }: { block: Block }) {
  const content = block.content as any;
  const [selected, setSelected] = useState<string>("");
  const [submitted, setSubmitted] = useState(false);

  const isCorrect = selected === content.correctAnswerIndex?.toString();

  return (
    <div className="bg-card border rounded-xl p-6 shadow-sm my-6">
      <h3 className="text-lg font-bold mb-4">{content.question}</h3>
      <RadioGroup value={selected} onValueChange={setSelected} disabled={submitted}>
        <div className="space-y-3">
          {content.options?.map((opt: string, i: number) => (
            <div key={i} className={`flex items-center space-x-3 border rounded-lg p-4 transition-colors ${selected === i.toString() ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'}`}>
              <RadioGroupItem value={i.toString()} id={`opt-${block.id}-${i}`} />
              <Label htmlFor={`opt-${block.id}-${i}`} className="flex-1 cursor-pointer">{opt}</Label>
            </div>
          ))}
        </div>
      </RadioGroup>
      <div className="mt-6">
        {!submitted ? (
          <Button onClick={() => setSubmitted(true)} disabled={!selected}>Submit Answer</Button>
        ) : (
          <div className={`p-4 rounded-lg ${isCorrect ? 'bg-success/10 text-success-foreground border border-success/20' : 'bg-destructive/10 text-destructive-foreground border border-destructive/20'}`}>
            <p className="font-bold flex items-center gap-2">
              {isCorrect ? <CheckCircle className="w-5 h-5 text-success" /> : <X className="w-5 h-5 text-destructive" />}
              {isCorrect ? "Correct!" : "Incorrect"}
            </p>
            {content.feedback && <p className="mt-2 text-sm opacity-90">{content.feedback}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function ScenarioBlock({ block }: { block: Block }) {
  const content = block.content as any;
  const [selected, setSelected] = useState<string>("");
  const [submitted, setSubmitted] = useState(false);

  return (
    <div className="bg-surface border-2 border-primary/20 rounded-xl p-6 shadow-sm my-6">
      <div className="flex items-center gap-2 text-primary font-bold mb-4">
        <PlayCircle className="w-5 h-5" /> Scenario
      </div>
      <div className="prose prose-sm md:prose-base dark:prose-invert mb-6 text-foreground">
        {content.scenario}
      </div>
      <div className="bg-card border rounded-lg p-6">
        <h4 className="font-bold mb-4">{content.question}</h4>
        <RadioGroup value={selected} onValueChange={setSelected} disabled={submitted}>
          <div className="space-y-3">
            {content.options?.map((opt: string, i: number) => (
              <div key={i} className={`flex items-center space-x-3 border rounded-lg p-4 transition-colors ${selected === i.toString() ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'}`}>
                <RadioGroupItem value={i.toString()} id={`sce-${block.id}-${i}`} />
                <Label htmlFor={`sce-${block.id}-${i}`} className="flex-1 cursor-pointer">{opt}</Label>
              </div>
            ))}
          </div>
        </RadioGroup>
        <div className="mt-6">
          {!submitted ? (
            <Button onClick={() => setSubmitted(true)} disabled={!selected}>Make Decision</Button>
          ) : (
            <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
              <p className="font-bold">Outcome</p>
              <p className="mt-2 text-sm">{content.feedback}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Preview() {
  const params = useParams();
  const id = params.id!;

  const { data: course, isLoading: isCourseLoading } = useGetCourse(id);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    if (course && !activePageId) {
      if (course.modules?.[0]?.pages?.[0]) {
        setActivePageId(course.modules[0].pages[0].id);
      }
    }
  }, [course, activePageId]);

  const { data: blocks = [], isLoading: isBlocksLoading } = useListBlocks(activePageId || "", {
    query: {
      enabled: !!activePageId,
    }
  });

  if (isCourseLoading) {
    return <div className="min-h-screen flex items-center justify-center">Loading course...</div>;
  }

  if (!course) {
    return <div className="min-h-screen flex items-center justify-center">Course not found</div>;
  }

  // Flatten pages for navigation
  const allPages: { id: string; title: string; moduleId: string; moduleTitle: string }[] = [];
  course.modules?.forEach((mod: any) => {
    mod.pages?.forEach((page: any) => {
      allPages.push({
        id: page.id,
        title: page.title,
        moduleId: mod.id,
        moduleTitle: mod.title,
      });
    });
  });

  const currentIndex = allPages.findIndex(p => p.id === activePageId);
  const totalPages = allPages.length;
  const progress = totalPages > 0 ? ((currentIndex + 1) / totalPages) * 100 : 0;
  
  const prevPage = currentIndex > 0 ? allPages[currentIndex - 1] : null;
  const nextPage = currentIndex < totalPages - 1 ? allPages[currentIndex + 1] : null;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Top Navbar */}
      <header className="h-14 bg-card border-b flex items-center justify-between px-4 shrink-0 sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setSidebarOpen(!sidebarOpen)}>
            {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </Button>
          <div className="font-bold text-lg hidden sm:block">{course.title}</div>
        </div>
        <div className="flex items-center gap-4 flex-1 justify-end max-w-md">
          <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
            {currentIndex + 1} of {totalPages}
          </span>
          <Progress value={progress} className="h-2 w-full max-w-[200px]" />
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Sidebar */}
        <div className={`absolute md:relative inset-y-0 left-0 w-72 bg-surface border-r z-20 transform transition-transform duration-200 ease-in-out flex flex-col ${sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}>
          <div className="p-4 font-bold text-sm text-muted-foreground flex items-center gap-2 border-b shrink-0">
            <BookOpen className="w-4 h-4" /> Course Outline
          </div>
          <ScrollArea className="flex-1">
            <div className="p-4 space-y-6">
              {course.modules?.map((mod: any, mIdx: number) => (
                <div key={mod.id}>
                  <h3 className="font-bold text-sm mb-2 text-foreground">
                    Module {mIdx + 1}: {mod.title}
                  </h3>
                  <div className="space-y-1 ml-2 pl-2 border-l-2 border-muted">
                    {mod.pages?.map((page: any) => {
                      const isActive = activePageId === page.id;
                      return (
                        <button
                          key={page.id}
                          className={`w-full text-left px-3 py-2 text-sm rounded-md transition-colors ${isActive ? 'bg-primary/10 text-primary font-bold' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
                          onClick={() => {
                            setActivePageId(page.id);
                            setSidebarOpen(false);
                          }}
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
        </div>

        {/* Backdrop for mobile */}
        {sidebarOpen && (
          <div 
            className="absolute inset-0 bg-background/80 backdrop-blur-sm z-10 md:hidden" 
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col overflow-hidden bg-background">
          <ScrollArea className="flex-1">
            <div className="max-w-3xl mx-auto w-full p-6 md:p-12">
              <h1 className="text-3xl md:text-4xl font-bold mb-8 text-foreground">
                {allPages[currentIndex]?.title}
              </h1>

              {isBlocksLoading ? (
                <div className="space-y-4">
                  <div className="h-4 bg-muted rounded w-full animate-pulse" />
                  <div className="h-4 bg-muted rounded w-5/6 animate-pulse" />
                  <div className="h-4 bg-muted rounded w-4/6 animate-pulse" />
                </div>
              ) : blocks.length === 0 ? (
                <div className="text-center py-20 text-muted-foreground border-2 border-dashed rounded-xl">
                  This page has no content yet.
                </div>
              ) : (
                <div className="space-y-8 pb-20">
                  {blocks.map((block: Block) => {
                    const content = block.content as any;
                    switch (block.type) {
                      case "text":
                        return (
                          <div 
                            key={block.id} 
                            className="prose prose-slate dark:prose-invert max-w-none text-foreground leading-relaxed"
                            dangerouslySetInnerHTML={{ __html: content.html }} 
                          />
                        );
                      case "callout":
                        return (
                          <div key={block.id} className={`p-6 rounded-xl border-l-4 my-6 ${
                            content.variant === 'info' ? 'bg-blue-50 border-blue-500 text-blue-900 dark:bg-blue-950 dark:text-blue-100' :
                            content.variant === 'warning' ? 'bg-amber-50 border-amber-500 text-amber-900 dark:bg-amber-950 dark:text-amber-100' :
                            content.variant === 'tip' ? 'bg-green-50 border-green-500 text-green-900 dark:bg-green-950 dark:text-green-100' :
                            'bg-red-50 border-red-500 text-red-900 dark:bg-red-950 dark:text-red-100'
                          }`}>
                            {content.title && <h4 className="font-bold text-lg mb-2">{content.title}</h4>}
                            <p className="opacity-90 leading-relaxed">{content.body}</p>
                          </div>
                        );
                      case "image":
                        return (
                          <figure key={block.id} className="my-8">
                            <img src={content.src} alt={content.alt} className="rounded-xl w-full h-auto shadow-sm border" />
                            {content.caption && <figcaption className="text-center text-sm text-muted-foreground mt-3">{content.caption}</figcaption>}
                          </figure>
                        );
                      case "divider":
                        return <Separator key={block.id} className="my-12" />;
                      case "video":
                        return (
                          <div key={block.id} className="aspect-video w-full my-8 rounded-xl overflow-hidden border shadow-sm">
                            <iframe src={content.url} className="w-full h-full" allowFullScreen />
                          </div>
                        );
                      case "quiz":
                        return <QuizBlock key={block.id} block={block} />;
                      case "scenario":
                        return <ScenarioBlock key={block.id} block={block} />;
                      case "accordion":
                        return (
                          <Accordion key={block.id} type="single" collapsible className="w-full my-6 bg-card border rounded-xl px-4">
                            {content.items?.map((item: any, i: number) => (
                              <AccordionItem key={i} value={`item-${i}`} className="border-b-0 border-t first:border-t-0">
                                <AccordionTrigger className="font-semibold text-left hover:no-underline py-4">
                                  {item.title}
                                </AccordionTrigger>
                                <AccordionContent className="text-muted-foreground leading-relaxed pb-4">
                                  {item.body}
                                </AccordionContent>
                              </AccordionItem>
                            ))}
                          </Accordion>
                        );
                      default:
                        return null;
                    }
                  })}
                </div>
              )}
            </div>
          </ScrollArea>
          
          {/* Bottom Navigation */}
          <div className="bg-card border-t p-4 shrink-0 flex justify-between items-center z-10 shadow-[0_-4px_10px_rgba(0,0,0,0.02)]">
            <Button 
              variant="outline" 
              disabled={!prevPage} 
              onClick={() => prevPage && setActivePageId(prevPage.id)}
              className="gap-2"
            >
              <ChevronLeft className="w-4 h-4" /> Previous
            </Button>
            
            <Button 
              className="gap-2 bg-primary"
              disabled={!nextPage} 
              onClick={() => nextPage && setActivePageId(nextPage.id)}
            >
              Next <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}