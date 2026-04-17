import { useState, useRef, useEffect } from "react";
import { useLocation, useParams } from "wouter";
import { useGetCourse, useUpdateCourse, useListBlocks, useUpdateBlock, useCreateBlock, useDeleteBlock, useMoveBlock, getGetCourseQueryKey, getListBlocksQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { ArrowLeft, Play, ArrowUp, ArrowDown, Trash2, Plus, Layout, Type, Image as ImageIcon, CheckSquare, MessageSquare, ListCollapse, Minus, Video } from "lucide-react";
import type { Block, BlockType } from "@workspace/api-client-react";
import { Textarea } from "@/components/ui/textarea";

export default function Editor() {
  const params = useParams();
  const id = params.id!;
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();

  const { data: course, isLoading: isCourseLoading } = useGetCourse(id);
  const updateCourse = useUpdateCourse();

  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [courseTitle, setCourseTitle] = useState("");
  const titleInitRef = useRef<string | null>(null);

  useEffect(() => {
    if (course && titleInitRef.current !== course.id) {
      setCourseTitle(course.title);
      titleInitRef.current = course.id;
      
      // Auto-select first page if none selected
      if (!selectedPageId && course.modules?.[0]?.pages?.[0]) {
        setSelectedPageId(course.modules[0].pages[0].id);
      }
    }
  }, [course, selectedPageId]);

  const { data: blocks = [], isLoading: isBlocksLoading } = useListBlocks(selectedPageId || "", {
    query: {
      enabled: !!selectedPageId,
    }
  });

  const createBlock = useCreateBlock();
  const updateBlock = useUpdateBlock();
  const deleteBlock = useDeleteBlock();
  const moveBlock = useMoveBlock();

  const handleTitleBlur = () => {
    if (courseTitle !== course?.title) {
      updateCourse.mutate({ id, data: { title: courseTitle } });
    }
  };

  const handleAddBlock = (type: BlockType, index: number) => {
    if (!selectedPageId) return;
    
    let content: any = {};
    if (type === "text") content = { html: "<p>New text block...</p>" };
    if (type === "callout") content = { variant: "info", title: "Note", body: "Important information here." };
    if (type === "quiz") content = { question: "What is...?", options: ["A", "B", "C"], correctAnswerIndex: 0, feedback: "A is correct." };
    if (type === "scenario") content = { scenario: "Situation...", question: "What do you do?", options: ["A", "B"], feedback: "A is right." };
    if (type === "accordion") content = { items: [{ title: "Item 1", body: "Content 1" }] };
    if (type === "image") content = { src: "https://images.unsplash.com/photo-1517842645767-c639042777db?w=800", alt: "Image", caption: "" };
    if (type === "video") content = { url: "https://www.youtube.com/embed/dQw4w9WgXcQ" };

    createBlock.mutate(
      { pageId: selectedPageId, data: { type, content, sortOrder: index } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListBlocksQueryKey(selectedPageId) });
        }
      }
    );
  };

  const handleUpdateBlockContent = (blockId: string, content: any) => {
    updateBlock.mutate(
      { blockId, data: { content } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListBlocksQueryKey(selectedPageId!) });
        }
      }
    );
  };

  const handleDeleteBlock = (blockId: string) => {
    deleteBlock.mutate(
      { blockId },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListBlocksQueryKey(selectedPageId!) });
        }
      }
    );
  };

  const handleMoveBlock = (blockId: string, direction: "up" | "down") => {
    moveBlock.mutate(
      { blockId, data: { direction } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListBlocksQueryKey(selectedPageId!) });
        }
      }
    );
  };

  if (isCourseLoading) return <div className="p-8">Loading...</div>;

  return (
    <div className="h-screen flex flex-col bg-surface overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 bg-card border-b flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => setLocation('/dashboard')}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <Input 
            value={courseTitle}
            onChange={e => setCourseTitle(e.target.value)}
            onBlur={handleTitleBlur}
            className="w-64 font-bold border-transparent hover:border-border focus:border-primary bg-transparent"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" className="gap-2" onClick={() => window.open(`/preview/${id}`, '_blank')}>
            <Play className="w-4 h-4" /> Preview
          </Button>
          <Button className="bg-primary gap-2" onClick={() => setLocation(`/course/${id}/publish`)}>
            Review & Publish
          </Button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar */}
        <div className="w-64 bg-card border-r shrink-0 flex flex-col">
          <div className="p-4 border-b font-semibold text-sm flex items-center gap-2 text-muted-foreground">
            <Layout className="w-4 h-4" /> Curriculum
          </div>
          <ScrollArea className="flex-1">
            <div className="p-3 space-y-4">
              {course?.modules?.map((mod: any, mIdx: number) => (
                <div key={mod.id}>
                  <div className="font-semibold text-sm mb-1 px-2">Module {mIdx + 1}: {mod.title}</div>
                  <div className="space-y-1 pl-2 border-l ml-2 border-muted">
                    {mod.pages?.map((page: any) => (
                      <button
                        key={page.id}
                        className={`w-full text-left px-3 py-1.5 text-sm rounded-md transition-colors ${selectedPageId === page.id ? 'bg-primary/10 text-primary font-medium' : 'text-muted-foreground hover:bg-muted'}`}
                        onClick={() => setSelectedPageId(page.id)}
                      >
                        {page.title}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </div>

        {/* Center Canvas */}
        <div className="flex-1 flex justify-center bg-surface overflow-y-auto p-8">
          <div className="w-full max-w-3xl bg-card rounded-xl shadow-sm border min-h-[500px] flex flex-col">
            {selectedPageId ? (
              <div className="p-8 space-y-6">
                {blocks.map((block: Block, index: number) => (
                  <div key={block.id} className="group relative border border-transparent hover:border-border rounded-lg -mx-4 p-4 transition-colors">
                    {/* Hover Toolbar */}
                    <div className="absolute -right-4 top-4 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col gap-1 bg-card shadow-sm border rounded-md p-1">
                      <Button variant="ghost" size="icon" className="w-8 h-8 h-8 rounded-sm" onClick={() => handleMoveBlock(block.id, 'up')} disabled={index === 0}>
                        <ArrowUp className="w-4 h-4" />
                      </Button>
                      <Button variant="ghost" size="icon" className="w-8 h-8 h-8 rounded-sm" onClick={() => handleMoveBlock(block.id, 'down')} disabled={index === blocks.length - 1}>
                        <ArrowDown className="w-4 h-4" />
                      </Button>
                      <Separator />
                      <Button variant="ghost" size="icon" className="w-8 h-8 h-8 rounded-sm text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => handleDeleteBlock(block.id)}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>

                    {/* Block Render */}
                    <div className="w-full">
                      {block.type === 'text' && (
                        <Textarea 
                          className="w-full min-h-[100px] border-none shadow-none resize-none focus-visible:ring-0 p-0 text-base"
                          value={(block.content as any).html.replace(/<[^>]*>?/gm, '')}
                          onChange={(e) => handleUpdateBlockContent(block.id, { html: `<p>${e.target.value}</p>` })}
                        />
                      )}
                      
                      {block.type === 'callout' && (
                        <div className={`p-4 rounded-lg border-l-4 ${(block.content as any).variant === 'info' ? 'bg-blue-50 border-blue-500' : 'bg-muted border-primary'}`}>
                          <Input 
                            className="font-bold border-none shadow-none bg-transparent px-0 focus-visible:ring-0 h-6" 
                            value={(block.content as any).title}
                            onChange={(e) => handleUpdateBlockContent(block.id, { ...block.content, title: e.target.value })}
                          />
                          <Textarea 
                            className="border-none shadow-none bg-transparent px-0 resize-none focus-visible:ring-0 min-h-[60px]" 
                            value={(block.content as any).body}
                            onChange={(e) => handleUpdateBlockContent(block.id, { ...block.content, body: e.target.value })}
                          />
                        </div>
                      )}

                      {block.type === 'image' && (
                        <div className="space-y-2">
                          <img src={(block.content as any).src} alt={(block.content as any).alt} className="rounded-lg w-full max-h-[400px] object-cover" />
                          <Input 
                            placeholder="Caption (optional)" 
                            value={(block.content as any).caption}
                            className="text-sm text-center text-muted-foreground border-none shadow-none"
                            onChange={(e) => handleUpdateBlockContent(block.id, { ...block.content, caption: e.target.value })}
                          />
                        </div>
                      )}

                      {block.type === 'divider' && (
                        <Separator className="my-8" />
                      )}

                      {/* Add other blocks later if needed, simple representation for now */}
                      {(block.type === 'quiz' || block.type === 'scenario' || block.type === 'video' || block.type === 'accordion') && (
                        <div className="p-4 border border-dashed rounded-lg bg-muted/30 text-center text-sm text-muted-foreground">
                          [{block.type.toUpperCase()} BLOCK] Placeholder for editor view
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {/* Add Block Line */}
                <div className="relative py-4 group">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-dashed border-border group-hover:border-primary/50 transition-colors"></div>
                  </div>
                  <div className="relative flex justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className="bg-card border shadow-sm rounded-full p-1 flex gap-1">
                      <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => handleAddBlock('text', blocks.length)}><Type className="w-4 h-4" /> Text</Button>
                      <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => handleAddBlock('callout', blocks.length)}><MessageSquare className="w-4 h-4" /> Callout</Button>
                      <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => handleAddBlock('image', blocks.length)}><ImageIcon className="w-4 h-4" /> Image</Button>
                      <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => handleAddBlock('quiz', blocks.length)}><CheckSquare className="w-4 h-4" /> Quiz</Button>
                    </div>
                  </div>
                </div>

                {blocks.length === 0 && (
                  <div className="text-center py-20">
                    <p className="text-muted-foreground mb-4">This page is empty.</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-muted-foreground">
                Select a page from the sidebar to edit
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}