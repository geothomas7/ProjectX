export function DirectionB() {
  const palette = {
    bg: "#FEF8EE",
    surface: "#FFF3DC",
    border: "#F0DDBC",
    primary: "#D97706",
    primaryDeep: "#92400E",
    accent: "#059669",
    accentLight: "#34D399",
    muted: "#78716C",
    text: "#1C1917",
    textMuted: "#57534E",
    textFaint: "#A8A29E",
    highlight: "#FFFBEB",
    primaryText: "#7C4A00",
    accentText: "#065F46",
  };

  const neutralRamp = [
    { step: "50", hex: "#FFFBF2" },
    { step: "100", hex: "#FEF3DC" },
    { step: "200", hex: "#FDE8B4" },
    { step: "300", hex: "#FCD97A" },
    { step: "400", hex: "#FBC641" },
    { step: "500", hex: "#F59E0B" },
    { step: "600", hex: "#D97706" },
    { step: "700", hex: "#B45309" },
    { step: "800", hex: "#92400E" },
    { step: "900", hex: "#78350F" },
  ];

  const voiceSamples = [
    { label: "Headline", text: "Your knowledge is already a course. We just help you release it." },
    { label: "Welcome", text: "Welcome! You've got something worth teaching — let's get it out of your head and into the world." },
    { label: "Error", text: "Oops, that didn't work. No worries — everything's saved. Give it another go!" },
    { label: "Empty state", text: "Nothing here yet — but great things start exactly like this. Ready to describe your first course?" },
    { label: "CTA", text: "Create your first course →" },
  ];

  const tokens = `--color-bg: #FEF8EE;
--color-primary: #D97706;
--color-primary-deep: #92400E;
--color-accent: #059669;
--color-text: #1C1917;
--color-muted: #78716C;

--font-display: 'Plus Jakarta Sans', system-ui, sans-serif;
--font-body: 'Plus Jakarta Sans', system-ui, sans-serif;
--font-size-body: 16px;
--line-height-body: 1.65;`;

  return (
    <div
      style={{
        fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
        background: palette.bg,
        color: palette.text,
        minHeight: "100vh",
        padding: "0 0 80px 0",
      }}
    >
      {/* Header stripe */}
      <div
        style={{
          background: "linear-gradient(135deg, #D97706 0%, #F59E0B 50%, #FBBF24 100%)",
          color: "#1C1917",
          padding: "40px 48px 36px",
        }}
      >
        <div style={{ fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", opacity: 0.7, marginBottom: 12 }}>
          Project X · Brand Direction B
        </div>
        <h1
          style={{
            fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
            fontSize: 40,
            fontWeight: 800,
            margin: "0 0 8px",
            letterSpacing: "-0.02em",
            lineHeight: 1.15,
          }}
        >
          Studio Warmth
        </h1>
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.55, opacity: 0.85, maxWidth: 480, fontWeight: 500 }}>
          Creator-empowering energy with the accessibility of Canva and the ease of Replit.
          Warm amber glow, rounded forms, inviting copy. The brand says: you can do this —
          and it'll even be fun.
        </p>
        <div style={{ marginTop: 20, display: "flex", gap: 8, flexWrap: "wrap" }}>
          {["Encouraging", "Clear", "Energetic", "Approachable", "Inviting"].map(tag => (
            <span
              key={tag}
              style={{
                background: "rgba(28,25,23,0.12)",
                border: "1px solid rgba(28,25,23,0.18)",
                color: "#1C1917",
                fontSize: 12,
                fontWeight: 600,
                padding: "4px 12px",
                borderRadius: 20,
              }}
            >
              {tag}
            </span>
          ))}
        </div>
      </div>

      {/* Color palette */}
      <div style={{ padding: "40px 48px 0" }}>
        <SectionLabel color={palette.textFaint}>Color Palette</SectionLabel>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12, marginTop: 16 }}>
          <Swatch color="#D97706" label="Amber" sub="#D97706" oklch="oklch(63% 0.17 65)" surface={palette.surface} border={palette.border} />
          <Swatch color="#92400E" label="Ember" sub="#92400E" oklch="oklch(38% 0.13 50)" surface={palette.surface} border={palette.border} />
          <Swatch color="#059669" label="Sage" sub="#059669" oklch="oklch(56% 0.14 164)" surface={palette.surface} border={palette.border} />
          <Swatch color={palette.bg} label="Sunrise" sub="#FEF8EE" oklch="oklch(97% 0.03 88)" surface={palette.surface} border={palette.border} textDark />
        </div>

        <div style={{ marginTop: 20 }}>
          <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8 }}>
            Amber scale — warm-tinted neutral ramp
          </div>
          <div style={{ display: "flex", borderRadius: 8, overflow: "hidden", height: 44 }}>
            {neutralRamp.map(n => (
              <div key={n.step} title={`${n.step}: ${n.hex}`} style={{ flex: 1, background: n.hex, display: "flex", alignItems: "flex-end", justifyContent: "center", paddingBottom: 4 }}>
                <span style={{ fontSize: 9, color: parseInt(n.step) >= 500 ? "#FEF8EE" : "#78350F", opacity: 0.7 }}>{n.step}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ marginTop: 12, display: "flex", gap: 12, flexWrap: "wrap" }}>
          <ContrastBadge ratio="16.6:1" label="Dark text on bg" />
          <ContrastBadge ratio="7.0:1" label="Amber text † (7C4A00)" />
          <ContrastBadge ratio="7.3:1" label="Sage text † (065F46)" />
          <ContrastBadge ratio="3.0:1" label="Bright amber — decorative only" fail />
        </div>
      </div>

      {/* Typography */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel color={palette.textFaint}>Typography</SectionLabel>
        <div style={{ marginTop: 16, background: palette.surface, borderRadius: 14, padding: "32px 36px", border: `1px solid ${palette.border}` }}>
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6 }}>Display — Plus Jakarta Sans 800</div>
            <div style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontSize: 36, fontWeight: 800, color: palette.text, lineHeight: 1.2, letterSpacing: "-0.02em" }}>
              From idea to course in minutes.
            </div>
          </div>
          <div style={{ borderTop: `1px solid ${palette.border}`, paddingTop: 20, marginBottom: 20 }}>
            <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6 }}>Body — Plus Jakarta Sans 400 · 16px / 1.65</div>
            <div style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontSize: 16, color: palette.textMuted, lineHeight: 1.65, maxWidth: 480, fontWeight: 400 }}>
              Just describe what you want to teach. Project X generates a full course structure — with quizzes, scenarios, and learner-ready modules — in the time it takes to make a coffee.
            </div>
          </div>
          <div style={{ borderTop: `1px solid ${palette.border}`, paddingTop: 20, display: "flex", gap: 32 }}>
            <div>
              <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4 }}>Caption · 12px</div>
              <div style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 12, color: palette.textFaint, letterSpacing: "0.03em" }}>Module 3 of 7 · 12 min read</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: palette.textFaint, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4 }}>Button · 14px 700</div>
              <div style={{ display: "inline-block", background: palette.primary, color: "#FEF8EE", fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14, fontWeight: 700, padding: "7px 18px", borderRadius: 8 }}>
                Create your first course →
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
            <div key={s.label} style={{ display: "flex", gap: 16, alignItems: "flex-start", background: palette.highlight, borderRadius: 10, padding: "14px 18px", border: `1px solid ${palette.border}` }}>
              <span style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 11, color: palette.primaryText, textTransform: "uppercase", letterSpacing: "0.1em", minWidth: 80, paddingTop: 2, fontWeight: 700 }}>
                {s.label}
              </span>
              <span style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14, color: palette.text, lineHeight: 1.55, fontWeight: s.label === "Headline" ? 700 : 400 }}>
                {s.text}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Tokens */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel color={palette.textFaint}>CSS Tokens + Tailwind</SectionLabel>
        <div style={{ marginTop: 16, background: "#1C1917", borderRadius: 12, padding: "24px 28px", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: "#FCD97A", lineHeight: 1.7, overflowX: "auto", whiteSpace: "pre" }}>
          {`/* Direction B — Studio Warmth */
${tokens}

/* tailwind.config.ts (extend) */
primary: {
  50: '#FFFBF2', 100: '#FEF3DC', 200: '#FDE8B4',
  300: '#FCD97A', 400: '#FBC641', 500: '#F59E0B',
  600: '#D97706', 700: '#B45309', 800: '#92400E',
  DEFAULT: '#D97706', 900: '#78350F'
},
accent: { DEFAULT: '#059669', light: '#34D399' }`}
        </div>
      </div>

      {/* Mood */}
      <div style={{ padding: "36px 48px 0" }}>
        <SectionLabel color={palette.textFaint}>Visual Mood</SectionLabel>
        <div style={{ marginTop: 16, display: "flex", gap: 12 }}>
          <MoodCard emoji="☀️" title="Photography" desc="Golden-hour creative spaces. Designers mid-flow, educators in conversation. Warm, productive energy — not aspirational stock." border={palette.border} surface={palette.surface} text={palette.text} muted={palette.textMuted} />
          <MoodCard emoji="◎" title="Illustration" desc="Rounded, friendly shapes. Amber and sage. Feels like Notion meets Canva's playbook — inviting without being childish." border={palette.border} surface={palette.surface} text={palette.text} muted={palette.textMuted} />
          <MoodCard emoji="✦" title="UI texture" desc="Soft warm cream backgrounds, rounded-lg cards, subtle amber accent on key actions. Nothing harsh, nothing cold." border={palette.border} surface={palette.surface} text={palette.text} muted={palette.textMuted} />
        </div>
        <div style={{ marginTop: 14, fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 13, color: palette.textMuted, lineHeight: 1.6 }}>
          <strong style={{ color: palette.text }}>References:</strong> Canva's creator warmth · Replit's builder energy · Linear's focused purposefulness
        </div>
      </div>
    </div>
  );
}

function SectionLabel({ children, color }: { children: React.ReactNode; color: string }) {
  return <div style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color, fontWeight: 600 }}>{children}</div>;
}

function Swatch({ color, label, sub, oklch, textDark, surface, border }: { color: string; label: string; sub: string; oklch: string; textDark?: boolean; surface: string; border: string }) {
  return (
    <div style={{ borderRadius: 10, overflow: "hidden", border: `1px solid ${border}` }}>
      <div style={{ background: color, height: 64 }} />
      <div style={{ background: surface, padding: "10px 12px" }}>
        <div style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 13, fontWeight: 700, color: "#1C1917" }}>{label}</div>
        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "#78716C", marginTop: 2 }}>{sub}</div>
        <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: "#A8A29E", marginTop: 1 }}>{oklch}</div>
      </div>
    </div>
  );
}

function ContrastBadge({ ratio, label, fail }: { ratio: string; label: string; fail?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, background: fail ? "#FEF2F2" : "#FEF3DC", borderRadius: 6, padding: "5px 10px", border: `1px solid ${fail ? "#FECACA" : "#F0DDBC"}` }}>
      <span style={{ width: 10, height: 10, borderRadius: 2, background: fail ? "#DC2626" : "#059669", display: "inline-block" }} />
      <span style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 11, color: "#57534E" }}>{label}</span>
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "#1C1917", fontWeight: 700 }}>{ratio}</span>
    </div>
  );
}

function MoodCard({ emoji, title, desc, border, surface, text, muted }: { emoji: string; title: string; desc: string; border: string; surface: string; text: string; muted: string }) {
  return (
    <div style={{ flex: 1, background: surface, border: `1px solid ${border}`, borderRadius: 10, padding: "16px 18px" }}>
      <div style={{ fontSize: 22, marginBottom: 8 }}>{emoji}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 13, fontWeight: 700, color: text, marginBottom: 6 }}>{title}</div>
      <div style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 12, color: muted, lineHeight: 1.55 }}>{desc}</div>
    </div>
  );
}
