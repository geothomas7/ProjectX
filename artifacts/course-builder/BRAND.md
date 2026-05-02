# CourseAI — Brand Identity

> **Status: Direction C — "Warm Professional" — APPROVED and rolled out.**
> Adopted across the platform: CSS tokens, typography (DM Sans + Inter), Clerk
> sign-in screens, default user branding (`primary_color` `#2B4B6F`,
> `accent_color` `#C47A2E`), `theme-color`, and the platform logo.
> Per-user branding overrides on `/settings/branding` continue to work; the
> rollout only changes the platform default and the fallback applied when no
> override is set.
>
> Directions A ("The Reading Room") and B ("Studio Warmth") below are kept for
> historical reference and competitive comparison.

---

## Discovery Summary

**Product:** AI-powered e-learning authoring tool — users describe a course, Claude generates it.
**Audience:** Primary — L&D team leads at corporate organisations. Secondary — indie educators and content creators.
**Primary touchpoint:** Landing page / marketing website, then the course editor.
**Brand feeling:** *Access* — the brand should make course creation feel within reach.
**Inspiration:** Replit (ease of experience) + Canva (design approachability).
**Avoid:** Dark hacker aesthetic. Sterile white SaaS.

---

## Competitor Landscape

| Tool | Primary colour | Typography | Feeling |
|---|---|---|---|
| Articulate Rise | #D03E00 orange | System sans | Bold/confident but cold |
| Thinkific | #7B68EE purple | Rounded sans | Generic SaaS |
| Teachable | #001C44 navy | Geometric sans | Corporate, formal |
| Coursebox | #4F46E5 indigo | System UI | Generic/tech |
| Canva for Education | #00C4CC teal | Circular/rounded | Very playful, consumer |

**Differentiation opportunity:** No competitor uses warm earth tones or an editorial serif. The space is saturated with purple/indigo (SaaS generic) or orange/red (energetic but dated). Warmth + legibility is wide open.

---

## Three Brand Directions

### A — The Reading Room
*Editorial calm. Warm parchment backgrounds, deep forest green, terracotta accent.*

**Concept:** The brand feels like a well-curated library — measured, considered, and deeply warm. Built for L&D leads who need credibility without coldness. Anthropic meets Apple.

**Palette**
| Role | Hex | OKLCH |
|---|---|---|
| Background | `#F7F0E6` | oklch(93% 0.02 75) |
| Primary | `#1E3A2F` | oklch(22% 0.07 155) |
| Accent | `#B85C38` | oklch(49% 0.13 38) |
| Text | `#1A2B22` | — |
| Muted text | `#5C5047` | — |

**Typography:** Playfair Display (display, serif) + Inter (body)
**WCAG (WCAG 2.2 AA verified):**

| Pair | Ratio | Result |
|---|---|---|
| Body text `#1A2B22` on bg | 13.1:1 | ✓ Pass |
| Primary `#1E3A2F` on bg | 10.9:1 | ✓ Pass |
| Accent text `#7B3521` on bg (text-safe dark) | 7.8:1 | ✓ Pass |
| White on primary `#1E3A2F` | 12.3:1 | ✓ Pass |

> **Note:** Bright terracotta `#B85C38` is **decorative and large-text only** (4.0:1 — fails 4.5:1 AA for normal text). Use `#7B3521` for any labelled copy ≤17px.

**Voice adjectives:** Measured · Trustworthy · Considered · Warm · Legible
**CTA example:** "Start building"
**Welcome example:** "Good to have you here. Let's start with what you'd like to teach — there's no wrong answer."

```css
/* Direction A tokens */
--color-bg: #F7F0E6;
--color-primary: #1E3A2F;
--color-accent: #B85C38;
--color-text: #1A2B22;
--color-muted: #7A6E64;
--font-display: 'Playfair Display', Georgia, serif;
--font-body: 'Inter', system-ui, sans-serif;
--font-size-body: 16px;
--line-height-body: 1.6;
```

---

### B — Studio Warmth
*Creator energy. Warm cream, rich amber, sage green accent.*

**Concept:** Creator-empowering energy with the accessibility of Canva and the ease of Replit. Warm amber glow, rounded forms, inviting copy. The brand says: you can do this — and it will even be fun.

**Palette**
| Role | Hex | OKLCH |
|---|---|---|
| Background | `#FEF8EE` | oklch(97% 0.03 88) |
| Primary | `#D97706` | oklch(63% 0.17 65) |
| Deep | `#92400E` | oklch(38% 0.13 50) |
| Accent | `#059669` | oklch(56% 0.14 164) |
| Text | `#1C1917` | — |

**Typography:** Plus Jakarta Sans (display + body, 800/400)
**WCAG (WCAG 2.2 AA verified):**

| Pair | Ratio | Result |
|---|---|---|
| Body text `#1C1917` on bg | 16.6:1 | ✓ Pass |
| Amber text `#7C4A00` on bg (text-safe dark) | 7.0:1 | ✓ Pass |
| Sage text `#065F46` on bg (text-safe dark) | 7.3:1 | ✓ Pass |
| White on ember `#92400E` | 7.6:1 | ✓ Pass |

> **Note:** Bright amber `#D97706` is **decorative and large-text only** (3.0:1 — fails normal-text AA). Use `#7C4A00` for all labelled copy. Bright sage `#059669` is similar (3.6:1); use `#065F46` for copy.

**Voice adjectives:** Encouraging · Clear · Energetic · Approachable · Inviting
**CTA example:** "Create your first course →"
**Welcome example:** "Welcome! You've got something worth teaching — let's get it out of your head and into the world."

```css
/* Direction B tokens */
--color-bg: #FEF8EE;
--color-primary: #D97706;
--color-primary-deep: #92400E;
--color-accent: #059669;
--color-text: #1C1917;
--color-muted: #78716C;
--font-display: 'Plus Jakarta Sans', system-ui, sans-serif;
--font-body: 'Plus Jakarta Sans', system-ui, sans-serif;
--font-size-body: 16px;
--line-height-body: 1.65;
```

---

### C — Warm Professional
*Enterprise-safe, not cold. Deep slate-blue, warm amber accent.*

**Concept:** The enterprise-safe direction that doesn't feel corporate. Deep slate-blue with warm amber accents — confident, purposeful, and human. L&D leads sign off on it; educators actually enjoy using it. Notion × Stripe, warmer.

**Palette**
| Role | Hex | OKLCH |
|---|---|---|
| Background | `#F6F5F3` | oklch(96% 0.005 80) |
| Primary | `#2B4B6F` | oklch(32% 0.09 250) |
| Primary light | `#3D6591` | oklch(42% 0.09 250) |
| Accent | `#C47A2E` | oklch(57% 0.13 65) |
| Text | `#1A1917` | — |

**Typography:** DM Sans (display, 700) + Inter (body, 400)
**WCAG (WCAG 2.2 AA verified):**

| Pair | Ratio | Result |
|---|---|---|
| Body text `#1A1917` on bg | 16.1:1 | ✓ Pass |
| Slate `#2B4B6F` on bg | 8.2:1 | ✓ Pass |
| Amber text `#7A4800` on bg (text-safe dark) | 7.0:1 | ✓ Pass |
| White on slate `#2B4B6F` | 9.0:1 | ✓ Pass |

> **Note:** Bright amber `#C47A2E` is **decorative and large-text only** (3.1:1 — fails normal-text AA). Use `#7A4800` for all labelled copy.

**Voice adjectives:** Confident · Clear · Reliable · Focused · Professional
**CTA example:** "Generate your course"
**Welcome example:** "Welcome to Project X. Tell us what you want to teach — we'll handle the structure, assessments, and delivery."

```css
/* Direction C tokens */
--color-bg: #F6F5F3;
--color-primary: #2B4B6F;
--color-primary-light: #3D6591;
--color-accent: #C47A2E;
--color-text: #1A1917;
--color-muted: #706E6A;
--font-display: 'DM Sans', system-ui, sans-serif;
--font-body: 'Inter', system-ui, sans-serif;
--font-size-body: 16px;
--line-height-body: 1.6;
```

---

## Accessibility Standards (All Directions)

- Minimum body font size: **16px web / 14px mobile**
- Minimum caption/label size: **12px**
- Touch target minimum: **44×44px** (iOS) / **48×48dp** (Android)
- All text/background pairs verified ≥ 4.5:1 contrast (WCAG 2.2 AA)
- Large text (≥ 18px or ≥ 14px bold): minimum 3:1 contrast
- `font-display: swap` on all Google Font imports
- System fallback chains specified per direction
- `prefers-reduced-motion`: all animated brand elements must be skippable
- Icon clarity: all icons distinguishable at 24px minimum, not relying solely on colour

---

## Approved Direction: C — Warm Professional

The platform has shipped on Direction C. The CSS tokens below are mirrored in
`artifacts/course-builder/src/index.css` (`:root` and `.dark`), and the user-
branding defaults in `lib/db/src/schema/users.ts` (`primary_color` /
`accent_color`) point to the same hexes.

**Token reference (light mode):**

| Token | HSL | Hex |
|---|---|---|
| `--background` | `40 15% 96%` | `#F6F5F3` |
| `--foreground` | `40 6% 10%` | `#1A1917` |
| `--primary` | `211 44% 30%` | `#2B4B6F` |
| `--accent` (decorative) | `30 62% 47%` | `#C47A2E` |
| `--accent-text` (text-safe) | `35 100% 24%` | `#7A4800` |
| `--muted-foreground` | `33 5% 34%` | `#5C5853` |
| `--border` | `41 14% 86%` | `#E0DDD7` |
| `--card` | `0 0% 100%` | `#FFFFFF` |

**Typography:** DM Sans 600/700 (display, applied to all `h1`–`h6`) + Inter
400/500/600 (body). Both loaded from Google Fonts with `display=swap` and a
system fallback.

**Use the right amber for the right job:** `--accent` (`#C47A2E`) is decorative
— fills, icons, large display headlines (≥18px) and big CTAs. `--accent-
foreground` is dark ink (`#1A1917`) so any label rendered ON a solid amber
surface still hits 5.2:1 AA. For amber TEXT directly on the stone background,
use `--accent-text` (`#7A4800`) to hit the 7:1 threshold.

## Migration: `2026-05-02_brand-c-backfill.sql`

The Drizzle schema in `lib/db/src/schema/users.ts` now defaults to the new
hexes, and `drizzle-kit push` will move the column DEFAULT on prod on the
next deploy. Existing users that were created on the old defaults
(`#0F4C5C` / `#E8963E`) need a one-shot back-fill so they pick up the new
platform palette automatically.

This is shipped as an idempotent SQL migration at
`lib/db/migrations/2026-05-02_brand-c-backfill.sql`, applied by the runner
at `lib/db/migrations/run.mjs` and wired into `scripts/post-merge.sh` (which
runs automatically after each task merge in dev and after each deploy in
prod). Applied migrations are tracked in the `_app_migrations` table, so
re-running is a no-op.

The migration's `UPDATE` only matches rows where BOTH `primary_color` AND
`accent_color` are still exactly the OLD defaults. A user who has changed
either colour on `/settings/branding` has shown intent to manage their own
brand, so we leave the un-customised half alone too — flipping their other
colour to the new platform amber/slate could break the harmony they chose.
The development database was migrated during Task #42 (22 rows back-filled).
