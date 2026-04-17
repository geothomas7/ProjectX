import { useEffect } from "react";

const BASE = "CourseAI";

export function useDocumentTitle(title?: string) {
  useEffect(() => {
    const previous = document.title;
    document.title = title ? `${title} · ${BASE}` : BASE;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
