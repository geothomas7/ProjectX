import { describe, expect, test } from "vitest";
import { cn } from "./utils";

describe("cn (tailwind class merger)", () => {
  test("merges static classes", () => {
    expect(cn("p-2", "text-sm")).toBe("p-2 text-sm");
  });

  test("later tailwind utility for the same property wins", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
  });

  test("ignores falsy inputs", () => {
    expect(cn("a", false, null, undefined, "b")).toBe("a b");
  });
});
