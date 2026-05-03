import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FileText, Image as ImageIcon, FileQuestion, Download } from "lucide-react";

export interface IntakeFileEntry {
  src: string;
  name: string;
  size: number;
  contentType: string;
  extractedChars?: number;
  truncated?: boolean;
  error?: string | null;
}

function iconFor(ct: string) {
  if (ct.startsWith("image/")) return <ImageIcon className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />;
  if (ct === "application/pdf") return <FileText className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />;
  if (ct.includes("word")) return <FileText className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />;
  return <FileQuestion className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Reads `course.courseBrief.intakeFiles` (populated server-side by Task #78
 * during /intake/submit) and renders one row per file with a download link.
 * Returns null when there are no files so callers can include it
 * unconditionally without producing an empty card.
 */
export function SourceMaterials({ files }: { files: unknown }) {
  const list = Array.isArray(files) ? (files as IntakeFileEntry[]) : [];
  if (list.length === 0) return null;
  return (
    <Card data-testid="card-source-materials">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <FileText className="w-4 h-4 text-primary" aria-hidden="true" /> Source materials
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">
          Files you uploaded during intake. The AI uses any extracted text from PDFs and Word docs when
          drafting the course.
        </p>
        <ul className="space-y-1.5">
          {list.map((f, i) => {
            const extractable = f.contentType === "application/pdf" || f.contentType.includes("word");
            const status = f.error
              ? `couldn't read (${f.error})`
              : extractable
                ? f.extractedChars && f.extractedChars > 0
                  ? `${f.extractedChars.toLocaleString()} chars extracted${f.truncated ? " (truncated)" : ""}`
                  : "no text extracted"
                : "listed only";
            return (
              <li
                key={`${f.src}-${i}`}
                className="flex items-center gap-2 rounded-md border bg-muted/20 px-2 py-1.5 text-sm"
                data-testid={`source-file-${i}`}
              >
                {iconFor(f.contentType)}
                <div className="flex-1 min-w-0">
                  <div className="truncate font-medium" title={f.name}>{f.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {formatSize(f.size)} · {status}
                  </div>
                </div>
                <a
                  href={f.src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-primary hover:bg-primary/10"
                  aria-label={`Download ${f.name}`}
                  data-testid={`source-file-download-${i}`}
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" /> Download
                </a>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
