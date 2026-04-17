# 11. Product Workflow — End-to-End (4 Views)

This document defines the complete end-to-end workflow for Project X — from the moment a user arrives to the moment their course is live in an LMS. It covers four views: what the user sees, what the AI does, what the platform handles, and what happens in the backend.

**Review this document carefully and leave comments on anything that needs adjustment.**

---

## View 1: What the User Sees (Front-End Experience)

### Step 0: Landing & Onboarding (60 seconds)

**What happens:** User signs up with email or Google. No credit card required. Immediately lands on the home screen — a large chat input with the prompt: *"Describe the course you want to build."*

Below the chat input: 3 example prompts as clickable chips:

- "Workplace safety orientation for new construction workers"
- "GDPR compliance training for all employees"
- "Customer service skills for retail staff"

Below the chips: a secondary "Browse Templates" link (not the primary action).

No dashboard. No settings. No onboarding wizard. The first thing you do is describe what you want.

**Design principle:** Replit's lesson — the chat input is the home screen. Templates are secondary. The user's first action is expressing intent, not browsing options.

---

### Step 1: Describe Your Course (The Prompt)

**What the user does:** Types a natural language description of what they want to teach. Can be as simple as "onboarding training for new hires" or as detailed as "a 30-minute WHMIS training course for warehouse workers that covers GHS labels, safety data sheets, and emergency procedures, with a quiz at the end requiring 80% to pass."

**Optional enrichment (shown as expandable options below the chat input):**

- Upload source documents (PDF, DOCX, PPTX) — "Upload your existing materials"
- Select audience level: Beginner / Intermediate / Advanced
- Select course length: Quick (10 min) / Standard (20-30 min) / Comprehensive (45-60 min)
- Paste a URL to reference material

**What the user sees after submitting:** A brief loading state (2-3 seconds) with the message: *"Analyzing your topic and planning the course..."*

---

### Step 2: Review the Course Plan (Mandatory Planning Gate)

**What the user sees:** The AI presents a structured course plan — NOT content yet. This is the "Plan Mode" inspired by Replit. The plan includes:

**Section A: Course brief**

- Course title (editable)
- Target audience description
- Estimated duration
- Difficulty level

**Section B: Learning outcomes** (3-6 items)

Each outcome written in Bloom's taxonomy action verbs. Example:

- "Identify the four elements of a GHS label"
- "Locate critical information on a Safety Data Sheet"
- "Describe the correct response to a chemical spill"

Each outcome has:

- An edit icon (pencil) to rewrite
- A delete icon (X) to remove
- An "+ Add outcome" button at the bottom

**Section C: Module/Lesson outline** (as a checkbox task list)

Example:

- Module 1: Introduction to WHMIS (3 pages)
    - Page 1.1: What is WHMIS and why it matters
    - Page 1.2: Your responsibilities under WHMIS
- Module 2: GHS Labels (4 pages)
    - Page 2.1: The 6 elements of a GHS label
    - Page 2.2: Pictograms and what they mean
    - Page 2.3: Signal words: Danger vs. Warning
    - Page 2.4: Practice — identify the hazards
- Module 3: Safety Data Sheets (3 pages)
    - ...
- Module 4: Emergency Procedures (3 pages)
    - ...
- Final Assessment: Knowledge check (5-10 questions, 80% pass)

Each module is draggable (reorder). Each page is editable (rename, delete, add).

**Section D: Style & tone selector** (3-4 visual cards to choose from)

- Professional / Corporate (clean, formal, minimal)
- Conversational / Friendly (approachable, uses "you" language)
- Scenario-based / Immersive (story-driven, situational)
- Technical / Reference (dense, detailed, specification-focused)

Each card shows a small preview thumbnail of what the output will look like.

**Section E: Branding** (optional, collapsible)

- Upload logo
- Pick primary color (color picker with 8 preset options)
- Pick accent color

**Two buttons at the bottom:**

- "Approve and Build" (primary, green) → triggers content generation
- "Refine Plan" (secondary) → opens the chat again to iterate ("Add a module on emergency eyewash stations" / "Remove Module 3" / "Make it more scenario-based")

**Design principle:** Nothing generates until the user approves the plan. This is the Replit Plan Mode lesson — and it directly addresses the research finding that "the biggest bottleneck is before the authoring tool opens."

---

### Step 3: Content Generation (AI Builds the Course)

**What the user sees:** A progress screen showing the AI building the course in real time. Each module appears as a card on a kanban-style board:

| Queued | Generating | Ready for Review |
| --- | --- | --- |
| Module 3 | Module 2 (building page 2.3...) | Module 1 ✓ |
| Module 4 |  |  |
| Final Assessment |  |  |

As each module completes, it slides to "Ready for Review" with a green checkmark. The user can click into any completed module to preview it while the rest are still generating.

**Generation time:** 30-90 seconds per module (depends on length and complexity).

**What the user does NOT see:** Prompts, tokens, API calls, credits consumed. The generation is a black box. The user sees progress, not plumbing.

**Design principle:** Replit's parallel sub-agents on a kanban. Don't make the user wait for the entire course to finish before they can start reviewing.

---

### Step 4: Review & Edit (The Block Editor)

**What the user sees:** The course opens in a clean, block-based editor. The left sidebar shows the module/page navigation tree. The main area shows the current page in WYSIWYG.

**Block types available (MVP — 8 types):**

1. **Text block** — rich text with bold, italic, links, headings
2. **Image block** — upload or AI-generated with alt text
3. **Callout/highlight block** — key point, warning, tip (color-coded)
4. **Quiz block** — multiple choice, true/false, select-multiple
5. **Scenario block** — situation description → "What would you do?" → options → feedback
6. **Video embed block** — YouTube/Vimeo URL
7. **Accordion/toggle block** — expandable "Learn more" sections
8. **Divider/section break** — visual separator

**Each block has:**

- Drag handle (reorder)
- Three-dot menu (delete, duplicate, move up/down)
- AI assist button (wand icon) → "Rewrite this," "Make shorter," "Make more conversational," "Add an example," "Generate a quiz for this content"

**Top toolbar:**

- Course title (editable)
- Module/page breadcrumb
- Preview button (eye icon) → opens learner view in a panel
- "AI Chat" button → opens a side panel where you can talk to the AI about the course ("Add a scenario about slip hazards to Module 2" / "The quiz on page 3.2 is too easy, make it harder")

**Design principle:** The editor is the secondary surface. The AI chat panel is always available as a co-pilot. The user can edit directly (block editor) or instruct the AI (chat panel). Both work on the same content.

---

### Step 5: Self-Test & Quality Check (AI Validates)

**What the user sees:** Before publishing, the user clicks "Review Course" (or this runs automatically after the last edit). A quality report appears:

**Course Health Check:**

- ✅ All learning outcomes are covered by content (maps outcomes → pages)
- ✅ Reading level: Grade 8 (appropriate for general audience)
- ⚠️ Module 2, Page 2.3 has no visual element (text-only)
- ✅ Quiz covers all 4 learning outcomes
- ⚠️ Quiz question 3 tests material not covered in the course
- ✅ Accessibility: All images have alt text, color contrast passes WCAG AA
- ✅ Estimated completion time: 25 minutes (matches target)

**Simulated learner result:**

- Beginner persona scored 60% on the quiz (below 80% pass threshold)
- 2 questions reference concepts from Module 3 that may need clearer explanation
- Suggestion: "Consider adding a practice activity before the final assessment"

**User actions:**

- Click any warning to jump to the relevant block
- Click "Fix with AI" on any warning to let the AI resolve it
- Click "Ignore" to dismiss
- Once all critical issues are resolved: "Ready to publish" button appears

**Design principle:** Replit's self-test loop — the agent runs the course, identifies problems, and reports before the user ships. This is where Project X's domain expertise (accessibility, learning outcome coverage, assessment quality) becomes visible.

---

### Step 6: Publish (One Click)

**What the user sees:** A "Publish" button (always visible in the top-right corner from Step 4 onward). Clicking it opens a simple publish panel:

**Export options (auto-selected based on what the user needs):**

- ✅ SCORM 1.2 package (for LMS upload) — default ON
- ✅ Shareable web link (for direct sharing) — default ON
- ☐ PDF version (for printing/offline) — default OFF
- ☐ SCORM 2004 package — default OFF (shown as "Advanced")

**One-click actions:**

- "Download SCORM" → downloads the ZIP file
- "Copy link" → copies the web link to clipboard
- "Share via email" → opens email compose with link
- QR code → auto-generated, downloadable

**Post-publish screen:**

- "Your course is live! 🎓"
- Web link (clickable)
- QR code
- SCORM download button
- "Upload to your LMS" link → opens a help article showing how to upload SCORM to Moodle, TalentLMS, Cornerstone, etc.
- "Edit course" → returns to editor (edits auto-update the web link version; SCORM needs re-export)

**Design principle:** Replit's one-click publish. The user should never see a dropdown of 14 export options. The platform picks the right defaults. Advanced options are available but hidden.

---

### Step 7: Track (Analytics — Phase 2+)

**What the user sees (future):** A simple analytics dashboard:

- How many learners started / completed
- Average quiz score
- Pass/fail rate
- Average completion time
- Drop-off points (which page do learners leave on?)

For SCORM-tracked courses (via LMS), this data comes from the LMS. For web-link courses, Project X tracks it directly.

---

## View 2: What the AI Does (Agent Behavior)

### AI Role 1: Course Planner (Step 1-2)

**Input:** User's prompt + any uploaded documents

**Process:**

1. Parse the topic, audience, and any constraints from the prompt
2. If documents uploaded: extract key concepts, terminology, and structure
3. Generate 3-6 learning outcomes using Bloom's taxonomy verbs
4. Generate module/lesson outline with estimated page counts
5. Infer appropriate tone (formal for compliance, conversational for soft skills)
6. Present the plan for approval

**AI model used:** Claude Sonnet (fast, cost-efficient for planning)

**Prompt strategy:** System prompt includes L&D best practices, Bloom's taxonomy reference, ADDIE framework structure, and industry-specific templates (safety, compliance, onboarding, etc.)

**What the AI does NOT do at this stage:** Generate any actual content. This is planning only.

### AI Role 2: Content Generator (Step 3)

**Input:** Approved plan + source documents + style selection

**Process per module:**

1. Generate lesson content page by page, following the approved outline
2. For each page: write instructional text, create callout blocks for key points, suggest image descriptions
3. For quiz pages: generate questions aligned to learning outcomes, write feedback for correct and incorrect answers, set difficulty appropriate to audience level
4. For scenario pages: create realistic workplace situations, write decision options with consequences, connect to learning outcomes
5. If source documents provided: ground content in the documents, cite specific sections, preserve technical accuracy

**AI model used:** Claude Sonnet for content; could upgrade to Opus for complex scenarios

**Token budget per course:** ~10,000-30,000 tokens input, ~5,000-15,000 tokens output per module

**Cost per course:** Approximately $0.50-$2.00 in API costs

### AI Role 3: Editor Co-pilot (Step 4)

**Input:** User's inline edit requests (via AI chat panel or block-level AI assist)

**Process:**

- "Rewrite this" → regenerate the block with different wording
- "Make shorter" → condense while preserving key points
- "Add a quiz" → generate assessment items for the surrounding content
- "Add a scenario" → create a situation-based activity based on the page topic
- Conversational requests in chat panel → modify specific modules/pages

**AI model used:** Claude Sonnet (fast response for interactive editing)

**Context:** The AI has access to the full course structure, the [course.md](http://course.md) brief, and the specific block being edited.

### AI Role 4: Quality Checker (Step 5)

**Input:** Complete course content + learning outcomes

**Process:**

1. Map each learning outcome to content pages — flag uncovered outcomes
2. Run reading level analysis (Flesch-Kincaid or similar)
3. Check quiz questions against content — flag questions testing untaught material
4. Verify all images have alt text
5. Simulate a learner persona taking the quiz — report predicted score
6. Check estimated completion time against target
7. Flag accessibility issues (missing alt text, color contrast if applicable)

**AI model used:** Claude Sonnet with structured output (JSON report)

---

## View 3: What the Platform Does (Infrastructure)

### Platform Role 1: Authentication & User Management

- Supabase Auth: email/password + Google OAuth
- User profile: name, organization, logo, brand colors
- Subscription tier: Free / Starter / Pro / Premium
- Course ownership: which courses belong to which user
- Row Level Security on all database tables

### Platform Role 2: Course Data Storage

- Supabase PostgreSQL database
- Tables: users, courses, modules, pages, blocks, assessments, media
- Each course has a `course_brief` JSON field (the equivalent of Replit's `replit.md`) — stores audience, outcomes, tone, brand, all decisions
- Version history: every save creates a snapshot (like Replit checkpoints)
- Media files stored in Supabase Storage (logos, uploaded images, generated images)

### Platform Role 3: Template Engine

- 5 visual templates (MVP): Compliance, Safety, Onboarding, SOP/Process, General Awareness
- Each template defines: page layout, color scheme, typography, block arrangements, quiz styling
- Templates are HTML/CSS that wrap the content blocks
- Custom branding overlays the template: user's logo, colors, fonts

### Platform Role 4: SCORM Packager

- Takes the course content (JSON) and renders it into self-contained HTML
- Wraps HTML with SCORM 1.2 API adapter (the script we already built)
- Generates `imsmanifest.xml` with correct metadata, organization, and resource references
- Bundles everything into a ZIP file using JSZip
- All assets (images, media) embedded in the ZIP — no external dependencies
- No phone-home — the SCORM package works forever, offline, even if the user cancels

### Platform Role 5: Web Hosting for Shared Courses

- Courses published via web link are hosted on Project X's CDN
- Custom subdomain: `coursename.projectx.app`
- SSL/HTTPS automatic
- Basic analytics tracking (page views, completion, quiz scores) via lightweight JavaScript
- No LMS required — works as a standalone link

### Platform Role 6: Billing & Metering

- Stripe integration
- Free tier: 3 courses, watermark on published output, basic AI generation
- Starter ($29/mo): unlimited courses, no watermark, full AI generation, SCORM + PDF export, brand customization
- Pro ($59/mo): everything in Starter + document upload, review sharing, priority generation
- Premium ($149/mo): everything in Pro + competency profiles, coverage mapping, audit trail, approval workflows
- Metering: track AI generation calls per user, enforce tier limits

---

## View 4: Backend Architecture (Technical)

### Request Flow: User Prompt → Published Course

```
User types prompt
    ↓
Next.js API route receives prompt + any uploaded files
    ↓
API calls Claude Sonnet with system prompt (L&D planning)
    ↓
Claude returns structured plan (JSON: outcomes, modules, pages)
    ↓
Plan stored in Supabase as course draft
    ↓
Plan presented to user for approval
    ↓
User approves → API triggers content generation
    ↓
For each module (can run in parallel):
    → API calls Claude Sonnet with module-specific prompt
    → Claude returns page content (JSON: blocks array)
    → Content stored in Supabase page-by-page
    → Frontend receives update via Supabase real-time subscription
    → Module card moves to "Ready for Review" on kanban
    ↓
User edits in block editor
    → Edits saved to Supabase in real-time
    → AI chat requests → API call → Claude → response → update block
    ↓
User clicks "Review Course"
    → API calls Claude with full course + outcomes
    → Claude returns quality report (JSON)
    → Report rendered as health check UI
    ↓
User clicks "Publish"
    → API triggers SCORM packager (Node.js)
    → JSZip generates the ZIP with manifest + HTML + assets
    → ZIP stored in Supabase Storage
    → Download link generated
    → Web version deployed to CDN
    → QR code generated
    → Analytics tracking initialized
```

### Database Schema (Simplified)

```
users
  id, email, name, org_name, logo_url, primary_color, accent_color, 
  plan, stripe_customer_id, created_at

courses
  id, user_id, title, description, status (draft/published/archived),
  course_brief (JSON), template_id, created_at, updated_at, published_at

modules
  id, course_id, title, objective, sort_order, created_at

pages
  id, module_id, title, sort_order, created_at

blocks
  id, page_id, type (text/image/callout/quiz/scenario/video/accordion/divider),
  content (JSON), sort_order, created_at

assessments
  id, course_id, title, pass_threshold, sort_order

assessment_questions
  id, assessment_id, question_text, question_type (mcq/tf/multi),
  options (JSON), correct_answer, explanation, sort_order

course_versions
  id, course_id, version_number, snapshot (JSON), created_at

media
  id, user_id, file_url, file_type, alt_text, created_at
```

### Tech Stack Summary

| Layer | Technology | Why |
| --- | --- | --- |
| Frontend | Next.js (React) | AI tools generate React well; SSR for SEO |
| Styling | Tailwind CSS + Shadcn UI | Fast, consistent, AI-friendly |
| Backend | Next.js API Routes | Serverless, no separate server |
| Database | Supabase (PostgreSQL) | Auth + DB + storage + real-time in one |
| AI | Anthropic Claude API (Sonnet) | Best instructional content quality |
| SCORM | JSZip + custom manifest generator | Already validated — 17/17 checks pass |
| Payments | Stripe | Industry standard, well-documented |
| Hosting (MVP) | Vercel | Auto-scaling, generous free tier |
| CDN (published courses) | Vercel Edge / Cloudflare | Fast global delivery for learner-facing content |
| File Storage | Supabase Storage | For uploads, exports, media |
| Analytics | Lightweight custom (Phase 2) | Page views, completion, quiz scores |

---

## The `course.md` Brief — The Course's Memory

Every course has a persistent brief (stored as JSON in the `course_brief` field) that the AI reads at the start of every interaction. This is the equivalent of Replit's `replit.md` — it gives the AI memory across sessions.

**Contents of the course brief:**

```json
{
  "title": "WHMIS Training for Warehouse Workers",
  "audience": {
    "role": "Warehouse workers",
    "level": "Beginner",
    "context": "New hire onboarding, required by law"
  },
  "learning_outcomes": [
    "Identify the four elements of a GHS label",
    "Locate critical information on a Safety Data Sheet",
    "Describe the correct response to a chemical spill"
  ],
  "tone": "conversational",
  "template": "safety",
  "branding": {
    "logo_url": "https://...",
    "primary_color": "#0F4C5C",
    "accent_color": "#E8963E"
  },
  "source_documents": ["whmis-policy.pdf", "emergency-procedures.docx"],
  "decisions": [
    {"date": "2026-04-07", "decision": "User removed Module 4 (Emergency Eyewash) — not applicable to this warehouse"},
    {"date": "2026-04-07", "decision": "User requested Grade 6 reading level for ESL workers"}
  ],
  "constraints": {
    "duration_target": "20-30 minutes",
    "pass_threshold": 80,
    "reading_level": "Grade 6"
  }
}
```

When the user returns to edit the course next week, the AI reads this brief and has full context — it doesn't ask "who is this course for?" again. It knows.

---

## Workflow Summary Table

| Step | User Action | AI Action | Platform Action |
| --- | --- | --- | --- |
| 0. Sign up | Email/Google signup | — | Supabase Auth creates user |
| 1. Describe | Types prompt, optionally uploads docs | — | Stores prompt + files |
| 2. Plan | Reviews/edits outline, outcomes, style | Generates plan from prompt + docs | Stores draft course brief |
| 3. Generate | Watches kanban, previews completed modules | Generates content module by module | Stores content blocks, streams progress |
| 4. Edit | Edits blocks directly or chats with AI | Responds to edit requests, rewrites blocks | Saves edits, creates version snapshots |
| 5. Review | Reads quality report, fixes flagged issues | Validates outcomes coverage, reading level, quiz quality, accessibility | Runs quality checks, renders report |
| 6. Publish | Clicks Publish, downloads SCORM or copies link | — | Generates SCORM ZIP, deploys web version, creates QR code |
| 7. Track | Views analytics dashboard | — | Collects learner data, generates reports |

---

## What Makes This Workflow Different from Competitors

| Workflow element | Project X | Mindsmith | Coursebox |
| --- | --- | --- | --- |
| Primary input | Chat prompt (Replit-style) | Topic + document upload | Topic + document upload |
| Mandatory planning gate | Yes — outcomes + outline approved before generation | No — generates immediately | No — generates immediately |
| Parallel generation with preview | Yes — kanban with live module cards | No — sequential | No — sequential |
| AI quality check before publish | Yes — outcome coverage, quiz validation, accessibility, simulated learner | No | No |
| Self-contained SCORM | Yes — works offline forever | Dynamic hosted (vendor dependency) | Hosted (vendor dependency) |
| Course memory (`course.md`) | Yes — persistent brief across sessions | Partial (workspace-level) | No |
| One-click publish | Yes — auto-selects formats, generates QR | Manual export selection | Manual export selection |

---

**This workflow is ready for your review.** The key decisions to validate:

1. Is the mandatory planning gate (Step 2) the right call, or will some users find it annoying?
2. Are 8 block types enough for MVP, or do we need more?
3. Is the quality check (Step 5) too ambitious for v1?
4. Should the free tier include SCORM export or gate it behind paid?
5. Is the `course.md` brief the right data model for course memory?