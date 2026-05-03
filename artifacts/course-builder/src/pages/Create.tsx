import { useState, useEffect, useRef } from "react";
import { useLocation, Link } from "wouter";
import { usePlanCourse, useListCourses } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Sparkles, ArrowLeft } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuth } from "@/contexts/AuthContext";
import { starterPromptFor } from "@/components/OnboardingWelcomeDialog";

const EXAMPLES = [
  "A compliance course on data privacy and GDPR for new engineering hires.",
  "Customer service de-escalation techniques for retail staff.",
  "Introduction to our internal agile development process for product managers.",
];

export default function Create() {
  useDocumentTitle("New course");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const planCourse = usePlanCourse();
  const { user } = useAuth();
  const { data: courses } = useListCourses();

  const [prompt, setPrompt] = useState("");
  // First-run onboarding (Task #48): pre-fill the textarea with a
  // training-focus-matched example the very first time a brand-new user
  // (zero courses, no completed onboarding) lands here. We only stamp
  // the prefill once per mount via a ref so the user's edits aren't
  // clobbered when /courses refetches in the background.
  const prefilledRef = useRef(false);
  useEffect(() => {
    if (prefilledRef.current) return;
    if (!user) return;
    if (courses === undefined) return;
    if (user.onboardingCompletedAt) return;
    if (courses.length > 0) return;
    if (prompt.length > 0) return;
    setPrompt(starterPromptFor(user.trainingFocus));
    prefilledRef.current = true;
  }, [user, courses, prompt.length]);

  const handleSubmit = async () => {
    if (!prompt.trim()) {
      toast({ title: "Please describe what you want to teach", variant: "destructive" });
      return;
    }

    planCourse.mutate(
      { data: { prompt } },
      {
        onSuccess: (data) => {
          setLocation(`/course/${data.courseId}/intake`);
        },
        onError: (err: unknown) => {
          toast({ title: "Failed to generate plan", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
        }
      }
    );
  };

  return (
    <div className="min-h-screen bg-surface">
      <header className="bg-card border-b px-4 sm:px-6 py-3 sm:py-4 flex items-center gap-4">
        <Link href="/dashboard" aria-label="Back to dashboard" className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <Link href="/dashboard" className="flex items-center gap-2 rounded-md">
          <div aria-hidden="true" className="w-8 h-8 rounded bg-primary flex items-center justify-center text-white font-bold">C</div>
          <span className="font-bold text-xl text-primary">CourseAI</span>
        </Link>
      </header>

      <main id="main-content" className="max-w-2xl mx-auto p-4 sm:p-6 py-8 sm:py-12">
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-3 sm:mb-4 text-foreground tracking-tight">What do you want to teach?</h1>
          <p className="text-base sm:text-lg text-muted-foreground">Describe your topic in your own words — we'll figure out the audience, length and style.</p>
        </div>

        <div className="space-y-6">
          <div className="space-y-3">
            <Label htmlFor="course-prompt" className="text-base">Topic description</Label>
            <Textarea
              id="course-prompt"
              className="min-h-[180px] text-base sm:text-lg p-4 resize-none shadow-sm"
              placeholder="E.g., A comprehensive guide to giving effective feedback for first-time managers..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              data-testid="input-prompt"
              aria-describedby="course-prompt-examples"
            />
            <div id="course-prompt-examples">
              <p className="text-xs text-muted-foreground mb-2">Need inspiration? Try one of these:</p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((example, i) => (
                  <button
                    key={i}
                    type="button"
                    className="text-xs bg-muted/50 hover:bg-muted text-muted-foreground px-3 py-1.5 rounded-full transition-colors border text-left"
                    onClick={() => setPrompt(example)}
                    data-testid={`button-example-${i}`}
                    aria-label={`Use example: ${example}`}
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <Button
            size="lg"
            className="w-full h-14 text-lg font-bold gap-2 shadow-md hover:shadow-lg transition-all"
            onClick={handleSubmit}
            disabled={planCourse.isPending}
            data-testid="button-submit-plan"
          >
            {planCourse.isPending ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Sparkles className="w-5 h-5" />
            )}
            {planCourse.isPending ? "Generating Plan..." : "Create Course Plan"}
          </Button>
        </div>
      </main>
    </div>
  );
}
