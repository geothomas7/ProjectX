import { useState } from "react";
import { useUpdateMe } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Sparkles, ArrowRight } from "lucide-react";
import { useLocation } from "wouter";

/**
 * First-run onboarding dialog (Task #48).
 *
 * Mounted on the Dashboard. The parent decides when to show it based on
 * `user.onboardingCompletedAt === null && courses.length === 0`. Two
 * steps:
 *
 *   1. Welcome — single CTA "Get started" → /create.
 *   2. (Optional) One question — training-focus chips, only shown when
 *      `user.trainingFocus` is null. Skip is allowed.
 *
 * The "completed" timestamp is NOT set here. It gets stamped later when
 * the user dismisses the publish-button tooltip OR exports their first
 * SCORM, whichever comes first. Until then, closing this dialog without
 * picking a focus simply means we'll skip step 2 next time but we'll
 * still gate it on `onboardingCompletedAt === null`.
 */

export const TRAINING_FOCUS_OPTIONS: { value: TrainingFocusValue; label: string }[] = [
  { value: "workplace_safety", label: "Workplace safety" },
  { value: "compliance",       label: "Compliance / regulatory" },
  { value: "hr",               label: "HR & onboarding" },
  { value: "cybersecurity",    label: "Cybersecurity awareness" },
  { value: "sales",            label: "Customer-facing / sales enablement" },
  { value: "other",            label: "Other" },
];

export type TrainingFocusValue =
  | "workplace_safety"
  | "compliance"
  | "hr"
  | "cybersecurity"
  | "sales"
  | "other";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Skip step 2 entirely when the user has already answered. */
  showFocusStep: boolean;
}

export function OnboardingWelcomeDialog({ open, onOpenChange, showFocusStep }: Props) {
  const [, setLocation] = useLocation();
  const updateMe = useUpdateMe();
  // Step 1 = welcome, Step 2 = training-focus question.
  const [step, setStep] = useState<1 | 2>(1);

  const handleGetStarted = () => {
    if (showFocusStep) {
      setStep(2);
    } else {
      onOpenChange(false);
      setLocation("/create");
    }
  };

  const handlePickFocus = (value: TrainingFocusValue) => {
    // Optimistically close + navigate; the PATCH fires in the background.
    // If it fails the worst case is we re-prompt next time, which is fine.
    updateMe.mutate({ data: { trainingFocus: value } });
    onOpenChange(false);
    setLocation("/create");
  };

  const handleSkipFocus = () => {
    onOpenChange(false);
    setLocation("/create");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="onboarding-dialog">
        {step === 1 ? (
          <>
            <DialogHeader>
              <div aria-hidden="true" className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-3">
                <Sparkles className="w-6 h-6" />
              </div>
              <DialogTitle className="text-2xl">Welcome to CourseAI.</DialogTitle>
              <DialogDescription className="text-base pt-1">
                Let's build your first compliance course in under 5 minutes.
              </DialogDescription>
            </DialogHeader>
            <div className="pt-4">
              <Button
                size="lg"
                className="w-full gap-2"
                onClick={handleGetStarted}
                data-testid="onboarding-get-started"
              >
                Get started <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl">One quick question</DialogTitle>
              <DialogDescription className="text-base pt-1">
                What kind of training do you build? We'll tailor your example prompt.
              </DialogDescription>
            </DialogHeader>
            <div className="pt-2 flex flex-wrap gap-2">
              {TRAINING_FOCUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className="text-sm bg-muted/60 hover:bg-primary hover:text-primary-foreground text-foreground px-3 py-2 rounded-full border transition-colors"
                  onClick={() => handlePickFocus(opt.value)}
                  data-testid={`onboarding-focus-${opt.value}`}
                  disabled={updateMe.isPending}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex justify-end pt-2">
              <Button variant="ghost" size="sm" onClick={handleSkipFocus} data-testid="onboarding-skip">
                Skip
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
