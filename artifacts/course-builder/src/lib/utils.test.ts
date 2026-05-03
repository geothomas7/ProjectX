import { describe, expect, test } from "vitest";
import { cn } from "./utils";

describe("cn (tailwind class merger)", () => {
  test("merges static classes", () => {
    expect(cn("p-2", "text-sm")).toBe("p-2 text-sm");
  });

  test("dedupes conflicting tailwind utilities, last one wins", () => {
    // Property of tailwind-merge: later utilities for the same property
    // override earlier ones. Regressions here would silently break theme
    // overrides everywhere in the UI.
    expect(cn("p-2", "p-4")).toBe("p-4");
    expect(cn("text-red-500", "text-blue-500")).toBe("text-blue-500");
  });

  test("filters out falsy values without throwing", () => {
    expect(cn("a", false, null, undefined, "b")).toBe("a b");
  });

  test("supports object-form conditional classes", () => {
    expect(cn("base", { active: true, hidden: false })).toBe("base active");
  });
});
