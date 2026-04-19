import { useState } from "react";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { CheckCircle, X, PlayCircle } from "lucide-react";
import type { Block } from "@workspace/api-client-react";
import { asText, asCallout, asQuiz, asScenario, asAccordion, asImage, asVideo, getOptionText } from "./types";

function QuizPreview({ block, onAnswer }: { block: Block; onAnswer?: (info: { blockId: string; correct: boolean; selectedIndex: number }) => void }) {
  const content = asQuiz(block.content);
  const [selected, setSelected] = useState<string>("");
  const [submitted, setSubmitted] = useState(false);

  const correctIdx = content.correctAnswerIndex;
  const isCorrect = submitted && selected === String(correctIdx);

  const handleSubmit = () => {
    setSubmitted(true);
    if (selected !== "") {
      const idx = Number(selected);
      onAnswer?.({ blockId: block.id, correct: idx === correctIdx, selectedIndex: idx });
    }
  };

  return (
    <div className="bg-card border rounded-xl p-6 shadow-sm my-6">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-3">Knowledge Check</p>
      <h3 className="text-lg font-bold mb-4">{content.question}</h3>
      <RadioGroup value={selected} onValueChange={setSelected} disabled={submitted}>
        <div className="space-y-3">
          {content.options.map((opt, i) => {
            const text = getOptionText(opt);
            const isSelected = selected === String(i);
            const isCorrectOpt = submitted && i === correctIdx;
            const isWrongOpt = submitted && isSelected && i !== correctIdx;
            return (
              <div
                key={i}
                className={`flex items-center space-x-3 border rounded-lg p-4 transition-colors cursor-pointer ${
                  isCorrectOpt ? "border-green-500 bg-green-50 dark:bg-green-950" :
                  isWrongOpt ? "border-red-400 bg-red-50 dark:bg-red-950" :
                  isSelected ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                }`}
              >
                <RadioGroupItem value={String(i)} id={`q-${block.id}-${i}`} />
                <Label htmlFor={`q-${block.id}-${i}`} className="flex-1 cursor-pointer">{text}</Label>
              </div>
            );
          })}
        </div>
      </RadioGroup>
      <div className="mt-6">
        {!submitted ? (
          <Button onClick={handleSubmit} disabled={!selected}>Submit Answer</Button>
        ) : (
          <div className={`p-4 rounded-lg ${isCorrect ? "bg-success/10 border border-success/20" : "bg-destructive/10 border border-destructive/20"}`}>
            <p className="font-bold flex items-center gap-2 mb-1">
              {isCorrect
                ? <><CheckCircle className="w-5 h-5 text-success" /> Correct!</>
                : <><X className="w-5 h-5 text-destructive" /> Incorrect</>
              }
            </p>
            {(content.explanation || content.feedback) && (
              <p className="text-sm opacity-90">{content.explanation ?? content.feedback}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ScenarioPreview({ block }: { block: Block }) {
  const content = asScenario(block.content);
  const [selected, setSelected] = useState<string>("");
  const [submitted, setSubmitted] = useState(false);

  const scenarioText = content.situation ?? content.scenario ?? "";

  const getFeedback = (): string => {
    if (selected === "") return "";
    const opt = content.options[parseInt(selected, 10)];
    if (typeof opt === "object" && opt !== null && "feedback" in opt) {
      return opt.feedback;
    }
    return content.feedback ?? "";
  };

  return (
    <div className="bg-surface border-2 border-primary/20 rounded-xl p-6 shadow-sm my-6">
      <div className="flex items-center gap-2 text-primary font-bold mb-4">
        <PlayCircle className="w-5 h-5" /> Scenario
      </div>
      {scenarioText && (
        <p className="text-foreground leading-relaxed mb-6">{scenarioText}</p>
      )}
      <div className="bg-card border rounded-lg p-6">
        <h4 className="font-bold mb-4">{content.question}</h4>
        <RadioGroup value={selected} onValueChange={setSelected} disabled={submitted}>
          <div className="space-y-3">
            {content.options.map((opt, i) => {
              const text = getOptionText(opt);
              const isSelected = selected === String(i);
              return (
                <div
                  key={i}
                  className={`flex items-center space-x-3 border rounded-lg p-4 transition-colors ${isSelected ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                >
                  <RadioGroupItem value={String(i)} id={`sc-${block.id}-${i}`} />
                  <Label htmlFor={`sc-${block.id}-${i}`} className="flex-1 cursor-pointer">{text}</Label>
                </div>
              );
            })}
          </div>
        </RadioGroup>
        <div className="mt-6">
          {!submitted ? (
            <Button onClick={() => setSubmitted(true)} disabled={!selected}>Make Decision</Button>
          ) : (
            <div className="p-4 rounded-lg bg-primary/10 border border-primary/20">
              <p className="font-bold mb-1">Outcome</p>
              <p className="text-sm">{getFeedback()}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface PreviewBlockProps {
  block: Block;
  onQuizAnswer?: (info: { blockId: string; correct: boolean; selectedIndex: number }) => void;
}

export function PreviewBlock({ block, onQuizAnswer }: PreviewBlockProps) {
  switch (block.type) {
    case "text": {
      const c = asText(block.content);
      return (
        <div
          className="prose prose-slate dark:prose-invert max-w-none text-foreground leading-relaxed"
          dangerouslySetInnerHTML={{ __html: c.html }}
        />
      );
    }
    case "callout": {
      const c = asCallout(block.content);
      const cls = {
        info: "bg-blue-50 border-blue-500 text-blue-900 dark:bg-blue-950 dark:text-blue-100",
        warning: "bg-amber-50 border-amber-500 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
        tip: "bg-green-50 border-green-500 text-green-900 dark:bg-green-950 dark:text-green-100",
        important: "bg-red-50 border-red-500 text-red-900 dark:bg-red-950 dark:text-red-100",
      }[c.variant] ?? "bg-blue-50 border-blue-500 text-blue-900";
      return (
        <div className={`p-6 rounded-xl border-l-4 my-6 ${cls}`}>
          {c.title && <h4 className="font-bold text-lg mb-2">{c.title}</h4>}
          <p className="opacity-90 leading-relaxed">{c.body}</p>
        </div>
      );
    }
    case "image": {
      const c = asImage(block.content);
      return (
        <figure className="my-8">
          <img src={c.src} alt={c.alt} className="rounded-xl w-full h-auto shadow-sm border" />
          {c.caption && <figcaption className="text-center text-sm text-muted-foreground mt-3">{c.caption}</figcaption>}
        </figure>
      );
    }
    case "divider":
      return <Separator className="my-12" />;
    case "video": {
      const c = asVideo(block.content);
      return (
        <div className="aspect-video w-full my-8 rounded-xl overflow-hidden border shadow-sm">
          <iframe src={c.url} className="w-full h-full" allowFullScreen title="Video" />
        </div>
      );
    }
    case "quiz":
      return <QuizPreview block={block} onAnswer={onQuizAnswer} />;
    case "scenario":
      return <ScenarioPreview block={block} />;
    case "accordion": {
      const c = asAccordion(block.content);
      return (
        <Accordion type="single" collapsible className="w-full my-6 bg-card border rounded-xl px-4">
          {c.items.map((item, i) => (
            <AccordionItem key={i} value={`item-${i}`} className="border-b-0 border-t first:border-t-0">
              <AccordionTrigger className="font-semibold text-left hover:no-underline py-4">
                {item.title}
              </AccordionTrigger>
              <AccordionContent className="text-muted-foreground leading-relaxed pb-4">
                {item.body}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      );
    }
    default:
      return null;
  }
}
