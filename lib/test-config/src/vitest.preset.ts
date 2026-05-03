import type { UserConfig } from "vitest/config";

/**
 * Shared Vitest base used by every artifact in the workspace. Each artifact
 * imports this and merges any local options (e.g. setupFiles, testTimeout).
 *
 * Conventions:
 *   - Test files live next to source as `*.test.ts` (no separate `tests/` tree).
 *   - Pure-logic and unit tests run in the default `node` environment.
 *   - Tests that need a database or HTTP socket gate themselves on env vars
 *     and call `test.skip` with a clear message when those vars are missing
 *     so local runs without the dev DB still pass.
 */
export const baseVitestConfig: UserConfig = {
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Keep tests fast — anything slower than this is almost certainly hitting
    // a real network or waiting on a sleep we forgot to mock.
    testTimeout: 5_000,
    hookTimeout: 5_000,
    // Each test file gets a fresh module registry so module-level state
    // (caches, singletons) does not bleed between specs.
    isolate: true,
    reporters: ["default"],
  },
};
