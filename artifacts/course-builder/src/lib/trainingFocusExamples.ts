/**
 * Pre-filled `/create` prompt examples per training focus (Task #48).
 *
 * Pure data so the Create page (and any future surface that wants to
 * suggest a starting prompt) can pull from one place. The pre-fill is
 * just a starting point — the textarea's wipe-on-typing semantics let
 * the user replace it freely.
 */

export type TrainingFocusKey =
  | "workplace_safety"
  | "compliance"
  | "hr"
  | "cybersecurity"
  | "sales"
  | "other";

export const TRAINING_FOCUS_EXAMPLES: Record<TrainingFocusKey, string> = {
  workplace_safety:
    "A workplace safety course on slip, trip, and fall prevention for warehouse staff, including a short scenario about a wet-floor incident and a 5-question quiz at the end.",
  compliance:
    "A compliance course on data privacy and GDPR for new engineering hires, covering lawful basis for processing, data subject rights, and a scenario where a customer requests deletion.",
  hr:
    "A new-hire onboarding course covering the company's mission, benefits enrollment, time-off policy, and a checklist learners can revisit during their first week.",
  cybersecurity:
    "A cybersecurity awareness course on phishing for non-technical staff: how to spot a suspicious email, what to do if you click a bad link, and a 5-question knowledge check.",
  sales:
    "A sales enablement course teaching new account executives how to run an effective discovery call, with a role-play scenario and example objection-handling responses.",
  other:
    "A short course teaching new managers how to give effective feedback, including a SBI-model walkthrough and a scenario with three feedback variations to compare.",
};

export const DEFAULT_PROMPT_EXAMPLE: string = TRAINING_FOCUS_EXAMPLES.other;

/**
 * Resolve the example for a given (possibly null) focus value, falling
 * back to the generic "other" example if the user skipped the question.
 */
export function getExampleForFocus(focus: string | null | undefined): string {
  if (!focus) return DEFAULT_PROMPT_EXAMPLE;
  return (
    TRAINING_FOCUS_EXAMPLES[focus as TrainingFocusKey] ?? DEFAULT_PROMPT_EXAMPLE
  );
}
