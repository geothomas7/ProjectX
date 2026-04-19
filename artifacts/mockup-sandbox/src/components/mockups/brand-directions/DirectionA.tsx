export function DirectionA() {
  const palette = {
    bg: "#F7F0E6",
    surface: "#EFE6D8",
    border: "#D8CABC",
    primary: "#1E3A2F",
    primaryLight: "#2E5544",
    accent: "#B85C38",
    accentLight: "#D4795A",
    muted: "#7A6E64",
    faint: "#C4B8AC",
    text: "#1A2B22",
    textMuted: "#5C5047",
    textFaint: "#8C7E74",
    accentText: "#7B3521",
  };

  const neutralRamp = [
    { step: "50", hex: "#FAF7F3", label: "Linen" },
    { step: "100", hex: "#F2EBE0", label: "" },
    { step: "200", hex: "#E6D9C9", label: "" },
    { step: "300", hex: "#D4C5B0", label: "" },
    { step: "400", hex: "#BFB09A", label: "" },
    { step: "500", hex: "#A89885", label: "Stone" },
    { step: "600", hex: "#8A7B6A", label: "" },
    { step: "700", hex: "#6B5E50", label: "" },
    { step: "800", hex: "#4A3E33", label: "" },
    { step: "900", hex: "#2A221A", label: "Bark" },
  ];

  const voiceSamples = [
    { label: "Headline", text: "Every expert has a course inside them. We help you build it." },
    { label: "Welcome", text: "Good to have you here. Let's start with what you'd like to teach — there's no wrong answer." },
    { label: "Error", text: "Something didn't go to plan. Your work is safe — let's try that again." },
    { label: "Empty state", text: "Your first course starts here. Describe what you know, and we'll shape it together." },
    { label: "CTA", text: "Start building" },
  ];

  const tokens = `--color-bg: #F7F0E6;
--color-primary: #1E3A2F;
--color-accent: #B85C38;
--color-text: #1A2B22;
--color-muted: #7A6E64;

--font-display: 'Playfair Display', Georgia, serif;
--font-body: 'Inter', system-ui, sans-serif;
--font-size-body: 16px;
--line-height-body: 1.6;`;

  return (
    <div
      style={{
        fontFamily: "'Inter', system-ui, sans-serif",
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
          color: "#F7F0E6",
          padding: "40px 48px 36px",
        }}
      >
        <div style={{ fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", opacity: 0.6, marginBottom: 12, fontFamily: "'Inter', sans-serif" }}>
          Project X · Brand Direction A
        </div>
        <h1
          style={{
            fontFamily: "'Playfair Display', Georgia, serif",
            fontSize: 40,
            fontWeight: 700,
            margin: "0 0 8px",
            letterSpacing: "-0.01em",
            lineHeight: 1.15,
          }}
        >
          The Reading Room
        </h1>
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.55, opacity: 0.82, maxWidth: 480 }}>
          Editorial calm meets institutional trust. The brand feels like a well-curated library —
          measured, considered, and deeply warm. Built for L&D leaders who need credibility
          without coldness.
        </p>
        <div style={{ marginTop: 20, display: "flex", gap: 8, flexWrap: "wrap" }}>
          {["Measured", "Trustworthy", "Considered", "Warm", "Legible"].map(tag => (
            <span
              key={tag}
              style={{
                background: "rgba(247,240,230,0.15)",
                border: "1px solid rgba(247,240,230,0.25)",
                color: "#F7F0E6",
                fontSize: 12,
                padding: "4px 12px",
                borderRadius: 20,
                fontFamily: "'Inter', sans-serif",
              }}
            >
              {tag}
            </span>
          ))}
        </div>
      </div>

      {/* Color palette */}
      <div style={{ padding: "40px 48px 0" }}>
        <SectionLabel>Color Palette</SectionLabel>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12, marginTop: 16 }}>
          <Swatch color={palette.primary} label="Forest" sub="#1E3A2F" oklch="oklch(22% 0.07 155)" />
          <Swatch color={palette.primaryLight} label="Canopy" sub="#2E5544" oklch="oklch(32% 0.07 155)" />
          <Swatch color={palette.accent} label="Terracotta" sub="#B85C38" oklch="oklch(49% 0.13 38)" />
          <Swatch color={palette.bg} label="Parchment" sub="#F7F0E6" oklch="oklch(93% 0.02 75)" textDark />
        </div>

        {/* Neutral ramp */}
        <div style={{ marginTop: 20 }}>
          <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8, fontFamily: "'Inter', sans-serif" }}>
            Neutral scale — Forest-tinted
          </div>
          <div style={{ display: "flex", borderRadius: 8, overflow: "hidden", height: 44 }}>
            {neutralRamp.map(n => (
              <div
                key={n.step}
                title={`${n.step}: ${n.hex}`}
                style={{
                  flex: 1,
                  background: n.hex,
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  paddingBottom: 4,
                }}
              >
                <span style={{ fontSize: 9, color: parseInt(n.step) >= 500 ? "#F7F0E6" : "#1A2B22", opacity: 0.7 }}>{n.step}</span>
              </div>
            ))}
          </div>
        </div>

        {/* WCAG note */}
        <div style={{ marginTop: 12, display: "flex", gap: 12 }}>
          <ContrastBadge fg={palette.text} bg={palette.bg} ratio="13.1:1" label="Body text" pass />
          <ContrastBadge fg={palette.primary} bg={palette.bg} ratio="10.9:1" label="Primary on bg" pass />
          <ContrastBadge fg={palette.accentText} bg={palette.bg} ratio="7.8:1" label="Accent text †" pass />
          <ContrastBadge fg="#fff" bg={palette.primary} ratio="12.3:1" label="White on primary" pass />
        </div>
      </div>

      {/* Typography */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel>Typography</SectionLabel>
        <div style={{ marginTop: 16, background: palette.surface, borderRadius: 12, padding: "32px 36px", border: `1px solid ${palette.border}` }}>
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6 }}>Display — Playfair Display</div>
            <div style={{ fontFamily: "'Playfair Display', Georgia, serif", fontSize: 36, fontWeight: 700, color: palette.text, lineHeight: 1.2 }}>
              Build courses that actually teach.
            </div>
          </div>
          <div style={{ borderTop: `1px solid ${palette.border}`, paddingTop: 20, marginBottom: 20 }}>
            <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6 }}>Body — Inter 16px / 1.6</div>
            <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 16, color: palette.textMuted, lineHeight: 1.6, maxWidth: 480 }}>
              Describe your expertise in plain language and let Project X shape it into a structured, engaging course — complete with assessments, scenarios, and learning objectives.
            </div>
          </div>
          <div style={{ borderTop: `1px solid ${palette.border}`, paddingTop: 20, display: "flex", gap: 32 }}>
            <div>
              <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4 }}>Caption / Label — Inter 12px</div>
              <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 12, color: palette.textFaint, letterSpacing: "0.05em" }}>Module 3 of 7 · 12 min</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4 }}>UI label — Inter 14px Medium</div>
              <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 14, fontWeight: 500, color: palette.text }}>Add a content block</div>
            </div>
          </div>
        </div>
      </div>

      {/* Voice & Tone */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel>Voice & Tone</SectionLabel>
        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          {voiceSamples.map(s => (
            <div key={s.label} style={{ display: "flex", gap: 16, alignItems: "flex-start", background: palette.surface, borderRadius: 10, padding: "14px 18px", border: `1px solid ${palette.border}` }}>
              <span style={{ fontFamily: "'Inter', sans-serif", fontSize: 11, color: palette.accentText, textTransform: "uppercase", letterSpacing: "0.1em", minWidth: 80, paddingTop: 2, fontWeight: 600 }}>
                {s.label}
              </span>
              <span style={{ fontFamily: s.label === "Headline" ? "'Playfair Display', serif" : "'Inter', sans-serif", fontSize: s.label === "Headline" ? 17 : 14, color: palette.text, lineHeight: 1.55 }}>
                {s.text}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Design tokens */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel>CSS Tokens + Tailwind</SectionLabel>
        <div style={{ marginTop: 16, background: "#1E3A2F", borderRadius: 12, padding: "24px 28px", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: "#A8C5B0", lineHeight: 1.7, overflowX: "auto", whiteSpace: "pre" }}>
          {`/* Direction A — The Reading Room */
${tokens}

/* tailwind.config.ts (extend) */
primary: {
  50: '#FAF7F3', 100: '#F2EBE0', 200: '#E6D9C9',
  300: '#D4C5B0', 400: '#BFB09A', 500: '#A89885',
  600: '#8A7B6A', 700: '#6B5E50', 800: '#4A3E33',
  DEFAULT: '#1E3A2F', 900: '#2A221A'
},
accent: { DEFAULT: '#B85C38', light: '#D4795A' }`}
        </div>
      </div>

      {/* Mood */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel>Visual Mood</SectionLabel>
        <div style={{ marginTop: 16, display: "flex", gap: 12 }}>
          <MoodCard
            emoji="📚"
            title="Photography"
            desc="Warm overhead shots of notebooks, desks with natural light. People in focused collaboration — not stock smiles."
          />
          <MoodCard
            emoji="✦"
            title="Illustration"
            desc="Fine-line editorial illustrations. Warm ochre and forest green. Minimal, intentional, no cartoons."
          />
          <MoodCard
            emoji="◻"
            title="UI texture"
            desc="Off-white parchment surfaces, hairline borders, generous margins. Reading-room spacing — nothing crowded."
          />
        </div>
        <div style={{ marginTop: 14, fontFamily: "'Inter', sans-serif", fontSize: 13, color: palette.textMuted, lineHeight: 1.6 }}>
          <strong style={{ color: palette.text }}>References:</strong> Anthropic's brand restraint · Apple's whitespace philosophy · Substack's editorial warmth
        </div>
      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: "#8C7E74", fontWeight: 600 }}>
      {children}
    </div>
  );
}

function Swatch({ color, label, sub, oklch, textDark }: { color: string; label: string; sub: string; oklch: string; textDark?: boolean }) {
  return (
    <div style={{ borderRadius: 10, overflow: "hidden", border: "1px solid rgba(0,0,0,0.08)" }}>
      <div style={{ background: color, height: 64 }} />
      <div style={{ background: "#EFE6D8", padding: "10px 12px" }}>
        <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 13, fontWeight: 600, color: "#1A2B22" }}>{label}</div>
        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "#7A6E64", marginTop: 2 }}>{sub}</div>
        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: "#8C7E74", marginTop: 1 }}>{oklch}</div>
      </div>
    </div>
  );
}

function ContrastBadge({ fg, bg, ratio, label, pass }: { fg: string; bg: string; ratio: string; label: string; pass: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, background: "#EFE6D8", borderRadius: 6, padding: "5px 10px", border: "1px solid #D8CABC" }}>
      <span style={{ width: 10, height: 10, borderRadius: 2, background: pass ? "#2E5544" : "#B85C38", display: "inline-block" }} />
      <span style={{ fontFamily: "'Inter', sans-serif", fontSize: 11, color: "#5C5047" }}>{label}</span>
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "#1A2B22", fontWeight: 600 }}>{ratio}</span>
    </div>
  );
}

function MoodCard({ emoji, title, desc }: { emoji: string; title: string; desc: string }) {
  return (
    <div style={{ flex: 1, background: "#EFE6D8", border: "1px solid #D8CABC", borderRadius: 10, padding: "16px 18px" }}>
      <div style={{ fontSize: 22, marginBottom: 8 }}>{emoji}</div>
      <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 13, fontWeight: 600, color: "#1A2B22", marginBottom: 6 }}>{title}</div>
      <div style={{ fontFamily: "'Inter', sans-serif", fontSize: 12, color: "#5C5047", lineHeight: 1.55 }}>{desc}</div>
    </div>
  );
}
