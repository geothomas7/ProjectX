import type { LLMProvider } from "./types";
import { OpenRouterProvider } from "./openrouter";
import { AnthropicProvider, OpenAIProvider, GoogleProvider } from "./stubs";

/**
 * Provider registry. To add a new concrete provider, implement LLMProvider
 * and register it here under its provider key — the routing table in
 * router.ts and the pricing table in pricing.ts reference these keys.
 */
const REGISTRY: Record<string, LLMProvider> = {
  openrouter: new OpenRouterProvider(),
  anthropic: new AnthropicProvider(),
  openai: new OpenAIProvider(),
  google: new GoogleProvider(),
};

export function getProvider(name: string): LLMProvider {
  const p = REGISTRY[name];
  if (!p) {
    throw new Error(`Unknown LLM provider: "${name}"`);
  }
  return p;
}

export function listProviders(): string[] {
  return Object.keys(REGISTRY);
}

export type { LLMProvider } from "./types";
export type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ChatStreamEvent,
  ChatToolCall,
  ChatToolDefinition,
  ChatRole,
} from "./types";
