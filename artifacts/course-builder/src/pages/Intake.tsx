import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import {
  useGetCourseIntake,
  useSubmitCourseIntake,
  useCreateIntakeUploadUrl,
  useFinalizeIntakeUpload,
  type IntakeQuestion,
  type IntakeQuestionnaire,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Sparkles, Upload, Wand2, X, Plus } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useDocumentTitle } from "@/hooks/use-document-title";

/**
 * Intake page (Task #73). Renders the structured questionnaire returned by
 * POST /courses, lets the user fill it in, then POSTs to /intake/submit which
 * runs the actual planner and routes us to /plan.
 *
 * Brand Direction C: slate primary on warm-stone surface with amber accents.
 * "Decide for me" is a dashed-border affordance shown only on subjective
 * questions — picking it sends `{ decideForMe: true }` and the planner is
 * instructed to make a sensible default.
 */

type FileAnswer = { src: string; name: string; size: number; contentType: string };
type AnswerValue =
  | string
  | string[]
  | { decideForMe: true }
  | FileAnswer[]
  | undefined;
type AnswersMap = Record<string, AnswerValue>;

export default function Intake() {
  useDocumentTitle("Course intake");
  const [, params] = useRoute<{ id: string }>("/course/:id/intake");
  const courseId = params?.id ?? "";
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const { data, isLoading, isError } = useGetCourseIntake(courseId);
  const submit = useSubmitCourseIntake();

  const questionnaire = (data?.questionnaire as IntakeQuestionnaire | undefined) ?? undefined;
  const questions = questionnaire?.questions ?? [];

  const [answers, setAnswers] = useState<AnswersMap>({});
  const seededRef = useRef(false);
  useEffect(() => {
    if (seededRef.current) return;
    if (!data) return;
    if (data.answers && typeof data.answers === "object") {
      setAnswers(data.answers as AnswersMap);
    }
    seededRef.current = true;
  }, [data]);

  // If the user navigates here for a course that already moved past intake,
  // bounce them straight to the plan page rather than letting them re-submit.
  useEffect(() => {
    if (data?.status && data.status !== "awaiting_intake") {
      setLocation(`/course/${courseId}/plan`);
    }
  }, [data?.status, courseId, setLocation]);

  const requiredId = useMemo(() => questions.find((q) => q.required)?.id, [questions]);

  const submitAnswers = (payload: Record<string, unknown>) => {
    submit.mutate(
      { id: courseId, data: { answers: payload } },
      {
        onSuccess: () => setLocation(`/course/${courseId}/plan`),
        onError: (err: unknown) =>
          toast({
            title: "Failed to start course planning",
            description: err instanceof Error ? err.message : "Unknown error",
            variant: "destructive",
          }),
      },
    );
  };

  const handleSubmit = () => {
    if (requiredId) {
      const v = answers[requiredId];
      const empty =
        v === undefined ||
        v === "" ||
        (Array.isArray(v) && v.length === 0) ||
        (typeof v === "object" && !Array.isArray(v) && !(v as { decideForMe?: true }).decideForMe);
      if (empty) {
        toast({ title: "One required question is empty", variant: "destructive" });
        document.getElementById(`q-${requiredId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    submitAnswers(answers as Record<string, unknown>);
  };

  // Task #77 — power users with a detailed prompt may want to skip the
  // questionnaire entirely. We mark every question as "decide for me" so
  // the planner gets the same structured DECIDE_FOR_ME signal it would
  // get from explicit per-field opt-outs (rather than a bare {} which the
  // server would render as "(no answer)" for required fields).
  const handleSkip = () => {
    const skipPayload: Record<string, unknown> = {};
    for (const q of questions) skipPayload[q.id] = { decideForMe: true };
    submitAnswers(skipPayload);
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
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-3 text-foreground tracking-tight">
            A few quick questions
          </h1>
          <p className="text-base sm:text-lg text-muted-foreground">
            We'll use your answers to draft a course plan tailored to your audience and goals.
            Anything marked <span className="font-semibold">"Decide for me"</span> lets the AI make a sensible default.
          </p>
        </div>

        {isLoading && <SkeletonForm />}

        {isError && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-6 text-center text-sm">
            <p className="text-destructive font-medium mb-3">Could not load the intake form.</p>
            <Button onClick={() => setLocation("/create")} variant="outline" size="sm">
              Start over
            </Button>
          </div>
        )}

        {questions.length > 0 && (
          <form
            className="space-y-8"
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmit();
            }}
          >
            {questions.map((q) => (
              <QuestionField
                key={q.id}
                question={q}
                value={answers[q.id]}
                onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))}
                courseId={courseId}
              />
            ))}

            <div className="pt-2 border-t space-y-3">
              <Button
                type="submit"
                size="lg"
                className="w-full h-14 text-lg font-bold gap-2 shadow-md hover:shadow-lg transition-all"
                disabled={submit.isPending}
                data-testid="button-submit-intake"
              >
                {submit.isPending ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Sparkles className="w-5 h-5" />
                )}
                {submit.isPending ? "Generating Plan…" : "Generate Course Plan"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="default"
                onClick={handleSkip}
                disabled={submit.isPending}
                className="w-full gap-2 text-muted-foreground hover:text-foreground border border-dashed border-border hover:border-primary/40 hover:bg-primary/5"
                data-testid="button-skip-intake"
              >
                <Wand2 className="w-4 h-4" />
                Skip — let AI decide everything
              </Button>
              <p className="text-xs text-muted-foreground text-center">
                You can keep refining the plan after it's generated.
              </p>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}

function SkeletonForm() {
  return (
    <div className="space-y-6">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="space-y-3">
          <div className="h-4 w-1/3 bg-muted/60 rounded animate-pulse" />
          <div className="h-12 bg-muted/40 rounded animate-pulse" />
        </div>
      ))}
    </div>
  );
}

interface FieldProps {
  question: IntakeQuestion;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  courseId: string;
}

function QuestionField({ question, value, onChange, courseId }: FieldProps) {
  const isDecided =
    value !== undefined &&
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (value as { decideForMe?: true }).decideForMe === true;

  return (
    <div id={`q-${question.id}`} className="space-y-3">
      <div>
        <Label htmlFor={`input-${question.id}`} className="text-base font-semibold">
          {question.label}
          {question.required && <span className="text-destructive ml-1" aria-label="required">*</span>}
        </Label>
        {question.help_text && <p className="text-sm text-muted-foreground mt-1">{question.help_text}</p>}
      </div>

      {isDecided ? (
        <DecidedForMeBanner onClear={() => onChange(undefined)} />
      ) : (
        <FieldBody question={question} value={value} onChange={onChange} courseId={courseId} />
      )}

      {question.subjective && !isDecided && (
        <button
          type="button"
          onClick={() => onChange({ decideForMe: true })}
          className="inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground border border-dashed border-border rounded-md px-3 py-1.5 transition-colors hover:border-primary/40 hover:bg-primary/5"
          data-testid={`button-decide-${question.id}`}
        >
          <Wand2 className="w-3.5 h-3.5" />
          Decide for me
        </button>
      )}
    </div>
  );
}

function DecidedForMeBanner({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex items-center justify-between rounded-md border border-dashed border-primary/40 bg-primary/5 px-4 py-3 text-sm">
      <div className="flex items-center gap-2 text-foreground">
        <Wand2 className="w-4 h-4 text-primary" />
        <span>The AI will choose a sensible default.</span>
      </div>
      <button
        type="button"
        onClick={onClear}
        className="text-xs text-muted-foreground hover:text-foreground"
      >
        Answer myself
      </button>
    </div>
  );
}

function FieldBody({ question, value, onChange, courseId }: FieldProps) {
  switch (question.type) {
    case "chip_select":
      return <ChipSelect question={question} value={value as string | undefined} onChange={onChange} />;
    case "multi_select":
      return <MultiSelect question={question} value={(value as string[] | undefined) ?? []} onChange={onChange} />;
    case "free_text":
      return (
        <Textarea
          id={`input-${question.id}`}
          value={(value as string | undefined) ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-[100px] resize-none"
          placeholder={question.placeholder ?? "Type your answer…"}
          data-testid={`input-${question.id}`}
        />
      );
    case "link_input":
      return <LinkInput question={question} value={(value as string[] | undefined) ?? []} onChange={onChange} />;
    case "file_upload":
      return (
        <FileUpload
          question={question}
          value={(value as FileAnswer[] | undefined) ?? []}
          onChange={onChange}
          courseId={courseId}
        />
      );
  }
}

function ChipSelect({
  question,
  value,
  onChange,
}: {
  question: IntakeQuestion;
  value: string | undefined;
  onChange: (v: string) => void;
}) {
  const opts = question.options ?? [];
  return (
    <div className="flex flex-wrap gap-2" id={`input-${question.id}`}>
      {opts.map((opt) => {
        const selected = value === opt;
        return (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            className={
              "px-4 py-2 rounded-full text-sm font-medium transition-colors border " +
              (selected
                ? "bg-primary text-primary-foreground border-primary shadow-sm"
                : "bg-card text-foreground border-border hover:border-primary/40 hover:bg-primary/5")
            }
            data-testid={`chip-${question.id}-${opt}`}
            aria-pressed={selected}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

function MultiSelect({
  question,
  value,
  onChange,
}: {
  question: IntakeQuestion;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const opts = question.options ?? [];
  const toggle = (opt: string) => {
    if (value.includes(opt)) onChange(value.filter((v) => v !== opt));
    else onChange([...value, opt]);
  };
  return (
    <div className="flex flex-wrap gap-2" id={`input-${question.id}`}>
      {opts.map((opt) => {
        const selected = value.includes(opt);
        return (
          <button
            key={opt}
            type="button"
            onClick={() => toggle(opt)}
            className={
              "px-4 py-2 rounded-full text-sm font-medium transition-colors border " +
              (selected
                ? "bg-accent text-accent-foreground border-accent shadow-sm"
                : "bg-card text-foreground border-border hover:border-accent/40 hover:bg-accent/5")
            }
            data-testid={`chip-${question.id}-${opt}`}
            aria-pressed={selected}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

function LinkInput({
  question,
  value,
  onChange,
}: {
  question: IntakeQuestion;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    if (!/^https?:\/\//i.test(v)) {
      return;
    }
    onChange([...value, v]);
    setDraft("");
  };
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input
          id={`input-${question.id}`}
          type="url"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={question.placeholder ?? "https://…"}
          data-testid={`input-${question.id}`}
        />
        <Button type="button" variant="outline" size="default" onClick={add} className="gap-1">
          <Plus className="w-4 h-4" /> Add
        </Button>
      </div>
      {value.length > 0 && (
        <ul className="space-y-1">
          {value.map((url, i) => (
            <li key={i} className="flex items-center justify-between text-sm bg-muted/40 rounded-md px-3 py-2">
              <a href={url} target="_blank" rel="noreferrer" className="truncate text-primary hover:underline">{url}</a>
              <button
                type="button"
                onClick={() => onChange(value.filter((_, j) => j !== i))}
                aria-label="Remove link"
                className="text-muted-foreground hover:text-destructive ml-2"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const ALLOWED_UPLOAD_MIME = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);
const MAX_BYTES = 10 * 1024 * 1024;

function FileUpload({
  question,
  value,
  onChange,
  courseId,
}: {
  question: IntakeQuestion;
  value: FileAnswer[];
  onChange: (v: FileAnswer[]) => void;
  courseId: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const createUrl = useCreateIntakeUploadUrl();
  const finalize = useFinalizeIntakeUpload();
  const [busy, setBusy] = useState(false);

  const handlePick = async (file: File) => {
    const ct = file.type || "application/octet-stream";
    if (!ALLOWED_UPLOAD_MIME.has(ct.toLowerCase())) {
      toast({ title: "Unsupported file type", description: "Use PDF, DOCX, PNG, JPEG, WebP or GIF.", variant: "destructive" });
      return;
    }
    if (file.size > MAX_BYTES) {
      toast({ title: "File too large", description: "Max 10 MB.", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const sign = await createUrl.mutateAsync({ id: courseId, data: { contentType: ct, size: file.size, name: file.name } });
      const put = await fetch(sign.uploadURL, { method: "PUT", headers: { "Content-Type": ct }, body: file });
      if (!put.ok) throw new Error(`Upload failed: ${put.status}`);
      const fin = await finalize.mutateAsync({ id: courseId, data: { src: sign.src } });
      onChange([
        ...value,
        { src: fin.src, name: file.name, size: file.size, contentType: ct },
      ]);
    } catch (err) {
      toast({
        title: "Upload failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        id={`input-${question.id}`}
        type="file"
        className="hidden"
        accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.gif,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handlePick(f);
        }}
        data-testid={`input-${question.id}`}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="w-full border-2 border-dashed border-border rounded-lg p-6 flex flex-col items-center justify-center gap-2 text-muted-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors disabled:opacity-50"
        data-testid={`button-upload-${question.id}`}
      >
        {busy ? (
          <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        ) : (
          <Upload className="w-5 h-5" />
        )}
        <span className="text-sm font-medium">{busy ? "Uploading…" : "Click to upload"}</span>
        <span className="text-xs">PDF, DOCX or image · 10 MB max</span>
      </button>
      {value.length > 0 && (
        <ul className="space-y-1">
          {value.map((f, i) => (
            <li key={i} className="flex items-center justify-between text-sm bg-muted/40 rounded-md px-3 py-2">
              <span className="truncate">{f.name}</span>
              <button
                type="button"
                onClick={() => onChange(value.filter((_, j) => j !== i))}
                aria-label="Remove file"
                className="text-muted-foreground hover:text-destructive ml-2"
              >
                <X className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
