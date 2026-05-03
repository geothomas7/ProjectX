import OpenAI from "openai";
import type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ChatStreamEvent,
  ChatToolCall,
  LLMProvider,
} from "./types";

/**
 * OpenRouter provider — routes through Replit's OpenRouter AI integration.
 * Uses the OpenAI SDK pointed at AI_INTEGRATIONS_OPENROUTER_BASE_URL with
 * the auto-provisioned dummy key. Supports tool/function calling via the
 * standard OpenAI tool-calling format that OpenRouter exposes for Anthropic
 * (and most other) models.
 */

let cached: OpenAI | null = null;

function getClient(): OpenAI {
  if (cached) return cached;
  const baseURL = process.env.AI_INTEGRATIONS_OPENROUTER_BASE_URL;
  const apiKey = process.env.AI_INTEGRATIONS_OPENROUTER_API_KEY;
  if (!baseURL || !apiKey) {
    throw new Error(
      "OpenRouter is not configured. Set AI_INTEGRATIONS_OPENROUTER_BASE_URL and " +
        "AI_INTEGRATIONS_OPENROUTER_API_KEY (auto-provisioned by the Replit OpenRouter integration).",
    );
  }
  cached = new OpenAI({ baseURL, apiKey });
  return cached;
}

type OAIMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;
type OAIToolDef = OpenAI.Chat.Completions.ChatCompletionTool;
type OAIToolChoice = OpenAI.Chat.Completions.ChatCompletionToolChoiceOption;

function toOpenAIMessages(messages: ChatMessage[]): OAIMessage[] {
  return messages.map((m): OAIMessage => {
    if (m.role === "tool") {
      return {
        role: "tool",
        content: m.content,
        tool_call_id: m.toolCallId ?? "",
      };
    }
    if (m.role === "assistant") {
      const base: OAIMessage = { role: "assistant", content: m.content };
      if (m.toolCalls && m.toolCalls.length > 0) {
        (base as OpenAI.Chat.Completions.ChatCompletionAssistantMessageParam).tool_calls =
          m.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function" as const,
            function: { name: tc.name, arguments: tc.arguments },
          }));
      }
      return base;
    }
    if (m.role === "system") {
      return { role: "system", content: m.content };
    }
    return { role: "user", content: m.content };
  });
}

function toOpenAITools(req: ChatRequest):
  | { tools: OAIToolDef[]; tool_choice?: OAIToolChoice }
  | undefined {
  if (!req.tools || req.tools.length === 0) return undefined;
  const tools: OAIToolDef[] = req.tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters as Record<string, unknown>,
    },
  }));
  let toolChoice: OAIToolChoice | undefined;
  if (req.toolChoice === "none") toolChoice = "none";
  else if (req.toolChoice === "auto") toolChoice = "auto";
  else if (req.toolChoice && typeof req.toolChoice === "object") {
    toolChoice = { type: "function", function: { name: req.toolChoice.name } };
  }
  return toolChoice ? { tools, tool_choice: toolChoice } : { tools };
}

export class OpenRouterProvider implements LLMProvider {
  readonly name = "openrouter";

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const client = getClient();
    const toolBits = toOpenAITools(req);
    const resp = await client.chat.completions.create({
      model: req.modelId,
      messages: toOpenAIMessages(req.messages),
      max_tokens: req.maxTokens ?? 4096,
      temperature: req.temperature,
      ...(toolBits ?? {}),
    });
    const choice = resp.choices[0];
    const msg = choice?.message;
    const text = typeof msg?.content === "string" ? msg.content : "";
    const toolCalls: ChatToolCall[] = (msg?.tool_calls ?? [])
      .filter((tc): tc is OpenAI.Chat.Completions.ChatCompletionMessageToolCall =>
        // OpenAI SDK types include both function and custom tool calls; we
        // only ever request function-shaped tools.
        (tc as { type?: string }).type === "function",
      )
      .map((tc) => {
        const fn = (tc as OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall).function;
        return {
          id: tc.id,
          name: fn?.name ?? "",
          arguments: fn?.arguments ?? "",
        };
      });
    return {
      text,
      toolCalls,
      inputTokens: resp.usage?.prompt_tokens ?? null,
      outputTokens: resp.usage?.completion_tokens ?? null,
      finishReason: choice?.finish_reason ?? null,
    };
  }

  async *chatStream(req: ChatRequest): AsyncIterable<ChatStreamEvent> {
    const client = getClient();
    const toolBits = toOpenAITools(req);
    const stream = await client.chat.completions.create({
      model: req.modelId,
      messages: toOpenAIMessages(req.messages),
      max_tokens: req.maxTokens ?? 4096,
      temperature: req.temperature,
      stream: true,
      stream_options: { include_usage: true },
      ...(toolBits ?? {}),
    });

    let fullText = "";
    // Tool-call accumulation: providers stream tool calls as deltas keyed
    // by `index`. We rebuild the final array so the `done` event carries
    // the same shape the non-streaming chat() returns.
    const toolAcc = new Map<number, { id: string; name: string; arguments: string }>();
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;
    let finishReason: string | null = null;

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      const delta = choice?.delta;
      if (delta?.content) {
        fullText += delta.content;
        yield { type: "text", delta: delta.content };
      }
      const tcDeltas = (delta as { tool_calls?: Array<{ index: number; id?: string; function?: { name?: string; arguments?: string } }> } | undefined)?.tool_calls;
      if (tcDeltas) {
        for (const d of tcDeltas) {
          const idx = d.index;
          const acc = toolAcc.get(idx) ?? { id: "", name: "", arguments: "" };
          if (d.id) acc.id = d.id;
          if (d.function?.name) acc.name = d.function.name;
          if (d.function?.arguments) acc.arguments += d.function.arguments;
          toolAcc.set(idx, acc);
          yield {
            type: "tool_call",
            index: idx,
            id: d.id,
            name: d.function?.name,
            argumentsDelta: d.function?.arguments,
          };
        }
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      if (chunk.usage) {
        inputTokens = chunk.usage.prompt_tokens ?? inputTokens;
        outputTokens = chunk.usage.completion_tokens ?? outputTokens;
      }
    }

    const toolCalls: ChatToolCall[] = Array.from(toolAcc.entries())
      .sort(([a], [b]) => a - b)
      .map(([, v]) => ({ id: v.id, name: v.name, arguments: v.arguments }));

    yield {
      type: "done",
      response: {
        text: fullText,
        toolCalls,
        inputTokens,
        outputTokens,
        finishReason,
      },
    };
  }
}
