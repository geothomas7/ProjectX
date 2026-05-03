import { describe, expect, test } from "vitest";
import { MODEL_PRICES, computeCostUsd, priceOf } from "./pricing";

describe("priceOf", () => {
  test("returns the entry for known models", () => {
    expect(priceOf("anthropic/claude-sonnet-4.5")).toEqual(
      MODEL_PRICES["anthropic/claude-sonnet-4.5"],
    );
  });

  test("returns a zero-cost fallback for unknown models so cost reporting never throws", () => {
    const p = priceOf("totally-fake-model");
    expect(p.provider).toBe("unknown");
    expect(p.inputPer1M).toBe(0);
    expect(p.outputPer1M).toBe(0);
  });
});

describe("computeCostUsd", () => {
  test("multiplies input and output tokens by their per-1M rates", () => {
    // Sonnet: $3 / 1M input, $15 / 1M output.
    // 1,000 input + 500 output → 0.001 * 3 + 0.0005 * 15 = 0.003 + 0.0075 = 0.0105.
    const cost = computeCostUsd("anthropic/claude-sonnet-4.5", 1_000, 500);
    expect(cost).toBeCloseTo(0.0105, 6);
  });

  test("zero tokens → zero cost", () => {
    expect(computeCostUsd("anthropic/claude-haiku-4.5", 0, 0)).toBe(0);
  });

  test("local-hash model is always free", () => {
    expect(computeCostUsd("local-hash-256", 1_000_000, 1_000_000)).toBe(0);
  });
});
