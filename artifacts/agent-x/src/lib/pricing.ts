/**
 * Agent X pricing table — input + output USD per 1M tokens.
 * Cost is computed locally from these numbers; we never trust provider
 * cost headers (some providers don't return them, others can change).
 *
 * Keys are Agent X's *internal* model id, which for OpenRouter-routed
 * models matches the OpenRouter model slug (e.g. "anthropic/claude-sonnet-4.5").
 */
export interface ModelPrice {
  provider: string;
  modelId: string;
  inputPer1M: number;
  outputPer1M: number;
}

export const MODEL_PRICES: Record<string, ModelPrice> = {
  // Routed via OpenRouter. Prices mirror Anthropic's published rates;
  // OpenRouter passes through with a small markup, so this is a lower
  // bound for cost reporting. Update when OpenRouter publishes deltas.
  "anthropic/claude-sonnet-4.5": {
    provider: "openrouter",
    modelId: "anthropic/claude-sonnet-4.5",
    inputPer1M: 3.0,
    outputPer1M: 15.0,
  },
  "anthropic/claude-haiku-4.5": {
    provider: "openrouter",
    modelId: "anthropic/claude-haiku-4.5",
    inputPer1M: 1.0,
    outputPer1M: 5.0,
  },
  // OpenAI gpt-image-1 — billed per image, not per token. We model token
  // pricing as 0 and instead bill via IMAGE_PRICE_PER_CALL below; the
  // route handler computes cost = n * IMAGE_PRICE_PER_CALL.
  "gpt-image-1": {
    provider: "openai",
    modelId: "gpt-image-1",
    inputPer1M: 0,
    outputPer1M: 0,
  },
  // Local deterministic embedder — no external cost.
  "local-hash-256": {
    provider: "local-hash",
    modelId: "local-hash-256",
    inputPer1M: 0,
    outputPer1M: 0,
  },
};

export function priceOf(modelId: string): ModelPrice {
  const p = MODEL_PRICES[modelId];
  if (!p) {
    return { provider: "unknown", modelId, inputPer1M: 0, outputPer1M: 0 };
  }
  return p;
}

/**
 * Per-image price for gpt-image-1 (Task #82). Conservative flat rate;
 * OpenAI's actual price is tier-dependent — update if the bill drifts.
 */
export const IMAGE_PRICE_PER_CALL: Record<string, number> = {
  "gpt-image-1": 0.04,
};

export function computeImageCostUsd(modelId: string, n: number): number {
  return (IMAGE_PRICE_PER_CALL[modelId] ?? 0) * Math.max(0, n);
}

export function computeCostUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const p = priceOf(modelId);
  return (
    (inputTokens / 1_000_000) * p.inputPer1M +
    (outputTokens / 1_000_000) * p.outputPer1M
  );
}
