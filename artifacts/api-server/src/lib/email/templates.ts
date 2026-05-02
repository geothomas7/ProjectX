/**
 * Five hand-rolled HTML email templates (Task #47). Per the task scope
 * we deliberately keep these as plain template literals (no React Email
 * or MJML) — every email here is one column, one CTA, no dark-mode
 * variants. If product later wants richer emails we can swap to an MDX
 * pipeline without touching the trigger sites.
 *
 * Each template exports a `subject` string and an `html` body. Plain
 * inline styles only — most clients (Gmail, Outlook) silently strip
 * <style> blocks.
 */

export type TemplateId =
  | "welcome"
  | "waitlist_confirmation"
  | "waitlist_admitted"
  | "course_generation_complete"
  | "payment_confirmation"
  | "test";

export type TemplateData = Record<string, unknown>;

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const PRIMARY = "#2B4B6F";
const ACCENT = "#C47A2E";
const BG = "#F7F5F1";
const TEXT = "#1B1B1B";
const MUTED = "#6B6B6B";

function shell(opts: {
  preheader?: string;
  heading: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footer?: string;
}): string {
  const { preheader = "", heading, bodyHtml, ctaLabel, ctaUrl, footer } = opts;
  const cta =
    ctaLabel && ctaUrl
      ? `
        <p style="margin:32px 0 8px;">
          <a href="${escapeAttr(ctaUrl)}"
             style="background:${ACCENT};color:#ffffff;text-decoration:none;
                    padding:12px 22px;border-radius:6px;font-weight:600;
                    display:inline-block;">${escape(ctaLabel)}</a>
        </p>`
      : "";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escape(heading)}</title>
  </head>
  <body style="margin:0;padding:0;background:${BG};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:${TEXT};">
    <span style="display:none;visibility:hidden;opacity:0;color:transparent;height:0;width:0;">
      ${escape(preheader)}
    </span>
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%"
           style="background:${BG};padding:32px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" cellpadding="0" cellspacing="0" width="560"
                 style="max-width:560px;background:#ffffff;border-radius:10px;
                        padding:32px;border:1px solid #E6E1D8;">
            <tr>
              <td>
                <p style="margin:0 0 24px;font-weight:700;letter-spacing:0.04em;
                          color:${PRIMARY};font-size:14px;">CourseAI</p>
                <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;
                           color:${TEXT};">${escape(heading)}</h1>
                <div style="font-size:15px;line-height:1.55;color:${TEXT};">
                  ${bodyHtml}
                </div>
                ${cta}
                <hr style="border:none;border-top:1px solid #E6E1D8;margin:32px 0 16px;" />
                <p style="margin:0;font-size:12px;color:${MUTED};">
                  ${escape(footer || "You are receiving this because of activity on your CourseAI account.")}
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function escape(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
function escapeAttr(s: string): string {
  return escape(s).replace(/"/g, "&quot;");
}

/**
 * Strips tags for a plain-text fallback. Keeps inbox previews readable
 * for clients that prefer text/plain (e.g. Apple Mail Watch).
 */
function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compose(opts: {
  subject: string;
  preheader?: string;
  heading: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footer?: string;
}): RenderedEmail {
  const html = shell(opts);
  return { subject: opts.subject, html, text: htmlToText(html) };
}

const APP_URL =
  process.env.APP_BASE_URL ||
  (process.env.REPLIT_DOMAINS
    ? `https://${process.env.REPLIT_DOMAINS.split(",")[0]}`
    : "https://courseai.app");

// ---------- Templates ---------------------------------------------------

export function renderWelcome(data: TemplateData): RenderedEmail {
  const name = String(data.fullName || "there");
  return compose({
    subject: "Welcome to CourseAI",
    preheader: "Your account is ready — let's build your first course.",
    heading: `Welcome aboard, ${name}.`,
    bodyHtml: `
      <p>Thanks for signing up. CourseAI turns a short prompt into a fully
         structured, SCORM-ready course in minutes.</p>
      <p>To get started, click below and tell us what you'd like to teach.
         We'll draft an outline, you refine it in chat, and we generate the
         content from there.</p>
    `,
    ctaLabel: "Open your dashboard",
    ctaUrl: `${APP_URL}/dashboard`,
  });
}

export function renderWaitlistConfirmation(data: TemplateData): RenderedEmail {
  const name = String(data.fullName || "there");
  return compose({
    subject: "You're on the CourseAI waitlist",
    preheader: "We received your request — we'll be in touch soon.",
    heading: `You're on the list, ${name}.`,
    bodyHtml: `
      <p>Thanks for your interest in CourseAI. We're admitting new accounts
         in small batches so we can give every team a high-touch onboarding.</p>
      <p>You'll get a follow-up email from us as soon as a spot opens. In the
         meantime, feel free to reply to this email with any context about
         what you're hoping to build — it helps us prioritise.</p>
    `,
    footer:
      "You are receiving this because you signed up for the CourseAI waitlist.",
  });
}

export function renderWaitlistAdmitted(data: TemplateData): RenderedEmail {
  const name = String(data.fullName || "there");
  return compose({
    subject: "Your CourseAI account is ready",
    preheader: "You've been admitted off the waitlist — here's how to sign in.",
    heading: `You're in, ${name}.`,
    bodyHtml: `
      <p>Good news — a spot just opened up on CourseAI and we've created an
         account for you. Sign in with the email address you used to join the
         waitlist (you'll set a password on first sign-in).</p>
      <p>If you have any trouble, just reply to this email and we'll help out.</p>
    `,
    ctaLabel: "Sign in to CourseAI",
    ctaUrl: `${APP_URL}/sign-in`,
  });
}

export function renderCourseGenerationComplete(data: TemplateData): RenderedEmail {
  const courseTitle = String(data.courseTitle || "Your course");
  const courseId = String(data.courseId || "");
  const url = courseId
    ? `${APP_URL}/courses/${courseId}/editor`
    : `${APP_URL}/dashboard`;
  return compose({
    subject: `"${courseTitle}" is ready to review`,
    preheader: "Your course finished generating and is waiting in your dashboard.",
    heading: `"${courseTitle}" is ready to review.`,
    bodyHtml: `
      <p>CourseAI just finished drafting every module of your course. It's
         now in <strong>Review</strong> status — open the editor to skim the
         pages, tweak any blocks, then publish or export to SCORM.</p>
    `,
    ctaLabel: "Open the course editor",
    ctaUrl: url,
  });
}

export function renderPaymentConfirmation(data: TemplateData): RenderedEmail {
  const amount = String(data.amount || "");
  const plan = String(data.plan || "Pro");
  const periodEnd = data.periodEnd ? String(data.periodEnd) : null;
  return compose({
    subject: `Payment received — CourseAI ${plan}`,
    preheader: `Thanks — your CourseAI ${plan} subscription is active.`,
    heading: `Payment received.`,
    bodyHtml: `
      <p>Thanks for upgrading to <strong>CourseAI ${escape(plan)}</strong>.
         ${amount ? `We charged your card <strong>${escape(amount)}</strong>. ` : ""}
         You now have access to unlimited course generations, the SCORM
         exporter, and priority Claude routing.</p>
      ${
        periodEnd
          ? `<p style="color:${MUTED};font-size:13px;">Your plan renews on ${escape(periodEnd)}. Manage or cancel anytime from <a href="${APP_URL}/billing" style="color:${PRIMARY};">Billing settings</a>.</p>`
          : ""
      }
    `,
    ctaLabel: "Open dashboard",
    ctaUrl: `${APP_URL}/dashboard`,
  });
}

export function renderTest(data: TemplateData): RenderedEmail {
  const name = String(data.recipient || "operator");
  return compose({
    subject: "CourseAI test email",
    preheader: "If you're reading this, Resend is wired correctly.",
    heading: "Resend is wired correctly.",
    bodyHtml: `
      <p>This is a test email from the CourseAI admin Settings page,
         sent to <strong>${escape(name)}</strong>.</p>
      <p>If you can read this, your Resend API key is valid, your "from"
         address is verified, and the transactional email pipeline is
         working end-to-end.</p>
    `,
    footer:
      "Sent from /admin/settings — only platform admins can trigger this email.",
  });
}

const REGISTRY: Record<TemplateId, (d: TemplateData) => RenderedEmail> = {
  welcome: renderWelcome,
  waitlist_confirmation: renderWaitlistConfirmation,
  waitlist_admitted: renderWaitlistAdmitted,
  course_generation_complete: renderCourseGenerationComplete,
  payment_confirmation: renderPaymentConfirmation,
  test: renderTest,
};

export function renderTemplate(
  template: TemplateId,
  data: TemplateData,
): RenderedEmail {
  const fn = REGISTRY[template];
  if (!fn) throw new Error(`Unknown email template: ${template}`);
  return fn(data);
}
