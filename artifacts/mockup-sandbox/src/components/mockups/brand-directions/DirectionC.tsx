export function DirectionC() {
  const palette = {
    bg: "#F6F5F3",
    surface: "#EDECEA",
    surfaceAlt: "#E4E2DF",
    border: "#D6D3CF",
    primary: "#2B4B6F",
    primaryLight: "#3D6591",
    accent: "#C47A2E",
    accentLight: "#D99B56",
    muted: "#706E6A",
    text: "#1A1917",
    textMuted: "#5C5A56",
    textFaint: "#9C9A96",
    accentText: "#7A4800",
  };

  const neutralRamp = [
    { step: "50", hex: "#FAFAF9" },
    { step: "100", hex: "#F1F0EE" },
    { step: "200", hex: "#E4E2DF" },
    { step: "300", hex: "#D2D0CC" },
    { step: "400", hex: "#B8B5B0" },
    { step: "500", hex: "#9C9A96" },
    { step: "600", hex: "#7E7C78" },
    { step: "700", hex: "#5E5D5A" },
    { step: "800", hex: "#403E3B" },
    { step: "900", hex: "#252320" },
  ];

  const voiceSamples = [
    { label: "Headline", text: "Professional courses, built with AI. Delivered in hours, not months." },
    { label: "Welcome", text: "Welcome to Project X. Tell us what you want to teach — we'll handle the structure, assessments, and delivery." },
    { label: "Error", text: "We hit an issue on our end. Your progress is saved — refreshing the page should sort it out." },
    { label: "Empty state", text: "No courses yet. Add a topic and Project X will generate a full curriculum in minutes." },
    { label: "CTA", text: "Generate your course" },
  ];

  const tokens = `--color-bg: #F6F5F3;
--color-primary: #2B4B6F;
--color-primary-light: #3D6591;
--color-accent: #C47A2E;
--color-text: #1A1917;
--color-muted: #706E6A;

--font-display: 'DM Sans', system-ui, sans-serif;
--font-body: 'Inter', system-ui, sans-serif;
--font-size-body: 16px;
--line-height-body: 1.6;`;

  return (
    <div
      style={{
        fontFamily: "'DM Sans', system-ui, sans-serif",
        background: palette.bg,
        color: palette.text,
        minHeight: "100vh",
        padding: "0 0 80px 0",
      }}
    >
      {/* Header stripe */}
      <div
        style={{
          background: palette.primary,
          color: "#F6F5F3",
          padding: "40px 48px 36px",
          position: "relative",
          overflow: "hidden",
        }}
      >
        {/* Subtle geometric accent */}
        <div style={{
          position: "absolute", right: -40, top: -40,
          width: 220, height: 220,
          borderRadius: "50%",
          background: "rgba(196,122,46,0.15)",
          pointerEvents: "none",
        }} />
        <div style={{ position: "relative" }}>
          <div style={{ fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", opacity: 0.55, marginBottom: 12, fontFamily: "'Inter', sans-serif" }}>
            Project X · Brand Direction C
          </div>
          <h1
            style={{
              fontFamily: "'DM Sans', system-ui, sans-serif",
              fontSize: 40,
              fontWeight: 700,
              margin: "0 0 8px",
              letterSpacing: "-0.02em",
              lineHeight: 1.15,
            }}
          >
            Warm Professional
          </h1>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.55, opacity: 0.82, maxWidth: 480, fontFamily: "'Inter', sans-serif" }}>
            The enterprise-safe direction that doesn't feel corporate. Deep slate-blue with
            warm amber accents — confident, purposeful, and human. L&D leads sign off on it;
            educators actually enjoy using it.
          </p>
          <div style={{ marginTop: 20, display: "flex", gap: 8, flexWrap: "wrap" }}>
            {["Confident", "Clear", "Reliable", "Focused", "Professional"].map(tag => (
              <span
                key={tag}
                style={{
                  background: "rgba(246,245,243,0.14)",
                  border: "1px solid rgba(246,245,243,0.22)",
                  color: "#F6F5F3",
                  fontSize: 12,
                  padding: "4px 12px",
                  borderRadius: 6,
                  fontFamily: "'Inter', sans-serif",
                  letterSpacing: "0.01em",
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Color palette */}
      <div style={{ padding: "40px 48px 0" }}>
        <SectionLabel color={palette.textFaint}>Color Palette</SectionLabel>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12, marginTop: 16 }}>
          <Swatch color={palette.primary} label="Slate Blue" sub="#2B4B6F" oklch="oklch(32% 0.09 250)" />
          <Swatch color={palette.primaryLight} label="Horizon" sub="#3D6591" oklch="oklch(42% 0.09 250)" />
          <Swatch color={palette.accent} label="Warmth" sub="#C47A2E" oklch="oklch(57% 0.13 65)" />
          <Swatch color={palette.bg} label="Stone" sub="#F6F5F3" oklch="oklch(96% 0.005 80)" textDark />
        </div>

        <div style={{ marginTop: 20 }}>
          <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8, fontFamily: "'Inter', sans-serif" }}>
            Neutral scale — slate-tinted warm ramp
          </div>
          <div style={{ display: "flex", borderRadius: 8, overflow: "hidden", height: 44 }}>
            {neutralRamp.map(n => (
              <div key={n.step} title={`${n.step}: ${n.hex}`} style={{ flex: 1, background: n.hex, display: "flex", alignItems: "flex-end", justifyContent: "center", paddingBottom: 4 }}>
                <span style={{ fontSize: 9, color: parseInt(n.step) >= 600 ? "#F6F5F3" : "#1A1917", opacity: 0.7 }}>{n.step}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ marginTop: 12, display: "flex", gap: 12, flexWrap: "wrap" }}>
          <ContrastBadge ratio="16.1:1" label="Dark text on bg" color={palette.primary} />
          <ContrastBadge ratio="8.2:1" label="Slate on bg" color={palette.primary} />
          <ContrastBadge ratio="7.0:1" label="Amber text † (7A4800)" color={palette.accentText} />
          <ContrastBadge ratio="9.0:1" label="White on slate" color={palette.primary} />
        </div>
      </div>

      {/* Typography */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel color={palette.textFaint}>Typography</SectionLabel>
        <div style={{ marginTop: 16, background: palette.surface, borderRadius: 12, padding: "32px 36px", border: `1px solid ${palette.border}` }}>
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6, fontFamily: "'Inter', sans-serif" }}>Display — DM Sans 700</div>
            <div style={{ fontFamily: "'DM Sans', system-ui, sans-serif", fontSize: 36, fontWeight: 700, color: palette.text, lineHeight: 1.15, letterSpacing: "-0.02em" }}>
              Structured learning, on your schedule.
            </div>
          </div>
          <div style={{ borderTop: `1px solid ${palette.border}`, paddingTop: 20, marginBottom: 20 }}>
            <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6, fontFamily: "'Inter', sans-serif" }}>Body — Inter 400 · 16px / 1.6</div>
            <div style={{ fontFamily: "'Inter', system-ui, sans-serif", fontSize: 16, color: palette.textMuted, lineHeight: 1.6, maxWidth: 480, fontWeight: 400 }}>
              Project X generates SCORM-ready courses from a plain-language description. Import into any LMS, complete with assessments, branching scenarios, and compliance tracking built in.
            </div>
          </div>
          <div style={{ borderTop: `1px solid ${palette.border}`, paddingTop: 20, display: "flex", gap: 32, alignItems: "flex-start" }}>
            <div>
              <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4, fontFamily: "'Inter', sans-serif" }}>Caption · Inter 12px</div>
              <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 12, color: palette.textFaint }}>Module 3 of 7 · Est. 12 min</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4, fontFamily: "'Inter', sans-serif" }}>Primary CTA · DM Sans 600</div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: palette.primary, color: "#F6F5F3", fontFamily: "'DM Sans', sans-serif", fontSize: 14, fontWeight: 600, padding: "8px 20px", borderRadius: 7 }}>
                Generate your course
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4, fontFamily: "'Inter', sans-serif" }}>Accent CTA · Amber</div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: palette.accent, color: "#FDF8F2", fontFamily: "'DM Sans', sans-serif", fontSize: 14, fontWeight: 600, padding: "8px 20px", borderRadius: 7 }}>
                Preview course
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Voice */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel color={palette.textFaint}>Voice & Tone</SectionLabel>
        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          {voiceSamples.map(s => (
            <div key={s.label} style={{ display: "flex", gap: 16, alignItems: "flex-start", background: palette.surface, borderRadius: 10, padding: "14px 18px", border: `1px solid ${palette.border}` }}>
              <span style={{ fontFamily: "'DM Sans', sans-serif", fontSize: 11, color: palette.accentText, textTransform: "uppercase", letterSpacing: "0.1em", minWidth: 80, paddingTop: 2, fontWeight: 700 }}>
                {s.label}
              </span>
              <span style={{ fontFamily: s.label === "Headline" ? "'DM Sans', sans-serif" : "'Inter', sans-serif", fontWeight: s.label === "Headline" ? 600 : 400, fontSize: 14, color: palette.text, lineHeight: 1.55 }}>
                {s.text}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Tokens */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel color={palette.textFaint}>CSS Tokens + Tailwind</SectionLabel>
        <div style={{ marginTop: 16, background: "#1A1917", borderRadius: 12, padding: "24px 28px", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: "#9BB5CF", lineHeight: 1.7, overflowX: "auto", whiteSpace: "pre" }}>
          {`/* Direction C — Warm Professional */
${tokens}

/* tailwind.config.ts (extend) */
primary: {
  50: '#FAFAF9', 100: '#F1F0EE', 200: '#E4E2DF',
  300: '#D2D0CC', 400: '#B8B5B0', 500: '#9C9A96',
  600: '#7E7C78', 700: '#5E5D5A', 800: '#403E3B',
  DEFAULT: '#2B4B6F', 900: '#252320'
},
brand: { slate: '#2B4B6F', amber: '#C47A2E' }`}
        </div>
      </div>

      {/* Mood */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel color={palette.textFaint}>Visual Mood</SectionLabel>
        <div style={{ marginTop: 16, display: "flex", gap: 12 }}>
          <MoodCard emoji="🏛" title="Photography" desc="Clean workspaces, team meetings in bright offices, confident professionals at laptops. Credible without being stiff." border={palette.border} surface={palette.surface} text={palette.text} muted={palette.textMuted} />
          <MoodCard emoji="▪" title="Illustration" desc="Geometric, precise. Slate-blue line drawings with amber accents. Think Stripe × Notion — restrained but not cold." border={palette.border} surface={palette.surface} text={palette.text} muted={palette.textMuted} />
          <MoodCard emoji="◻" title="UI texture" desc="Warm near-white background, defined card edges, consistent 8px grid. Every element earns its place. No decorative noise." border={palette.border} surface={palette.surface} text={palette.text} muted={palette.textMuted} />
        </div>
        <div style={{ marginTop: 14, fontFamily: "'Inter', sans-serif", fontSize: 13, color: palette.textMuted, lineHeight: 1.6 }}>
          <strong style={{ color: palette.text }}>References:</strong> Notion's quiet authority · Stripe's purposeful precision · Figma's warm utility
        </div>
      </div>
    </div>
  );
}

function SectionLabel({ children, color }: { children: React.ReactNode; color: string }) {
  return <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color, fontWeight: 600 }}>{children}</div>;
}

function Swatch({ color, label, sub, oklch, textDark }: { color: string; label: string; sub: string; oklch: string; textDark?: boolean }) {
  return (
    <div style={{ borderRadius: 10, overflow: "hidden", border: "1px solid rgba(0,0,0,0.08)" }}>
      <div style={{ background: color, height: 64 }} />
      <div style={{ background: "#EDECEA", padding: "10px 12px" }}>
        <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: 13, fontWeight: 600, color: "#1A1917" }}>{label}</div>
        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "#706E6A", marginTop: 2 }}>{sub}</div>
        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: "#9C9A96", marginTop: 1 }}>{oklch}</div>
      </div>
    </div>
  );
}

function ContrastBadge({ ratio, label, color }: { ratio: string; label: string; color: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, background: "#EDECEA", borderRadius: 6, padding: "5px 10px", border: "1px solid #D6D3CF" }}>
      <span style={{ width: 10, height: 10, borderRadius: 2, background: "#2B4B6F", display: "inline-block" }} />
      <span style={{ fontFamily: "'Inter', sans-serif", fontSize: 11, color: "#5C5A56" }}>{label}</span>
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "#1A1917", fontWeight: 700 }}>{ratio}</span>
    </div>
  );
}

function MoodCard({ emoji, title, desc, border, surface, text, muted }: { emoji: string; title: string; desc: string; border: string; surface: string; text: string; muted: string }) {
  return (
    <div style={{ flex: 1, background: surface, border: `1px solid ${border}`, borderRadius: 10, padding: "16px 18px" }}>
      <div style={{ fontSize: 22, marginBottom: 8 }}>{emoji}</div>
      <div style={{ fontFamily: "'DM Sans', sans-serif", fontSize: 13, fontWeight: 600, color: text, marginBottom: 6 }}>{title}</div>
      <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 12, color: muted, lineHeight: 1.55 }}>{desc}</div>
    </div>
  );
}
