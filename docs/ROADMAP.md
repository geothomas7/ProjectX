# Project X — Roadmap & Change Tracking

This document is the single source of truth for what's decided, what's being built, what's queued, and why. It draws from the PRD, the end-to-end product workflow, the competitive deep dive, and the Replit-philosophy distillation listed in **Cross-references** below.

Last updated: 2026-04-17

---

## Status legend

The user-facing display names for work items, mapped roughly to internal lifecycle states:

| Display name | Meaning |
|---|---|
| **Drafts** | Proposed but not yet approved by the user. |
| **Active** | Currently being implemented. |
| **Ready** | Accepted and queued, not yet started. |
| **Merged** | Implementation complete and merged into the main app. |
| **Archived** | Cancelled, deferred indefinitely, or superseded. |

---

## Now (in flight)

Tasks currently being worked on.

- **Block Editor: View & Edit Content** — Three-panel editor with module navigation, block canvas, and inline editing for all 8 block types. Plan: [`.local/tasks/phase3-editor.md`](../.local/tasks/phase3-editor.md)
- **Publish: SCORM Export & Share Link** — Server-side SCORM 1.2 packager (JSZip), self-contained learner player, and the publish UI. Plan: [`.local/tasks/phase4-publish.md`](../.local/tasks/phase4-publish.md)

## Next (queued)

Accepted tasks, not yet started.

- **Add the Anthropic API key so AI course generation works** — One-time secret setup so the planning and generation routes can call Claude. (No plan file yet — single-step setup task.)
- **PRD refinements: Replit-philosophy alignment** — Tighten the PRD so each surface mirrors a Replit pattern (chat-input home, mandatory plan gate, checkpoints, self-test, one-click publish, parallel sub-agents, `course.md` brief). Plan: [`.local/tasks/prd-refinements-replit-alignment.md`](../.local/tasks/prd-refinements-replit-alignment.md)
- **Learner mobile app (Expo)** — Companion mobile app for learners to consume published courses. Plan: [`.local/tasks/learner-mobile-app.md`](../.local/tasks/learner-mobile-app.md)
- **MCP server for Project X** — Expose course primitives (create_learning_objective, draft_lesson, generate_assessment_item, etc.) over MCP so external agents can author courses. Plan: [`.local/tasks/mcp-server.md`](../.local/tasks/mcp-server.md)

## Drafts (proposed)

Pending user approval.

- _(none right now — propose new drafts here before they move to Ready)_

## Phase 2 candidates not yet scoped

Pulled from the competitive white-space list. None of these are committed; they are the candidate pool for what we build after the MVP loop is solid.

- AI translation of courses into 30–100+ languages.
- AI image generation inside content blocks.
- AI TTS narration (ElevenLabs-class voice).
- Certificates auto-generation on course completion.
- Real-time co-editing (Google-Docs-style multi-author).
- Behavioural drop-off analytics for published courses.
- Compliance starter packs (OSHA / GDPR / HIPAA pre-loaded templates).
- Articulate Rise SCORM import and conversion.
- Multi-locale SCORM bundles (single ZIP, in-course language switcher).
- Public REST API + webhooks (with Zapier).
- cmi5 / xAPI support alongside SCORM 1.2.
- WCAG 2.2 AA certified accessibility + published VPAT.

## Decisions log

Dated decisions with the source doc that justified them.

| Date | Decision | Source |
|---|---|---|
| 2026-04-17 | Plan-gate before any content generation is mandatory; nothing generates until the user approves the outline. | Workflow doc Step 2 + Replit doc "Plan Mode is mandatory for non-trivial builds" |
| 2026-04-17 | The home screen is a chat input, not a template gallery. Templates are secondary. | Workflow doc Step 0 + Replit doc "The home screen is a chat input, not a template gallery" |
| 2026-04-17 | Use Anthropic Claude (`claude-sonnet-4-20250514`) for planning, generation, editor co-pilot, and quality checks. No fine-tuning; invest in scaffolding. | PRD §1 + Replit doc "abandoned fine-tuning for scaffolding" |
| 2026-04-17 | Tech stack is React + Vite frontend, Express API server, Supabase (Postgres + Auth + Storage), JSZip for SCORM. | PRD §1 |
| 2026-04-17 | SCORM exports are static, fully self-contained ZIPs (assets bundled, no external dependencies). Dynamic/hosted SCORM is a Phase 2 candidate. | Competitive doc "asset-complete static ZIPs" + PRD §6.5 |
| 2026-04-17 | Each course carries a persistent `course_brief` JSON (the equivalent of `replit.md`) that the AI reads every session. | Workflow doc "course.md brief" + Replit doc "persistent `course.md` editorial brief" |
| 2026-04-17 | Block type set for MVP is fixed at 8: text, image, callout, quiz, scenario, video, accordion, divider. | PRD §5.7 |
| 2026-04-17 | Generation runs sequentially per module for the MVP (parallel sub-agent kanban is a later refinement). | PRD §5.5 |
| 2026-04-17 | Email/password auth only for MVP; Google OAuth deferred. | Phase 1 plan "Out of scope" |
| 2026-04-17 | Quality review (`/course/[id]/review`) and QR-code share are out of scope for the publish phase. | Phase 4 plan "Out of scope" |

## Out of scope (now)

Items intentionally deferred. These are not "no" forever — they are "not in the current MVP loop."

- Author-side mobile app (only the learner mobile app is queued).
- Multi-tenant MCP keys, team workspaces, or per-org agent isolation.
- Advanced SCORM editions (SCORM 2004, cmi5, xAPI).
- Real-time multi-author co-editing.
- Custom domains for shared/published courses.
- AI avatar video generation.
- Stripe billing, dual-meter pricing, or any paid tiers.
- Quality review page and AI-driven course health checks.
- Drag-and-drop block reordering inside the editor (use up/down buttons).
- File upload / document parsing as input to the planner.
- Real-time Supabase subscriptions on the generation page (polling is fine).

## Cross-references to research docs

The three (four files) source documents that inform every decision above. Path is relative to the repo root.

- [`attached_assets/project-x-replit-prd_1776457829443.md`](../attached_assets/project-x-replit-prd_1776457829443.md) — The original PRD. Defines the product, the tech stack, the database schema, and the per-page specifications used as the implementation contract.
- [`attached_assets/11_Product_Workflow_—_End-to-End_(4_Views)_345d7e7f8cce813b9793_1776459203893.md`](../attached_assets/11_Product_Workflow_—_End-to-End_(4_Views)_345d7e7f8cce813b9793_1776459203893.md) — The product workflow doc. Walks the end-to-end flow from four perspectives (user, AI, platform, backend) and is the source for the plan-gate and the `course.md` brief decisions.
- [`attached_assets/compass_artifact_wf-00a40fac-035b-4617-ad5d-310b380dcebb_text_m_1776459396019.md`](../attached_assets/compass_artifact_wf-00a40fac-035b-4617-ad5d-310b380dcebb_text_m_1776459396019.md) — Competitive deep dive on sub-$500/year AI-SCORM authoring tools. Source for the Phase 2 white-space candidate list.
- [`attached_assets/compass_artifact_wf-7fdc8475-797e-47ee-9a77-dcf418c1b513_text_m_1776459396020.md`](../attached_assets/compass_artifact_wf-7fdc8475-797e-47ee-9a77-dcf418c1b513_text_m_1776459396020.md) — Replit-philosophy distillation. Source for the chat-as-home, mandatory-plan, checkpoint, self-test, and one-click-publish patterns the product is designed around.
