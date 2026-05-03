/**
 * LLMProvider — the single contract Agent X uses to talk to any model.
 *
 * Every concrete provider (OpenRouter today; Anthropic / OpenAI / Google
 * direct in the future) implements `chat` and `chatStream`. Embeddings
 * are not part of this interface — Agent X's only embedder is the local
 * hash, which lives in localEmbed.ts.
 */

export type ChatRole = "system" | "user" | "assistant" | "tool";

export interface ChatMessage {
  role: ChatRole;
  content: string;
  /** For role="tool" — the id of the tool call this message responds to. */
  toolCallId?: string;
  /** For role="tool" — the name of the tool that produced this output. */
  name?: string;
  /** For role="assistant" — tool calls the model emitted on the previous turn. */
  toolCalls?: ChatToolCall[];
}

export interface ChatToolCall {
  id: string;
  name: string;
  /** JSON-encoded arguments string as returned by the provider. */
  arguments: string;
}

export interface ChatToolDefinition {
  name: string;
  description?: string;
  /** JSON Schema for the tool's parameters. */
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  modelId: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  tools?: ChatToolDefinition[];
  /** "auto" (default) | "none" | { name: string } */
  toolChoice?: "auto" | "none" | { name: string };
}

export interface ChatResponse {
  text: string;
  toolCalls: ChatToolCall[];
  inputTokens: number | null;
  outputTokens: number | null;
  /** Provider-reported finish reason if available. */
  finishReason?: string | null;
}

/** SSE-style delta emitted by chatStream. */
export type ChatStreamEvent =
  | { type: "text"; delta: string }
  | { type: "tool_call"; index: number; id?: string; name?: string; argumentsDelta?: string }
  | { type: "done"; response: ChatResponse };

export interface LLMProvider {
  readonly name: string;
  chat(req: ChatRequest): Promise<ChatResponse>;
  chatStream(req: ChatRequest): AsyncIterable<ChatStreamEvent>;
}
