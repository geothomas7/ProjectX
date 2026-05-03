import type { ChatRequest, ChatResponse, ChatStreamEvent, LLMProvider } from "./types";

/**
 * Throwing stubs for the direct-SDK providers. Agent X intentionally goes
 * through OpenRouter today so we don't ship raw provider keys. These exist
 * so the LLMProvider registry covers every advertised provider; if/when
 * routing rules pin a task to one of these, callers get a clear error
 * instead of a silent misroute.
 */
class NotImplementedProvider implements LLMProvider {
  constructor(public readonly name: string) {}
  async chat(_req: ChatRequest): Promise<ChatResponse> {
    throw new Error(
      `Provider "${this.name}" is not implemented in Agent X. ` +
        `All chat traffic currently routes through OpenRouter. ` +
        `Add a concrete LLMProvider implementation and register it to enable.`,
    );
  }
  // eslint-disable-next-line require-yield
  async *chatStream(_req: ChatRequest): AsyncIterable<ChatStreamEvent> {
    throw new Error(
      `Provider "${this.name}" streaming is not implemented in Agent X.`,
    );
  }
}

export class AnthropicProvider extends NotImplementedProvider {
  constructor() {
    super("anthropic");
  }
}

export class OpenAIProvider extends NotImplementedProvider {
  constructor() {
    super("openai");
  }
}

export class GoogleProvider extends NotImplementedProvider {
  constructor() {
    super("google");
  }
}
