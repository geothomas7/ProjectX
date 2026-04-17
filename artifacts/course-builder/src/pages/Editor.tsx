import { useState, useRef, useEffect, useCallback } from "react";
import { useLocation, useParams } from "wouter";
import {
  useGetCourse, useUpdateCourse, useListBlocks, useUpdateBlock,
  useCreateBlock, useDeleteBlock, useMoveBlock,
  useCreateModule, useCreatePage,
  getGetCourseQueryKey, getListBlocksQueryKey,
} from "@workspace/api-client-react";
import type { Block, BlockType, ModuleWithPages } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  ArrowLeft, Play, Layout, Type, MessageSquare, Image as ImageIcon,
  CheckSquare, Minus, ListCollapse, Plus, Video, Check, Loader2, ChevronDown, ChevronRight, PlayCircle,
} from "lucide-react";
import { EditorBlock, DEFAULT_BLOCK_CONTENT } from "@/components/blocks/EditorBlock";

type SaveStatus = "saved" | "saving" | "idle";

const BLOCK_TYPES: { type: BlockType; icon: React.ReactNode; label: string }[] = [
  { type: "text", icon: <Type className="w-4 h-4" />, label: "Text" },
  { type: "callout", icon: <MessageSquare className="w-4 h-4" />, label: "Callout" },
  { type: "quiz", icon: <CheckSquare className="w-4 h-4" />, label: "Quiz" },
  { type: "scenario", icon: <PlayCircle className="w-4 h-4" />, label: "Scenario" },
  { type: "image", icon: <ImageIcon className="w-4 h-4" />, label: "Image" },
  { type: "accordion", icon: <ListCollapse className="w-4 h-4" />, label: "Accordion" },
  { type: "divider", icon: <Minus className="w-4 h-4" />, label: "Divider" },
  { type: "video", icon: <Video className="w-4 h-4" />, label: "Video" },
];

function SaveIndicator({ status }: { status: SaveStatus }) {
  if (status === "idle") return null;
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {status === "saving"
        ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...</>
        : <><Check className="w-3.5 h-3.5 text-success" /> All changes saved</>
      }
    </div>
  );
}

function AddBlockRow({ onAdd }: { onAdd: (type: BlockType) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative py-3 group">
      <div className="absolute inset-0 flex items-center" aria-hidden="true">
        <div className="w-full border-t border-dashed border-border group-hover:border-primary/40 transition-colors" />
      </div>
      <div className="relative flex justify-center">
        <button
          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-card border text-xs text-muted-foreground hover:text-foreground hover:border-primary/40 shadow-sm opacity-0 group-hover:opacity-100 transition-opacity"
          onClick={() => setOpen(o => !o)}
        >
          <Plus className="w-3 h-3" /> Add block
        </button>
      </div>
      {open && (
        <div className="relative z-10 mt-2 flex flex-wrap gap-2 justify-center">
          {BLOCK_TYPES.map(bt => (
            <Button
              key={bt.type}
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => { onAdd(bt.type); setOpen(false); }}
            >
              {bt.icon} {bt.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Editor() {
  const params = useParams();
  const id = params.id!;
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();

  const { data: course, isLoading: isCourseLoading } = useGetCourse(id);
  const updateCourse = useUpdateCourse();
  const createModule = useCreateModule();
  const createPage = useCreatePage();

  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [courseTitle, setCourseTitle] = useState("");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());
  const titleInitRef = useRef<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (course && titleInitRef.current !== course.id) {
      setCourseTitle(course.title);
      titleInitRef.current = course.id;
      if (!selectedPageId && course.modules?.[0]?.pages?.[0]) {
        setSelectedPageId(course.modules[0].pages[0].id);
      }
      setExpandedModules(new Set((course.modules ?? []).map(m => m.id)));
    }
  }, [course, selectedPageId]);

  const { data: blocks = [], isLoading: isBlocksLoading } = useListBlocks(selectedPageId ?? "", {
    query: { enabled: !!selectedPageId } as never,
  });

  const createBlock = useCreateBlock();
  const updateBlock = useUpdateBlock();
  const deleteBlock = useDeleteBlock();
  const moveBlock = useMoveBlock();

  const invalidateBlocks = useCallback(() => {
    if (selectedPageId) {
      queryClient.invalidateQueries({ queryKey: getListBlocksQueryKey(selectedPageId) });
    }
  }, [queryClient, selectedPageId]);

  const handleTitleBlur = () => {
    if (courseTitle !== course?.title) {
      updateCourse.mutate({ id, data: { title: courseTitle } });
    }
  };

  const showSaved = () => {
    setSaveStatus("saved");
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => setSaveStatus("idle"), 2500);
  };

  const handleUpdateBlock = useCallback((blockId: string, content: Record<string, unknown>) => {
    setSaveStatus("saving");
    updateBlock.mutate(
      { blockId, data: { content } },
      { onSuccess: () => { invalidateBlocks(); showSaved(); } }
    );
  }, [updateBlock, invalidateBlocks]);

  const handleDeleteBlock = useCallback((blockId: string) => {
    deleteBlock.mutate({ blockId }, { onSuccess: invalidateBlocks });
  }, [deleteBlock, invalidateBlocks]);

  const handleMoveBlock = useCallback((blockId: string, direction: "up" | "down") => {
    moveBlock.mutate({ blockId, data: { direction } }, { onSuccess: invalidateBlocks });
  }, [moveBlock, invalidateBlocks]);

  const handleAddBlock = useCallback((type: BlockType, sortOrder: number) => {
    if (!selectedPageId) return;
    const content = DEFAULT_BLOCK_CONTENT[type] ?? {};
    createBlock.mutate(
      { pageId: selectedPageId, data: { type, content, sortOrder } },
      { onSuccess: invalidateBlocks }
    );
  }, [createBlock, selectedPageId, invalidateBlocks]);

  const handleAddModule = async () => {
    const created = await createModule.mutateAsync({
      courseId: id,
      data: { title: "New Module", sortOrder: (course?.modules?.length ?? 0) },
    });
    await createPage.mutateAsync({
      courseId: id,
      moduleId: created.id,
      data: { title: "Introduction", sortOrder: 0 },
    });
    queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(id) });
    setExpandedModules(prev => new Set([...prev, created.id]));
  };

  const handleAddPage = async (moduleId: string, modulePageCount: number) => {
    const created = await createPage.mutateAsync({
      courseId: id,
      moduleId,
      data: { title: "New Page", sortOrder: modulePageCount },
    });
    queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(id) });
    setSelectedPageId(created.id);
  };

  const toggleModule = (modId: string) => setExpandedModules(prev => {
    const next = new Set(prev);
    if (next.has(modId)) next.delete(modId); else next.add(modId);
    return next;
  });

  if (isCourseLoading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-surface overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 bg-card border-b flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/dashboard")} title="Back to dashboard">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <Input
            value={courseTitle}
            onChange={e => setCourseTitle(e.target.value)}
            onBlur={handleTitleBlur}
            className="w-60 font-bold border-transparent hover:border-border focus:border-primary bg-transparent"
          />
        </div>
        <div className="flex items-center gap-3">
          <SaveIndicator status={saveStatus} />
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => window.open(`/preview/${id}`, "_blank")}
          >
            <Play className="w-4 h-4" /> Preview
          </Button>
          <Button
            size="sm"
            className="bg-primary gap-1.5"
            onClick={() => setLocation(`/course/${id}/publish`)}
          >
            Review & Publish
          </Button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar — Module/Page Navigation */}
        <div className="w-64 bg-card border-r shrink-0 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide shrink-0">
            <Layout className="w-3.5 h-3.5" /> Curriculum
          </div>
          <ScrollArea className="flex-1">
            <div className="p-3 space-y-3">
              {(course?.modules ?? []).map((mod: ModuleWithPages, mIdx: number) => {
                const isExpanded = expandedModules.has(mod.id);
                return (
                  <div key={mod.id}>
                    <div
                      className="flex items-center gap-1 w-full px-2 py-1.5 rounded-md hover:bg-muted/40 cursor-pointer group"
                      onClick={() => toggleModule(mod.id)}
                    >
                      {isExpanded
                        ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      }
                      <span className="font-semibold text-xs flex-1 truncate">
                        M{mIdx + 1}: {mod.title}
                      </span>
                    </div>
                    {isExpanded && (
                      <div className="pl-5 pr-2 space-y-0.5 mt-0.5">
                        {(mod.pages ?? []).map(page => (
                          <button
                            key={page.id}
                            className={`w-full text-left px-3 py-1.5 text-xs rounded-md transition-colors truncate ${
                              selectedPageId === page.id
                                ? "bg-primary/10 text-primary font-semibold"
                                : "text-muted-foreground hover:bg-muted"
                            }`}
                            onClick={() => setSelectedPageId(page.id)}
                          >
                            {page.title}
                          </button>
                        ))}
                        <button
                          className="w-full text-left px-3 py-1 text-xs text-muted-foreground hover:text-primary flex items-center gap-1 opacity-0 hover:opacity-100 group-hover:opacity-60 transition-opacity focus:opacity-100"
                          onClick={(e) => { e.stopPropagation(); handleAddPage(mod.id, mod.pages?.length ?? 0); }}
                        >
                          <Plus className="w-3 h-3" /> Add page
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
          <div className="p-3 border-t shrink-0">
            <Button
              variant="outline"
              size="sm"
              className="w-full h-8 text-xs gap-1.5"
              onClick={handleAddModule}
              disabled={createModule.isPending}
            >
              <Plus className="w-3.5 h-3.5" /> Add Module
            </Button>
          </div>
        </div>

        {/* Center Canvas */}
        <div className="flex-1 overflow-y-auto bg-surface p-8 flex justify-center">
          {!selectedPageId ? (
            <div className="flex items-center justify-center h-full text-muted-foreground">
              Select a page from the sidebar to start editing
            </div>
          ) : (
            <div className="w-full max-w-3xl bg-card rounded-xl shadow-sm border min-h-[600px] p-8">
              {isBlocksLoading ? (
                <div className="flex justify-center py-20">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                </div>
              ) : (
                <div>
                  {blocks.length === 0 ? (
                    <div className="text-center py-16 text-muted-foreground">
                      <p className="mb-4">This page has no blocks yet.</p>
                      <div className="flex gap-2 justify-center flex-wrap">
                        {BLOCK_TYPES.slice(0, 4).map(bt => (
                          <Button key={bt.type} variant="outline" size="sm" className="gap-1.5" onClick={() => handleAddBlock(bt.type, 0)}>
                            {bt.icon} {bt.label}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      {blocks.map((block: Block, index: number) => (
                        <div key={block.id}>
                          <EditorBlock
                            block={block}
                            index={index}
                            total={blocks.length}
                            onUpdate={handleUpdateBlock}
                            onDelete={handleDeleteBlock}
                            onMove={handleMoveBlock}
                          />
                          <AddBlockRow onAdd={(type) => handleAddBlock(type, index + 1)} />
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right placeholder panel */}
        <div className="w-64 bg-card border-l shrink-0 hidden xl:flex flex-col">
          <div className="px-4 py-3 border-b text-xs font-semibold text-muted-foreground uppercase tracking-wide">
            AI Assistant
          </div>
          <div className="flex-1 flex items-center justify-center p-6 text-center">
            <p className="text-xs text-muted-foreground leading-relaxed">
              AI content refinement coming soon. Use the Review & Publish flow to run an AI quality check on your course.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
