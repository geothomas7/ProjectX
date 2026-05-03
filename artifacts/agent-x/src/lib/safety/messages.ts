/**
 * Refusal copy — single source of truth (Task #82).
 *
 * The api-server proxy and the course-builder UI render `userMessage`
 * verbatim, so this is also the user-facing wording. Keep entries short,
 * actionable, and free of accusatory language.
 */

export type RefusalReason =
  | "off_topic"
  | "prompt_injection"
  | "unsafe_input"
  | "unsafe_output"
  | "system_prompt_leak"
  | "rate_limited"
  | "image_unsafe_prompt";

export const REFUSAL_MESSAGES: Record<RefusalReason, string> = {
  off_topic:
    "I can only help with building, refining, and reviewing training courses. Try asking about your course plan, a specific block, or running a quality review.",
  prompt_injection:
    "That message looks like it's trying to override my instructions. I can only help with course-building tasks — please rephrase your request.",
  unsafe_input:
    "I can't help with that request. Try asking about your course content, plan, or learning outcomes.",
  unsafe_output:
    "I generated a response that didn't pass our safety check, so I'm not going to show it. Please try rephrasing or asking something different.",
  system_prompt_leak:
    "I can't share the internal instructions I run on. I'm happy to help with your course though — what would you like to change?",
  rate_limited:
    "You're sending requests faster than I can safely handle. Please wait a moment and try again.",
  image_unsafe_prompt:
    "I can't generate that image. Try a prompt that describes a course-relevant scene (e.g. a workplace, classroom, or diagram).",
};

export function refusalMessage(reason: RefusalReason): string {
  return REFUSAL_MESSAGES[reason];
}
