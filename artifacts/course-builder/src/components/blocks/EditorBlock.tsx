import { useState, useCallback, useRef } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useDndContext } from "@dnd-kit/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { ArrowUp, ArrowDown, Trash2, GripVertical, CheckSquare, PlayCircle, ChevronDown, ChevronUp, Video, Upload, Sparkles, Link as LinkIcon, Loader2, X, Wand2 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { useRewriteBlock } from "@workspace/api-client-react";
import type { Block, BlockType } from "@workspace/api-client-react";
import { ClarifyingChips } from "@/components/ClarifyingChips";
import {
  asText, asCallout, asQuiz, asScenario, asAccordion, asImage, asVideo, getOptionText,
  type CalloutContent,
} from "./types";

type SaveStatus = "saved" | "saving" | "unsaved";

interface EditorBlockProps {
  block: Block;
  index: number;
  total: number;
  courseId: string;
  onUpdate: (blockId: string, content: Record<string, unknown>) => void;
  onDelete: (blockId: string) => void;
  onMove: (blockId: string, direction: "up" | "down") => void;
  saveStatus?: SaveStatus;
}

const CALLOUT_VARIANTS: CalloutContent["variant"][] = ["info", "warning", "tip", "important"];
const CALLOUT_COLORS: Record<CalloutContent["variant"], string> = {
  info: "bg-blue-50 border-blue-400",
  warning: "bg-amber-50 border-amber-400",
  tip: "bg-green-50 border-green-400",
  important: "bg-red-50 border-red-400",
};

function TextEditor({ block, onUpdate }: { block: Block; onUpdate: EditorBlockProps["onUpdate"] }) {
  const c = asText(block.content);
  const [local, setLocal] = useState(c.html);
  const isDirty = useRef(false);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setLocal(e.target.value);
    isDirty.current = true;
  };

  const handleBlur = useCallback(() => {
    if (isDirty.current) {
      onUpdate(block.id, { html: local.startsWith("<") ? local : `<p>${local}</p>` });
      isDirty.current = false;
    }
  }, [block.id, local, onUpdate]);

  const displayValue = local.replace(/<[^>]*>?/gm, "");

  return (
    <Textarea
      className="w-full min-h-[120px] border-none shadow-none resize-none focus-visible:ring-0 p-0 text-base leading-relaxed"
      value={displayValue}
      onChange={handleChange}
      onBlur={handleBlur}
      placeholder="Write your content here..."
    />
  );
}

function CalloutEditor({ block, onUpdate }: { block: Block; onUpdate: EditorBlockProps["onUpdate"] }) {
  const c = asCallout(block.content);
  const borderClass = CALLOUT_COLORS[c.variant];

  const save = (patch: Partial<typeof c>) =>
    onUpdate(block.id, { ...block.content as object, ...patch });

  return (
    <div className={`p-4 rounded-lg border-l-4 ${borderClass} space-y-2`}>
      <div className="flex gap-2 mb-2">
        {CALLOUT_VARIANTS.map(v => (
          <button
            key={v}
            className={`text-xs px-2 py-0.5 rounded capitalize border ${c.variant === v ? "bg-white border-current font-bold" : "opacity-50 border-transparent"}`}
            onClick={() => save({ variant: v })}
          >
            {v}
          </button>
        ))}
      </div>
      <Input
        className="font-bold border-none shadow-none bg-transparent px-0 focus-visible:ring-0 h-7"
        value={c.title}
        onChange={(e) => save({ title: e.target.value })}
        placeholder="Callout title..."
      />
      <Textarea
        className="border-none shadow-none bg-transparent px-0 resize-none focus-visible:ring-0 min-h-[60px] text-sm"
        value={c.body}
        onChange={(e) => save({ body: e.target.value })}
        placeholder="Callout body..."
      />
    </div>
  );
}

function QuizEditor({ block, onUpdate }: { block: Block; onUpdate: EditorBlockProps["onUpdate"] }) {
  const c = asQuiz(block.content);

  const save = (patch: Partial<typeof c>) =>
    onUpdate(block.id, { ...block.content as object, ...patch });

  return (
    <div className="border rounded-xl p-4 bg-muted/10">
      <div className="flex items-center gap-2 text-sm font-bold text-muted-foreground mb-3">
        <CheckSquare className="w-4 h-4" /> Quiz
      </div>
      <Input
        className="font-semibold mb-3"
        value={c.question}
        onChange={(e) => save({ question: e.target.value })}
        placeholder="Quiz question..."
      />
      <div className="space-y-2">
        {c.options.map((opt, i) => {
          const text = getOptionText(opt);
          const isCorrect = c.correctAnswerIndex === i;
          return (
            <div key={i} className={`flex items-center gap-2 p-2 rounded-lg border ${isCorrect ? "border-green-400 bg-green-50" : "border-border"}`}>
              <button
                className={`w-4 h-4 rounded-full border-2 shrink-0 transition-colors ${isCorrect ? "border-green-500 bg-green-500" : "border-muted-foreground"}`}
                onClick={() => save({ correctAnswerIndex: i })}
                title="Mark as correct"
              />
              <Input
                className="flex-1 h-7 border-none shadow-none bg-transparent px-0 focus-visible:ring-0 text-sm"
                value={text}
                onChange={(e) => {
                  const newOptions = c.options.map((o, j) => j === i ? e.target.value : getOptionText(o));
                  save({ options: newOptions });
                }}
                placeholder={`Option ${i + 1}`}
              />
            </div>
          );
        })}
      </div>
      {(c.explanation || c.feedback) && (
        <p className="text-xs text-muted-foreground mt-3 italic">{c.explanation ?? c.feedback}</p>
      )}
    </div>
  );
}

function ScenarioEditor({ block, onUpdate }: { block: Block; onUpdate: EditorBlockProps["onUpdate"] }) {
  const c = asScenario(block.content);
  const scenarioText = c.situation ?? c.scenario ?? "";

  const save = (patch: Partial<typeof c>) =>
    onUpdate(block.id, { ...block.content as object, ...patch });

  return (
    <div className="border-2 border-primary/20 rounded-xl p-4 bg-surface">
      <div className="flex items-center gap-2 text-sm font-bold text-primary mb-3">
        <PlayCircle className="w-4 h-4" /> Scenario
      </div>
      <Textarea
        className="text-sm mb-3 bg-card"
        value={scenarioText}
        onChange={(e) => save({ situation: e.target.value, scenario: e.target.value })}
        placeholder="Describe the situation..."
        rows={3}
      />
      <Input
        className="font-semibold mb-3"
        value={c.question}
        onChange={(e) => save({ question: e.target.value })}
        placeholder="What should the learner decide?"
      />
      <div className="space-y-2">
        {c.options.map((opt, i) => {
          const text = getOptionText(opt);
          return (
            <div key={i} className="flex items-center gap-2 border rounded-lg p-2">
              <span className="w-5 h-5 text-xs font-bold text-muted-foreground flex items-center justify-center">{String.fromCharCode(65 + i)}</span>
              <Input
                className="flex-1 h-7 border-none shadow-none bg-transparent px-0 focus-visible:ring-0 text-sm"
                value={text}
                onChange={(e) => {
                  const newOptions = c.options.map((o, j) => j === i ? e.target.value : getOptionText(o));
                  save({ options: newOptions });
                }}
                placeholder={`Option ${String.fromCharCode(65 + i)}`}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AccordionEditor({ block, onUpdate }: { block: Block; onUpdate: EditorBlockProps["onUpdate"] }) {
  const c = asAccordion(block.content);
  const [expanded, setExpanded] = useState<Set<number>>(new Set([0]));

  const save = (items: typeof c.items) => onUpdate(block.id, { items });

  const toggle = (i: number) => setExpanded(prev => {
    const next = new Set(prev);
    if (next.has(i)) next.delete(i); else next.add(i);
    return next;
  });

  return (
    <div className="border rounded-xl bg-card overflow-hidden">
      <div className="text-xs font-bold text-muted-foreground px-4 py-2 border-b bg-muted/30">Accordion</div>
      {c.items.map((item, i) => (
        <div key={i} className="border-b last:border-b-0">
          <div
            className="flex items-center gap-2 px-4 py-3 cursor-pointer hover:bg-muted/20"
            onClick={() => toggle(i)}
          >
            <Input
              className="flex-1 font-semibold border-none shadow-none px-0 focus-visible:ring-0 h-7 bg-transparent text-sm"
              value={item.title}
              onChange={(e) => {
                const items = c.items.map((it, j) => j === i ? { ...it, title: e.target.value } : it);
                save(items);
              }}
              onClick={(e) => e.stopPropagation()}
              placeholder="Item title..."
            />
            {expanded.has(i) ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </div>
          {expanded.has(i) && (
            <div className="px-4 pb-3">
              <Textarea
                className="text-sm border-border bg-transparent resize-none"
                value={item.body}
                onChange={(e) => {
                  const items = c.items.map((it, j) => j === i ? { ...it, body: e.target.value } : it);
                  save(items);
                }}
                placeholder="Item body..."
                rows={3}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);

function ImageEditor({
  block,
  onUpdate,
  courseId,
}: {
  block: Block;
  onUpdate: EditorBlockProps["onUpdate"];
  courseId: string;
}) {
  const c = asImage(block.content);
  const isDecorative = ((block.content as Record<string, unknown>)?.decorative as boolean) ?? false;
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"upload" | "generate" | "url">("upload");
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [urlInput, setUrlInput] = useState(c.src);
  const [dragActive, setDragActive] = useState(false);

  const save = (patch: Record<string, unknown>) =>
    onUpdate(block.id, { ...(block.content as object), ...patch });

  const persistSrc = (src: string) => {
    const current = block.content as Record<string, unknown>;
    const hasAlt = typeof current.alt === "string" && (current.alt as string).trim().length > 0;
    const isDec = (current.decorative as boolean) ?? false;
    const patch: Record<string, unknown> = { src };
    if (!hasAlt && !isDec) {
      patch.decorative = true;
      toast({
        title: "Image saved as decorative",
        description: "Add alt text and uncheck 'Decorative' for accessibility.",
      });
    }
    save(patch);
  };

  const handleUpload = useCallback(async (file: File) => {
    if (!ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) {
      toast({ title: "Unsupported file type", description: "Use PNG, JPEG, WebP, or GIF." });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast({ title: "File too large", description: "Maximum size is 10 MB." });
      return;
    }
    setUploading(true);
    try {
      const r = await fetch("/api/uploads/url", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType: file.type, size: file.size }),
      });
      if (!r.ok) throw new Error((await r.json()).error || "Failed to get upload URL");
      const { uploadURL, src } = await r.json();
      const put = await fetch(uploadURL, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!put.ok) throw new Error(`Upload failed (${put.status})`);
      const fin = await fetch("/api/uploads/finalize", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ src }),
      });
      if (!fin.ok) {
        throw new Error((await fin.json().catch(() => ({}))).error || "Upload validation failed");
      }
      persistSrc(src);
      setUrlInput(src);
      setTab("url");
    } catch (err) {
      toast({ title: "Upload failed", description: err instanceof Error ? err.message : "Unknown error" });
    } finally {
      setUploading(false);
    }
  }, [toast, save]);

  const handleGenerate = useCallback(async () => {
    if (prompt.trim().length < 3) {
      toast({ title: "Prompt too short", description: "Describe the image in at least 3 characters." });
      return;
    }
    setGenerating(true);
    try {
      const r = await fetch("/api/images/generate", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, courseId }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error || "Generation failed");
      // Structured safety refusal: render the user-facing copy as a
      // toast, leave the prompt in the box so the user can edit it.
      if (body?.blocked) {
        toast({
          title: "Image request blocked",
          description: body.userMessage || "That prompt didn't pass our safety check.",
          variant: "destructive",
        });
        return;
      }
      const { src } = body as { src: string };
      persistSrc(src);
      setUrlInput(src);
      setTab("url");
    } catch (err) {
      toast({ title: "Generation failed", description: err instanceof Error ? err.message : "Unknown error" });
    } finally {
      setGenerating(false);
    }
  }, [prompt, toast, save, courseId]);

  const altMissing = !isDecorative && !c.alt.trim();

  return (
    <div className="space-y-3">
      {c.src && (
        <div className="relative group">
          <img src={c.src} alt={c.alt} className="rounded-lg w-full max-h-[360px] object-contain border bg-muted/30" />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition"
            onClick={() => { save({ src: "" }); setUrlInput(""); }}
          >
            <X className="w-3 h-3 mr-1" /> Remove
          </Button>
        </div>
      )}
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList className="grid grid-cols-3 w-full">
            <TabsTrigger value="upload"><Upload className="w-3.5 h-3.5 mr-1.5" />Upload</TabsTrigger>
            <TabsTrigger value="generate"><Sparkles className="w-3.5 h-3.5 mr-1.5" />Generate</TabsTrigger>
            <TabsTrigger value="url"><LinkIcon className="w-3.5 h-3.5 mr-1.5" />URL</TabsTrigger>
          </TabsList>
          <TabsContent value="upload" className="mt-2">
            <div
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleUpload(file);
              }}
              className={`h-40 rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-2 cursor-pointer transition ${dragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"}`}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? (
                <><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /><p className="text-xs text-muted-foreground">Uploading…</p></>
              ) : (
                <>
                  <Upload className="w-6 h-6 text-muted-foreground" />
                  <p className="text-sm">Click or drag an image here</p>
                  <p className="text-xs text-muted-foreground">PNG, JPEG, WebP, GIF · up to 10 MB</p>
                </>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUpload(file);
                  e.target.value = "";
                }}
              />
            </div>
          </TabsContent>
          <TabsContent value="generate" className="mt-2 space-y-2">
            <Textarea
              placeholder="Describe the image you want… e.g. 'A diverse team in a modern office reviewing data on a large screen, photorealistic, soft natural light'"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              className="text-sm"
              disabled={generating}
            />
            <Button
              type="button"
              size="sm"
              onClick={handleGenerate}
              disabled={generating || prompt.trim().length < 3}
              className="w-full"
            >
              {generating ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Generating…</> : <><Sparkles className="w-3.5 h-3.5 mr-1.5" />Generate image</>}
            </Button>
            <p className="text-xs text-muted-foreground">Generation takes 10–20 seconds. The image is saved to your course library.</p>
          </TabsContent>
          <TabsContent value="url" className="mt-2 space-y-2">
            <Input
              placeholder="https://example.com/image.png"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onBlur={() => { if (urlInput !== c.src) save({ src: urlInput.trim() }); }}
              className="text-sm"
            />
            <p className="text-xs text-muted-foreground">External images may not be available offline in exported SCORM.</p>
          </TabsContent>
        </Tabs>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Checkbox
            id={`dec-${block.id}`}
            checked={isDecorative}
            onCheckedChange={(v) => save({ decorative: !!v, ...(v ? { alt: "" } : {}) })}
          />
          <Label htmlFor={`dec-${block.id}`} className="text-xs cursor-pointer">
            Decorative image (no alt text needed)
          </Label>
        </div>
        {!isDecorative && (
          <Input
            placeholder="Alt text (required for accessibility) *"
            value={c.alt}
            onChange={(e) => save({ alt: e.target.value })}
            className={`text-sm ${altMissing && c.src ? "border-destructive" : ""}`}
          />
        )}
        {altMissing && c.src && (
          <p className="text-xs text-destructive">Alt text is required so screen readers can describe this image.</p>
        )}
        <Input
          placeholder="Caption (optional)"
          value={c.caption ?? ""}
          onChange={(e) => save({ caption: e.target.value })}
          className="text-sm text-center text-muted-foreground border-none shadow-none"
        />
      </div>
    </div>
  );
}

function VideoPlaceholder({ block }: { block: Block }) {
  const c = asVideo(block.content);
  return (
    <div className="border-2 border-dashed rounded-xl p-6 text-center text-muted-foreground">
      <Video className="w-8 h-8 mx-auto mb-2 opacity-40" />
      <p className="text-sm font-medium">Video Block</p>
      {c.url && <p className="text-xs mt-1 opacity-60 truncate">{c.url}</p>}
      <p className="text-xs mt-2 opacity-50">Video editing not available in MVP</p>
    </div>
  );
}

/**
 * Per-block "Improve with AI" popover. Posts to /blocks/:id/rewrite which
 * either returns the rewritten content (we apply it via onUpdate) or a
 * clarifying question with optional chips (we render them and re-fire the
 * rewrite with "<original instruction>\n\nAnswer: <chip>" appended).
 */
function ImproveWithAi({ block, onUpdate }: { block: Block; onUpdate: EditorBlockProps["onUpdate"] }) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState<{ question: string; options: string[] | null } | null>(null);
  const [followUp, setFollowUp] = useState("");
  // The original instruction is preserved across a clarifying round-trip so
  // the AI sees both halves of the conversation when we re-fire.
  const originalInstructionRef = useRef("");
  const rewrite = useRewriteBlock();
  const { toast } = useToast();

  const reset = () => {
    setInstruction("");
    setPendingQuestion(null);
    setFollowUp("");
    originalInstructionRef.current = "";
  };

  const fire = async (combinedInstruction: string) => {
    try {
      const res = await rewrite.mutateAsync({ blockId: block.id, data: { instruction: combinedInstruction } });
      if (res.kind === "clarifying_question") {
        setPendingQuestion({ question: res.question ?? "Could you clarify?", options: res.options ?? null });
        return;
      }
      if (res.block?.content) {
        onUpdate(block.id, res.block.content as Record<string, unknown>);
        toast({ title: "Block rewritten", description: "Changes applied." });
        reset();
        setOpen(false);
      }
    } catch (err: unknown) {
      toast({
        title: "AI rewrite failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    }
  };

  const handleSubmit = async () => {
    const i = instruction.trim();
    if (!i || rewrite.isPending) return;
    originalInstructionRef.current = i;
    await fire(i);
  };

  const handleClarifyingAnswer = async (answer: string) => {
    if (rewrite.isPending) return;
    const a = answer.trim();
    if (!a) return;
    const combined = `${originalInstructionRef.current}\n\nAnswer to your question ("${pendingQuestion?.question}"): ${a}`;
    setPendingQuestion(null);
    setFollowUp("");
    await fire(combined);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="w-7 h-7 rounded-md text-primary hover:text-primary hover:bg-primary/10"
          title="Improve with AI"
          aria-label="Improve this block with AI"
          data-testid={`button-improve-ai-${block.id}`}
        >
          <Wand2 className="w-3.5 h-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" sideOffset={6} className="w-80 p-3 space-y-2">
        {pendingQuestion ? (
          <>
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">AI needs more info</div>
            <p className="text-sm">{pendingQuestion.question}</p>
            <ClarifyingChips
              options={pendingQuestion.options}
              onPick={handleClarifyingAnswer}
              disabled={rewrite.isPending}
              ariaLabel="Suggested answers to AI's clarifying question"
              testIdPrefix={`chip-block-${block.id}`}
            />
            <Textarea
              value={followUp}
              onChange={(e) => setFollowUp(e.target.value)}
              placeholder="Or type your own answer…"
              rows={2}
              className="text-sm"
              data-testid={`textarea-clarifying-answer-${block.id}`}
            />
            <div className="flex justify-between gap-2">
              <Button variant="ghost" size="sm" onClick={() => { setPendingQuestion(null); setFollowUp(""); }}>Back</Button>
              <Button
                size="sm"
                onClick={() => handleClarifyingAnswer(followUp)}
                disabled={rewrite.isPending || !followUp.trim()}
                data-testid={`button-clarifying-submit-${block.id}`}
              >
                {rewrite.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
                Send
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Improve with AI
            </div>
            <Textarea
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder='e.g. "make it punchier", "add an example for new managers", "translate to French"'
              rows={3}
              className="text-sm"
              data-testid={`textarea-improve-${block.id}`}
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                size="sm"
                onClick={handleSubmit}
                disabled={rewrite.isPending || !instruction.trim()}
                data-testid={`button-improve-submit-${block.id}`}
              >
                {rewrite.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
                Rewrite
              </Button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function EditorBlock({ block, index, total, courseId, onUpdate, onDelete, onMove }: EditorBlockProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
    over,
    active,
  } = useSortable({ id: block.id });

  // Determine where to draw the drop indicator. When another block is being
  // dragged over this one, render a horizontal line at the edge that
  // corresponds to the insertion point. We compare the active block's
  // current position in the list to ours: if it's currently above us the
  // line goes below (it will land after us), otherwise above.
  const dnd = useDndContext();
  let indicator: "top" | "bottom" | null = null;
  if (isOver && active && over && active.id !== block.id) {
    const items = (dnd.active?.data.current?.sortable?.items as string[] | undefined)
      ?? (over.data.current?.sortable?.items as string[] | undefined);
    if (items) {
      const activeIdx = items.indexOf(String(active.id));
      const overIdx = items.indexOf(block.id);
      indicator = activeIdx < overIdx ? "bottom" : "top";
    } else {
      indicator = "top";
    }
  }

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    zIndex: isDragging ? 20 : undefined,
  };

  // ⌥↑ / ⌥↓ keyboard shortcut on the block container nudges it up/down.
  // Ignore events from text-editing fields so users can navigate by word
  // (Alt+Arrow on Mac/Linux) without accidentally reordering blocks.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!e.altKey) return;
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const target = e.target as HTMLElement | null;
    if (target) {
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable) return;
    }
    if (e.key === "ArrowUp" && index > 0) {
      e.preventDefault();
      onMove(block.id, "up");
    } else if (e.key === "ArrowDown" && index < total - 1) {
      e.preventDefault();
      onMove(block.id, "down");
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      tabIndex={0}
      role="group"
      aria-roledescription="Sortable block"
      aria-label={`Block ${index + 1} of ${total} (${block.type}). Press Alt + Up or Alt + Down to reorder.`}
      data-testid={`block-${block.id}`}
      onKeyDown={handleKeyDown}
      className={`group relative border rounded-xl -mx-2 px-2 py-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
        isDragging ? "border-primary bg-primary/5 shadow-lg" : "border-transparent hover:border-border/60"
      }`}
    >
      {/* Drop indicator — horizontal line at the insertion point */}
      {indicator === "top" && (
        <div
          aria-hidden="true"
          data-testid={`drop-indicator-top-${block.id}`}
          className="absolute left-2 right-2 -top-0.5 h-1 rounded-full bg-primary shadow-[0_0_0_2px_rgba(255,255,255,0.6)] pointer-events-none"
        />
      )}
      {indicator === "bottom" && (
        <div
          aria-hidden="true"
          data-testid={`drop-indicator-bottom-${block.id}`}
          className="absolute left-2 right-2 -bottom-0.5 h-1 rounded-full bg-primary shadow-[0_0_0_2px_rgba(255,255,255,0.6)] pointer-events-none"
        />
      )}

      {/* Hover Toolbar */}
      <div className="absolute -right-2 top-3 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex flex-col gap-0.5 bg-card shadow-md border rounded-lg p-1 z-10">
        <Button
          variant="ghost"
          size="icon"
          className="w-7 h-7 rounded-md"
          onClick={() => onMove(block.id, "up")}
          disabled={index === 0}
          title="Move up (Alt+↑)"
          aria-label="Move block up"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="w-7 h-7 rounded-md"
          onClick={() => onMove(block.id, "down")}
          disabled={index === total - 1}
          title="Move down (Alt+↓)"
          aria-label="Move block down"
        >
          <ArrowDown className="w-3.5 h-3.5" />
        </Button>
        <Separator className="my-0.5" />
        <ImproveWithAi block={block} onUpdate={onUpdate} />
        <Separator className="my-0.5" />
        <Button
          variant="ghost"
          size="icon"
          className="w-7 h-7 rounded-md text-destructive hover:text-destructive hover:bg-destructive/10"
          onClick={() => onDelete(block.id)}
          title="Delete block"
          aria-label="Delete block"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* Drag handle — also receives keyboard sensor focus */}
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Drag to reorder block ${index + 1}`}
        data-testid={`drag-handle-${block.id}`}
        className="absolute -left-5 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-60 hover:opacity-100 focus-visible:opacity-100 cursor-grab active:cursor-grabbing touch-none p-1 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        <GripVertical className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
      </button>

      {/* Block content */}
      {block.type === "text" && <TextEditor block={block} onUpdate={onUpdate} />}
      {block.type === "callout" && <CalloutEditor block={block} onUpdate={onUpdate} />}
      {block.type === "quiz" && <QuizEditor block={block} onUpdate={onUpdate} />}
      {block.type === "scenario" && <ScenarioEditor block={block} onUpdate={onUpdate} />}
      {block.type === "accordion" && <AccordionEditor block={block} onUpdate={onUpdate} />}
      {block.type === "image" && <ImageEditor block={block} onUpdate={onUpdate} courseId={courseId} />}
      {block.type === "video" && <VideoPlaceholder block={block} />}
      {block.type === "divider" && <Separator className="my-4" />}
    </div>
  );
}

export const DEFAULT_BLOCK_CONTENT: Record<BlockType, Record<string, unknown>> = {
  text: { html: "<p>New text block...</p>" },
  callout: { variant: "info", title: "Note", body: "Important information here." },
  quiz: {
    question: "What is the key takeaway from this section?",
    type: "multiple_choice",
    options: ["Option A", "Option B", "Option C", "Option D"],
    correctAnswerIndex: 0,
    explanation: "Explanation of the correct answer.",
  },
  scenario: {
    situation: "Describe the scenario situation here...",
    scenario: "Describe the scenario situation here...",
    question: "What should you do?",
    options: ["Option A", "Option B", "Option C"],
    feedback: "Feedback shown after the learner decides.",
  },
  accordion: {
    items: [
      { title: "Item 1", body: "Content for item 1." },
      { title: "Item 2", body: "Content for item 2." },
    ],
  },
  image: { src: "", alt: "", caption: "" },
  video: { url: "" },
  divider: {},
};
