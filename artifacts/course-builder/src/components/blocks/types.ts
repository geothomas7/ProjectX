export interface TextContent {
  html: string;
}

export interface CalloutContent {
  variant: "info" | "warning" | "tip" | "important";
  title: string;
  body: string;
}

export interface QuizOption {
  text: string;
  correct?: boolean;
}

export interface QuizContent {
  question: string;
  type?: "multiple_choice" | "true_false";
  options: (string | QuizOption)[];
  correctAnswerIndex?: number;
  explanation?: string;
  feedback?: string;
}

export interface ScenarioOption {
  text: string;
  feedback: string;
  correct?: boolean;
}

export interface ScenarioContent {
  situation?: string;
  scenario?: string;
  question: string;
  options: (string | ScenarioOption)[];
  feedback?: string;
}

export interface AccordionItem {
  title: string;
  body: string;
}

export interface AccordionContent {
  items: AccordionItem[];
}

export interface ImageContent {
  src: string;
  alt: string;
  caption?: string;
}

export interface VideoContent {
  url: string;
}

export type BlockContent =
  | TextContent
  | CalloutContent
  | QuizContent
  | ScenarioContent
  | AccordionContent
  | ImageContent
  | VideoContent
  | Record<string, never>;

export function asText(c: unknown): TextContent {
  const o = c as Record<string, unknown>;
  return { html: typeof o?.html === "string" ? o.html : "" };
}

export function asCallout(c: unknown): CalloutContent {
  const o = c as Record<string, unknown>;
  return {
    variant: (["info", "warning", "tip", "important"].includes(o?.variant as string) ? o.variant : "info") as CalloutContent["variant"],
    title: typeof o?.title === "string" ? o.title : "",
    body: typeof o?.body === "string" ? o.body : "",
  };
}

export function asQuiz(c: unknown): QuizContent {
  const o = c as Record<string, unknown>;
  return {
    question: typeof o?.question === "string" ? o.question : "",
    type: (o?.type as QuizContent["type"]) ?? "multiple_choice",
    options: Array.isArray(o?.options) ? (o.options as (string | QuizOption)[]) : [],
    correctAnswerIndex: typeof o?.correctAnswerIndex === "number" ? o.correctAnswerIndex : undefined,
    explanation: typeof o?.explanation === "string" ? o.explanation : undefined,
    feedback: typeof o?.feedback === "string" ? o.feedback : undefined,
  };
}

export function asScenario(c: unknown): ScenarioContent {
  const o = c as Record<string, unknown>;
  return {
    situation: typeof o?.situation === "string" ? o.situation : undefined,
    scenario: typeof o?.scenario === "string" ? o.scenario : undefined,
    question: typeof o?.question === "string" ? o.question : "",
    options: Array.isArray(o?.options) ? (o.options as (string | ScenarioOption)[]) : [],
    feedback: typeof o?.feedback === "string" ? o.feedback : undefined,
  };
}

export function asAccordion(c: unknown): AccordionContent {
  const o = c as Record<string, unknown>;
  return {
    items: Array.isArray(o?.items) ? (o.items as AccordionItem[]) : [],
  };
}

export function asImage(c: unknown): ImageContent {
  const o = c as Record<string, unknown>;
  return {
    src: typeof o?.src === "string" ? o.src : "",
    alt: typeof o?.alt === "string" ? o.alt : "",
    caption: typeof o?.caption === "string" ? o.caption : undefined,
  };
}

export function asVideo(c: unknown): VideoContent {
  const o = c as Record<string, unknown>;
  return { url: typeof o?.url === "string" ? o.url : "" };
}

export function getOptionText(opt: string | QuizOption | ScenarioOption): string {
  if (typeof opt === "string") return opt;
  return opt.text ?? "";
}
