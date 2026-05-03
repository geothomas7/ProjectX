import { describe, expect, test } from "vitest";
import {
  denseReorder,
  resolveDestinationIndex,
  type ReorderableBlock,
} from "./reorder";

const sample = (): ReorderableBlock[] => [
  { id: "a", sortOrder: 0 },
  { id: "b", sortOrder: 1 },
  { id: "c", sortOrder: 2 },
  { id: "d", sortOrder: 3 },
];

describe("resolveDestinationIndex", () => {
  test("direction=up moves one slot toward the start", () => {
    expect(
      resolveDestinationIndex({ blocks: sample(), blockId: "c", direction: "up" }),
    ).toBe(1);
  });

  test("direction=down moves one slot toward the end", () => {
    expect(
      resolveDestinationIndex({ blocks: sample(), blockId: "b", direction: "down" }),
    ).toBe(2);
  });

  test("direction at the boundary is a no-op (returns null)", () => {
    expect(
      resolveDestinationIndex({ blocks: sample(), blockId: "a", direction: "up" }),
    ).toBeNull();
    expect(
      resolveDestinationIndex({ blocks: sample(), blockId: "d", direction: "down" }),
    ).toBeNull();
  });

  test("targetIndex is clamped into the valid range", () => {
    expect(
      resolveDestinationIndex({ blocks: sample(), blockId: "a", targetIndex: 99 }),
    ).toBe(3);
    expect(
      resolveDestinationIndex({ blocks: sample(), blockId: "d", targetIndex: -5 }),
    ).toBe(0);
  });

  test("missing block returns null instead of throwing", () => {
    expect(
      resolveDestinationIndex({ blocks: sample(), blockId: "ghost", direction: "up" }),
    ).toBeNull();
  });
});

describe("denseReorder (regression test for Task #14)", () => {
  test("produces a contiguous 0..n-1 permutation with no duplicates", () => {
    const updates = denseReorder(sample(), "d", 0);
    // After moving d to position 0, every remaining row shifts down by 1.
    expect(updates).toEqual([
      { id: "d", sortOrder: 0 },
      { id: "a", sortOrder: 1 },
      { id: "b", sortOrder: 2 },
      { id: "c", sortOrder: 3 },
    ]);
  });

  test("two concurrent reorder applications cannot create duplicate sortOrder", () => {
    // Simulate two concurrent transactions that both serialize against the
    // same starting state. Each writes the dense renumbering back; whichever
    // commits last wins, but BOTH outputs must individually be a valid
    // contiguous permutation. (The transaction in routes/blocks/index.ts
    // is what actually serialises them; this proves the index math itself
    // never produces a corrupt intermediate state.)
    const start = sample();
    const moveAUpdates = denseReorder(start, "a", 3);
    const moveBUpdates = denseReorder(start, "b", 0);
    for (const updates of [moveAUpdates, moveBUpdates]) {
      const final = start
        .map((b) => {
          const u = updates.find((x) => x.id === b.id);
          return { id: b.id, sortOrder: u ? u.sortOrder : b.sortOrder };
        })
        .sort((x, y) => x.sortOrder - y.sortOrder);
      const orders = final.map((f) => f.sortOrder);
      expect(orders).toEqual([0, 1, 2, 3]);
      expect(new Set(orders).size).toBe(orders.length);
    }
  });

  test("only emits updates for rows whose sortOrder actually changed", () => {
    // Move "a" to position 1. Only "a" and "b" need new sortOrder values;
    // "c" and "d" stay where they were, so no UPDATE should be issued for them.
    const updates = denseReorder(sample(), "a", 1);
    expect(updates.map((u) => u.id).sort()).toEqual(["a", "b"]);
  });

  test("missing block returns no updates", () => {
    expect(denseReorder(sample(), "ghost", 0)).toEqual([]);
  });
});
