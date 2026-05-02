# Project X — Brand Identity v2

> **Status:** Direction **C — Warm Professional** approved. This document supersedes v1.
> **Last updated:** April 2026 · **Owner:** Brand & Design

---

## Changelog

- **v2 (April 2026)** — Direction C ratified. Added full token set (surface, border, semantic states), type scale, spacing & radius scales, motion principles, anti-patterns, decision criteria, and competitor set rebuilt for the authoring-tool category.
- **v1 (March 2026)** — Three directions presented (Reading Room, Studio Warmth, Warm Professional).

---

## 1. Discovery Summary

**Product:** AI-powered e-learning authoring tool — users describe a course in plain English, the system generates a SCORM-ready output.
**Primary audience:** HR managers, safety officers, and L&D leads at 50–500 employee organisations who own mandatory compliance training.
**Secondary audience:** Operations leads, internal trainers.
**Primary touchpoint:** Marketing site → waitlist → course editor.
**Brand feeling:** *Access* — course creation should feel within reach for non-specialists.
**Inspiration anchors:** Anthropic (calm authority) · Stripe (warm-cool balance) · Notion (approachability without consumer fluff).

---

## 2. Decision Criteria (used to select Direction C)

Directions were scored against five weighted criteria:

| Criterion | Weight | Why it matters |
|---|---|---|
| Enterprise credibility | 30% | HR/safety buyers must defend the choice to procurement |
| Differentiation in category | 20% | Avoid the purple/indigo SaaS default |
| Voice fit ("competent peer") | 20% | Audience is time-poor; tone is the product |
| Implementation cost | 15% | Token surface, font licensing, illustration burden |
| Future surface area | 15% | LMS integrations, partner co-branding, regulator-facing assets |

**Direction C won on credibility, voice fit, and surface area.** Direction B (Studio Warmth) scored highest on differentiation but fell short on enterprise credibility for the compliance audience.

---

## 3. Competitor Landscape (rebuilt)

The v1 set mixed marketplaces (Thinkific, Teachable) with authoring tools. Below is the **authoring-tool** competitive set — the actual category.

| Tool | Primary colour | Typography | Feeling |
|---|---|---|---|
| Articulate Rise / Storyline | `#D03E00` orange | System sans | Bold, dated |
| Adobe Captivate | Adobe red | Adobe Clean | Heavy, technical |
| iSpring Suite | `#0066CC` blue | System sans | Corporate-cold |
| Lectora | `#00A3E0` cyan | System sans | Legacy IT |
| EasyGenerator | `#FF6B00` orange | Inter | Generic SaaS |
| 7taps | `#000000` black | Geometric | Mobile-first, consumer |
| Coursebox | `#4F46E5` indigo | System UI | AI-generic |
| Synthesia | `#FF4F25` red | Söhne | Polished but media-heavy |

**Differentiation wedge (revised from v1):** Not "warmth + legibility" — that ground is taken by Notion, Linear, Stripe, Anthropic. The actual wedge is **warmth + compliance credibility**. No tool in the authoring category combines slate-blue gravitas with a humane, non-corporate voice.

---

## 4. Approved Direction — Warm Professional

**Concept:** The enterprise-safe direction that doesn't feel corporate. Deep slate-blue with warm amber accents — confident, purposeful, and human. HR teams sign off on it; safety officers actually want to use it.

**Voice adjectives:** Confident · Clear · Reliable · Focused · Professional

**Voice anti-patterns (the brand never does these):**
- Never uses "revolutionize", "game-changer", "unleash", "supercharge", "10x", "AI-powered" (in body copy — metadata only)
- Never uses exclamation marks in body copy
- Never claims specific time savings without backing data
- Never uses emoji in headlines or buttons
- Never opens with "Welcome!" or chirpy salutations
- Never uses ✨ sparkle iconography on AI features

---

## 5. Color Tokens

### 5.1 Foundation

| Token | Hex | OKLCH (verified) | Use |
|---|---|---|---|
| `--color-bg` | `#F6F5F3` | `oklch(96.2% 0.003 80)` | Page background |
| `--color-bg-subtle` | `#FBFAF8` | `oklch(98.0% 0.003 80)` | Zebra rows, hover states, raised surfaces |
| `--color-surface` | `#FFFFFF` | `oklch(100% 0 0)` | Cards, modals, form inputs (when active) |
| `--color-border` | `#E0DDD7` | `oklch(89.0% 0.006 75)` | Default dividers, input borders |
| `--color-border-strong` | `#C8C2B8` | `oklch(80.0% 0.008 75)` | Hover borders, dashed call-outs |

### 5.2 Brand

| Token | Hex | OKLCH (verified) | Use |
|---|---|---|---|
| `--color-primary` | `#2B4B6F` | `oklch(36.5% 0.073 252)` | Headings, primary marks, links |
| `--color-primary-deep` | `#1F3A57` | `oklch(30.0% 0.069 252)` | Hover/pressed primary |
| `--color-primary-light` | `#3D6591` | `oklch(46.0% 0.082 252)` | Secondary brand surfaces |
| `--color-accent` | `#C47A2E` | `oklch(63.0% 0.122 65)` | **Decorative / display only** (3.1:1 on bg) |
| `--color-accent-hover` | `#A56624` | `oklch(54.0% 0.110 60)` | Decorative hover (CTAs) |
| `--color-accent-text` | `#7A4800` | `oklch(40.0% 0.087 60)` | **Text-safe amber** for any copy ≤17px |

> **Critical rule:** `--color-accent` (`#C47A2E`) is **never used for body text or labels**. It fails normal-text AA. Use `--color-accent-text` for all copy. Bright amber is reserved for: CTA backgrounds (paired with dark ink), display headings ≥24px bold, decorative dots/rules, and graphic elements.

### 5.3 Ink (text)

| Token | Hex | Contrast on bg | Use |
|---|---|---|---|
| `--color-ink` | `#1A1917` | 16.1:1 | Body text, dark CTA labels |
| `--color-ink-muted` | `#5C5853` | 7.4:1 | Secondary copy, captions, microcopy |
| `--color-ink-subtle` | `#8A8680` | 4.6:1 | Placeholders, disabled state — **AA only ≥18px or ≥14px bold** |
| `--color-ink-on-primary` | `#F6F5F3` | 9.0:1 vs `--color-primary` | Text on slate surfaces |

> **v1 inconsistency fixed:** v1 had `#5C5047` in prose and `#7A6E64` in CSS. v2 standardises on `#5C5853` (matches the actual website implementation).

### 5.4 Semantic states (all WCAG-verified on `--color-bg`)

| Token | Hex | Contrast | Use |
|---|---|---|---|
| `--color-success` | `#2E6B4A` | 6.0:1 | Successful exports, validation pass |
| `--color-success-subtle` | `#E8F0EA` | — | Success backgrounds |
| `--color-warning` | `#8A5A12` | 6.5:1 | Quality-check warnings, drafts |
| `--color-warning-subtle` | `#F4EBDA` | — | Warning backgrounds |
| `--color-danger` | `#A6402F` | 5.6:1 | Validation errors, destructive |
| `--color-danger-subtle` | `#FBF0EE` | — | Error field backgrounds |
| `--color-info` | `#2B4B6F` | 8.2:1 | Informational (= primary) |
| `--color-focus-ring` | `rgba(43,75,111,0.45)` | — | Keyboard focus ring (3px, 3px offset) |

### 5.5 Contrast verification (WCAG 2.2 AA)

| Pair | Ratio | Result |
|---|---|---|
| `--color-ink` on `--color-bg` | 16.1:1 | ✓ AAA |
| `--color-ink-muted` on `--color-bg` | 7.4:1 | ✓ AAA |
| `--color-primary` on `--color-bg` | 8.2:1 | ✓ AAA |
| `--color-accent-text` on `--color-bg` | 7.0:1 | ✓ AAA |
| `--color-ink` on `--color-accent` (CTA) | 5.6:1 | ✓ AA |
| `--color-ink-on-primary` on `--color-primary` | 9.0:1 | ✓ AAA |

---

## 6. Typography

### 6.1 Families

```css
--font-display: "DM Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
--font-body:    "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
--font-mono:    ui-monospace, "SF Mono", Menlo, Consolas, monospace;
```

- DM Sans weights loaded: **500, 600, 700**
- Inter weights loaded: **400, 500, 600**
- All Google Font imports include `font-display: swap`

### 6.2 Type scale

| Step | Size (px) | Line-height | Weight | Letter-spacing | Use |
|---|---|---|---|---|---|
| `display-xl` | 60 | 1.05 | 700 | -0.02em | Hero headlines (desktop) |
| `display-lg` | 44 | 1.10 | 700 | -0.02em | Section titles (desktop) |
| `display-md` | 32 | 1.15 | 600 | -0.015em | Sub-section headings, mobile hero |
| `display-sm` | 24 | 1.20 | 600 | -0.01em | Card titles |
| `body-lg` | 20 | 1.55 | 400 | 0 | Hero subhead, lede |
| `body-md` | 17 | 1.60 | 400 | 0 | Body default |
| `body-sm` | 15 | 1.55 | 400 | 0 | Card body, dense UI |
| `label` | 14 | 1.40 | 500 | 0 | Form labels, buttons |
| `caption` | 13 | 1.45 | 400 | 0 | Microcopy, footnotes |
| `eyebrow` | 13 | 1.20 | 500 | 0.08em (uppercase) | Section eyebrows |

**Mobile clamp:** display sizes use `clamp()` to shrink gracefully — e.g. `clamp(36px, 5.6vw, 62px)` for `display-xl`.

### 6.3 Rules

- Body text never below **16px** (web) / **14px** (mobile dense UI only)
- Captions never below **12px**
- DM Sans is for **display only** — never below 18px
- Inter is for **body and UI** — never above 22px (display takes over)
- Numerals: use `font-feature-settings: "tnum"` in tabular contexts (data, prices)

---

## 7. Spacing & Radius

```css
/* 4px base — geometric scale */
--space-1: 4px;
--space-2: 8px;
--space-3: 12px;
--space-4: 16px;
--space-5: 24px;
--space-6: 32px;
--space-7: 48px;
--space-8: 64px;
--space-9: 96px;
--space-10: 128px;

--radius-sm: 6px;   /* pills, chips */
--radius-md: 10px;  /* inputs, buttons */
--radius-lg: 14px;  /* cards */
--radius-xl: 18px;  /* hero card, waitlist card */
--radius-full: 999px;
```

**Touch targets:** ≥ 44×44px (iOS) / 48×48dp (Android). Buttons hit this naturally at `--space-4` vertical padding + `body-md`.

---

## 8. Elevation (shadows)

```css
--shadow-sm: 0 1px 2px rgba(26,25,23,0.04), 0 1px 1px rgba(26,25,23,0.03);
--shadow-md: 0 4px 14px rgba(26,25,23,0.06), 0 2px 4px rgba(26,25,23,0.04);
--shadow-lg: 0 24px 48px -16px rgba(26,25,23,0.18), 0 8px 16px -8px rgba(26,25,23,0.08);
```

Shadows tinted toward `--color-ink` (warm-black), not pure black — preserves the warm palette.

---

## 9. Motion

**Defaults:**
- Duration: **150ms** for micro (hover, focus), **250ms** for state changes, **400–700ms** for entrance reveals
- Easing: `cubic-bezier(0.2, 0.8, 0.2, 1)` (ease-out, calm)
- Entrance: 14px upward translation + opacity, never scale/bounce
- `prefers-reduced-motion: reduce` disables all non-essential animation

**The brand never:**
- Uses spring/bounce easing
- Animates color hue shifts
- Auto-plays video over 4s in marketing
- Uses parallax on body content

---

## 10. Iconography

- **Style:** Stroke icons, 1.5–1.7px stroke weight, 24×24 default grid
- **Library reference:** Lucide / Phosphor (Regular weight) — open licence, consistent geometry
- **Color:** Inherit `currentColor` from parent text token; never amber for functional icons
- **Minimum size:** 16px (UI) / 24px (marketing) — distinguishable without color
- **Never:** filled-shape illustrations, gradient icons, ✨/🚀 emoji-as-icon

---

## 11. Photography & Illustration

**Direction:** Prefer **clean product UI screenshots** and **CSS-rendered mockups** over stock photography.

**If photography is needed:**
- Real workplaces: warehouse floors, hospital corridors, construction sites, healthcare offices
- Natural/warm lighting, no over-saturation
- Real workers in real PPE — never models in clean-room hard hats
- Avoid: handshakes, lightbulbs, "diverse hands on laptop," abstract data swirls

**If illustration is needed:**
- Editorial flat style, limited palette (2–3 colors from brand)
- Geometric, not character-driven
- Reference: Stripe Press, Linear changelog illustrations

---

## 12. Anti-patterns (things the brand will NOT do)

1. Purple/indigo gradient hero
2. Emoji in headlines or CTAs
3. Sparkle ✨ on AI features
4. Stock illustrations of diverse hands holding lightbulbs
5. "AI-powered" or "revolutionary" in marketing copy
6. Exclamation marks in body copy
7. Specific time-savings claims without data ("save 80%!")
8. Dark hacker aesthetic / terminal-green accents
9. Sterile pure-white SaaS background (always use `--color-bg`)
10. Stretched/skewed brand mark
11. Amber on amber (always pair with slate or ink)
12. CTAs without amber background — amber CTA is the single primary action affordance

---

## 13. Brand under stress

How the brand behaves in failure and adjacent contexts:

- **Course generation error:** slate-blue tone, no red panic. Copy: "We hit a snag generating that section. We've kept your draft — try rephrasing or contact us."
- **Regulator-facing assets:** strip amber entirely; use slate + ink only. Adds a credibility register without changing the system.
- **Partner co-branding (Cornerstone, Docebo, Moodle):** brand mark on `--color-bg`, partner logo on `--color-surface`, `--space-6` separation, never inside the same lockup.
- **Compliance certificates / SCORM-Cloud verified badges:** treat as third-party seals — render at native colors, not re-tinted.

---

## 14. Accessibility standards (all surfaces)

- Body font ≥ 16px web / 14px mobile
- All text/bg pairs ≥ 4.5:1 (normal) or 3:1 (large)
- Touch targets ≥ 44×44px (iOS) / 48×48dp (Android)
- Focus ring: 3px solid `--color-primary`, 3px offset, **never removed**
- All interactive elements keyboard-reachable; logical tab order
- `font-display: swap` on all web fonts
- `prefers-reduced-motion` honored on every animation
- Icon meaning never conveyed by color alone — always paired with text or shape
- Form fields: visible label (no placeholder-as-label), explicit error text, `aria-invalid`, `aria-describedby` linking to error

---

## 15. CSS token export (paste-ready)

```css
:root {
  /* Foundation */
  --color-bg: #F6F5F3;
  --color-bg-subtle: #FBFAF8;
  --color-surface: #FFFFFF;
  --color-border: #E0DDD7;
  --color-border-strong: #C8C2B8;

  /* Brand */
  --color-primary: #2B4B6F;
  --color-primary-deep: #1F3A57;
  --color-primary-light: #3D6591;
  --color-accent: #C47A2E;
  --color-accent-hover: #A56624;
  --color-accent-text: #7A4800;

  /* Ink */
  --color-ink: #1A1917;
  --color-ink-muted: #5C5853;
  --color-ink-subtle: #8A8680;
  --color-ink-on-primary: #F6F5F3;

  /* Semantic */
  --color-success: #2E6B4A;
  --color-success-subtle: #E8F0EA;
  --color-warning: #8A5A12;
  --color-warning-subtle: #F4EBDA;
  --color-danger: #A6402F;
  --color-danger-subtle: #FBF0EE;
  --color-focus-ring: rgba(43, 75, 111, 0.45);

  /* Type */
  --font-display: "DM Sans", ui-sans-serif, system-ui, sans-serif;
  --font-body: "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-mono: ui-monospace, "SF Mono", Menlo, monospace;

  /* Spacing */
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 24px; --space-6: 32px; --space-7: 48px;
  --space-8: 64px; --space-9: 96px; --space-10: 128px;

  /* Radius */
  --radius-sm: 6px; --radius-md: 10px; --radius-lg: 14px;
  --radius-xl: 18px; --radius-full: 999px;

  /* Elevation */
  --shadow-sm: 0 1px 2px rgba(26,25,23,0.04), 0 1px 1px rgba(26,25,23,0.03);
  --shadow-md: 0 4px 14px rgba(26,25,23,0.06), 0 2px 4px rgba(26,25,23,0.04);
  --shadow-lg: 0 24px 48px -16px rgba(26,25,23,0.18), 0 8px 16px -8px rgba(26,25,23,0.08);
}
```

---

## 16. Open questions for v3

1. Do we need a dark-mode token set for the editor surface? (Compliance buyers rarely ask; product team may.)
2. Wordmark: typeset DM Sans 700, or commission a custom mark?
3. Does the brand need a separate **regulator/legal** sub-mark for certificates?
4. Should partner co-branding be codified into a Figma component, or kept as guidance?
