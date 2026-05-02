import { z } from "zod";

/**
 * Shared zod schema + option lists for the public waitlist form on
 * the marketing landing page. Mirrors the server-side schema in
 * `artifacts/api-server/src/routes/waitlist.ts`. Kept colocated with
 * the page (not in a shared package) because it is landing-specific
 * and the server schema lives in zod/v4 while we use the v3-compatible
 * `zod` here to play nice with @hookform/resolvers.
 */

export const SIZE_OPTIONS = [
  "1-10",
  "11-50",
  "51-200",
  "201-500",
  "501-2000",
  "2000+",
] as const;

export const INDUSTRY_OPTIONS = [
  "Construction",
  "Manufacturing",
  "Healthcare",
  "Retail",
  "Hospitality",
  "Professional Services",
  "Government / Public Sector",
  "Education",
  "Logistics / Warehousing",
  "Other",
] as const;

export const COUNTRY_OPTIONS = [
  "Canada",
  "United States",
  "United Kingdom",
  "Ireland",
  "Australia",
  "New Zealand",
  "Germany",
  "France",
  "Netherlands",
  "Belgium",
  "Sweden",
  "Norway",
  "Denmark",
  "Finland",
  "Spain",
  "Italy",
  "Portugal",
  "Switzerland",
  "Austria",
  "Poland",
  "Mexico",
  "Brazil",
  "Argentina",
  "Chile",
  "India",
  "Singapore",
  "Japan",
  "South Korea",
  "Other",
] as const;

export const waitlistFormSchema = z.object({
  fullName: z.string().trim().min(1, "Please enter your name.").max(200),
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address.")
    .max(320),
  role: z.string().trim().min(1, "Please share your role.").max(200),
  organizationName: z
    .string()
    .trim()
    .min(1, "Please enter your organization.")
    .max(200),
  organizationSize: z.enum(SIZE_OPTIONS, {
    errorMap: () => ({ message: "Please select a size." }),
  }),
  industry: z.enum(INDUSTRY_OPTIONS, {
    errorMap: () => ({ message: "Please select an industry." }),
  }),
  country: z.enum(COUNTRY_OPTIONS, {
    errorMap: () => ({ message: "Please select a country." }),
  }),
  trainingNeed: z
    .string()
    .trim()
    .min(1, "Tell us a bit about what you need to build.")
    .max(4000),
  // Honeypot — must remain empty for real users. Server silently 200s
  // when this is non-empty.
  botcheck: z.string().optional().default(""),
});

export type WaitlistFormValues = z.infer<typeof waitlistFormSchema>;

export const WAITLIST_DEFAULTS: WaitlistFormValues = {
  fullName: "",
  email: "",
  role: "",
  organizationName: "",
  // The enum schema requires a valid option, but RHF needs a concrete
  // initial value — we use empty strings via the cast and let validation
  // surface the "Please select…" message.
  organizationSize: "" as WaitlistFormValues["organizationSize"],
  industry: "" as WaitlistFormValues["industry"],
  country: "" as WaitlistFormValues["country"],
  trainingNeed: "",
  botcheck: "",
};
