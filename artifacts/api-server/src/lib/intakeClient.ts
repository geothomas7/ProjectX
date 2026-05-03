import { logger } from "./logger";

/**
 * Thin HTTP wrapper around Agent X's POST /v1/agent/intake (Task #73).
 *
 * Mirrors the pattern used in lib/aiGateway.ts and lib/agent/proxy.ts:
 * api-server never instantiates models directly — it speaks HTTP to Agent X
 * which owns routing, the LLM call, and the ai_usage_events row.
 */

export type IntakeQuestionType =
  | "chip_select"
  | "multi_select"
  | "free_text"
  | "file_upload"
  | "link_input";

export interface IntakeQuestion {
  id: string;
  label: string;
  help_text?: string;
  placeholder?: string;
  type: IntakeQuestionType;
  options?: string[];
  subjective: boolean;
  required: boolean;
}

export interface IntakeQuestionnaire {
  questions: IntakeQuestion[];
}

interface IntakeResponse {
  questionnaire: IntakeQuestionnaire;
}

function getBaseUrl(): string {
  return (process.env.AGENT_X_BASE_URL ?? "http://127.0.0.1:9000/agent-x").replace(/\/+$/, "");
}

function getInternalToken(): string {
  return (process.env.AGENT_X_INTERNAL_TOKEN ?? "").trim();
}

export async function generateIntakeQuestionnaire(opts: {
  userId: string;
  courseId?: string;
  prompt: string;
}): Promise<IntakeQuestionnaire> {
  const url = `${getBaseUrl()}/v1/agent/intake`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getInternalToken();
  if (token) headers["x-agent-x-token"] = token;

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(opts),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    logger.error({ err }, "Agent X intake request failed");
    throw new Error(
      `Agent X /v1/agent/intake failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Agent X /v1/agent/intake → ${resp.status}: ${text.slice(0, 500)}`);
  }
  const data = (await resp.json()) as IntakeResponse;
  return data.questionnaire;
}
