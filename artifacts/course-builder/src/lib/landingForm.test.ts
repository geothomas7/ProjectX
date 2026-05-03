import { describe, expect, test } from "vitest";
import { waitlistFormSchema, SIZE_OPTIONS, INDUSTRY_OPTIONS } from "./landingForm";

const valid = {
  fullName: "Ada Lovelace",
  email: "ada@example.com",
  role: "L&D Lead",
  organizationName: "Analytical Engines Inc",
  organizationSize: SIZE_OPTIONS[2],
  industry: INDUSTRY_OPTIONS[0],
  country: "Canada",
  trainingNeed: "Onboarding for new field technicians.",
  botcheck: "",
};

describe("waitlistFormSchema", () => {
  test("accepts a fully populated valid submission", () => {
    expect(waitlistFormSchema.safeParse(valid).success).toBe(true);
  });

  test("rejects an invalid email", () => {
    const r = waitlistFormSchema.safeParse({ ...valid, email: "not-an-email" });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(JSON.stringify(r.error.format())).toMatch(/valid email/i);
    }
  });

  test("rejects empty required string fields", () => {
    for (const field of ["fullName", "role", "organizationName"] as const) {
      const r = waitlistFormSchema.safeParse({ ...valid, [field]: "   " });
      expect(r.success).toBe(false);
    }
  });

  test("rejects an organization size outside the enum", () => {
    const r = waitlistFormSchema.safeParse({ ...valid, organizationSize: "9999+" });
    expect(r.success).toBe(false);
  });
});
