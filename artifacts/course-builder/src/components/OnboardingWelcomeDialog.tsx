import { useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useUpdateMe,
  getGetMeQueryKey,
  type UserProfile,
} from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Sparkles, Loader2 } from "lucide-react";

/**
 * First-run onboarding modal (Task #48).
 *
 * Two steps. Step 1 is a plain welcome with a single "Get started" CTA.
 * Step 2 only renders when the user has not yet answered the
 * training-focus question (allowed to skip). Selecting a chip writes
 * `users.training_focus` via PATCH /auth/me; the example prompt on
 * /create then uses that value.
 *
 * `onboardingCompletedAt` is NOT stamped here — that happens later when
 * the publish-button tooltip is dismissed or the first SCORM export
 * succeeds. We deliberately let the modal re-appear on the next
 * dashboard visit if the user closes it without finishing, so a refresh
 * mid-flow doesn't strand them.
 */

const FOCUS_OPTIONS: { value: string; label: string }[] = [
  { value: "workplace_safety", label: "Workplace safety" },
  { value: "compliance", label: "Compliance / regulatory" },
  { value: "hr", label: "HR & onboarding" },
  { value: "cybersecurity", label: "Cybersecurity awareness" },
  { value: "sales", label: "Customer-facing / sales enablement" },
  { value: "other", label: "Other" },
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When true, the question step is rendered after Get started. */
  needsFocusQuestion: boolean;
}

export function OnboardingWelcomeDialog({
  open,
  onOpenChange,
  needsFocusQuestion,
}: Props) {
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const updateMe = useUpdateMe();
  const [step, setStep] = useState<1 | 2>(1);

  const goToCreate = () => {
    onOpenChange(false);
    setStep(1);
    navigate("/create");
  };

  const handleGetStarted = () => {
    if (needsFocusQuestion) {
      setStep(2);
      return;
    }
    goToCreate();
  };

  const handlePickFocus = (value: string) => {
    updateMe.mutate(
      { data: { trainingFocus: value } },
      {
        onSuccess: (updated) => {
          // Write-through to the /auth/me cache BEFORE navigating, so
          // /create's once-per-mount prefill effect reads the new
          // trainingFocus rather than racing the background refetch
          // that an `invalidateQueries` alone would trigger. We still
          // invalidate so any other consumer (header, etc.) refreshes.
          queryClient.setQueryData<UserProfile>(getGetMeQueryKey(), updated);
          queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
          goToCreate();
        },
        // On error we still navigate so a flaky network can't trap the
        // user on the modal. The next /auth/me refresh will reconcile.
        onError: () => goToCreate(),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        data-testid="onboarding-welcome-dialog"
      >
        {step === 1 ? (
          <>
            <DialogHeader>
              <div
                aria-hidden="true"
                className="w-14 h-14 mb-3 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto"
              >
                <Sparkles className="w-7 h-7" />
              </div>
              <DialogTitle className="text-center text-2xl">
                Welcome to CourseAI
              </DialogTitle>
              <DialogDescription className="text-center text-base">
                Let&apos;s build your first compliance course in under 5
                minutes.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-2 flex justify-center">
              <Button
                size="lg"
                className="gap-2"
                onClick={handleGetStarted}
                data-testid="onboarding-get-started"
              >
                <Sparkles className="w-4 h-4" /> Get started
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-center text-2xl">
                One quick question
              </DialogTitle>
              <DialogDescription className="text-center text-base">
                What kind of training do you build? We&apos;ll use this to
                suggest a starter prompt — you can always change it.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-2 flex flex-wrap gap-2 justify-center">
              {FOCUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={updateMe.isPending}
                  onClick={() => handlePickFocus(opt.value)}
                  className="px-4 py-2 rounded-full border bg-card hover:bg-muted hover:border-primary/40 transition-colors text-sm disabled:opacity-50"
                  data-testid={`onboarding-focus-${opt.value}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="mt-4 flex justify-center">
              {updateMe.isPending ? (
                <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" /> Saving…
                </span>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={goToCreate}
                  data-testid="onboarding-skip-focus"
                >
                  Skip for now
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Centralised mapping from `users.training_focus` to a starter prompt.
 * Re-exported so /create can read it without duplicating the string
 * table. Falls back to a generic example for null/unknown values.
 */
export const TRAINING_FOCUS_EXAMPLES: Record<string, string> = {
  workplace_safety:
    "A workplace safety course on electrical hazards and lockout/tagout procedures for warehouse staff.",
  compliance:
    "A compliance course on data privacy and GDPR for new engineering hires.",
  hr: "An HR onboarding course covering company policies, time-off, and benefits enrolment for new hires.",
  cybersecurity:
    "A cybersecurity awareness course on phishing recognition and password hygiene for all employees.",
  sales:
    "A sales enablement course on consultative discovery calls and objection handling for new account executives.",
  other:
    "A 30-minute training module that helps new team members ramp up faster on our internal tools and processes.",
};

export const DEFAULT_STARTER_PROMPT = TRAINING_FOCUS_EXAMPLES.compliance;

export function starterPromptFor(trainingFocus: string | null | undefined): string {
  if (!trainingFocus) return DEFAULT_STARTER_PROMPT;
  return TRAINING_FOCUS_EXAMPLES[trainingFocus] ?? DEFAULT_STARTER_PROMPT;
}
