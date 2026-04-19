import { db, coursesTable, modulesTable, pagesTable, blocksTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const TEST_EMAILS = new Set([
  "alice@test-courseai.dev",
  "bob@test-courseai.dev",
  "carol@test-courseai.dev",
]);

export async function maybeSeedTestAccount(userId: string, email: string): Promise<void> {
  if (!TEST_EMAILS.has(email.toLowerCase())) return;

  const existing = await db
    .select({ id: coursesTable.id })
    .from(coursesTable)
    .where(eq(coursesTable.userId, userId))
    .limit(1);

  if (existing.length > 0) return;

  const [course] = await db
    .insert(coursesTable)
    .values({
      userId,
      title: "Demo Course — Platform Walkthrough",
      description:
        "A pre-built sample course so you can explore every feature of CourseAI without starting from scratch.",
      status: "draft",
      courseBrief: {
        title: "Demo Course — Platform Walkthrough",
        description: "Explore the block editor, preview mode, analytics, and more.",
        learningOutcomes: [
          "Navigate the block editor to add and reorder content",
          "Preview a course from the learner's perspective",
          "Check analytics after a learner session",
        ],
        recommendedTone: "conversational",
        audience: "Platform testers",
        estimatedDurationMinutes: 10,
      },
      template: "professional",
    })
    .returning();

  const moduleData = [
    {
      title: "Welcome to CourseAI",
      objective: "Orient the learner to the platform features",
      pages: [
        {
          title: "Introduction",
          blocks: [
            {
              type: "heading",
              content: { text: "Welcome to CourseAI", level: 1 },
            },
            {
              type: "text",
              content: {
                text: "This is a demo course pre-loaded into your account so you can immediately test the editor, preview mode, and analytics — no setup needed.\n\nFeel free to edit any block, add new ones, reorder pages, or delete this course entirely when you're done exploring.",
              },
            },
            {
              type: "callout",
              content: {
                text: "Tip: Click any block to edit it in place. Drag the ⠿ handle on the left to reorder blocks.",
                variant: "info",
              },
            },
          ],
        },
        {
          title: "What You Can Test Here",
          blocks: [
            {
              type: "heading",
              content: { text: "Feature checklist", level: 2 },
            },
            {
              type: "text",
              content: {
                text: "Here are the main areas to explore:\n\n• **Block editor** — Edit, add, delete, and drag-and-drop blocks\n• **Preview mode** — Click the Preview button above to see the learner view\n• **Analytics** — Click the Analytics button above to see learner stats\n• **Export** — Use the Export button to download a SCORM 1.2 ZIP\n• **Billing** — Visit the Billing page to test the Stripe subscription flow",
              },
            },
          ],
        },
      ],
    },
    {
      title: "Block Types",
      objective: "Show all supported content block types",
      pages: [
        {
          title: "Text and Media Blocks",
          blocks: [
            {
              type: "heading",
              content: { text: "Text & Media", level: 2 },
            },
            {
              type: "text",
              content: {
                text: "This is a **text block**. It supports basic markdown-style formatting — bold, italic, bullet lists, and line breaks.",
              },
            },
            {
              type: "divider",
              content: {},
            },
            {
              type: "callout",
              content: {
                text: "This is a callout block. Great for tips, warnings, or highlighting important information.",
                variant: "warning",
              },
            },
          ],
        },
        {
          title: "Quiz Block",
          blocks: [
            {
              type: "heading",
              content: { text: "Try a Quiz", level: 2 },
            },
            {
              type: "text",
              content: {
                text: "The quiz block below is fully functional in Preview mode. Answer it there to fire a `quiz_answer` analytics event you can view on the Analytics page.",
              },
            },
            {
              type: "quiz",
              content: {
                question: "Which button opens the learner view of this course?",
                options: ["Generate", "Preview", "Export", "Analytics"],
                correctIndex: 1,
                explanation:
                  "The Preview button (top-right of the editor) opens the course exactly as a learner would see it.",
              },
            },
          ],
        },
      ],
    },
    {
      title: "Wrap-Up",
      objective: "Close the demo and point to next steps",
      pages: [
        {
          title: "Next Steps",
          blocks: [
            {
              type: "heading",
              content: { text: "You're all set!", level: 2 },
            },
            {
              type: "text",
              content: {
                text: "When you're ready to build a real course:\n\n1. Go to your **Dashboard** and click **New Course**\n2. Describe your course topic — the AI will generate a plan\n3. Review and edit the generated content\n4. Share the preview link or export as SCORM",
              },
            },
            {
              type: "callout",
              content: {
                text: "This demo course is yours to keep or delete. It won't count against any course limit.",
                variant: "success",
              },
            },
          ],
        },
      ],
    },
  ];

  for (let mi = 0; mi < moduleData.length; mi++) {
    const md = moduleData[mi];
    const [mod] = await db
      .insert(modulesTable)
      .values({
        courseId: course.id,
        title: md.title,
        objective: md.objective,
        sortOrder: mi,
        status: "done",
      })
      .returning();

    for (let pi = 0; pi < md.pages.length; pi++) {
      const pd = md.pages[pi];
      const [page] = await db
        .insert(pagesTable)
        .values({
          moduleId: mod.id,
          title: pd.title,
          sortOrder: pi,
        })
        .returning();

      for (let bi = 0; bi < pd.blocks.length; bi++) {
        await db.insert(blocksTable).values({
          pageId: page.id,
          type: pd.blocks[bi].type,
          content: pd.blocks[bi].content,
          sortOrder: bi,
        });
      }
    }
  }
}
