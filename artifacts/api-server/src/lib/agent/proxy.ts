import { logger } from "../logger";
import { snapshotCourse } from "../snapshot";

/**
 * Thin SSE proxy → Agent X's POST /v1/agent/turn (Task #72).
 *
 * The orchestrator + tools live entirely in Agent X now. api-server only
 * speaks HTTP to it: forward the user's message, parse the SSE stream,
 * return the final `done` event payload as JSON in the EXACT shape the
 * universal chat panel expects (AgentTurnResponse from openapi.yaml).
 *
 * Why JSON-not-SSE at the api-server boundary: the existing client hook
 * `useAgentTurn` is a non-streaming mutation. Keeping the proxy JSON
 * means no client changes; we still get full streaming benefit on the
 * Agent X side and capture intermediate events server-side for the
 * post-turn snapshot logic below.
 */

export type AgentIntent =
  | "modify_plan"
  | "generate_content"
  | "edit_specific_block"
  | "ask_question"
  | "run_review"
  | "request_export"
  | "ambiguous";

export type AgentTurnResult =
  | {
      type: "clarifying_question";
      intent: AgentIntent;
      question: string;
      options: string[] | null;
      assistantMessage: string;
    }
  | {
      type: "task_routed";
      intent: AgentIntent;
      assistantMessage: string;
      metadata: Record<string, unknown>;
    }
  | {
      type: "message";
      intent: AgentIntent;
      assistantMessage: string;
      metadata: Record<string, unknown>;
    };

export interface AgentTurnInput {
  courseId: string;
  userId: string;
  message: string;
  context?: {
    surface?: "plan" | "editor" | "review";
    selectedBlockId?: string | null;
    selectedPageId?: string | null;
  };
}

function getBaseUrl(): string {
  return (process.env.AGENT_X_BASE_URL ?? "http://127.0.0.1:9000/agent-x").replace(/\/+$/, "");
}
function getInternalToken(): string {
  return (process.env.AGENT_X_INTERNAL_TOKEN ?? "").trim();
}

/**
 * Parse a chunk of SSE text into discrete (event, data) events. Returns
 * the leftover unterminated tail so the caller can prepend it to the
 * next chunk — handles the case where one event spans two chunks.
 */
function parseSseBuffer(buf: string): { events: Array<{ event: string; data: string }>; rest: string } {
  const events: Array<{ event: string; data: string }> = [];
  // Normalise CRLF → LF so we accept either framing style. SSE spec
  // technically allows CR, LF, or CRLF; some HTTP clients/proxies in the
  // wild rewrite line endings.
  let rest = buf.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  while (true) {
    const idx = rest.indexOf("\n\n");
    if (idx < 0) break;
    const frame = rest.slice(0, idx);
    rest = rest.slice(idx + 2);
    let event = "message";
    const dataLines: string[] = [];
    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length > 0) events.push({ event, data: dataLines.join("\n") });
  }
  return { events, rest };
}

export async function runAgentTurn(input: AgentTurnInput): Promise<AgentTurnResult> {
  const url = `${getBaseUrl()}/v1/agent/turn`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  const token = getInternalToken();
  if (token) headers["x-agent-x-token"] = token;

  const resp = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      courseId: input.courseId,
      userId: input.userId,
      message: input.message,
      context: input.context,
    }),
    signal: AbortSignal.timeout(300_000),
  });

  if (!resp.ok || !resp.body) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Agent X /v1/agent/turn → ${resp.status}: ${text.slice(0, 500)}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let finalResult: AgentTurnResult | null = null;
  let lastError: string | null = null;

  const consumeEvents = (events: Array<{ event: string; data: string }>): void => {
    for (const ev of events) {
      if (ev.event === "done") {
        try {
          finalResult = JSON.parse(ev.data) as AgentTurnResult;
        } catch (err) {
          logger.warn({ err, data: ev.data.slice(0, 200) }, "agent proxy: failed to parse done payload");
        }
      } else if (ev.event === "error") {
        try {
          const parsed = JSON.parse(ev.data) as { message?: string };
          lastError = parsed.message ?? "unknown";
        } catch {
          lastError = ev.data.slice(0, 200);
        }
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const parsed = parseSseBuffer(buf);
    buf = parsed.rest;
    consumeEvents(parsed.events);
  }
  // Flush any bytes still buffered inside the decoder, then make one final
  // parse pass — guards against the case where the server's last `done`
  // frame ends without a trailing blank line, or arrives split across the
  // last chunk.
  buf += decoder.decode();
  if (buf.trim().length > 0) {
    if (!buf.endsWith("\n\n")) buf += "\n\n";
    const tail = parseSseBuffer(buf);
    consumeEvents(tail.events);
  }

  if (!finalResult) {
    // No `done` event arrived — surface whatever error we captured, or a
    // generic stream-aborted message.
    throw new Error(lastError ?? "Agent X stream ended without a done event");
  }
  return finalResult;
}

/**
 * Schedule a course-version snapshot AFTER a successful mutation. Mirrors
 * the snapshotCourse() calls the api-server orchestrator used to make
 * inline; lifted up to the proxy boundary so Agent X stays unaware of
 * the api-server's snapshot/lock infrastructure.
 */
export function snapshotIfMutating(opts: {
  courseId: string;
  userId: string;
  result: AgentTurnResult;
}): void {
  if (opts.result.type !== "task_routed") return;
  const intent = opts.result.intent;
  const action = (opts.result.metadata?.action as string | undefined) ?? "";
  let label: string | null = null;
  if (intent === "modify_plan" && action === "refined_plan") label = "Plan refined via chat";
  else if (intent === "modify_plan" && action === "added_quiz_block") label = "Quiz added via chat";
  else if (intent === "edit_specific_block" && action === "rewrote_block") label = "Block rewritten via chat";
  // run_review writes a courseHealth snapshot itself — no version needed.
  if (!label) return;
  void snapshotCourse({ courseId: opts.courseId, userId: opts.userId, label }).catch((err) => {
    logger.warn({ err, courseId: opts.courseId }, "post-agent snapshot failed");
  });
}
