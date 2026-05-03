import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListCourseMessages,
  useAgentTurn,
  getListCourseMessagesQueryKey,
  getGetCourseQueryKey,
  getGetCourseHealthQueryKey,
  getListBlocksQueryKey,
  type CourseMessage,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Loader2, Send, Sparkles } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { ClarifyingChips } from "./ClarifyingChips";

/**
 * UniversalChatPanel — single chat surface that talks to the unified
 * orchestrator (`POST /courses/:id/agent`). Used on Plan, Editor, and the
 * Review/Publish screen so users always know "I can ask the AI here".
 *
 * Hydrates from `GET /courses/:id/messages` (auto-polled) and posts user
 * turns through `useAgentTurn`. After every turn we invalidate the data
 * queries the orchestrator might have mutated (course, health, blocks)
 * so the surrounding page picks up fresh state without a manual refresh.
 */

export interface UniversalChatPanelProps {
  courseId: string;
  surface: "plan" | "editor" | "review";
  /** ID of the currently selected/focused block, when applicable. Required for `edit_specific_block` to do anything useful. */
  selectedBlockId?: string | null;
  /** ID of the page currently open in the editor, when applicable. */
  selectedPageId?: string | null;
  /** Optional placeholder hint that overrides the default. */
  placeholder?: string;
  /** Called whenever the orchestrator returns; useful for redirect intents. */
  onTurnResult?: (result: { type: string; intent: string; metadata?: Record<string, unknown> }) => void;
  className?: string;
}

const DEFAULT_PLACEHOLDERS: Record<UniversalChatPanelProps["surface"], string> = {
  plan: "Refine the plan: 'add a module on…', 'shorten module 2', 'change tone'…",
  editor: "Ask the AI: 'rewrite this block more conversationally', 'run a quality review', 'how do I publish?'",
  review: "Ask about the review: 'fix the warnings in module 2', 'how do I publish?'…",
};

/** Type-safe accessor for the open-ended `result_metadata` JSON. */
function metaString(meta: unknown, key: string): string | undefined {
  if (!meta || typeof meta !== "object") return undefined;
  const v = (meta as Record<string, unknown>)[key];
  return typeof v === "string" ? v : undefined;
}

function metaBool(meta: unknown, key: string): boolean {
  if (!meta || typeof meta !== "object") return false;
  return (meta as Record<string, unknown>)[key] === true;
}

export function UniversalChatPanel({
  courseId,
  surface,
  selectedBlockId,
  selectedPageId,
  placeholder,
  onTurnResult,
  className,
}: UniversalChatPanelProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: messages = [] } = useListCourseMessages(courseId, {
    query: { refetchInterval: 3000 } as never,
  });
  const agentTurn = useAgentTurn();
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to newest message whenever the thread grows.
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages.length]);

  const sendMessage = async (raw: string) => {
    const message = raw.trim();
    if (!message || agentTurn.isPending) return;
    try {
      const result = await agentTurn.mutateAsync({
        id: courseId,
        data: {
          message,
          context: {
            surface,
            selectedBlockId: selectedBlockId ?? null,
            selectedPageId: selectedPageId ?? null,
          },
        },
      });
      // Invalidate everything the orchestrator might have changed. We do
      // this unconditionally — it's cheap and keeps the surrounding page
      // in sync no matter which intent fired.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListCourseMessagesQueryKey(courseId) }),
        queryClient.invalidateQueries({ queryKey: getGetCourseQueryKey(courseId) }),
        queryClient.invalidateQueries({ queryKey: getGetCourseHealthQueryKey(courseId) }),
        ...(selectedPageId
          ? [queryClient.invalidateQueries({ queryKey: getListBlocksQueryKey(selectedPageId) })]
          : []),
      ]);
      onTurnResult?.({ type: result.type, intent: result.intent, metadata: (result as { metadata?: Record<string, unknown> }).metadata });
    } catch (err) {
      toast({
        title: "AI request failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    }
  };

  const handleSend = async () => {
    if (!input.trim() || agentTurn.isPending) return;
    const value = input.trim();
    setInput("");
    await sendMessage(value);
  };

  const handlePickChip = (option: string) => {
    if (agentTurn.isPending) return;
    void sendMessage(option);
  };

  return (
    <div className={`flex flex-col h-full min-h-0 ${className ?? ""}`}>
      <ScrollArea className="flex-1 min-h-0">
        <div ref={scrollRef} className="space-y-3 p-3" data-testid="universal-chat-thread">
          {messages.length === 0 && (
            <div className="text-xs text-muted-foreground text-center py-8 flex flex-col items-center gap-2">
              <Sparkles className="w-5 h-5 text-primary" aria-hidden="true" />
              <span>
                Ask anything — refine the plan, rewrite a block, run a quality review, or get help publishing.
              </span>
            </div>
          )}
          {messages.map((m: CourseMessage, idx: number) => {
            const isLastClarifying =
              m.kind === "clarifying_question" &&
              m.role !== "user" &&
              idx === messages.length - 1;
            const intent = m.intent ?? null;
            const action = metaString(m.resultMetadata, "action");
            const isBlocked = metaBool(m.resultMetadata, "blocked");
            const reason = metaString(m.resultMetadata, "reason");
            return (
              <div key={m.id} className={`flex flex-col gap-1.5 ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`rounded-lg px-3 py-2 max-w-[85%] text-sm whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : isBlocked
                        ? "bg-amber-50 border border-amber-300 text-amber-900"
                        : m.kind === "clarifying_question"
                          ? "bg-amber-100 border border-amber-300"
                          : "bg-muted"
                  }`}
                  data-testid={isBlocked ? `chat-refusal-${m.id}` : undefined}
                >
                  {m.content}
                </div>
                {m.role !== "user" && isBlocked && (
                  <div className="text-[10px] uppercase tracking-wide text-amber-700 px-1" data-testid={`chat-refusal-reason-${m.id}`}>
                    safety · {(reason ?? "blocked").replace(/_/g, " ")}
                  </div>
                )}
                {m.role !== "user" && !isBlocked && action && (
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground px-1" data-testid={`chat-action-${m.id}`}>
                    {action.replace(/_/g, " ")}
                    {intent ? ` · ${intent.replace(/_/g, " ")}` : ""}
                  </div>
                )}
                {isLastClarifying && (
                  <ClarifyingChips
                    options={m.options ?? null}
                    onPick={handlePickChip}
                    disabled={agentTurn.isPending}
                    ariaLabel="Suggested answers"
                    testIdPrefix={`chip-chat-${m.id}`}
                  />
                )}
              </div>
            );
          })}
          {agentTurn.isPending && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Thinking…
            </div>
          )}
        </div>
      </ScrollArea>

      <div className="border-t p-2 shrink-0">
        <div className="flex items-center gap-2">
          <label htmlFor="universal-chat-input" className="sr-only">Ask the AI</label>
          <Input
            id="universal-chat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={placeholder ?? DEFAULT_PLACEHOLDERS[surface]}
            disabled={agentTurn.isPending}
            data-testid="input-universal-chat"
            className="flex-1"
          />
          <Button
            variant="default"
            size="icon"
            onClick={handleSend}
            disabled={agentTurn.isPending || !input.trim()}
            data-testid="button-send-universal-chat"
            aria-label="Send"
          >
            {agentTurn.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
          </Button>
        </div>
      </div>
    </div>
  );
}
