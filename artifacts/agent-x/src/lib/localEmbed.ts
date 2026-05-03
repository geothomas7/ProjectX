import { EMBEDDING_DIM } from "@workspace/db";

/**
 * Local deterministic embedding for routing fallback. Tiny and dependency-free:
 * we hash bag-of-words tokens into a fixed-dim vector and L2-normalise it.
 * Good enough for "which task type does this prompt sound like?" against a
 * small seed set.
 */

function hash32(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function localEmbed(text: string): number[] {
  const dim = EMBEDDING_DIM;
  const v = new Array<number>(dim).fill(0);
  const tokens = tokenize(text);
  for (const tok of tokens) {
    const a = hash32(tok) % dim;
    const b = hash32("b:" + tok) % dim;
    v[a] += 1;
    v[b] += 1;
  }
  let mag = 0;
  for (const x of v) mag += x * x;
  mag = Math.sqrt(mag) || 1;
  for (let i = 0; i < dim; i++) v[i] = v[i] / mag;
  return v;
}

export function vectorLiteral(vec: number[]): string {
  return "[" + vec.map((x) => x.toString()).join(",") + "]";
}
