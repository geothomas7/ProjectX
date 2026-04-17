import { useState } from "react";
import { useLocation, Link } from "wouter";
import { usePlanCourse } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChevronDown, Sparkles } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useDocumentTitle } from "@/hooks/use-document-title";

type AudienceLevel = "beginner" | "intermediate" | "advanced";
type CourseLength = "quick" | "standard" | "comprehensive";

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

  const [prompt, setPrompt] = useState("");
  const [audienceLevel, setAudienceLevel] = useState<AudienceLevel>("beginner");
  const [courseLength, setCourseLength] = useState<CourseLength>("standard");
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);

  const handleSubmit = async () => {
    if (!prompt.trim()) {
      toast({ title: "Please describe what you want to teach", variant: "destructive" });
      return;
    }

    planCourse.mutate(
      { data: { prompt, audienceLevel, courseLength } },
      {
        onSuccess: (data) => {
          setLocation(`/course/${data.courseId}/plan`);
        },
        onError: (err: unknown) => {
          toast({ title: "Failed to generate plan", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
        }
      }
    );
  };

  return (
    <div className="min-h-screen bg-surface">
      <header className="bg-card border-b px-4 sm:px-6 py-3 sm:py-4 flex items-center">
        <Link href="/dashboard" aria-label="Back to dashboard" className="flex items-center gap-2 rounded-md">
          <div aria-hidden="true" className="w-8 h-8 rounded bg-primary flex items-center justify-center text-white font-bold">C</div>
          <span className="font-bold text-xl text-primary">CourseAI</span>
        </Link>
      </header>

      <main id="main-content" className="max-w-2xl mx-auto p-4 sm:p-6 py-8 sm:py-12">
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-3 sm:mb-4 text-foreground tracking-tight">What do you want to teach?</h1>
          <p className="text-base sm:text-lg text-muted-foreground">Describe your topic, and our AI will outline a complete course structure in seconds.</p>
        </div>

        <div className="space-y-6">
          <div className="space-y-3">
            <Label htmlFor="course-prompt" className="text-base">Topic description</Label>
            <Textarea
              id="course-prompt"
              className="min-h-[160px] text-base sm:text-lg p-4 resize-none shadow-sm"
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

          <Collapsible open={isOptionsOpen} onOpenChange={setIsOptionsOpen} className="border rounded-xl bg-card overflow-hidden shadow-sm">
            <CollapsibleTrigger className="flex items-center justify-between w-full p-4 font-medium hover:bg-muted/30 transition-colors" data-testid="button-toggle-options">
              <span>Advanced Options</span>
              <ChevronDown className={`w-5 h-5 text-muted-foreground transition-transform ${isOptionsOpen ? 'rotate-180' : ''}`} />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="p-4 pt-0 border-t space-y-6">
                <div className="space-y-3">
                  <Label className="text-base">Audience Level</Label>
                  <RadioGroup value={audienceLevel} onValueChange={(v) => setAudienceLevel(v as AudienceLevel)} className="grid grid-cols-3 gap-4">
                    {["beginner", "intermediate", "advanced"].map(level => (
                      <div key={level}>
                        <RadioGroupItem value={level} id={`level-${level}`} className="peer sr-only" />
                        <Label
                          htmlFor={`level-${level}`}
                          className="flex flex-col items-center justify-between rounded-lg border-2 border-muted bg-popover p-4 hover:bg-accent/5 hover:text-accent peer-data-[state=checked]:border-primary peer-data-[state=checked]:text-primary peer-data-[state=checked]:bg-primary/5 cursor-pointer capitalize transition-all"
                        >
                          {level}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                </div>

                <div className="space-y-3">
                  <Label className="text-base">Course Length</Label>
                  <RadioGroup value={courseLength} onValueChange={(v) => setCourseLength(v as CourseLength)} className="grid grid-cols-3 gap-4">
                    {[
                      { id: "quick", label: "Quick", desc: "~10 min" },
                      { id: "standard", label: "Standard", desc: "~25 min" },
                      { id: "comprehensive", label: "Comprehensive", desc: "~45 min" },
                    ].map(len => (
                      <div key={len.id}>
                        <RadioGroupItem value={len.id} id={`len-${len.id}`} className="peer sr-only" />
                        <Label
                          htmlFor={`len-${len.id}`}
                          className="flex flex-col items-center justify-between rounded-lg border-2 border-muted bg-popover p-4 hover:bg-accent/5 hover:text-accent peer-data-[state=checked]:border-primary peer-data-[state=checked]:text-primary peer-data-[state=checked]:bg-primary/5 cursor-pointer transition-all"
                        >
                          <span className="font-semibold">{len.label}</span>
                          <span className="text-xs text-muted-foreground mt-1">{len.desc}</span>
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>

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