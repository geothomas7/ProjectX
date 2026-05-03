import { useState, useRef, useEffect, useCallback } from "react";
import { useLocation, useParams } from "wouter";
import {
  useGetCourse, useUpdateCourse, useListBlocks, useUpdateBlock,
  useCreateBlock, useDeleteBlock, useMoveBlock,
  useCreateModule, useCreatePage,
  useListCourseVersions, useRestoreCourseVersion, listCourseVersions, getCourseVersion,
  useGetCourseHealth, useRunCourseHealth,
  getGetCourseQueryKey, getListBlocksQueryKey, getGetCourseHealthQueryKey, getListCourseVersionsQueryKey,
} from "@workspace/api-client-react";
import type { Block, BlockType, ModuleWithPages, CourseVersion, CourseVersionPage } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  DndContext, PointerSensor, KeyboardSensor, TouchSensor,
  useSensor, useSensors, closestCenter,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft, Play, Layout, Type, MessageSquare, Image as ImageIcon,
  CheckSquare, Minus, ListCollapse, Plus, Video, Check, Loader2, ChevronDown, ChevronRight, PlayCircle, Menu,
  History, Activity, MoreVertical, FileText, AlertTriangle, RefreshCw, BarChart3, Download, User,
} from "lucide-react";
import { EditorBlock, DEFAULT_BLOCK_CONTENT } from "@/components/blocks/EditorBlock";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { UniversalChatPanel } from "@/components/UniversalChatPanel";
import { SourceMaterials } from "@/components/SourceMaterials";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useAuth } from "@/contexts/AuthContext";
import { useUpdateMe, getGetMeQueryKey } from "@workspace/api-client-react";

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

// Format an ISO timestamp into a short relative phrase ("3 days ago", "in 2 hours").
// Falls back to absolute when the input is unparseable.
function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return iso;
  const diffMs = then - Date.now();
  const absMs = Math.abs(diffMs);
  const minute = 60_000, hour = 60 * minute, day = 24 * hour, week = 7 * day, month = 30 * day, year = 365 * day;
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (absMs < minute) return rtf.format(Math.round(diffMs / 1000), "second");
  if (absMs < hour) return rtf.format(Math.round(diffMs / minute), "minute");
  if (absMs < day) return rtf.format(Math.round(diffMs / hour), "hour");
  if (absMs < week) return rtf.format(Math.round(diffMs / day), "day");
  if (absMs < month) return rtf.format(Math.round(diffMs / week), "week");
  if (absMs < year) return rtf.format(Math.round(diffMs / month), "month");
  return rtf.format(Math.round(diffMs / year), "year");
}

// Escape a single CSV field. Always quotes; doubles internal quotes; and
// neutralises CSV formula-injection (cells starting with =, +, -, @, tab or CR
// can be executed as formulas in Excel/Sheets) by prefixing with a single
// quote, per OWASP guidance.
function csvField(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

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
  useDocumentTitle(course ? `${course.title} · Editor` : "Editor");
  const updateCourse = useUpdateCourse();
  const createModule = useCreateModule();
  const createPage = useCreatePage();
  // First page of the audit trail. Refetches every 5s so newly published
  // checkpoints (and the undo-toast that hangs off them) appear without
  // a page reload. Additional pages live in `extraVersionPages`, fetched
  // on demand by the "Load more" button.
  const { data: firstVersionPage } = useListCourseVersions(id, undefined, { query: { refetchInterval: 5000 } as never });
  const [extraVersionPages, setExtraVersionPages] = useState<CourseVersionPage[]>([]);
  const [loadingMoreVersions, setLoadingMoreVersions] = useState(false);
  const [expandedVersionId, setExpandedVersionId] = useState<string | null>(null);
  const [versionSnapshots, setVersionSnapshots] = useState<Record<string, { modules: Array<Record<string, unknown>> } | "loading" | "error">>({});
  // Reset extra pages whenever the underlying course changes so we don't show
  // a stale tail from a previously-open course.
  useEffect(() => { setExtraVersionPages([]); setExpandedVersionId(null); setVersionSnapshots({}); }, [id]);
  const allVersions: CourseVersion[] = (firstVersionPage?.items ?? [])
    .concat(extraVersionPages.flatMap((p) => p.items));
  const lastNextCursor: string | null | undefined = extraVersionPages.length > 0
    ? extraVersionPages[extraVersionPages.length - 1].nextCursor
    : firstVersionPage?.nextCursor;
  const { data: health } = useGetCourseHealth(id);
  const restoreVersion = useRestoreCourseVersion();
  const runHealth = useRunCourseHealth();
  const [briefOpen, setBriefOpen] = useState(false);
  const [briefDraft, setBriefDraft] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  // First-run onboarding (Task #48): one-time tooltip on the Publish
  // button that nudges a brand-new user toward their first SCORM
  // export. Gated by:
  //   - server `users.onboarding_completed_at` is null
  //   - localStorage flag not set (per-user, per-browser)
  //   - the course we're editing actually exists
  // Auto-dismisses after 10s OR on click of the button (handled
  // inline). Dismissal stamps the localStorage flag immediately AND
  // PATCHes onboarding completion server-side so the flow never
  // replays in another browser either.
  const { user: currentUser } = useAuth();
  const updateMe = useUpdateMe();
  const dismissedRef = useRef(false);
  const [publishTipOpen, setPublishTipOpen] = useState(false);
  const publishTipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tipStorageKey = currentUser
    ? `coursebuilder.onboarding.publishTipDismissed.${currentUser.id}`
    : null;

  const dismissPublishTip = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    setPublishTipOpen(false);
    if (publishTipTimerRef.current) {
      clearTimeout(publishTipTimerRef.current);
      publishTipTimerRef.current = null;
    }
    if (tipStorageKey) {
      try { localStorage.setItem(tipStorageKey, "1"); } catch { /* quota / private mode */ }
    }
    // Best-effort server stamp — silent on failure since the local
    // flag already prevents a re-prompt in this browser. The next
    // /auth/me refresh will pick up the canonical value.
    updateMe.mutate(
      { data: { completeOnboarding: true } },
      { onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() }) },
    );
  }, [tipStorageKey, updateMe, queryClient]);

  useEffect(() => {
    if (publishTipOpen) return;
    if (dismissedRef.current) return;
    if (!currentUser) return;
    if (currentUser.onboardingCompletedAt) return;
    if (!tipStorageKey) return;
    if (!course) return;
    let alreadyDismissed = false;
    try { alreadyDismissed = localStorage.getItem(tipStorageKey) === "1"; } catch { /* ignore */ }
    if (alreadyDismissed) {
      dismissedRef.current = true;
      return;
    }
    setPublishTipOpen(true);
    publishTipTimerRef.current = setTimeout(() => dismissPublishTip(), 10_000);
  }, [currentUser, course, tipStorageKey, publishTipOpen, dismissPublishTip]);

  useEffect(() => () => {
    if (publishTipTimerRef.current) clearTimeout(publishTipTimerRef.current);
  }, []);

  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [courseTitle, setCourseTitle] = useState("");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const titleInitRef = useRef<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const healthTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastVersionIdRef = useRef<string | null>(null);
  const suppressNextVersionRef = useRef(false);
  const { toast } = useToast();

  // Undo toast: detect new checkpoints and offer one-click revert to the prior version.
  useEffect(() => {
    const newest = allVersions[0];
    const previous = allVersions[1];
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
  }, [allVersions, id, queryClient, restoreVersion, toast]);

  // === Audit-trail handlers ===
  // Load the next cursor page and append to the local extras buffer.
  const handleLoadMoreVersions = useCallback(async () => {
    if (!lastNextCursor || loadingMoreVersions) return;
    setLoadingMoreVersions(true);
    try {
      const next = await listCourseVersions(id, { cursor: lastNextCursor });
      setExtraVersionPages((prev) => [...prev, next]);
    } catch (err) {
      toast({ title: "Couldn't load more", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
    } finally {
      setLoadingMoreVersions(false);
    }
  }, [id, lastNextCursor, loadingMoreVersions, toast]);

  // Toggle a row open and lazy-fetch its snapshot tree the first time.
  const handleToggleVersion = useCallback(async (versionId: string) => {
    if (expandedVersionId === versionId) {
      setExpandedVersionId(null);
      return;
    }
    setExpandedVersionId(versionId);
    if (versionSnapshots[versionId]) return;
    setVersionSnapshots((prev) => ({ ...prev, [versionId]: "loading" }));
    try {
      const detail = await getCourseVersion(id, versionId);
      const snap = (detail.snapshot ?? {}) as { modules?: Array<Record<string, unknown>> };
      setVersionSnapshots((prev) => ({ ...prev, [versionId]: { modules: Array.isArray(snap.modules) ? snap.modules : [] } }));
    } catch {
      setVersionSnapshots((prev) => ({ ...prev, [versionId]: "error" }));
    }
  }, [id, expandedVersionId, versionSnapshots]);

  // Build a CSV covering the FULL audit trail (auto-paginates through every
  // page before download) and trigger a browser download. Includes only the
  // canonical audit columns; per-snapshot summary stats live in the panel UI.
  const [exportingCsv, setExportingCsv] = useState(false);
  const handleExportVersionsCsv = useCallback(async () => {
    if (exportingCsv) return;
    setExportingCsv(true);
    try {
      // Start from what we already have to avoid an unnecessary first request,
      // then walk forward via cursor until exhausted. Cap at 500 pages of 100
      // as a guardrail against pathological loops (=50,000 versions).
      const collected: typeof allVersions = [...allVersions];
      let cursor = lastNextCursor;
      let safety = 500;
      while (cursor && safety-- > 0) {
        const next = await listCourseVersions(id, { cursor, limit: 100 });
        collected.push(...next.items);
        cursor = next.nextCursor ?? null;
      }
      const header = ["id", "version", "label", "published_by_email", "published_at"];
      const lines = [header.join(",")];
      for (const v of collected) {
        lines.push([
          csvField(v.id),
          csvField(v.version),
          csvField(v.label),
          csvField(v.publisherEmail ?? ""),
          csvField(v.publishedAt),
        ].join(","));
      }
      const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeTitle = (course?.title ?? "course").replace(/[^a-z0-9]+/gi, "-").toLowerCase().replace(/^-|-$/g, "") || "course";
      a.download = `${safeTitle}-audit-trail-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: "Export failed",
        description: err instanceof Error ? err.message : "Unable to download audit trail.",
        variant: "destructive",
      });
    } finally {
      setExportingCsv(false);
    }
  }, [exportingCsv, allVersions, lastNextCursor, id, course?.title, toast]);

  // Honor ?panel=health from /review redirect — Health is now a read-only
  // header badge, so route the user into the unified chat instead. They can
  // ask "run a quality review" there to get the same insights.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("panel") === "health") setChatOpen(true);
  }, []);

  // Ambient: debounced auto-rerun of health check after edits
  const scheduleHealthRerun = useCallback(() => {
    if (healthTimerRef.current) clearTimeout(healthTimerRef.current);
    healthTimerRef.current = setTimeout(() => {
      runHealth.mutate({ id }, {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetCourseHealthQueryKey(id) }),
      });
    }, 8000);
  }, [id, runHealth, queryClient]);

  useEffect(() => () => { if (healthTimerRef.current) clearTimeout(healthTimerRef.current); }, []);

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
      { onSuccess: () => { invalidateBlocks(); showSaved(); scheduleHealthRerun(); } }
    );
  }, [updateBlock, invalidateBlocks, scheduleHealthRerun]);

  const handleDeleteBlock = useCallback((blockId: string) => {
    deleteBlock.mutate({ blockId }, { onSuccess: () => { invalidateBlocks(); scheduleHealthRerun(); } });
  }, [deleteBlock, invalidateBlocks, scheduleHealthRerun]);

  // Apply an optimistic reorder against the cached blocks list and dispatch
  // the move mutation. Cancels any in-flight refetch so the optimistic order
  // sticks; on error reverts to the snapshot taken at call time.
  const applyOptimisticMove = useCallback(async (
    pageId: string,
    blockId: string,
    payload: { direction?: "up" | "down"; targetIndex?: number },
    reorderFn: (current: Block[]) => Block[] | null,
  ) => {
    const queryKey = getListBlocksQueryKey(pageId);
    await queryClient.cancelQueries({ queryKey });
    const previous = queryClient.getQueryData<Block[]>(queryKey);
    if (previous) {
      const next = reorderFn(previous);
      if (next) queryClient.setQueryData(queryKey, next);
    }
    moveBlock.mutate({ blockId, data: payload }, {
      // Don't invalidate on success — the optimistic cache is already correct
      // and a refetch can race with rapid follow-up moves and cause flicker.
      onSuccess: () => { scheduleHealthRerun(); },
      onError: (err: unknown) => {
        if (previous) queryClient.setQueryData(queryKey, previous);
        // Refetch from server to recover from a divergent state.
        queryClient.invalidateQueries({ queryKey });
        toast({ title: "Reorder failed", description: err instanceof Error ? err.message : "Could not move block", variant: "destructive" });
      },
    });
  }, [queryClient, moveBlock, scheduleHealthRerun, toast]);

  const handleMoveBlock = useCallback((blockId: string, direction: "up" | "down") => {
    if (!selectedPageId) return;
    void applyOptimisticMove(selectedPageId, blockId, { direction }, (current) => {
      const idx = current.findIndex(b => b.id === blockId);
      const swapWith = direction === "up" ? idx - 1 : idx + 1;
      if (idx < 0 || swapWith < 0 || swapWith >= current.length) return null;
      const next = current.slice();
      [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
      return next;
    });
  }, [selectedPageId, applyOptimisticMove]);

  // Drag-and-drop sensors: pointer (mouse), keyboard (Tab → Space → arrow keys),
  // touch with a long-press activation so a tap doesn't accidentally pick up a block.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    if (!selectedPageId) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const current = queryClient.getQueryData<Block[]>(getListBlocksQueryKey(selectedPageId));
    if (!current) return;
    const fromIdx = current.findIndex(b => b.id === active.id);
    const toIdx = current.findIndex(b => b.id === over.id);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
    void applyOptimisticMove(selectedPageId, String(active.id), { targetIndex: toIdx }, (currentBlocks) => {
      const from = currentBlocks.findIndex(b => b.id === active.id);
      if (from === -1) return null;
      const next = currentBlocks.slice();
      const [moved] = next.splice(from, 1);
      next.splice(Math.min(toIdx, next.length), 0, moved);
      return next;
    });
  }, [selectedPageId, queryClient, applyOptimisticMove]);

  const handleAddBlock = useCallback((type: BlockType, sortOrder: number) => {
    if (!selectedPageId) return;
    const content = DEFAULT_BLOCK_CONTENT[type] ?? {};
    createBlock.mutate(
      { pageId: selectedPageId, data: { type, content, sortOrder } },
      { onSuccess: () => { invalidateBlocks(); scheduleHealthRerun(); } }
    );
  }, [createBlock, selectedPageId, invalidateBlocks, scheduleHealthRerun]);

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
      <main id="main-content" role="status" className="h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" aria-hidden="true" />
        <span className="sr-only">Loading editor…</span>
      </main>
    );
  }

  const sidebarContent = (
    <>
      <ScrollArea className="flex-1">
        <div className="p-3 space-y-3">
          {(course?.modules ?? []).map((mod: ModuleWithPages, mIdx: number) => {
            const isExpanded = expandedModules.has(mod.id);
            return (
              <div key={mod.id}>
                <button
                  type="button"
                  className="flex items-center gap-1 w-full px-2 py-1.5 rounded-md hover:bg-muted/40 group text-left"
                  onClick={() => toggleModule(mod.id)}
                  aria-expanded={isExpanded}
                  aria-label={`${isExpanded ? "Collapse" : "Expand"} module ${mIdx + 1}: ${mod.title}`}
                >
                  {isExpanded
                    ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                    : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                  }
                  <span className="font-semibold text-xs flex-1 truncate">
                    M{mIdx + 1}: {mod.title}
                  </span>
                </button>
                {isExpanded && (
                  <div className="pl-5 pr-2 space-y-0.5 mt-0.5">
                    {(mod.pages ?? []).map(page => (
                      <button
                        key={page.id}
                        type="button"
                        aria-current={selectedPageId === page.id ? "page" : undefined}
                        className={`w-full text-left px-3 py-1.5 text-xs rounded-md transition-colors truncate ${
                          selectedPageId === page.id
                            ? "bg-primary/10 text-primary font-semibold"
                            : "text-muted-foreground hover:bg-muted"
                        }`}
                        onClick={() => { setSelectedPageId(page.id); setMobileNavOpen(false); }}
                      >
                        {page.title}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="w-full text-left px-3 py-1 text-xs text-muted-foreground hover:text-primary flex items-center gap-1 transition-opacity"
                      onClick={(e) => { e.stopPropagation(); handleAddPage(mod.id, mod.pages?.length ?? 0); }}
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" /> Add page
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {/* Task #78 — Source materials uploaded during intake. Renders
              nothing when there are no files. */}
          <div className="pt-2">
            <SourceMaterials files={(course?.courseBrief as Record<string, unknown> | undefined)?.intakeFiles} />
          </div>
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
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add Module
        </Button>
      </div>
    </>
  );

  return (
    <div className="h-screen flex flex-col bg-surface overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 bg-card border-b flex items-center justify-between px-2 sm:px-4 shrink-0 gap-2">
        <div className="flex items-center gap-1 sm:gap-3 min-w-0">
          <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden shrink-0" aria-label="Open course outline">
                <Menu className="w-5 h-5" aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="p-0 w-72 flex flex-col">
              <SheetHeader className="px-4 py-3 border-b text-left">
                <SheetTitle className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  <Layout className="w-3.5 h-3.5" aria-hidden="true" /> Curriculum
                </SheetTitle>
              </SheetHeader>
              {sidebarContent}
            </SheetContent>
          </Sheet>
          <Button variant="ghost" size="icon" onClick={() => setLocation("/dashboard")} aria-label="Back to dashboard" className="shrink-0 hidden sm:inline-flex">
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </Button>
          <label htmlFor="editor-course-title" className="sr-only">Course title</label>
          <Input
            id="editor-course-title"
            value={courseTitle}
            onChange={e => setCourseTitle(e.target.value)}
            onBlur={handleTitleBlur}
            className="flex-1 sm:w-60 sm:flex-initial font-bold border-transparent hover:border-border focus:border-primary bg-transparent min-w-0"
          />
        </div>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <SaveIndicator status={saveStatus} />

          {/* Health badge — read-only summary. Detailed health checks moved
              into the unified chat ("run a quality review") so the header
              stays compact. */}
          <div
            className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-md border bg-card"
            data-testid="badge-health"
            title={health?.summary ?? "Course health score"}
            aria-label={`Course health score ${health?.score ?? "unknown"} out of 100`}
          >
            <Activity className={`w-4 h-4 ${(health?.score ?? 0) >= 80 ? "text-success" : (health?.score ?? 0) >= 50 ? "text-amber-500" : "text-destructive"}`} aria-hidden="true" />
            <span className="text-xs font-semibold tabular-nums">{health?.score ?? "--"}</span>
          </div>

          {/* Universal chat panel — single AI surface across the editor. */}
          <Sheet open={chatOpen} onOpenChange={setChatOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5" data-testid="button-chat">
                <MessageSquare className="w-4 h-4" aria-hidden="true" /> <span className="hidden sm:inline">Chat</span>
              </Button>
            </SheetTrigger>
            <SheetContent className="w-[460px] sm:max-w-[460px] flex flex-col p-0">
              <SheetHeader className="px-4 py-3 border-b">
                <SheetTitle className="flex items-center gap-2 text-base">
                  <MessageSquare className="w-4 h-4 text-primary" aria-hidden="true" /> Chat with the AI
                </SheetTitle>
              </SheetHeader>
              <div className="flex-1 min-h-0">
                <UniversalChatPanel
                  courseId={id}
                  surface="editor"
                  selectedPageId={selectedPageId}
                  onTurnResult={(r) => {
                    // If the orchestrator triggered a review, refresh the
                    // header health badge so the new score appears immediately.
                    if (r.intent === "run_review") {
                      queryClient.invalidateQueries({ queryKey: getGetCourseHealthQueryKey(id) });
                    }
                  }}
                />
              </div>
            </SheetContent>
          </Sheet>

          {/* Version history & audit log — read-only compliance trail.
              Opened from the (...) menu now that the header chrome is
              consolidated around the universal chat. */}
          <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
            <SheetContent className="w-[480px] sm:max-w-[480px] flex flex-col">
              <SheetHeader>
                <SheetTitle>Version history & audit log</SheetTitle>
              </SheetHeader>
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  Read-only audit trail of every checkpoint. To revert the most recent change, use the Undo toast.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5 shrink-0"
                  onClick={handleExportVersionsCsv}
                  disabled={allVersions.length === 0 || exportingCsv}
                  data-testid="button-export-audit-csv"
                  aria-label="Download full audit trail as CSV"
                >
                  {exportingCsv
                    ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Exporting…</>
                    : <><Download className="w-3.5 h-3.5" /> CSV</>}
                </Button>
              </div>
              <ScrollArea className="flex-1 mt-3">
                <div className="space-y-2 pr-3 pb-3">
                  {allVersions.length === 0 && (
                    <p className="text-sm text-muted-foreground" data-testid="text-no-versions">
                      No checkpoints yet.
                    </p>
                  )}
                  {allVersions.map((v) => {
                    const isOpen = expandedVersionId === v.id;
                    const snapState = versionSnapshots[v.id];
                    return (
                      <div key={v.id} className="border rounded-lg overflow-hidden" data-testid={`version-${v.id}`}>
                        <button
                          type="button"
                          className="w-full text-left p-3 hover:bg-muted/30 transition-colors"
                          onClick={() => handleToggleVersion(v.id)}
                          aria-expanded={isOpen}
                          aria-controls={`version-snapshot-${v.id}`}
                          data-testid={`button-toggle-version-${v.id}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                                <span className="font-mono">v{v.version}</span>
                                <span>·</span>
                                <span>{formatRelative(v.publishedAt)}</span>
                                <span aria-hidden="true">·</span>
                                <time dateTime={v.publishedAt} className="tabular-nums">
                                  {new Date(v.publishedAt).toLocaleString()}
                                </time>
                              </div>
                              <div className="font-medium text-sm mt-0.5 truncate">{v.label}</div>
                              <div className="flex items-center gap-1 mt-1 text-xs text-muted-foreground">
                                <User className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span className="truncate" data-testid={`text-publisher-${v.id}`}>
                                  {v.publisherName ? `${v.publisherName} · ` : ""}
                                  {v.publisherEmail ?? "unknown user"}
                                </span>
                              </div>
                              <div className="text-xs text-muted-foreground mt-0.5" data-testid={`text-summary-${v.id}`}>
                                {v.summary.moduleCount} modules · {v.summary.pageCount} pages · {v.summary.blockCount} blocks
                              </div>
                            </div>
                          </div>
                        </button>
                        {isOpen && (
                          <div id={`version-snapshot-${v.id}`} className="border-t bg-muted/20 p-3 text-xs space-y-2">
                            {snapState === "loading" && (
                              <div className="flex items-center gap-2 text-muted-foreground">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading snapshot…
                              </div>
                            )}
                            {snapState === "error" && (
                              <p className="text-destructive">Could not load snapshot.</p>
                            )}
                            {snapState && snapState !== "loading" && snapState !== "error" && (
                              snapState.modules.length === 0
                                ? <p className="text-muted-foreground">This checkpoint has no modules yet.</p>
                                : <ul className="space-y-1.5">
                                    {snapState.modules.map((m, mi) => {
                                      const pages = (m.pages as Array<Record<string, unknown>> | undefined) ?? [];
                                      return (
                                        <li key={mi}>
                                          <div className="font-semibold">M{mi + 1}: {String(m.title ?? "(untitled)")}</div>
                                          {pages.length > 0 && (
                                            <ul className="pl-4 mt-0.5 space-y-0.5 text-muted-foreground">
                                              {pages.map((p, pi) => {
                                                const blocks = (p.blocks as unknown[] | undefined) ?? [];
                                                return (
                                                  <li key={pi}>
                                                    {pi + 1}. {String(p.title ?? "(untitled)")} <span className="opacity-70">· {blocks.length} blocks</span>
                                                  </li>
                                                );
                                              })}
                                            </ul>
                                          )}
                                        </li>
                                      );
                                    })}
                                  </ul>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {lastNextCursor && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full mt-2"
                      onClick={handleLoadMoreVersions}
                      disabled={loadingMoreVersions}
                      data-testid="button-load-more-versions"
                    >
                      {loadingMoreVersions
                        ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> Loading…</>
                        : "Load more"
                      }
                    </Button>
                  )}
                </div>
              </ScrollArea>
            </SheetContent>
          </Sheet>

          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setLocation(`/course/${id}/analytics`)}
            data-testid="button-analytics"
          >
            <BarChart3 className="w-4 h-4" aria-hidden="true" /> <span className="hidden sm:inline">Analytics</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => window.open(`/preview/${id}`, "_blank")}
            aria-label="Preview course in new tab"
          >
            <Play className="w-4 h-4" aria-hidden="true" /> <span className="hidden sm:inline">Preview</span>
          </Button>
          <Popover open={publishTipOpen}>
            <PopoverAnchor asChild>
              <Button
                size="sm"
                className="bg-primary gap-1.5"
                onClick={() => {
                  // Dismiss the one-time onboarding tooltip the moment
                  // the user clicks Publish (Task #48). They've taken
                  // the action it was nudging them toward, so the
                  // tooltip has done its job.
                  if (publishTipOpen) dismissPublishTip();
                  setLocation(`/course/${id}/publish`);
                }}
                data-testid="button-review-publish"
              >
                <span className="hidden sm:inline">Review & Publish</span><span className="sm:hidden">Publish</span>
              </Button>
            </PopoverAnchor>
            <PopoverContent
              side="bottom"
              align="end"
              className="w-72 text-sm"
              data-testid="onboarding-publish-tooltip"
              // Keep keyboard focus on whatever the user was editing
              // — the popover is informational, not interactive.
              onOpenAutoFocus={(e) => e.preventDefault()}
              // Treat any outside click as dismissal so the tooltip
              // doesn't trap clicks anywhere else on the editor.
              onInteractOutside={() => dismissPublishTip()}
            >
              <p className="font-medium mb-1">Ready to test it in your LMS?</p>
              <p className="text-muted-foreground">
                Click here to export your course as a SCORM package.
              </p>
            </PopoverContent>
          </Popover>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon"><MoreVertical className="w-4 h-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => {
                  setBriefDraft(JSON.stringify(course?.courseBrief ?? {}, null, 2));
                  setBriefOpen(true);
                }}
                data-testid="menu-edit-brief"
              >
                <FileText className="w-4 h-4 mr-2" /> Edit course brief
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setHistoryOpen(true)} data-testid="menu-history">
                <History className="w-4 h-4 mr-2" /> Version history
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => runHealth.mutate({ id }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetCourseHealthQueryKey(id) }) })}
                disabled={runHealth.isPending}
                data-testid="menu-recheck-health"
              >
                {runHealth.isPending
                  ? <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  : <RefreshCw className="w-4 h-4 mr-2" />}
                Re-check health
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLocation(`/course/${id}/analytics`)} data-testid="menu-analytics">
                <BarChart3 className="w-4 h-4 mr-2" /> Analytics
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLocation("/settings/branding")}>
                Branding settings
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Clarifying question banner */}
      {course?.pendingClarifyingQuestion && (
        <div className="bg-amber-50 border-b border-amber-300 px-4 py-2 text-sm flex items-center gap-2" data-testid="banner-editor-clarifying">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span className="text-amber-900 flex-1"><strong>AI needs a clarification:</strong> {course.pendingClarifyingQuestion}</span>
          <Button size="sm" variant="ghost" onClick={() => setLocation(`/course/${id}/plan`)}>Answer in chat →</Button>
        </div>
      )}

      {/* Edit brief sheet */}
      <Sheet open={briefOpen} onOpenChange={setBriefOpen}>
        <SheetContent className="w-[520px] sm:max-w-[520px]">
          <SheetHeader>
            <SheetTitle>Course Brief</SheetTitle>
          </SheetHeader>
          <p className="text-xs text-muted-foreground mt-2">This brief is injected into every AI call so the assistant remembers your decisions, persona, and voice.</p>
          <textarea
            value={briefDraft}
            onChange={(e) => setBriefDraft(e.target.value)}
            className="mt-3 w-full h-[60vh] font-mono text-xs p-3 border rounded-md"
            data-testid="textarea-brief"
          />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setBriefOpen(false)}>Cancel</Button>
            <Button
              onClick={() => {
                try {
                  const parsed = JSON.parse(briefDraft);
                  updateCourse.mutate({ id, data: { courseBrief: parsed } }, {
                    onSuccess: () => {
                      queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(id) });
                      queryClient.invalidateQueries({ queryKey: getListCourseVersionsQueryKey(id) });
                      setBriefOpen(false);
                    },
                  });
                } catch {
                  alert("Brief must be valid JSON.");
                }
              }}
            >
              Save brief
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar — Module/Page Navigation (desktop) */}
        <nav aria-label="Course outline" className="w-64 bg-card border-r shrink-0 hidden md:flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide shrink-0">
            <Layout className="w-3.5 h-3.5" aria-hidden="true" /> Curriculum
          </div>
          {sidebarContent}
        </nav>

        {/* Center Canvas */}
        <main id="main-content" aria-label="Page editor" className="flex-1 overflow-y-auto bg-surface p-4 sm:p-8 flex justify-center">
          {!selectedPageId ? (
            <div className="flex items-center justify-center h-full text-muted-foreground">
              Select a page from the sidebar to start editing
            </div>
          ) : (
            <div className="w-full max-w-3xl bg-card rounded-xl shadow-sm border min-h-[600px] p-4 sm:p-8">
              {isBlocksLoading ? (
                <div role="status" className="flex justify-center py-20">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" aria-hidden="true" />
                  <span className="sr-only">Loading blocks…</span>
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
                    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                      <SortableContext items={blocks.map((b: Block) => b.id)} strategy={verticalListSortingStrategy}>
                        {blocks.map((block: Block, index: number) => (
                          <div key={block.id}>
                            <EditorBlock
                              block={block}
                              index={index}
                              total={blocks.length}
                              courseId={id}
                              onUpdate={handleUpdateBlock}
                              onDelete={handleDeleteBlock}
                              onMove={handleMoveBlock}
                            />
                            <AddBlockRow onAdd={(type) => handleAddBlock(type, index + 1)} />
                          </div>
                        ))}
                      </SortableContext>
                    </DndContext>
                  )}
                </div>
              )}
            </div>
          )}
        </main>

      </div>
    </div>
  );
}
