import { useState } from "react";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useReveal, useStickyNavShadow } from "@/hooks/useReveal";
import "./landing.css";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const SIZE_OPTIONS = ["1-10", "11-50", "51-200", "201-500", "501-2000", "2000+"];
const INDUSTRY_OPTIONS = [
  "Construction",
  "Manufacturing",
  "Healthcare",
  "Retail",
  "Hospitality",
  "Professional Services",
  "Government / Public Sector",
  "Education",
  "Logistics / Warehousing",
  "Other",
];
const COUNTRY_OPTIONS = [
  "Canada",
  "United States",
  "United Kingdom",
  "Ireland",
  "Australia",
  "New Zealand",
  "Germany",
  "France",
  "Netherlands",
  "Belgium",
  "Sweden",
  "Norway",
  "Denmark",
  "Finland",
  "Spain",
  "Italy",
  "Portugal",
  "Switzerland",
  "Austria",
  "Poland",
  "Mexico",
  "Brazil",
  "Argentina",
  "Chile",
  "India",
  "Singapore",
  "Japan",
  "South Korea",
  "Other",
];

type FormState = {
  fullName: string;
  email: string;
  role: string;
  organizationName: string;
  organizationSize: string;
  industry: string;
  country: string;
  trainingNeed: string;
  botcheck: string;
};

const EMPTY_FORM: FormState = {
  fullName: "",
  email: "",
  role: "",
  organizationName: "",
  organizationSize: "",
  industry: "",
  country: "",
  trainingNeed: "",
  botcheck: "",
};

function validate(f: FormState): Partial<Record<keyof FormState, string>> {
  const errs: Partial<Record<keyof FormState, string>> = {};
  if (!f.fullName.trim()) errs.fullName = "Please enter your name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()))
    errs.email = "Please enter a valid email address.";
  if (!f.role.trim()) errs.role = "Please share your role.";
  if (!f.organizationName.trim())
    errs.organizationName = "Please enter your organization.";
  if (!f.organizationSize) errs.organizationSize = "Please select a size.";
  if (!f.industry) errs.industry = "Please select an industry.";
  if (!f.country) errs.country = "Please select a country.";
  if (!f.trainingNeed.trim())
    errs.trainingNeed = "Tell us a bit about what you need to build.";
  return errs;
}

function WordmarkMark() {
  return (
    <span className="wordmark-mark" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path
          d="M3 4.5h10M3 8h7M3 11.5h5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

function Nav() {
  return (
    <header className="landing-nav" id="landing-nav">
      <div className="landing-container nav-row">
        <a href="#top" className="wordmark" aria-label="CourseAI home">
          <WordmarkMark />
          CourseAI
        </a>
        <a href="#waitlist" className="nav-cta" data-testid="link-nav-waitlist">
          Get early access
          <span className="nav-cta-arrow" aria-hidden="true">
            →
          </span>
        </a>
      </div>
    </header>
  );
}

function HeroMock() {
  return (
    <div className="hero-mock reveal" aria-hidden="true">
      <div className="mock">
        <div className="mock-bar">
          <span className="mock-dot r" />
          <span className="mock-dot y" />
          <span className="mock-dot g" />
          <span className="mock-url">app.courseai.com / new course</span>
        </div>
        <div className="mock-body">
          <div>
            <div className="mock-label">What do you need to build?</div>
            <div className="mock-prompt">
              <em>OSHA Hazard Communication refresher</em> for warehouse staff
              in California, 20 minutes, 80% pass requirement. Reference our
              updated SDS handling policy (PDF attached).
            </div>
          </div>

          <div className="mock-output">
            <div className="mock-output-head">
              <div className="mock-output-title">Generated course outline</div>
              <span className="mock-pill">Ready to review</span>
            </div>
            <div className="mock-modules">
              {[
                {
                  n: "01",
                  t: "Hazard classification refresher",
                  m: "4 lessons · 1 scenario · 6 min",
                },
                {
                  n: "02",
                  t: "Reading SDS labels on the floor",
                  m: "3 lessons · 2 scenarios · 7 min",
                },
                {
                  n: "03",
                  t: "Spill response: 5 question quiz",
                  m: "5 questions · 80% to pass",
                },
              ].map((mod) => (
                <div className="mock-mod" key={mod.n}>
                  <span className="mock-num">{mod.n}</span>
                  <div>
                    <div className="mock-mod-title">{mod.t}</div>
                    <div className="mock-mod-meta">{mod.m}</div>
                  </div>
                  <svg
                    className="mock-mod-chev"
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M6 4l4 4-4 4"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              ))}
            </div>
            <div className="mock-export">
              <div className="mock-export-left">
                <span className="mock-export-icon" aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M3 3h7l3 3v7a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                    <path d="M10 3v3h3" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </span>
                oshahazcom-warehouse-2026.zip · 4.2 MB
              </div>
              <span className="mock-export-btn">Export SCORM 1.2</span>
            </div>
          </div>
        </div>

        <div className="mock-badge">
          <span className="mock-badge-dot" aria-hidden="true" />
          SCORM 1.2 verified
        </div>
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="landing-container hero-grid">
        <div className="hero-copy reveal">
          <span className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Private beta · June 30, 2026
          </span>
          <h1 id="hero-title">
            Compliance training, built in an afternoon. Not three weeks.
          </h1>
          <p className="hero-sub">
            Describe the policy. We turn it into a SCORM-ready course your LMS
            can track. For HR and safety officers who'd rather get on with
            their job than learn another authoring tool.
          </p>
          <div className="hero-cta-row">
            <a
              href="#waitlist"
              className="landing-btn landing-btn-primary landing-btn-lg"
              data-testid="button-hero-waitlist"
            >
              Get early access
            </a>
          </div>
          <p className="hero-microcopy">
            Launching June 30, 2026
            <span className="sep">·</span>No card required
            <span className="sep">·</span>We email you when it's your turn
          </p>
        </div>
        <HeroMock />
      </div>
    </section>
  );
}

function Problem() {
  const items = [
    "Mandatory training keeps changing. Every regulation update, every new hire cohort, every audit finding, and someone on your team has to figure out how to turn a 40-page policy document into a course your LMS can actually track.",
    "The tools built for this (Articulate, Captivate, Lectora) were built for specialists. They cost $1,000+ a year, take weeks to learn, and assume you know what a \"trigger\" or a \"state\" is. You don't have time for that.",
    "So what happens? You build a slide deck in PowerPoint, attach it to an email, and hope people actually read it. There's no completion tracking. No quiz. No SCORM. No proof for the auditor.",
  ];
  return (
    <section className="problem" aria-labelledby="problem-title">
      <div className="landing-container">
        <div className="section-head reveal">
          <p className="section-eyebrow">The reality</p>
          <h2 className="section-title" id="problem-title">
            You shouldn't need an instructional designer to update your fire
            safety training.
          </h2>
        </div>
        <div className="problem-grid">
          {items.map((p, i) => (
            <div className="problem-item reveal" key={i}>
              <span className="problem-item-rule" aria-hidden="true" />
              <p>{p}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Solution() {
  const steps = [
    {
      n: "01 · Describe",
      t: "Tell us what you need",
      p: '"OSHA Hazard Communication refresher for warehouse staff in California, 20 minutes, 80% pass." Region, industry, and audience all go in the prompt, or pick them from a guided form if you\'d rather not type.',
    },
    {
      n: "02 · Review and refine",
      t: "Approve the outline",
      p: "AI generates a complete course mapped to the right regional regulation: modules, lessons, scenarios, quiz questions. Review the plan, tweak the outline, approve. Then it builds the content.",
    },
    {
      n: "03 · Export to your LMS",
      t: "Upload and track",
      p: "Download a valid SCORM 1.2 zip. Upload to Moodle, Cornerstone, Docebo, TalentLMS. Anywhere your team already tracks completions.",
    },
  ];
  return (
    <section className="solution-section" aria-labelledby="solution-title">
      <div className="landing-container">
        <div className="section-head reveal">
          <p className="section-eyebrow">How it works</p>
          <h2 className="section-title" id="solution-title">
            Three steps. SCORM-ready. Done.
          </h2>
        </div>
        <div className="step-grid">
          {steps.map((s) => (
            <article className="step-card reveal" key={s.n}>
              <div className="step-num">{s.n}</div>
              <h3>{s.t}</h3>
              <p>{s.p}</p>
            </article>
          ))}
        </div>

        <div className="step-aside reveal">
          <div className="step-aside-card">
            <div className="step-aside-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                <path
                  d="M4 5a2 2 0 0 1 2-2h9l5 5v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5z"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                />
                <path
                  d="M14 3v5h5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                />
                <path
                  d="M8 13l2.2 2.2L15 10.5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div>
              <p className="step-aside-tag">Optional · before export</p>
              <h3>Need sign-off from a subject-matter expert?</h3>
              <p>
                Send the draft to a safety lead, legal reviewer, or external
                SME. They leave inline comments on lessons and quiz items, no
                account required. Resolve, revise, then export when it's
                approved.
              </p>
            </div>
            <span className="step-aside-meta">
              SME review · in-line comments · approval log
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
      <path
        d="M3 8.5l3.5 3.5L13 5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Inside() {
  const heroes = [
    {
      n: "01",
      t: "Regulation-aware course generation",
      p: "OSHA for California reads differently than OSHA for Texas. CCPA is not the same as GDPR. Tell CourseAI the jurisdiction. The content matches.",
    },
    {
      n: "02",
      t: "SCORM packaging that actually works",
      p: "Verified against SCORM Cloud on every export. Drop the ZIP into Moodle, Cornerstone, Docebo, TalentLMS. It works. No re-uploading because the manifest broke.",
    },
    {
      n: "03",
      t: "SME review without an account",
      p: "Send the draft to a safety lead, legal reviewer, or external SME. They leave inline comments on lessons and quiz items. No account required, no software to install.",
    },
    {
      n: "04",
      t: "Built-in quality checks before you ship",
      p: "Every course is checked for outcome coverage, reading level, and quiz validity before export. The agent flags weak questions, missing topics, and content that doesn't match the audience. You see the issues before your learners do.",
    },
    {
      n: "05",
      t: "Persistent course memory",
      p: "Open your course next month. CourseAI remembers your audience, voice, brand, and prior decisions. You don't re-explain. The brief travels with the course.",
    },
  ];
  const rest = [
    "Generation from plain English or your existing PDF policies",
    "8 content block types: text, callouts, scenarios, quizzes, images, videos, accordions, dividers",
    "Drag-and-drop block editor with auto-save",
    "WCAG 2.1 AA accessibility verified on every export",
    "Branded courses: your logo, your colors, applied automatically",
    "Anonymous learner analytics: views, completion, drop-off, quiz scores",
    "Version history and one-click restore",
  ];
  return (
    <section className="inside" aria-labelledby="inside-title">
      <div className="landing-container inside-grid">
        <div className="inside-left reveal">
          <p className="section-eyebrow">What's inside</p>
          <h2 className="section-title" id="inside-title">
            Built for the people who actually do the work.
          </h2>
          <p>
            Everything you need to ship a real, trackable course. Nothing you
            don't.
          </p>
        </div>

        <div className="feature-stack reveal">
          {heroes.map((h) => (
            <article className="feature-hero" key={h.n}>
              <div className="feature-hero-num">{h.n}</div>
              <div>
                <h3>{h.t}</h3>
                <p>{h.p}</p>
              </div>
            </article>
          ))}

          <p className="feature-rest-label">Plus everything you'd expect</p>
          <ul className="feature-list" role="list">
            {rest.map((r, i) => (
              <li key={i}>
                <span className="feature-check" aria-hidden="true">
                  <CheckIcon />
                </span>
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Who() {
  const cards = [
    {
      icon: (
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
          <path
            d="M10 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 17c.7-3.5 3.5-5 7-5s6.3 1.5 7 5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      ),
      t: "HR teams",
      p: "Annual compliance refreshers (harassment, GDPR, code of conduct) without booking a vendor every cycle.",
    },
    {
      icon: (
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
          <path
            d="M10 2.5l6 2.5v5c0 4-2.7 6.5-6 7.5-3.3-1-6-3.5-6-7.5v-5l6-2.5z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M7.5 10l1.8 1.8L13 8.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
      t: "Safety officers",
      p: "Site-specific OSHA Hazard Communication, PPE, and emergency procedure training that reflects your actual floor. Not a generic template.",
    },
    {
      icon: (
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
          <path
            d="M3 16V8l7-4 7 4v8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M7 16v-4h6v4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      ),
      t: "Operations leads",
      p: "Onboarding new hires across distributed teams, with completion tracking and the same standards everywhere.",
    },
  ];
  return (
    <section className="who-section" aria-labelledby="who-title">
      <div className="landing-container">
        <div className="section-head reveal">
          <p className="section-eyebrow">Who it's for</p>
          <h2 className="section-title" id="who-title">
            Built around how compliance work actually gets done.
          </h2>
        </div>
        <div className="who-grid">
          {cards.map((c) => (
            <article className="who-card reveal" key={c.t}>
              <div className="who-icon" aria-hidden="true">
                {c.icon}
              </div>
              <h3>{c.t}</h3>
              <p>{c.p}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Waitlist() {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>(
    {},
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const update =
    (k: keyof FormState) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      setForm((f) => ({ ...f, [k]: e.target.value }));
      if (errors[k]) setErrors((prev) => ({ ...prev, [k]: undefined }));
    };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs = validate(form);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      const firstKey = Object.keys(errs)[0];
      const el = document.getElementById(`f-${firstKey}`);
      el?.focus();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`${basePath}/api/waitlist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        if (res.status === 429) {
          throw new Error(
            "We've received a lot of signups from your network. Please try again in an hour.",
          );
        }
        throw new Error("submission_failed");
      }
      setSubmitted(true);
      setTimeout(() => {
        const heading = document.getElementById("waitlist-success-heading");
        heading?.focus();
      }, 0);
    } catch (err) {
      setSubmitError(
        err instanceof Error && err.message.includes("hour")
          ? err.message
          : "Something went wrong. Please email us at hello@courseai.com and we will add you manually.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <section className="waitlist-section" id="waitlist" aria-labelledby="waitlist-title">
        <div className="landing-container">
          <div className="waitlist-card">
            <div className="form-success" role="status" aria-live="polite">
              <div className="form-success-mark" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M5 12.5l4.5 4.5L19 7.5"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <h3 id="waitlist-success-heading" tabIndex={-1}>
                Thanks. We've got it.
              </h3>
              <p>
                We'll email you within 5 business days. If we have a fit for
                the current batch, we'll send a calendar link to walk through
                your training needs.
              </p>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="waitlist-section" id="waitlist" aria-labelledby="waitlist-title">
      <div className="landing-container">
        <div className="waitlist-card">
          <p className="founder-byline">
            Built by a workplace safety and certification specialist who got
            tired of watching good safety content die in PowerPoint files.
          </p>
          <p className="section-eyebrow">Early access</p>
          <h2 className="section-title" id="waitlist-title">
            Get early access
          </h2>
          <p className="section-lede waitlist-lede">
            We're letting people in through June, in small batches. Tell us
            about you and we'll prioritize fits where we can actually help.
          </p>

          <form className="lform" onSubmit={onSubmit} noValidate>
            {/* Honeypot — hidden from real users + screen readers. */}
            <input
              type="text"
              name="botcheck"
              className="honeypot"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={form.botcheck}
              onChange={update("botcheck")}
            />

            <Field
              id="fullName"
              label="Full name"
              error={errors.fullName}
              autoComplete="name"
              value={form.fullName}
              onChange={update("fullName")}
            />
            <Field
              id="email"
              label="Work email"
              type="email"
              error={errors.email}
              autoComplete="email"
              value={form.email}
              onChange={update("email")}
            />
            <Field
              id="role"
              label="Role / job title"
              placeholder="e.g., HR Manager, Safety Coordinator, L&D Lead"
              error={errors.role}
              autoComplete="organization-title"
              value={form.role}
              onChange={update("role")}
            />
            <Field
              id="organizationName"
              label="Organization name"
              error={errors.organizationName}
              autoComplete="organization"
              value={form.organizationName}
              onChange={update("organizationName")}
            />

            <SelectField
              id="organizationSize"
              label="Organization size"
              placeholder="Select size…"
              options={SIZE_OPTIONS}
              error={errors.organizationSize}
              value={form.organizationSize}
              onChange={update("organizationSize")}
            />
            <SelectField
              id="industry"
              label="Industry"
              placeholder="Select industry…"
              options={INDUSTRY_OPTIONS}
              error={errors.industry}
              value={form.industry}
              onChange={update("industry")}
            />

            <SelectField
              id="country"
              label="Country"
              placeholder="Select country…"
              options={COUNTRY_OPTIONS}
              error={errors.country}
              value={form.country}
              onChange={update("country")}
              full
            />

            <div className={`lfield full${errors.trainingNeed ? " has-error" : ""}`}>
              <label htmlFor="f-trainingNeed">
                What kind of training do you need to build?
              </label>
              <textarea
                id="f-trainingNeed"
                rows={4}
                placeholder="e.g., annual OSHA Hazard Communication refresher for 200 warehouse workers, new-hire fire safety, CCPA training for office staff…"
                value={form.trainingNeed}
                onChange={update("trainingNeed")}
                aria-invalid={errors.trainingNeed ? "true" : "false"}
                aria-describedby={errors.trainingNeed ? "err-trainingNeed" : undefined}
                data-testid="input-trainingNeed"
              />
              {errors.trainingNeed && (
                <p className="field-error" id="err-trainingNeed">
                  {errors.trainingNeed}
                </p>
              )}
            </div>

            <div className="full form-submit">
              <button
                type="submit"
                className="landing-btn landing-btn-primary landing-btn-lg"
                disabled={submitting}
                data-testid="button-waitlist-submit"
              >
                {submitting ? "Submitting…" : "Request early access"}
              </button>
            </div>
          </form>

          {submitError && (
            <div className="form-error" role="alert">
              {submitError.includes("hour") ? (
                submitError
              ) : (
                <>
                  Something went wrong. Please email us at{" "}
                  <a href="mailto:hello@courseai.com">hello@courseai.com</a>{" "}
                  and we will add you manually.
                </>
              )}
            </div>
          )}

          <div className="form-foot">
            <p>
              We read every application. You'll hear back within 5 business
              days.
            </p>
            <p>We never share your information.</p>
            <p>Pricing announced at launch · No charge to join the waitlist</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Field({
  id,
  label,
  type = "text",
  placeholder,
  autoComplete,
  value,
  onChange,
  error,
}: {
  id: keyof FormState;
  label: string;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  error?: string;
}) {
  return (
    <div className={`lfield${error ? " has-error" : ""}`}>
      <label htmlFor={`f-${id}`}>{label}</label>
      <input
        id={`f-${id}`}
        type={type}
        placeholder={placeholder}
        autoComplete={autoComplete}
        value={value}
        onChange={onChange}
        aria-invalid={error ? "true" : "false"}
        aria-describedby={error ? `err-${id}` : undefined}
        data-testid={`input-${id}`}
      />
      {error && (
        <p className="field-error" id={`err-${id}`}>
          {error}
        </p>
      )}
    </div>
  );
}

function SelectField({
  id,
  label,
  placeholder,
  options,
  value,
  onChange,
  error,
  full,
}: {
  id: keyof FormState;
  label: string;
  placeholder: string;
  options: string[];
  value: string;
  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  error?: string;
  full?: boolean;
}) {
  return (
    <div className={`lfield${full ? " full" : ""}${error ? " has-error" : ""}`}>
      <label htmlFor={`f-${id}`}>{label}</label>
      <select
        id={`f-${id}`}
        value={value}
        onChange={onChange}
        aria-invalid={error ? "true" : "false"}
        aria-describedby={error ? `err-${id}` : undefined}
        data-testid={`select-${id}`}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      {error && (
        <p className="field-error" id={`err-${id}`}>
          {error}
        </p>
      )}
    </div>
  );
}

function WhyNot() {
  return (
    <section className="whynot-section" aria-labelledby="whynot-title">
      <div className="landing-container">
        <div className="section-head reveal">
          <p className="section-eyebrow">The honest comparison</p>
          <h2 className="section-title" id="whynot-title">
            Why not just use ChatGPT or Claude?
          </h2>
          <p className="section-lede">
            Honest answer. Because they don't finish the job.
          </p>
        </div>
        <div className="whynot-stack">
          <article className="whynot-card reveal">
            <p className="whynot-tag">What chatbots can't do</p>
            <p>
              ChatGPT and Claude are general-purpose chatbots. They can write
              content. They can't ship a course. They don't produce SCORM
              packages your LMS accepts. They forget your course the moment
              you close the tab. They can't track who completed what. They
              can't keep your branding consistent across 50 courses. They
              can't give you an audit trail.
            </p>
          </article>
          <article className="whynot-card reveal">
            <p className="whynot-tag">What CourseAI adds</p>
            <p>
              CourseAI is a purpose-built agent for compliance training, the
              way Replit's agent is purpose-built for shipping software. It
              plans the course to the right regulation. It generates the
              lessons, scenarios, and quizzes. It checks the output for
              outcome coverage, accessibility, and quiz validity. It packages
              the result as valid SCORM 1.2, verified against SCORM Cloud. It
              remembers your audience, voice, and branding across every
              course you build. It runs the SME review loop. It tracks
              completions when learners take the course. None of that exists
              in a chat window.
            </p>
          </article>
          <article className="whynot-card whynot-card-accent reveal">
            <p>
              Use ChatGPT to write the policy. Use CourseAI to turn it into a
              course your LMS can actually track.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}

function FAQ() {
  const items = [
    {
      q: "When does CourseAI launch?",
      a: "CourseAI launches June 30, 2026. There is no public access before that date. Joining the waitlist puts you on the list to be notified the moment we open signups.",
    },
    {
      q: "Will it produce real SCORM packages?",
      a: "Yes. SCORM 1.2 conformance-tested on SCORM Cloud. Drop the ZIP into Moodle, Cornerstone, Docebo, TalentLMS, or any standard LMS and it works.",
    },
    {
      q: "How is this different from Articulate Rise or Coursebox?",
      a: "Rise and Coursebox are great tools, for instructional designers. CourseAI is built for HR and safety leads who shouldn't have to become one. We focus on speed, mandatory compliance, and SCORM reliability over feature breadth.",
    },
    {
      q: "What about accessibility?",
      a: "Every exported course is verified against WCAG 2.1 AA: alt text required on images, contrast checked, keyboard navigable, screen reader compatible. We won't ship a course that excludes your learners.",
    },
    {
      q: "What does it cost?",
      a: "Pricing announced at launch on June 30, 2026. We're aiming for a price below what an instructional designer charges for a single course.",
    },
  ];
  return (
    <section className="faq" aria-labelledby="faq-title">
      <div className="landing-container">
        <div className="section-head reveal">
          <p className="section-eyebrow">FAQ</p>
          <h2 className="section-title" id="faq-title">
            Questions you probably have
          </h2>
        </div>
        <div className="faq-list reveal">
          {items.map((it) => (
            <details key={it.q}>
              <summary>{it.q}</summary>
              <div>
                <p>{it.a}</p>
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="landing-footer">
      <div className="landing-container">
        <div className="footer-grid">
          <div>
            <a href="#top" className="wordmark" style={{ marginBottom: 12 }}>
              <WordmarkMark />
              CourseAI
            </a>
            <p style={{ marginTop: 14 }}>
              Built for HR and safety teams who'd rather get the work done.
            </p>
            <p style={{ marginTop: 6 }}>© 2026 CourseAI</p>
          </div>
          <div>
            <p className="footer-col-title">Company</p>
            <ul className="footer-links">
              <li>
                <a href="mailto:hello@courseai.com?subject=CourseAI%20privacy%20request">
                  Privacy
                </a>
              </li>
              <li>
                <a href="mailto:hello@courseai.com?subject=CourseAI%20terms%20request">
                  Terms
                </a>
              </li>
              <li>
                <a href="mailto:hello@courseai.com">Contact</a>
              </li>
            </ul>
          </div>
          <div className="footer-cta">
            <p className="footer-col-title">Early access</p>
            <p style={{ color: "var(--ink-muted)" }}>
              June 30, 2026 · No card required.
            </p>
            <a
              href="#waitlist"
              className="landing-btn landing-btn-primary"
              data-testid="link-footer-waitlist"
            >
              Get early access
            </a>
          </div>
        </div>
        <div className="footer-bottom">
          <span>
            CourseAI is not affiliated with Moodle, Cornerstone, Docebo,
            TalentLMS, Articulate, Captivate, or Lectora.
          </span>
          <span>Made for the people who do the work.</span>
        </div>
      </div>
    </footer>
  );
}

export default function Landing() {
  useDocumentTitle("CourseAI: SCORM compliance training, built in an afternoon");
  useReveal();
  useStickyNavShadow();

  return (
    <div className="landing-root">
      <a className="landing-skip" href="#main">
        Skip to content
      </a>
      <Nav />
      <main id="main">
        <Hero />
        <hr className="divider" />
        <Problem />
        <Solution />
        <Inside />
        <Who />
        <Waitlist />
        <WhyNot />
        <FAQ />
      </main>
      <Footer />
    </div>
  );
}
