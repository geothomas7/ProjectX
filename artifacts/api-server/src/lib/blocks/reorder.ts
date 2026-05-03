/**
 * Pure helpers for the block-reorder route.
 *
 * The DB transaction in `routes/blocks/index.ts` handles concurrency
 * (re-reads everything inside a transaction, then dense-renumbers
 * 0..n-1 so two simultaneous reorders cannot leave duplicates or gaps).
 * The functions here describe the index-math half of that flow so they
 * can be regression-tested without touching the database.
 */

export interface ReorderableBlock {
  id: string;
  sortOrder: number;
}

/**
 * Resolve the destination index for a move request.
 *
 * Exactly one of `direction` or `targetIndex` must be provided. The
 * caller (the route) returns 400 when both or neither are passed; this
 * helper assumes that validation has already happened and just clamps
 * the chosen value into `[0, length-1]`. Returns `null` when the move
 * is a no-op (current index == destination, or the block is missing).
 */
export function resolveDestinationIndex(opts: {
  blocks: ReorderableBlock[];
  blockId: string;
  direction?: "up" | "down";
  targetIndex?: number;
}): number | null {
  const idx = opts.blocks.findIndex((b) => b.id === opts.blockId);
  if (idx === -1) return null;

  const last = opts.blocks.length - 1;
  let dest: number;
  if (typeof opts.targetIndex === "number" && Number.isFinite(opts.targetIndex)) {
    dest = Math.max(0, Math.min(last, Math.trunc(opts.targetIndex)));
  } else if (opts.direction === "up") {
    dest = Math.max(0, idx - 1);
  } else if (opts.direction === "down") {
    dest = Math.min(last, idx + 1);
  } else {
    return null;
  }
  return dest === idx ? null : dest;
}

/**
 * Move `blockId` to `dest` and return the dense `0..n-1` reassignment
 * the caller should write back. Only blocks whose sortOrder actually
 * changes are returned, matching the behaviour of the route's UPDATE
 * loop. The output is always a contiguous, deduplicated permutation —
 * this is the property that protects against the concurrent-reorder
 * regression from Task #14.
 */
export function denseReorder(
  blocks: ReorderableBlock[],
  blockId: string,
  dest: number,
): Array<{ id: string; sortOrder: number }> {
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx === -1) return [];
  const moved = blocks.slice();
  const [taken] = moved.splice(idx, 1);
  moved.splice(dest, 0, taken);
  const updates: Array<{ id: string; sortOrder: number }> = [];
  for (let i = 0; i < moved.length; i++) {
    if (moved[i].sortOrder !== i) {
      updates.push({ id: moved[i].id, sortOrder: i });
    }
  }
  return updates;
}
