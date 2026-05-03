import { logger } from "../logger";

/**
 * Thin HTTP wrapper around Agent X's POST /v1/images/generate (Task #82).
 *
 * The gateway runs the full safety pipeline (input check, prompt
 * scanning, rate limit) and returns either base64 PNG bytes or a
 * structured refusal envelope. We pass either through to the api-server
 * route, which is responsible for persistence + ACLs.
 */

export type ImageSize = "1024x1024" | "1024x1536" | "1536x1024";

export interface ImageTaskResult {
  blocked: boolean;
  reason?: string | null;
  userMessage?: string | null;
  images?: Array<{ b64: string; size: ImageSize }>;
  costUsd?: number;
  latencyMs?: number;
}

function getBaseUrl(): string {
  return (process.env.AGENT_X_BASE_URL ?? "http://127.0.0.1:9000/agent-x").replace(/\/+$/, "");
}
function getInternalToken(): string {
  return (process.env.AGENT_X_INTERNAL_TOKEN ?? "").trim();
}

export async function runImageTask(opts: {
  userId: string;
  courseId?: string;
  prompt: string;
  size?: ImageSize;
  n?: number;
}): Promise<ImageTaskResult> {
  const url = `${getBaseUrl()}/v1/images/generate`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getInternalToken();
  if (token) headers["x-agent-x-token"] = token;

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        userId: opts.userId,
        courseId: opts.courseId,
        prompt: opts.prompt,
        size: opts.size,
        n: opts.n ?? 1,
      }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    logger.error({ err }, "agent-x image task fetch failed");
    throw new Error(
      `Agent X /v1/images/generate failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // 429 from rate limiter — surface as a refusal envelope.
  if (resp.status === 429) {
    const body = (await resp.json().catch(() => ({}))) as Partial<ImageTaskResult>;
    return {
      blocked: true,
      reason: body.reason ?? "rate_limited",
      userMessage: body.userMessage ?? "You're sending requests too quickly. Please wait a moment.",
    };
  }
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Agent X /v1/images/generate → ${resp.status}: ${text.slice(0, 500)}`);
  }
  return (await resp.json()) as ImageTaskResult;
}
