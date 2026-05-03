import { defineConfig, mergeConfig } from "vitest/config";
import { baseVitestConfig } from "@workspace/test-config/vitest.preset";

export default mergeConfig(
  baseVitestConfig,
  defineConfig({
    test: {
      include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    },
  }),
);
