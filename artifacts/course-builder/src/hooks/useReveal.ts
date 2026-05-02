import { useEffect } from "react";

/**
 * Mounts an IntersectionObserver that toggles `.is-visible` on every
 * `.reveal` element inside the landing page tree as it scrolls into view.
 * Honors `prefers-reduced-motion: reduce` by immediately revealing
 * everything (no observer attached).
 */
export function useReveal(): void {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>(".landing-root .reveal");
    if (els.length === 0) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reduced || typeof IntersectionObserver === "undefined") {
      els.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );

    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

/**
 * Adds an `is-scrolled` class to the sticky landing nav once the user
 * has scrolled past 8px, mirroring the prototype's behavior. No-ops
 * entirely when the user prefers reduced motion — the nav still works,
 * it just doesn't pick up the soft shadow/blur transition on scroll.
 */
export function useStickyNavShadow(): void {
  useEffect(() => {
    const nav = document.getElementById("landing-nav");
    if (!nav) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const update = () => {
      if (window.scrollY > 8) nav.classList.add("is-scrolled");
      else nav.classList.remove("is-scrolled");
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
}
