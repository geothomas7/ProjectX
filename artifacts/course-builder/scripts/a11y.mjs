#!/usr/bin/env node
/**
 * Accessibility check: renders top-level page components with mocked providers
 * via React's server renderer, loads the resulting markup into jsdom, and runs
 * axe-core against each. Exits non-zero on serious or critical violations.
 *
 * Usage:
 *   pnpm --filter @workspace/course-builder a11y
 */
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import React from "react";

// Patch useSyncExternalStore so external-store libs (wouter, etc.) that don't
// supply a getServerSnapshot don't crash server rendering. This is sound for
// our purposes: every state store starts in its initial in-memory state, which
// is exactly what we want axe to scan.
const _originalUSES = React.useSyncExternalStore;
React.useSyncExternalStore = function patched(subscribe, getSnapshot, getServerSnapshot) {
  return _originalUSES(
    subscribe,
    getSnapshot,
    getServerSnapshot ?? getSnapshot,
  );
};

const { renderToStaticMarkup } = await import("react-dom/server");
const { Router } = await import("wouter");
const { memoryLocation } = await import("wouter/memory-location");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

// Lazy-import page components (after DOM is set up below)
async function loadPages() {
  const Landing = (await import("../src/pages/Landing.tsx")).default;
  const Login = (await import("../src/pages/auth/Login.tsx")).default;
  const Signup = (await import("../src/pages/auth/Signup.tsx")).default;
  const NotFound = (await import("../src/pages/not-found.tsx")).default;
  return [
    { name: "Landing (/)", path: "/", Page: Landing },
    { name: "Login (/login)", path: "/login", Page: Login },
    { name: "Signup (/signup)", path: "/signup", Page: Signup },
    { name: "Not Found", path: "/__missing__", Page: NotFound },
  ];
}

// Wraps a page component in the providers it depends on (Wouter router +
// React-Query). The QueryClient is fresh per render so no network calls fire.
function wrap(Page, path) {
  const { hook } = memoryLocation({ path, static: true });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return React.createElement(
    QueryClientProvider,
    { client },
    React.createElement(Router, { hook }, React.createElement(Page)),
  );
}

async function runAxeOn(html, label) {
  const dom = new JSDOM(
    `<!doctype html><html lang="en"><head><title>${label}</title></head><body>${html}</body></html>`,
    { runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/" },
  );
  // Inject axe-core into the jsdom window
  dom.window.eval(axeSource);
  const results = await dom.window.axe.run(dom.window.document, {
    resultTypes: ["violations"],
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] },
  });
  return results.violations;
}

function isBlocking(v) {
  return v.impact === "serious" || v.impact === "critical";
}

async function main() {
  // Set up a global DOM so React rendering hooks like useId work consistently.
  const baseDom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
  globalThis.window = baseDom.window;
  globalThis.document = baseDom.window.document;
  Object.defineProperty(globalThis, "navigator", {
    value: baseDom.window.navigator,
    configurable: true,
    writable: true,
  });

  const pages = await loadPages();
  let blocking = 0;
  let totalViolations = 0;
  const report = [];

  for (const { name, path, Page } of pages) {
    let html = "";
    try {
      html = renderToStaticMarkup(wrap(Page, path));
    } catch (err) {
      console.error(`✗ ${name} — render failed: ${err.message}`);
      blocking++;
      continue;
    }
    const violations = await runAxeOn(html, name);
    totalViolations += violations.length;
    const blockers = violations.filter(isBlocking);
    blocking += blockers.length;
    report.push({ name, violations, blockers });
  }

  console.log("\n=== Accessibility Report ===\n");
  for (const { name, violations, blockers } of report) {
    if (violations.length === 0) {
      console.log(`✓ ${name} — no violations`);
      continue;
    }
    const flag = blockers.length > 0 ? "✗" : "⚠";
    console.log(`${flag} ${name} — ${violations.length} violation(s) (${blockers.length} blocking)`);
    for (const v of violations) {
      const tag = isBlocking(v) ? `[${(v.impact || "n/a").toUpperCase()}]` : `(${v.impact || "minor"})`;
      console.log(`    ${tag} ${v.id}: ${v.help}`);
      console.log(`      → ${v.helpUrl}`);
    }
  }

  console.log(
    `\nSummary: ${totalViolations} total violation(s) across ${pages.length} page(s); ${blocking} serious/critical.\n`,
  );

  if (blocking > 0) {
    console.error("FAIL: serious/critical accessibility violations detected.");
    process.exit(1);
  }
  console.log("PASS: no serious/critical accessibility violations.");
}

main().catch((err) => {
  console.error("a11y script error:", err);
  process.exit(2);
});
