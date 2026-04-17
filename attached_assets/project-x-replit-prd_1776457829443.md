# PROJECT X — REPLIT AGENT PRD
## AI-Powered Course Authoring Tool ("Canva for L&D")
### Version: 1.0 | Date: April 17, 2026 | Budget: $80 Replit Credits

---

## INSTRUCTIONS FOR REPLIT AGENT

You are building an AI-powered e-learning course authoring tool. The user is a non-technical founder. Build this as a production-quality MVP using Next.js, Supabase, and the Anthropic Claude API. Deploy on Replit.

**CRITICAL CONSTRAINTS:**
- Budget is ~$80 in Replit credits. Be efficient with checkpoints.
- Use Plan Mode first. Get approval before building.
- Ship a working MVP, not a perfect product. Prioritize the happy path.
- All AI features use Anthropic Claude API (claude-sonnet-4-20250514 model).
- The user will provide their own Anthropic API key as an environment variable.
- Use Supabase for auth, database, and file storage.
- The user will provide Supabase URL and anon key as environment variables.

---

## 1. PRODUCT OVERVIEW

**What it is:** A web app where non-technical users describe a course in plain English, and AI generates a complete, professional, SCORM-exportable e-learning course.

**Who it's for:** HR managers, safety officers, subject-matter experts, and small training companies who need to create workplace training but don't have instructional design skills or expensive authoring tools.

**Core promise:** Describe what you want to teach → AI plans the course → AI generates content → You edit and refine → One-click export to SCORM for your LMS.

**Tech stack:**
- Frontend: Next.js 14+ (App Router), React, Tailwind CSS, shadcn/ui
- Backend: Next.js API Routes (serverless)
- Database: Supabase (PostgreSQL + Auth + Storage)
- AI: Anthropic Claude API (claude-sonnet-4-20250514)
- SCORM: Custom JavaScript packager using JSZip
- Deployment: Replit

---

## 2. ENVIRONMENT VARIABLES REQUIRED

```
ANTHROPIC_API_KEY=sk-ant-...          # User's Anthropic API key
NEXT_PUBLIC_SUPABASE_URL=https://...  # Supabase project URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=...     # Supabase anon/public key
SUPABASE_SERVICE_ROLE_KEY=...         # Supabase service role key (server-side only)
```

---

## 3. DATABASE SCHEMA (Supabase PostgreSQL)

Run these SQL migrations in Supabase:

```sql
-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Users table (extends Supabase auth.users)
CREATE TABLE public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  email TEXT,
  full_name TEXT,
  org_name TEXT,
  logo_url TEXT,
  primary_color TEXT DEFAULT '#0F4C5C',
  accent_color TEXT DEFAULT '#E8963E',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);

-- Courses table
CREATE TABLE public.courses (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT DEFAULT 'draft' CHECK (status IN ('draft', 'planning', 'generating', 'review', 'published', 'archived')),
  course_brief JSONB DEFAULT '{}',
  template TEXT DEFAULT 'professional',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  published_at TIMESTAMPTZ
);

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can CRUD own courses" ON public.courses FOR ALL USING (auth.uid() = user_id);

-- Modules table
CREATE TABLE public.modules (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  objective TEXT,
  sort_order INTEGER DEFAULT 0,
  status TEXT DEFAULT 'queued' CHECK (status IN ('queued', 'generating', 'ready', 'edited')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.modules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can CRUD own modules" ON public.modules FOR ALL
  USING (EXISTS (SELECT 1 FROM public.courses WHERE courses.id = modules.course_id AND courses.user_id = auth.uid()));

-- Pages table
CREATE TABLE public.pages (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  module_id UUID REFERENCES public.modules(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.pages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can CRUD own pages" ON public.pages FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.modules
    JOIN public.courses ON courses.id = modules.course_id
    WHERE modules.id = pages.module_id AND courses.user_id = auth.uid()
  ));

-- Blocks table (the actual content)
CREATE TABLE public.blocks (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  page_id UUID REFERENCES public.pages(id) ON DELETE CASCADE NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('text', 'image', 'callout', 'quiz', 'scenario', 'video', 'accordion', 'divider')),
  content JSONB DEFAULT '{}',
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can CRUD own blocks" ON public.blocks FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.pages
    JOIN public.modules ON modules.id = pages.module_id
    JOIN public.courses ON courses.id = modules.course_id
    WHERE pages.id = blocks.page_id AND courses.user_id = auth.uid()
  ));

-- Course versions (checkpoints)
CREATE TABLE public.course_versions (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  course_id UUID REFERENCES public.courses(id) ON DELETE CASCADE NOT NULL,
  version_number INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.course_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own versions" ON public.course_versions FOR ALL
  USING (EXISTS (SELECT 1 FROM public.courses WHERE courses.id = course_versions.course_id AND courses.user_id = auth.uid()));

-- Function to auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, NEW.raw_user_meta_data->>'full_name');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
```

---

## 4. APPLICATION ROUTES & PAGES

```
/                           → Landing page (marketing + login CTA)
/auth/login                 → Login page (email + Google OAuth)
/auth/signup                → Signup page
/auth/callback              → OAuth callback handler
/dashboard                  → User's courses list (protected)
/create                     → New course creation (chat input — THE core screen)
/course/[id]/plan           → Course plan review & approval (Step 2)
/course/[id]/generate       → Generation progress kanban (Step 3)
/course/[id]/edit           → Block editor with AI chat panel (Step 4)
/course/[id]/review         → Quality check report (Step 5)
/course/[id]/publish        → Publish & export (Step 6)
/preview/[id]               → Learner-facing course preview (public, no auth)
```

---

## 5. DETAILED PAGE SPECIFICATIONS

### 5.1 Landing Page (/)

A simple, clean marketing page. One screen. No scrolling needed for the core message.

**Layout:**
- Top nav: Logo (left), "Log in" button (right)
- Hero section:
  - Headline: "Turn your expertise into professional training courses — in minutes"
  - Subheadline: "Describe what you want to teach. AI builds the course. Export to any LMS."
  - CTA button: "Start Building — Free" → /auth/signup
  - Below CTA: "No credit card required"
- Three feature cards:
  1. "Describe" — icon: chat bubble — "Tell us what to teach in plain English"
  2. "Review" — icon: checklist — "AI creates the plan. You approve."
  3. "Publish" — icon: rocket — "Export SCORM for your LMS, or share a link"
- Footer: "Built for workplace training. SCORM 1.2 compatible."

**Design:** Use Tailwind. Clean white background. Primary color: #0F4C5C (dark teal). Accent: #E8963E (warm orange). Font: Inter or system font stack.

### 5.2 Dashboard (/dashboard)

**Layout:**
- Top nav: Logo (left), user avatar + dropdown (right) with "Settings" and "Log out"
- Main content:
  - Header: "My Courses"
  - "Create New Course" button (prominent, top-right) → /create
  - Grid of course cards, each showing:
    - Course title
    - Status badge (Draft / In Progress / Published)
    - Last edited date
    - Click → goes to appropriate step based on status
  - Empty state (no courses): "You haven't created any courses yet." + "Create your first course" button

### 5.3 Course Creation (/create) — THE CORE SCREEN

This is the most important screen. It's a chat-style interface.

**Layout:**
- Clean, centered layout (max-width 720px)
- Large heading: "What do you want to teach?"
- Subtext: "Describe your course topic, audience, and any requirements."
- Large text input area (textarea, 4-5 rows, auto-expanding) with placeholder: "e.g., Workplace safety orientation for new warehouse employees covering WHMIS, PPE, and emergency procedures..."
- Below the textarea, collapsible "Options" section:
  - Upload documents: file dropzone (accepts PDF, DOCX, PPTX, TXT — max 10MB each, max 3 files)
  - Audience level: radio buttons — Beginner / Intermediate / Advanced (default: Beginner)
  - Course length: radio buttons — Quick (~10 min) / Standard (~25 min) / Comprehensive (~45 min) (default: Standard)
- Below options: "Create Course Plan" button (large, primary)
- Below button: 3 clickable example chips:
  - "Workplace safety orientation for new hires"
  - "GDPR compliance refresher for all staff"
  - "Customer service basics for retail employees"
  - Clicking a chip fills the textarea with that text

**Behavior:**
1. User types prompt and clicks "Create Course Plan"
2. Button shows loading spinner + "Planning your course..."
3. API call to /api/courses/plan (see API section)
4. On success, redirect to /course/[id]/plan

### 5.4 Course Plan Review (/course/[id]/plan) — MANDATORY PLANNING GATE

This is the Step 2 screen where the user approves the AI's plan before any content generates.

**Layout — four sections stacked vertically:**

**Section A: Course Brief (editable)**
- Course title — inline editable text field
- Target audience — inline editable text field
- Estimated duration — shown as badge (e.g., "~25 minutes")
- Difficulty level — shown as badge

**Section B: Learning Outcomes**
- Ordered list of 3-6 outcomes, each with:
  - Outcome text (editable inline on click)
  - Delete (X) button
  - Drag handle for reordering
- "+ Add learning outcome" button at bottom

**Section C: Module & Page Outline**
- Nested list showing modules and pages:
  ```
  Module 1: Introduction to WHMIS
    ├── Page 1.1: What is WHMIS and why it matters
    ├── Page 1.2: Your responsibilities under WHMIS
  Module 2: GHS Labels
    ├── Page 2.1: The 6 elements of a GHS label
    ├── Page 2.2: Pictograms and what they mean
    ├── Page 2.3: Practice — identify the hazards
  Module 3: Safety Data Sheets
    ├── ...
  Final Assessment: Knowledge Check (5-10 questions, 80% pass)
  ```
- Each module: editable title, delete button, drag handle
- Each page: editable title, delete button
- "+ Add module" button
- "+ Add page" under each module

**Section D: Style & Tone (radio card selector)**
Four cards to choose from:
1. **Professional** — "Clean, formal, corporate" — DEFAULT selected
2. **Conversational** — "Friendly, uses 'you' language"
3. **Scenario-Based** — "Story-driven, situational"
4. **Technical** — "Dense, detailed, reference-style"

**Bottom bar (sticky):**
- "Approve & Build Course" button (primary, green) — triggers generation
- "Refine with AI" button (secondary) — opens a chat dialog to modify the plan (e.g., "Add a module on emergency eyewash stations" → AI modifies the plan → page refreshes)

**Behavior:**
1. User reviews and edits the plan
2. Clicks "Approve & Build Course"
3. API call to /api/courses/[id]/generate
4. Redirect to /course/[id]/generate

### 5.5 Generation Progress (/course/[id]/generate)

Shows a kanban-style progress board.

**Layout:**
- Three columns: **Queued** | **Generating** | **Ready for Review**
- Each module is a card showing:
  - Module title
  - Number of pages
  - Status icon (clock / spinner / green check)
- As each module completes, its card animates from Generating → Ready for Review
- Clicking a completed module card opens a read-only preview
- Uses Supabase real-time subscriptions to update status

**Bottom:**
- When all modules are "Ready for Review":
  - "Continue to Editor" button appears (primary)
  - Clicking → /course/[id]/edit

**Backend behavior:**
- The API generates modules sequentially (one at a time to manage API costs)
- Each module generation: 1 API call to Claude, creating all pages and blocks
- Module status updates in real-time via Supabase

### 5.6 Block Editor (/course/[id]/edit) — MAIN EDITING INTERFACE

This is the Canva-equivalent editing experience.

**Layout — three panels:**

**Left sidebar (250px, collapsible):**
- Module/page navigation tree
- Click any page to navigate to it
- Drag modules to reorder
- "+ Add module" and "+ Add page" buttons

**Center panel (main content area):**
- Top breadcrumb: Course Title > Module Name > Page Name
- WYSIWYG block editor displaying the current page's blocks
- Each block renders according to its type (see Block Types below)
- Each block has a subtle hover toolbar:
  - Drag handle (⠿)
  - AI wand button (✨) — opens AI assist menu
  - Three-dot menu (⋯) — Delete, Duplicate, Move up/down
- Between blocks: a "+" insertion line to add new blocks
- Clicking "+" shows a block type picker: Text, Image, Callout, Quiz, Scenario, Video, Accordion, Divider

**Right sidebar (320px, collapsible, default closed):**
- "AI Assistant" chat panel
- Chat input at bottom: "Ask AI to modify your course..."
- Example suggestions: "Add a quiz about this topic" / "Make this section shorter" / "Add a scenario about slip hazards"
- Messages render in a chat-bubble UI
- AI responses can include "Apply change" buttons that modify blocks in the editor

**Top bar:**
- Course title (editable)
- "Preview" button (eye icon) → opens /preview/[id] in new tab
- "Review & Publish" button → /course/[id]/review
- Auto-save indicator: "All changes saved" / "Saving..."

### 5.7 Block Types — Content JSON Structures

Each block has a `type` and `content` (JSONB). Here are the structures:

```typescript
// TEXT block
{
  type: "text",
  content: {
    html: "<h2>Section Title</h2><p>Body text with <strong>bold</strong> and <em>italic</em>.</p>"
  }
}

// IMAGE block
{
  type: "image",
  content: {
    url: "https://...",
    alt: "Description of image for accessibility",
    caption: "Optional caption text"
  }
}

// CALLOUT block
{
  type: "callout",
  content: {
    variant: "info" | "warning" | "tip" | "important",
    title: "Key Point",
    body: "The main takeaway text here."
  }
}

// QUIZ block
{
  type: "quiz",
  content: {
    question: "What are the four elements of a GHS label?",
    type: "multiple_choice",  // or "true_false" or "select_multiple"
    options: [
      { text: "Product identifier, signal word, pictogram, hazard statement", correct: true },
      { text: "Color, shape, size, weight", correct: false },
      { text: "Name, date, location, time", correct: false },
      { text: "Brand, price, quantity, description", correct: false }
    ],
    explanation: "GHS labels must include a product identifier, signal word, hazard pictogram(s), and hazard statement(s)."
  }
}

// SCENARIO block
{
  type: "scenario",
  content: {
    situation: "You notice a coworker not wearing their safety goggles while operating the grinder.",
    question: "What should you do?",
    options: [
      { text: "Remind them to put on their goggles", feedback: "Correct! Always speak up for safety.", correct: true },
      { text: "Ignore it — it's not your responsibility", feedback: "Incorrect. Everyone has a duty to maintain a safe workplace.", correct: false },
      { text: "Report them to HR immediately", feedback: "While reporting may be needed, the first step is a direct, friendly reminder.", correct: false }
    ]
  }
}

// VIDEO block
{
  type: "video",
  content: {
    url: "https://www.youtube.com/embed/...",
    title: "Video title"
  }
}

// ACCORDION block
{
  type: "accordion",
  content: {
    items: [
      { title: "What is WHMIS?", body: "WHMIS stands for..." },
      { title: "Who does WHMIS apply to?", body: "WHMIS applies to..." }
    ]
  }
}

// DIVIDER block
{
  type: "divider",
  content: {}
}
```

### 5.8 Quality Review (/course/[id]/review)

Shows an AI-generated quality report.

**Layout:**
- "Course Health Check" heading
- List of checks, each with ✅ pass, ⚠️ warning, or ❌ fail icon:
  - Learning outcome coverage: maps each outcome to pages that teach it
  - Reading level score (Flesch-Kincaid grade)
  - Quiz coverage: do quiz questions test all outcomes?
  - Image alt text: do all images have alt text?
  - Estimated completion time vs. target
- For warnings: "Fix with AI" button (triggers AI to auto-fix) + "Ignore" button
- Bottom: "Ready to Publish" button (only enabled when no ❌ critical issues)

### 5.9 Publish (/course/[id]/publish)

**Layout:**
- "Publish Your Course" heading
- Two export cards side by side:
  1. **SCORM Package** — "Download for your LMS" — "Download .zip" button
  2. **Share Link** — "Share directly" — shows URL + "Copy Link" button + QR code
- Below: "Back to Editor" link

**SCORM Export behavior:**
1. User clicks "Download .zip"
2. API call to /api/courses/[id]/export-scorm
3. Server generates SCORM 1.2 package (see SCORM section)
4. Browser downloads the .zip file

### 5.10 Learner Preview (/preview/[id])

A public, non-authenticated page that renders the course as a learner would see it.

**Layout:**
- Clean, mobile-responsive layout
- Course title at top
- Module navigation sidebar (collapsible on mobile)
- Content area renders blocks in read-only mode
- Quiz blocks are interactive (selectable options, show feedback on submit)
- Scenario blocks are interactive (selectable options, show feedback)
- Progress bar at top showing completion percentage
- "Next" / "Previous" navigation buttons at bottom of each page

---

## 6. API ROUTES

### 6.1 POST /api/courses/plan

Creates a new course and generates the plan using Claude.

**Request body:**
```json
{
  "prompt": "Workplace safety orientation for new warehouse employees...",
  "audience_level": "beginner",
  "course_length": "standard",
  "uploaded_files": [] // base64 encoded file contents (optional)
}
```

**Claude System Prompt for Planning:**
```
You are an expert instructional designer. The user wants to create a workplace training course. Based on their description, generate a course plan.

Return ONLY valid JSON with this exact structure:
{
  "title": "Course Title",
  "description": "Brief course description",
  "audience": {
    "role": "Target role description",
    "level": "beginner|intermediate|advanced",
    "context": "Why they need this training"
  },
  "estimated_duration_minutes": 25,
  "learning_outcomes": [
    "Outcome 1 using Bloom's taxonomy action verbs (identify, describe, explain, demonstrate, evaluate)",
    "Outcome 2...",
    "Outcome 3..."
  ],
  "modules": [
    {
      "title": "Module 1: Title",
      "objective": "What this module teaches",
      "pages": [
        { "title": "Page title", "description": "Brief description of content" }
      ]
    }
  ],
  "assessment": {
    "title": "Final Assessment",
    "question_count": 10,
    "pass_threshold": 80,
    "description": "Knowledge check covering all learning outcomes"
  },
  "recommended_tone": "professional|conversational|scenario_based|technical"
}

Guidelines:
- Generate 3-6 learning outcomes using Bloom's taxonomy verbs
- Create 3-5 modules with 2-4 pages each
- Each module should map to at least one learning outcome
- Include a mix of content types: explanatory text, key points, scenarios, and assessments
- For "quick" courses: 2-3 modules, 2 pages each
- For "standard" courses: 3-4 modules, 3 pages each
- For "comprehensive" courses: 4-6 modules, 3-4 pages each
- The final module should always be an assessment/knowledge check
```

**Response:** Creates course, modules, and pages in Supabase. Returns course ID.

### 6.2 POST /api/courses/[id]/generate

Generates content for all modules. Processes modules sequentially.

**For each module, Claude System Prompt:**
```
You are an expert instructional designer creating course content. Generate the complete content for one module of a course.

COURSE BRIEF:
{course_brief JSON}

MODULE TO GENERATE:
Title: {module.title}
Objective: {module.objective}
Pages: {list of page titles}

For each page, generate an array of content blocks. Use these block types:
- "text": For instructional content. Use HTML with h2, h3, p, strong, em, ul, ol tags.
- "callout": For key points, warnings, tips. Variants: "info", "warning", "tip", "important".
- "quiz": For knowledge checks. Include question, type (multiple_choice/true_false), options with correct flags, and explanation.
- "scenario": For situational practice. Include situation, question, and options with feedback.
- "accordion": For supplementary/reference content that can be expanded.
- "divider": To visually separate sections.

Return ONLY valid JSON:
{
  "pages": [
    {
      "title": "Page Title",
      "blocks": [
        { "type": "text", "content": { "html": "<h2>...</h2><p>...</p>" } },
        { "type": "callout", "content": { "variant": "tip", "title": "...", "body": "..." } },
        { "type": "quiz", "content": { ... } }
      ]
    }
  ]
}

Guidelines:
- Each page should have 3-6 blocks
- Start each page with a text block introducing the topic
- Include at least one callout per page highlighting a key point
- Include at least one interactive element (quiz or scenario) per module
- Write at a {audience_level} reading level
- Use a {tone} tone
- Content should directly support these learning outcomes: {outcomes}
- Be specific and practical — use real-world examples relevant to the workplace
- For quiz questions: always include 4 options for multiple choice, with exactly one correct answer
- Every quiz must include an explanation shown after answering
```

**Response:** Updates modules and blocks in Supabase. Updates module status to 'ready'.

### 6.3 POST /api/courses/[id]/ai-edit

Handles AI chat panel requests in the editor.

**Request body:**
```json
{
  "message": "Add a scenario about slip hazards to Module 2",
  "context": {
    "current_page_id": "...",
    "current_module_id": "..."
  }
}
```

**Claude processes the request and returns instructions to modify blocks (add, edit, delete).**

### 6.4 POST /api/courses/[id]/review

Runs the quality check.

**Claude System Prompt:**
```
You are a course quality reviewer. Analyze this course and produce a quality report.

COURSE BRIEF: {course_brief}
LEARNING OUTCOMES: {outcomes}
FULL COURSE CONTENT: {all blocks as JSON}

Return ONLY valid JSON:
{
  "checks": [
    {
      "name": "Learning Outcome Coverage",
      "status": "pass|warning|fail",
      "details": "Each outcome is covered in at least one module.",
      "items": [
        { "outcome": "Outcome text", "covered_in": ["Module 1, Page 1.2", "Module 2, Page 2.1"], "status": "pass" }
      ]
    },
    {
      "name": "Assessment Quality",
      "status": "pass|warning|fail",
      "details": "Quiz questions test material covered in the course.",
      "items": [
        { "question": "Question text", "tests_outcome": "Outcome 1", "status": "pass" }
      ]
    },
    {
      "name": "Content Completeness",
      "status": "pass|warning|fail",
      "details": "All pages have substantive content.",
      "items": []
    },
    {
      "name": "Reading Level",
      "status": "pass|warning|fail",
      "details": "Estimated reading level: Grade 8",
      "score": "Grade 8"
    },
    {
      "name": "Accessibility",
      "status": "pass|warning|fail",
      "details": "All images have alt text.",
      "items": []
    }
  ],
  "estimated_duration_minutes": 22,
  "overall_status": "ready|needs_attention|critical_issues",
  "summary": "Brief summary of the review."
}
```

### 6.5 GET /api/courses/[id]/export-scorm

Generates and returns a SCORM 1.2 compliant ZIP file.

**SCORM Package Structure:**
```
course-name.zip
├── imsmanifest.xml
├── adlcp_rootv1p2.xsd
├── ims_xml.xsd
├── imscp_rootv1p1p2.xsd
├── imsmd_rootv1p2p1.xsd
├── index.html          (main course player)
├── scorm-api.js        (SCORM 1.2 API adapter)
├── styles.css          (course styling)
└── content.json        (all course content as JSON)
```

**imsmanifest.xml template:**
```xml
<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="ProjectX_{courseId}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd
    http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="org_1">
    <organization identifier="org_1">
      <title>{courseTitle}</title>
      {items - one per module/page}
    </organization>
  </organizations>
  <resources>
    <resource identifier="res_1" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
      <file href="scorm-api.js"/>
      <file href="styles.css"/>
      <file href="content.json"/>
    </resource>
  </resources>
</manifest>
```

**scorm-api.js (SCORM 1.2 API adapter):**
```javascript
// This script finds the SCORM API in the parent/opener window
// and provides wrapper functions for communication

var API = null;

function findAPI(win) {
  var tries = 0;
  while (win.API == null && win.parent != null && win.parent != win) {
    tries++;
    if (tries > 10) return null;
    win = win.parent;
  }
  return win.API;
}

function initSCORM() {
  API = findAPI(window);
  if (API == null && window.opener) {
    API = findAPI(window.opener);
  }
  if (API) {
    API.LMSInitialize("");
    API.LMSSetValue("cmi.core.lesson_status", "incomplete");
  }
}

function setSCORMComplete() {
  if (API) {
    API.LMSSetValue("cmi.core.lesson_status", "completed");
    API.LMSSetValue("cmi.core.score.raw", "100");
    API.LMSSetValue("cmi.core.score.min", "0");
    API.LMSSetValue("cmi.core.score.max", "100");
    API.LMSCommit("");
  }
}

function setSCORMScore(score) {
  if (API) {
    API.LMSSetValue("cmi.core.score.raw", String(score));
    API.LMSSetValue("cmi.core.score.min", "0");
    API.LMSSetValue("cmi.core.score.max", "100");
    if (score >= {passThreshold}) {
      API.LMSSetValue("cmi.core.lesson_status", "passed");
    } else {
      API.LMSSetValue("cmi.core.lesson_status", "failed");
    }
    API.LMSCommit("");
  }
}

function setSCORMBookmark(location) {
  if (API) {
    API.LMSSetValue("cmi.core.lesson_location", location);
    API.LMSCommit("");
  }
}

function getSCORMBookmark() {
  if (API) {
    return API.LMSGetValue("cmi.core.lesson_location");
  }
  return "";
}

function exitSCORM() {
  if (API) {
    API.LMSFinish("");
  }
}

window.addEventListener('load', initSCORM);
window.addEventListener('beforeunload', exitSCORM);
```

**index.html:** A self-contained single-page app that reads content.json and renders the course with navigation. Uses vanilla JavaScript and CSS — no framework dependencies. Must:
- Render all block types (text, callout, quiz, scenario, accordion, divider)
- Handle quiz interactivity (select answer → show feedback → track score)
- Navigate between pages with Next/Previous buttons
- Track progress and show completion percentage
- Call SCORM API functions for score reporting and bookmarking
- Apply the course's branding colors
- Be mobile-responsive

---

## 7. COMPONENT ARCHITECTURE

```
src/
├── app/
│   ├── layout.tsx              (root layout with Supabase provider)
│   ├── page.tsx                (landing page)
│   ├── auth/
│   │   ├── login/page.tsx
│   │   ├── signup/page.tsx
│   │   └── callback/route.ts
│   ├── dashboard/page.tsx
│   ├── create/page.tsx         (course creation chat input)
│   ├── course/[id]/
│   │   ├── plan/page.tsx       (plan review)
│   │   ├── generate/page.tsx   (generation progress)
│   │   ├── edit/page.tsx       (block editor)
│   │   ├── review/page.tsx     (quality check)
│   │   └── publish/page.tsx    (export & share)
│   ├── preview/[id]/page.tsx   (learner preview)
│   └── api/
│       └── courses/
│           ├── plan/route.ts
│           ├── [id]/
│           │   ├── generate/route.ts
│           │   ├── ai-edit/route.ts
│           │   ├── review/route.ts
│           │   └── export-scorm/route.ts
├── components/
│   ├── ui/                     (shadcn components)
│   ├── blocks/
│   │   ├── TextBlock.tsx
│   │   ├── CalloutBlock.tsx
│   │   ├── QuizBlock.tsx
│   │   ├── ScenarioBlock.tsx
│   │   ├── AccordionBlock.tsx
│   │   ├── ImageBlock.tsx
│   │   ├── VideoBlock.tsx
│   │   ├── DividerBlock.tsx
│   │   └── BlockRenderer.tsx   (renders any block by type)
│   ├── editor/
│   │   ├── BlockEditor.tsx     (main editing surface)
│   │   ├── ModuleSidebar.tsx   (left nav)
│   │   ├── AIChatPanel.tsx     (right panel)
│   │   └── BlockToolbar.tsx    (hover actions)
│   ├── course/
│   │   ├── PlanView.tsx
│   │   ├── GenerationKanban.tsx
│   │   ├── QualityReport.tsx
│   │   └── PublishPanel.tsx
│   └── layout/
│       ├── Navbar.tsx
│       └── AuthGuard.tsx
├── lib/
│   ├── supabase/
│   │   ├── client.ts           (browser client)
│   │   └── server.ts           (server client)
│   ├── claude.ts               (Anthropic API wrapper)
│   ├── scorm-packager.ts       (SCORM ZIP generator)
│   └── prompts.ts              (all Claude system prompts)
└── types/
    └── index.ts                (TypeScript types)
```

---

## 8. PRIORITY ORDER FOR BUILDING

Build in this exact order. Stop if credits run low.

### Phase 1: Foundation (MUST HAVE — build first)
1. Next.js project setup with Tailwind + shadcn/ui
2. Supabase integration (auth, database client)
3. Auth flow (signup, login, logout, protected routes)
4. Landing page
5. Dashboard page (list courses, empty state)

### Phase 2: Core Flow (MUST HAVE — build second)
6. /create page (chat input + options)
7. POST /api/courses/plan (Claude integration for planning)
8. /course/[id]/plan page (plan review UI with editable outline)
9. POST /api/courses/[id]/generate (Claude content generation)
10. /course/[id]/generate page (progress kanban)

### Phase 3: Editor (MUST HAVE — build third)
11. Block renderer components (all 8 types)
12. /course/[id]/edit page (block editor with sidebar navigation)
13. Basic block editing (edit text, reorder, delete, add)
14. Auto-save to Supabase

### Phase 4: Publish (MUST HAVE — build fourth)
15. /preview/[id] page (learner-facing course view)
16. SCORM packager (generates ZIP with manifest + player)
17. /course/[id]/publish page (download SCORM + copy share link)

### Phase 5: Polish (NICE TO HAVE — only if credits remain)
18. AI chat panel in editor
19. Quality review page
20. QR code generation
21. Version history / checkpoints
22. Drag-and-drop reordering in plan and editor

---

## 9. DESIGN SYSTEM

**Colors:**
- Primary: #0F4C5C (dark teal)
- Primary hover: #0D3D4A
- Accent: #E8963E (warm orange)
- Accent hover: #D4862E
- Success: #22C55E (green)
- Warning: #F59E0B (amber)
- Error: #EF4444 (red)
- Background: #FFFFFF
- Surface: #F8FAFC
- Text primary: #0F172A
- Text secondary: #64748B
- Border: #E2E8F0

**Typography:**
- Font: Inter (Google Fonts) or system font stack
- Headings: font-semibold
- Body: font-normal, text-base (16px)
- Small: text-sm (14px)

**Spacing:** Use Tailwind's default spacing scale (4px base)

**Border radius:** rounded-lg (8px) for cards, rounded-md (6px) for inputs, rounded-full for badges

**Shadows:** shadow-sm for cards, shadow-md for modals/dropdowns

---

## 10. ACCEPTANCE CRITERIA (Definition of Done)

The MVP is "done" when a user can:

1. ✅ Sign up with email and log in
2. ✅ Type a course description and submit
3. ✅ See an AI-generated course plan with outcomes and outline
4. ✅ Edit the plan (rename modules, add/remove pages, change title)
5. ✅ Approve the plan and watch content generate
6. ✅ See all generated content in a block editor
7. ✅ Edit text blocks inline
8. ✅ Preview the course as a learner would see it
9. ✅ Download a SCORM 1.2 ZIP package
10. ✅ Upload that SCORM package to SCORM Cloud or Moodle and have it work

---

## 11. WHAT TO SKIP FOR MVP

Do NOT build these in the MVP:
- Google OAuth (email/password only is fine)
- File uploads (document-to-course — too complex for v1)
- AI chat panel in editor (just build inline editing)
- Quality review page (ship without automated review)
- Analytics dashboard
- Version history / checkpoints
- Drag-and-drop (use up/down buttons instead)
- User settings / profile page
- Pricing / payment / Stripe integration
- Image generation or stock photo search
- Video block rendering (placeholder only)
- Mobile app
- Multi-user / team features
- Custom domain for shared courses

Focus on the core loop: **Describe → Plan → Generate → Edit → Export SCORM**.

---

## END OF PRD

**Replit Agent: Start with Plan Mode. Show me the plan before building anything. Prioritize the core loop (describe → plan → generate → edit → SCORM export). Build iteratively — get auth + database working first, then add the AI integration, then the editor, then SCORM export. Deploy after each major milestone so we can test.**
