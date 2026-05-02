import { useGetCourse, useGenerateCourse, useUpdateCourse, useUpdateModule, useDeleteModule, useCreateModule, useUpdatePage, useDeletePage, useCreatePage, useListCourseMessages, useRefinePlan, useListCourseVersions, useRestoreCourseVersion } from "@workspace/api-client-react";
import { useLocation, useParams } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { Loader2, Plus, Trash2, ChevronDown, ChevronRight, ArrowLeft, Send, Sparkles } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetCourseQueryKey, getListCourseMessagesQueryKey, getListCourseVersionsQueryKey } from "@workspace/api-client-react";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { ClarifyingChips } from "@/components/ClarifyingChips";

interface LocalModule {
  id: string;
  title: string;
  pages: { id: string; title: string }[];
  isNew?: boolean;
  expanded?: boolean;
}

export default function Plan() {
  const params = useParams();
  const id = params.id!;
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: course, isLoading } = useGetCourse(id);
  useDocumentTitle(course ? `${course.title} · Plan` : "Plan");
  const { data: messages = [] } = useListCourseMessages(id, { query: { refetchInterval: 3000 } as never });
  const generateCourse = useGenerateCourse();
  const updateCourse = useUpdateCourse();
  const updateModule = useUpdateModule();
  const deleteModule = useDeleteModule();
  const createModule = useCreateModule();
  const updatePage = useUpdatePage();
  const deletePage = useDeletePage();
  const createPage = useCreatePage();
  const refinePlan = useRefinePlan();
  const { data: versionsPage } = useListCourseVersions(id, undefined, { query: { refetchInterval: 5000 } as never });
  const versions = versionsPage?.items ?? [];
  const restoreVersion = useRestoreCourseVersion();
  const lastVersionIdRef = useRef<string | null>(null);
  const suppressNextVersionRef = useRef(false);

  useEffect(() => {
    const newest = versions[0];
    const previous = versions[1];
    if (!newest) return;
    if (lastVersionIdRef.current === null) {
      lastVersionIdRef.current = newest.id;
      return;
    }
    if (newest.id === lastVersionIdRef.current) return;
    lastVersionIdRef.current = newest.id;
    if (suppressNextVersionRef.current) {
      suppressNextVersionRef.current = false;
      return;
    }
    if (!previous) return;
    toast({
      title: "Changes saved",
      description: `Checkpoint v${newest.version} · ${newest.label}`,
      duration: 15000,
      action: (
        <ToastAction
          altText="Undo last change"
          data-testid="toast-undo"
          onClick={() => {
            suppressNextVersionRef.current = true;
            restoreVersion.mutate(
              { id, versionId: previous.id },
              {
                onSuccess: () => {
                  queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(id) });
                  queryClient.invalidateQueries({ queryKey: getListCourseVersionsQueryKey(id) });
                  toast({ title: "Reverted", description: `Restored to v${previous.version}.` });
                },
                onError: (err: unknown) => {
                  suppressNextVersionRef.current = false;
                  toast({ title: "Undo failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
                },
              }
            );
          }}
        >
          Undo
        </ToastAction>
      ),
    });
  }, [versions, id, queryClient, restoreVersion, toast]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [outcomes, setOutcomes] = useState<string[]>([]);
  const [modules, setModules] = useState<LocalModule[]>([]);
  const [style, setStyle] = useState("Conversational");
  const [audience, setAudience] = useState("");
  const [length, setLength] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!course) return;
    setTitle(course.title);
    setDescription(course.description ?? "");
    const brief = course.courseBrief as Record<string, unknown>;
    const lo = Array.isArray(brief?.learningOutcomes) ? (brief.learningOutcomes as string[]) : [];
    setOutcomes(lo);
    const inferredStyle = typeof brief?.style === "string" ? (brief.style as string) : "Conversational";
    setStyle(inferredStyle);
    setAudience(typeof brief?.audience === "string" ? (brief.audience as string) : "");
    setLength(typeof brief?.length === "string" ? (brief.length as string) : "");
    const mods: LocalModule[] = (course.modules ?? []).map(m => ({
      id: m.id,
      title: m.title,
      pages: (m.pages ?? []).map(p => ({ id: p.id, title: p.title })),
    }));
    setModules(mods);
    setExpandedModules(new Set(mods.map(m => m.id)));
  }, [course]);

  const addOutcome = () => setOutcomes(prev => [...prev, ""]);
  const updateOutcome = (idx: number, val: string) =>
    setOutcomes(prev => prev.map((o, i) => (i === idx ? val : o)));
  const removeOutcome = (idx: number) =>
    setOutcomes(prev => prev.filter((_, i) => i !== idx));

  const toggleModule = (modId: string) =>
    setExpandedModules(prev => {
      const next = new Set(prev);
      if (next.has(modId)) next.delete(modId); else next.add(modId);
      return next;
    });

  const updateModuleTitle = (modId: string, val: string) =>
    setModules(prev => prev.map(m => m.id === modId ? { ...m, title: val } : m));

  const removeLocalModule = (modId: string) =>
    setModules(prev => prev.filter(m => m.id !== modId));

  const addLocalPage = (modId: string) =>
    setModules(prev => prev.map(m =>
      m.id === modId
        ? { ...m, pages: [...m.pages, { id: `new-${Date.now()}`, title: "New Page" }] }
        : m
    ));

  const updateLocalPage = (modId: string, pageId: string, val: string) =>
    setModules(prev => prev.map(m =>
      m.id === modId
        ? { ...m, pages: m.pages.map(p => p.id === pageId ? { ...p, title: val } : p) }
        : m
    ));

  const removeLocalPage = (modId: string, pageId: string) =>
    setModules(prev => prev.map(m =>
      m.id === modId ? { ...m, pages: m.pages.filter(p => p.id !== pageId) } : m
    ));

  const addLocalModule = () => {
    const tempId = `new-${Date.now()}`;
    setModules(prev => [...prev, { id: tempId, title: "New Module", pages: [{ id: `new-page-${Date.now()}`, title: "Introduction" }], isNew: true }]);
    setExpandedModules(prev => new Set([...prev, tempId]));
  };

  const sendChatMessage = async (raw: string) => {
    const message = raw.trim();
    if (!message || refinePlan.isPending) return;
    try {
      await refinePlan.mutateAsync({ id, data: { message } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(id) }),
        queryClient.invalidateQueries({ queryKey: getListCourseMessagesQueryKey(id) }),
      ]);
    } catch (err: unknown) {
      toast({ title: "Refinement failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
    }
  };

  const handleSendChat = async () => {
    if (!chatInput.trim() || refinePlan.isPending) return;
    const message = chatInput.trim();
    setChatInput("");
    await sendChatMessage(message);
  };

  // Clicking a chip is identical to typing the chip text and hitting send —
  // it goes through the same refine-plan path so the AI sees a real user
  // message in the thread.
  const handlePickChip = (option: string) => {
    if (refinePlan.isPending) return;
    void sendChatMessage(option);
  };

  const handleApprove = async () => {
    if (!course) return;
    setIsSaving(true);

    try {
      const brief = course.courseBrief as Record<string, unknown>;
      await updateCourse.mutateAsync({
        id,
        data: {
          title,
          description,
          courseBrief: { ...brief, learningOutcomes: outcomes, style, audience, length },
        },
      });

      const originalModuleIds = new Set((course.modules ?? []).map(m => m.id));
      const keptModuleIds = new Set(modules.filter(m => !m.isNew).map(m => m.id));

      for (const orig of course.modules ?? []) {
        if (!keptModuleIds.has(orig.id)) {
          await deleteModule.mutateAsync({ courseId: id, moduleId: orig.id });
        }
      }

      for (let mi = 0; mi < modules.length; mi++) {
        const m = modules[mi];
        let realModuleId = m.id;

        if (m.isNew || !originalModuleIds.has(m.id)) {
          const created = await createModule.mutateAsync({
            courseId: id,
            data: { title: m.title, sortOrder: mi },
          });
          realModuleId = created.id;
        } else {
          await updateModule.mutateAsync({
            courseId: id,
            moduleId: m.id,
            data: { title: m.title, sortOrder: mi },
          });
        }

        const originalModule = (course.modules ?? []).find(om => om.id === m.id);
        const originalPageIds = new Set((originalModule?.pages ?? []).map(p => p.id));
        const keptPageIds = new Set(m.pages.filter(p => !p.id.startsWith("new-")).map(p => p.id));

        for (const origPage of originalModule?.pages ?? []) {
          if (!keptPageIds.has(origPage.id)) {
            await deletePage.mutateAsync({ courseId: id, moduleId: m.id, pageId: origPage.id });
          }
        }

        for (let pi = 0; pi < m.pages.length; pi++) {
          const p = m.pages[pi];
          if (p.id.startsWith("new-") || !originalPageIds.has(p.id)) {
            await createPage.mutateAsync({
              courseId: id,
              moduleId: realModuleId,
              data: { title: p.title, sortOrder: pi },
            });
          } else {
            await updatePage.mutateAsync({
              courseId: id,
              moduleId: m.id,
              pageId: p.id,
              data: { title: p.title, sortOrder: pi },
            });
          }
        }
      }

      await queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(id) });

      const recommendedTone = ((brief.recommendedTone as string) || "professional") as "professional" | "conversational" | "scenario_based" | "technical";
      generateCourse.mutate(
        { id, data: { tone: recommendedTone, courseBrief: { ...brief, learningOutcomes: outcomes, style, audience, length } } },
        {
          onSuccess: () => setLocation(`/course/${id}/generate`),
          onError: (err: unknown) => {
            toast({ title: "Failed to start generation", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
            setIsSaving(false);
          },
        }
      );
    } catch (err: unknown) {
      toast({ title: "Failed to save plan", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div role="status" aria-live="polite" className="min-h-screen flex items-center justify-center">
        <Loader2 className="animate-spin w-8 h-8 text-primary" aria-hidden="true" />
        <span className="sr-only">Loading course plan…</span>
      </div>
    );
  }

  if (!course) {
    return (
      <main id="main-content" className="min-h-screen flex flex-col items-center justify-center p-8 text-center gap-4">
        <h1 className="text-2xl font-bold">Course not found</h1>
        <p className="text-muted-foreground">This course may have been deleted or you don't have access.</p>
        <Button onClick={() => setLocation("/dashboard")}>Back to dashboard</Button>
      </main>
    );
  }

  const isPending = isSaving || generateCourse.isPending;
  const pendingClarifying = course.pendingClarifyingQuestion;
  const pendingClarifyingOptions = course.pendingClarifyingOptions ?? null;

  return (
    <div className="min-h-screen flex flex-col bg-surface pb-44 sm:pb-32">
      <header className="bg-card border-b px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <Button variant="ghost" size="sm" className="gap-1.5 shrink-0" onClick={() => setLocation("/dashboard")} aria-label="Back to dashboard">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" /> <span className="hidden sm:inline">Back</span>
          </Button>
          <h1 className="font-bold text-base sm:text-xl truncate">Review Your Course Plan</h1>
        </div>
      </header>

      <main id="main-content" className="flex-1 max-w-3xl mx-auto w-full p-4 sm:p-6 space-y-6 sm:space-y-8">
        {/* Inferred style / audience / length hints — editable */}
        <div className="bg-primary/5 border border-primary/20 rounded-lg px-4 py-2.5 text-sm">
          <div className="flex items-center gap-2 mb-1.5">
            <Sparkles className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <span className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Inferred from your prompt — edit to override</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <Label htmlFor="hint-style" className="text-xs text-muted-foreground">Style</Label>
              <Input id="hint-style" value={style} onChange={(e) => setStyle(e.target.value)} className="h-7 px-2 text-sm" data-testid="input-style" />
            </div>
            <div>
              <Label htmlFor="hint-audience" className="text-xs text-muted-foreground">Audience</Label>
              <Input id="hint-audience" value={audience} onChange={(e) => setAudience(e.target.value)} className="h-7 px-2 text-sm" data-testid="input-audience" placeholder="e.g. New managers" />
            </div>
            <div>
              <Label htmlFor="hint-length" className="text-xs text-muted-foreground">Length</Label>
              <Input id="hint-length" value={length} onChange={(e) => setLength(e.target.value)} className="h-7 px-2 text-sm" data-testid="input-length" placeholder="e.g. 30 min" />
            </div>
          </div>
        </div>

        {/* Pending clarifying question */}
        {pendingClarifying && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm space-y-2" data-testid="banner-clarifying" role="alert">
            <div className="font-semibold text-amber-900">A quick question before continuing</div>
            <div className="text-amber-800">{pendingClarifying}</div>
            <ClarifyingChips
              options={pendingClarifyingOptions}
              onPick={handlePickChip}
              disabled={refinePlan.isPending}
              ariaLabel="Suggested answers to clarifying question"
              testIdPrefix="chip-banner-clarifying"
            />
            <div className="text-xs text-amber-700">Tap a chip above or answer in the chat to continue.</div>
          </div>
        )}

        {/* Conversation thread */}
        {messages.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Refinement Conversation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {messages.map((m, idx) => {
                const isLastClarifying =
                  m.kind === "clarifying_question" &&
                  m.role !== "user" &&
                  idx === messages.length - 1;
                return (
                  <div key={m.id} className={`flex flex-col gap-1.5 ${m.role === "user" ? "items-end" : "items-start"}`}>
                    <div className={`rounded-lg px-3 py-2 max-w-[80%] text-sm ${m.role === "user" ? "bg-primary text-primary-foreground" : m.kind === "clarifying_question" ? "bg-amber-100 border border-amber-300" : "bg-muted"}`}>
                      {m.content}
                    </div>
                    {/* Only render chips on the most recent unanswered clarifying
                        question — earlier ones in the history have already been
                        responded to. */}
                    {isLastClarifying && (
                      <ClarifyingChips
                        options={m.options ?? null}
                        onPick={handlePickChip}
                        disabled={refinePlan.isPending}
                        ariaLabel="Suggested answers"
                        testIdPrefix={`chip-thread-${m.id}`}
                      />
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        {/* Course Brief */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Course Brief</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="course-title" className="text-sm text-muted-foreground">Title</Label>
              <Input
                id="course-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="font-semibold text-base"
                placeholder="Course title"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="course-description" className="text-sm text-muted-foreground">Description</Label>
              <Textarea
                id="course-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="resize-none"
                rows={3}
                placeholder="Course description"
              />
            </div>
          </CardContent>
        </Card>

        {/* Learning Outcomes */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Learning Outcomes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {outcomes.map((outcome, i) => (
              <div key={i} className="flex items-start gap-2">
                <div className="mt-2 w-5 h-5 rounded-full bg-primary/10 text-primary text-xs flex items-center justify-center font-bold shrink-0">
                  {i + 1}
                </div>
                <label htmlFor={`outcome-${i}`} className="sr-only">Learning outcome {i + 1}</label>
                <Input
                  id={`outcome-${i}`}
                  value={outcome}
                  onChange={(e) => updateOutcome(i, e.target.value)}
                  placeholder={`Learning outcome ${i + 1}`}
                  className="flex-1"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() => removeOutcome(i)}
                  disabled={outcomes.length <= 1}
                  aria-label={`Delete learning outcome ${i + 1}`}
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" className="gap-1.5" onClick={addOutcome}>
              <Plus className="w-4 h-4" /> Add Outcome
            </Button>
          </CardContent>
        </Card>

        {/* Module Outline */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Course Outline</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {modules.map((mod, mi) => (
              <div key={mod.id} className="border rounded-lg overflow-hidden">
                <div className="flex items-center gap-2 p-3 bg-muted/30">
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground rounded-sm"
                    onClick={() => toggleModule(mod.id)}
                    aria-expanded={expandedModules.has(mod.id)}
                    aria-label={`${expandedModules.has(mod.id) ? "Collapse" : "Expand"} module ${mi + 1}: ${mod.title}`}
                  >
                    {expandedModules.has(mod.id)
                      ? <ChevronDown className="w-4 h-4" aria-hidden="true" />
                      : <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    }
                  </button>
                  <span className="text-xs font-bold text-muted-foreground w-6 shrink-0">M{mi + 1}</span>
                  <label htmlFor={`mod-${mod.id}`} className="sr-only">Module {mi + 1} title</label>
                  <Input
                    id={`mod-${mod.id}`}
                    value={mod.title}
                    onChange={(e) => updateModuleTitle(mod.id, e.target.value)}
                    className="flex-1 h-8 text-sm font-semibold bg-transparent border-transparent shadow-none px-1 focus-visible:border-border focus-visible:bg-card"
                    placeholder="Module title"
                    aria-label={`Module ${mi + 1} title`}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="w-7 h-7 text-muted-foreground hover:text-destructive shrink-0"
                    onClick={() => removeLocalModule(mod.id)}
                    disabled={modules.length <= 1}
                    aria-label={`Delete module ${mi + 1}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </div>

                {expandedModules.has(mod.id) && (
                  <div className="p-3 space-y-2 bg-card">
                    {mod.pages.map((page, pi) => (
                      <div key={page.id} className="flex items-center gap-2 pl-6">
                        <div className="w-1.5 h-1.5 rounded-full bg-primary/40 shrink-0" />
                        <Input
                          value={page.title}
                          onChange={(e) => updateLocalPage(mod.id, page.id, e.target.value)}
                          className="flex-1 h-7 text-sm border-transparent shadow-none px-1 focus-visible:border-border"
                          placeholder={`Page ${pi + 1}`}
                          aria-label={`Page ${pi + 1} title`}
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="w-6 h-6 text-muted-foreground hover:text-destructive shrink-0"
                          onClick={() => removeLocalPage(mod.id, page.id)}
                          disabled={mod.pages.length <= 1}
                          aria-label={`Delete page ${pi + 1}`}
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-6 h-7 text-xs text-muted-foreground gap-1"
                      onClick={() => addLocalPage(mod.id)}
                    >
                      <Plus className="w-3 h-3" /> Add Page
                    </Button>
                  </div>
                )}
              </div>
            ))}

            <Button variant="outline" size="sm" className="gap-1.5 mt-2" onClick={addLocalModule}>
              <Plus className="w-4 h-4" /> Add Module
            </Button>
          </CardContent>
        </Card>
      </main>

      {/* Sticky bottom: chat + approve */}
      <div className="fixed bottom-0 left-0 right-0 bg-card border-t shadow-lg z-10">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-3 space-y-2">
          <div className="flex items-center gap-2">
            <label htmlFor="plan-chat-input" className="sr-only">Refine the plan via chat</label>
            <Input
              id="plan-chat-input"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSendChat(); } }}
              placeholder="Refine the plan: 'add a module on...', 'shorten module 2', 'change tone'..."
              disabled={refinePlan.isPending}
              data-testid="input-chat"
              className="flex-1"
            />
            <Button
              variant="outline"
              size="icon"
              onClick={handleSendChat}
              disabled={refinePlan.isPending || !chatInput.trim()}
              data-testid="button-send-chat"
              aria-label="Send refinement message"
            >
              {refinePlan.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground hidden sm:block">Edits, conversation, and outline are saved automatically.</p>
            <Button
              size="lg"
              className="bg-success hover:bg-success/90 text-white font-bold px-4 sm:px-8 gap-2 flex-1 sm:flex-initial"
              onClick={handleApprove}
              disabled={isPending}
              data-testid="button-approve"
            >
              {isPending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              Approve & Build Course
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
