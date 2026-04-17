/**
 * Tiny event bus for "Upgrade to Pro" prompts. Any quota error (HTTP 402)
 * coming back from the API can call `triggerUpgrade()` and the global
 * <UpgradeListener /> mounted in App.tsx will open the UpgradeDialog.
 *
 * Centralising it here means feature pages (Create, Plan, Editor, …) don't
 * have to each plumb their own dialog state through every AI button.
 */

export type UpgradeReason = "course_limit" | "ai_limit" | "pro_required";

export interface UpgradePromptDetail {
  reason: UpgradeReason;
  message?: string;
}

const EVENT_NAME = "courseai:upgrade-required";

export function triggerUpgrade(detail: UpgradePromptDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail }));
}

export function onUpgradeRequired(
  handler: (detail: UpgradePromptDetail) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (e: Event) => {
    const detail = (e as CustomEvent<UpgradePromptDetail>).detail;
    if (detail) handler(detail);
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}

/**
 * Inspect an unknown thrown value (typically the ApiError raised by the
 * generated client). If it's a 402 quota response, dispatch an upgrade
 * prompt and return true — callers can then bail out of generic toast
 * error handling.
 */
export function maybeHandleQuotaError(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  if (status !== 402) return false;
  const data = (err as { data?: { error?: string; message?: string } } | null)
    ?.data;
  const code = data?.error;
  let reason: UpgradeReason = "ai_limit";
  if (code === "course_limit_reached") reason = "course_limit";
  else if (code === "pro_required") reason = "pro_required";
  triggerUpgrade({ reason, message: data?.message });
  return true;
}
