// StorySmith Modern Look Kit — reusable offline-first tokens, CSS, optical light, grain, and SVG/Canvas primitives.
// Served automatically at /kit/look-kit.js by production/kit/draw.mjs.

export const LOOKS = {
  obsidian: {
    id: "obsidian",
    name: "Obsidian Keynote",
    tagline: "Dark architectural stage with luminous focus and zero visual clutter.",
    mode: "dark",
    bg: "#090B10",
    bgTop: "#0B0E16",
    bgBottom: "#07090E",
    bgAccent: "rgba(56, 189, 248, 0.13)",
    bgAccent2: "rgba(99, 102, 241, 0.11)",
    bgGlows: [
      { x: 0.16, y: 0.12, r: 0.65, color: "rgba(56, 189, 248, 0.13)" },
      { x: 0.86, y: 0.88, r: 0.52, color: "rgba(99, 102, 241, 0.11)" },
    ],
    bgGradient:
      "radial-gradient(1250px 760px at 16% 12%, rgba(56, 189, 248, 0.14), transparent 62%), radial-gradient(980px 700px at 86% 88%, rgba(99, 102, 241, 0.12), transparent 65%), linear-gradient(180deg, #0B0E16 0%, #07090E 100%)",
    surface: "rgba(18, 23, 35, 0.86)",
    surfaceStrong: "rgba(25, 32, 49, 0.94)",
    surfaceTint: "rgba(56, 189, 248, 0.08)",
    ink: "#F5F7FA",
    inkMuted: "#B0BCD0",
    inkFaint: "#6E7B94",
    inkSubtle: "#6E7B94",
    line: "rgba(255, 255, 255, 0.12)",
    lineStrong: "rgba(255, 255, 255, 0.28)",
    accent: "#38BDF8",
    accent2: "#818CF8",
    accentSoft: "rgba(56, 189, 248, 0.16)",
    accentInk: "#04131E",
    secondary: "#818CF8",
    danger: "#FB7185",
    dangerSoft: "rgba(251, 113, 133, 0.14)",
    warn: "#FBBF24",
    warnSoft: "rgba(251, 191, 36, 0.14)",
    ok: "#34D399",
    good: "#34D399",
    okSoft: "rgba(52, 211, 153, 0.14)",
    fontDisplay:
      "'SF Pro Display', 'Inter', 'Helvetica Neue', -apple-system, BlinkMacSystemFont, sans-serif",
    fontBody:
      "'SF Pro Text', 'Inter', 'Helvetica Neue', -apple-system, BlinkMacSystemFont, sans-serif",
    fontMono:
      "'SF Mono', 'JetBrains Mono', 'Menlo', 'Consolas', ui-monospace, monospace",
    displayWeight: 650,
    displayTracking: "-0.032em",
    radius: "10px",
    radiusSm: "6px",
    shadow: "0 24px 64px rgba(0, 0, 0, 0.45)",
    grainOpacity: 0.032,
    grainSeed: 701,
    gridColor: "rgba(255, 255, 255, 0.045)",
    showGrid: true,
    ruleWeight: "1px",
    datumWeight: "2px",
    frameAccent: "none",
    kickerShape: "circle",
  },

  editorial: {
    id: "editorial",
    name: "Editorial Poster",
    tagline: "Warm archival paper, serif conviction, and print-studio restraint.",
    mode: "light",
    bg: "#F4EFE6",
    bgTop: "#F6F1E9",
    bgBottom: "#EFE8DC",
    bgAccent: "rgba(200, 66, 40, 0.06)",
    bgAccent2: "rgba(161, 140, 108, 0.12)",
    bgGlows: [
      { x: 0.84, y: 0.12, r: 0.62, color: "rgba(200, 66, 40, 0.06)" },
      { x: 0.12, y: 0.9, r: 0.58, color: "rgba(161, 140, 108, 0.12)" },
    ],
    bgGradient:
      "radial-gradient(1200px 800px at 84% 12%, rgba(200, 66, 40, 0.06), transparent 62%), radial-gradient(1100px 760px at 12% 90%, rgba(161, 140, 108, 0.12), transparent 65%), linear-gradient(180deg, #F6F1E9 0%, #EFE8DC 100%)",
    surface: "rgba(252, 249, 243, 0.88)",
    surfaceStrong: "#EDE5D6",
    surfaceTint: "rgba(200, 66, 40, 0.07)",
    ink: "#161513",
    inkMuted: "#5E564B",
    inkFaint: "#8E8476",
    inkSubtle: "#8E8476",
    line: "rgba(22, 21, 19, 0.16)",
    lineStrong: "rgba(22, 21, 19, 0.72)",
    accent: "#C84228",
    accent2: "#1B5E4B",
    accentSoft: "rgba(200, 66, 40, 0.12)",
    accentInk: "#FFF9F5",
    secondary: "#1B5E4B",
    danger: "#B83227",
    dangerSoft: "rgba(184, 50, 39, 0.11)",
    warn: "#B7791F",
    warnSoft: "rgba(183, 121, 31, 0.12)",
    ok: "#1B5E4B",
    good: "#1B5E4B",
    okSoft: "rgba(27, 94, 75, 0.11)",
    fontDisplay:
      "'New York', 'Iowan Old Style', 'Palatino', 'Georgia', serif",
    fontBody:
      "'Avenir Next', 'Helvetica Neue', -apple-system, sans-serif",
    fontMono:
      "'SF Mono', 'Menlo', 'Courier New', ui-monospace, monospace",
    displayWeight: 600,
    displayTracking: "-0.022em",
    radius: "2px",
    radiusSm: "2px",
    shadow: "none",
    grainOpacity: 0.04,
    grainSeed: 702,
    gridColor: "rgba(22, 21, 19, 0.045)",
    showGrid: false,
    ruleWeight: "1px",
    datumWeight: "2.5px",
    frameAccent: "rule",
    kickerShape: "circle",
  },

  swiss: {
    id: "swiss",
    name: "Kinetic Swiss",
    tagline: "Zero-ornament International Typographic grid with surgical signal orange.",
    mode: "light",
    bg: "#F7F7F4",
    bgTop: "#F9F9F6",
    bgBottom: "#F3F3EE",
    bgAccent: null,
    bgAccent2: null,
    bgGlows: [],
    bgGradient:
      "linear-gradient(180deg, #F9F9F6 0%, #F3F3EE 100%)",
    surface: "#FFFFFF",
    surfaceStrong: "#ECECE5",
    surfaceTint: "rgba(255, 59, 0, 0.07)",
    ink: "#0B0B0C",
    inkMuted: "#4E5056",
    inkFaint: "#8A8C92",
    inkSubtle: "#8A8C92",
    line: "rgba(11, 11, 12, 0.16)",
    lineStrong: "#0B0B0C",
    accent: "#FF3B00",
    accent2: "#16335B",
    accentSoft: "rgba(255, 59, 0, 0.11)",
    accentInk: "#FFFFFF",
    secondary: "#16335B",
    danger: "#D92626",
    dangerSoft: "rgba(217, 38, 38, 0.10)",
    warn: "#C98200",
    warnSoft: "rgba(201, 130, 0, 0.11)",
    ok: "#0E7A4D",
    good: "#0E7A4D",
    okSoft: "rgba(14, 122, 77, 0.10)",
    fontDisplay:
      "'Helvetica Neue', 'Avenir Next', 'Inter', Arial, sans-serif",
    fontBody:
      "'Helvetica Neue', 'Avenir Next', 'Inter', Arial, sans-serif",
    fontMono:
      "'SF Mono', 'Menlo', 'Consolas', ui-monospace, monospace",
    displayWeight: 700,
    displayTracking: "-0.04em",
    radius: "0px",
    radiusSm: "0px",
    shadow: "none",
    grainOpacity: 0.02,
    grainSeed: 703,
    gridColor: "rgba(11, 11, 12, 0.065)",
    showGrid: true,
    ruleWeight: "1.5px",
    datumWeight: "4px",
    frameAccent: "bar",
    kickerShape: "square",
  },

  studio: {
    id: "studio",
    name: "Warm Studio Light",
    tagline: "Scandinavian architectural daylight—calm, tactile, and immediately trustworthy.",
    mode: "light",
    bg: "#FBF8F3",
    bgTop: "#FCF9F4",
    bgBottom: "#F5EFE5",
    bgAccent: "rgba(235, 198, 146, 0.28)",
    bgAccent2: "rgba(15, 118, 110, 0.08)",
    bgGlows: [
      { x: 0.14, y: 0.08, r: 0.66, color: "rgba(235, 198, 146, 0.28)" },
      { x: 0.88, y: 0.92, r: 0.52, color: "rgba(15, 118, 110, 0.08)" },
    ],
    bgGradient:
      "radial-gradient(1250px 820px at 14% 8%, rgba(235, 198, 146, 0.30), transparent 60%), radial-gradient(960px 680px at 88% 92%, rgba(15, 118, 110, 0.08), transparent 62%), linear-gradient(180deg, #FCF9F4 0%, #F5EFE5 100%)",
    surface: "rgba(255, 255, 255, 0.86)",
    surfaceStrong: "#F2EAE0",
    surfaceTint: "rgba(15, 118, 110, 0.08)",
    ink: "#1E1B18",
    inkMuted: "#685F56",
    inkFaint: "#998F84",
    inkSubtle: "#998F84",
    line: "rgba(30, 27, 24, 0.12)",
    lineStrong: "rgba(30, 27, 24, 0.34)",
    accent: "#0F766E",
    accent2: "#D97706",
    accentSoft: "rgba(15, 118, 110, 0.12)",
    accentInk: "#FFFFFF",
    secondary: "#D97706",
    danger: "#C23B3B",
    dangerSoft: "rgba(194, 59, 59, 0.11)",
    warn: "#D97706",
    warnSoft: "rgba(217, 119, 6, 0.13)",
    ok: "#0F766E",
    good: "#0F766E",
    okSoft: "rgba(15, 118, 110, 0.12)",
    fontDisplay:
      "'Avenir Next', 'SF Pro Display', 'Inter', -apple-system, sans-serif",
    fontBody:
      "'Avenir Next', 'SF Pro Text', 'Inter', -apple-system, sans-serif",
    fontMono:
      "'SF Mono', 'Menlo', ui-monospace, monospace",
    displayWeight: 600,
    displayTracking: "-0.028em",
    radius: "14px",
    radiusSm: "8px",
    shadow: "0 18px 46px rgba(30, 27, 24, 0.07)",
    grainOpacity: 0.028,
    grainSeed: 704,
    gridColor: "rgba(30, 27, 24, 0.04)",
    showGrid: false,
    ruleWeight: "1px",
    datumWeight: "2.5px",
    frameAccent: "none",
    kickerShape: "circle",
  },
};

const CUSTOM_LOOKS = new Map();

function normalizeLookObject(raw) {
  const look = raw && typeof raw === "object" && raw.lookKit ? raw.lookKit : raw;
  if (!look || typeof look !== "object" || !look.bg || !look.ink) {
    throw new Error("Look token object must include at least bg and ink.");
  }
  const mode = look.mode === "dark" || look.surface === "dark" ? "dark" : "light";
  const accent2 = look.accent2 || look.secondary || look.accent || look.ink;
  const ok = look.ok || look.good || look.accent || look.ink;
  const inkFaint = look.inkFaint || look.inkSubtle || look.inkMuted || look.ink;
  const radius = look.radius ?? "8px";
  return {
    ...look,
    id: String(look.id || "custom"),
    name: look.name || String(look.id || "Custom Look"),
    mode,
    bgTop: look.bgTop || look.bg,
    bgBottom: look.bgBottom || look.bg,
    bgGradient: look.bgGradient || `linear-gradient(180deg, ${look.bgTop || look.bg} 0%, ${look.bgBottom || look.bg} 100%)`,
    surface: look.surface || look.surfaceSolid || look.bg,
    surfaceStrong: look.surfaceStrong || look.surfaceElevated || look.surfaceSolid || look.bg,
    inkMuted: look.inkMuted || look.ink,
    inkFaint,
    inkSubtle: look.inkSubtle || inkFaint,
    accent2,
    secondary: look.secondary || accent2,
    ok,
    good: look.good || ok,
    line: look.line || look.border || (mode === "dark" ? "rgba(255, 255, 255, 0.14)" : "rgba(0, 0, 0, 0.14)"),
    lineStrong: look.lineStrong || look.borderSolid || (mode === "dark" ? "rgba(255, 255, 255, 0.30)" : "rgba(0, 0, 0, 0.36)"),
    radius,
    radiusSm: look.radiusSm ?? radius,
    kickerShape: look.kickerShape || (parseFloat(radius) === 0 ? "square" : "circle"),
    frameAccent: look.frameAccent || (parseFloat(radius) === 0 ? "bar" : look.tone === "editorial" ? "rule" : "none"),
  };
}

export function registerLook(lookOrTheme) {
  const normalized = normalizeLookObject(lookOrTheme);
  CUSTOM_LOOKS.set(normalized.id, normalized);
  return normalized;
}

function pickColorScriptBeat(beatOrScript, selector = 0) {
  if (!beatOrScript || typeof beatOrScript !== "object") return null;
  if (!Array.isArray(beatOrScript.beats)) return beatOrScript;
  const beats = beatOrScript.beats;
  if (beats.length === 0) return null;
  if (typeof selector === "number" && Number.isInteger(selector)) {
    const idx = Math.max(0, Math.min(beats.length - 1, selector));
    return beats[idx];
  }
  if (typeof selector === "string" && selector.trim()) {
    const needle = selector.trim().toLowerCase();
    const match = beats.find(
      (b) =>
        String(b.id || "").toLowerCase() === needle ||
        String(b.role || "").toLowerCase() === needle ||
        String(b.beatNumber ?? "") === needle,
    );
    if (match) return match;
  }
  return beats[0];
}

export function applyBeatColorScript(lookOrId, beatOrScript, selector = 0) {
  const base = resolveLook(lookOrId);
  if (!beatOrScript) return base;
  const beat = pickColorScriptBeat(beatOrScript, selector);
  if (!beat) return base;
  const beatTokens =
    beat.lookKit && typeof beat.lookKit === "object"
      ? beat.lookKit
      : beat.tokens && typeof beat.tokens === "object"
        ? beat.tokens
        : beat;
  const merged = normalizeLookObject({
    ...base,
    ...beatTokens,
  });
  return {
    ...merged,
    colorBeat: {
      beatIndex: beat.beatIndex ?? 0,
      beatNumber: beat.beatNumber ?? (beat.beatIndex ?? 0) + 1,
      role: beat.role ?? merged.colorScriptRole ?? null,
      label: beat.label ?? null,
      intensity: merged.colorScriptIntensity ?? beat.intensity ?? null,
      brandDriftDeltaE: beat.telemetry?.brandDriftDeltaE ?? null,
    },
  };
}

export function resolveBeatLook(idOrLook = "obsidian", beatOrScript = null, selector = 0) {
  return applyBeatColorScript(idOrLook, beatOrScript, selector);
}

export function resolveLook(idOrLook = "obsidian", opts = null) {
  let base;
  if (idOrLook && typeof idOrLook === "object") {
    base = normalizeLookObject(idOrLook);
  } else {
    const key = String(idOrLook || "obsidian");
    base = LOOKS[key] || CUSTOM_LOOKS.get(key);
    if (!base) {
      const valid = [...Object.keys(LOOKS), ...CUSTOM_LOOKS.keys()].join(", ");
      throw new Error(`Unknown look "${key}". Valid: ${valid}`);
    }
  }
  if (opts && typeof opts === "object" && (opts.colorBeat || opts.colorScript)) {
    return applyBeatColorScript(
      base,
      opts.colorBeat || opts.colorScript,
      opts.beatIndex ?? opts.beatId ?? opts.role ?? opts.beat ?? 0,
    );
  }
  return base;
}

export function getLook(idOrLook = "obsidian", opts = null) {
  return resolveLook(idOrLook, opts);
}

export function lookCSS(look) {
  return `
    :root {
      --lk-bg: ${look.bg};
      --lk-surface: ${look.surface};
      --lk-surface-strong: ${look.surfaceStrong};
      --lk-surface-tint: ${look.surfaceTint};
      --lk-ink: ${look.ink};
      --lk-ink-muted: ${look.inkMuted};
      --lk-ink-faint: ${look.inkFaint};
      --lk-line: ${look.line};
      --lk-line-strong: ${look.lineStrong};
      --lk-accent: ${look.accent};
      --lk-accent-soft: ${look.accentSoft};
      --lk-accent-ink: ${look.accentInk};
      --lk-secondary: ${look.secondary};
      --lk-danger: ${look.danger};
      --lk-danger-soft: ${look.dangerSoft};
      --lk-warn: ${look.warn};
      --lk-warn-soft: ${look.warnSoft};
      --lk-ok: ${look.ok};
      --lk-ok-soft: ${look.okSoft};
      --lk-font-display: ${look.fontDisplay};
      --lk-font-body: ${look.fontBody};
      --lk-font-mono: ${look.fontMono};
      --lk-display-weight: ${look.displayWeight};
      --lk-display-tracking: ${look.displayTracking};
      --lk-radius: ${look.radius};
      --lk-radius-sm: ${look.radiusSm};
      --lk-shadow: ${look.shadow};
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0;
      width: 1920px; height: 1080px;
      overflow: hidden;
      background: ${look.bg};
      color: ${look.ink};
      font-family: ${look.fontBody};
      -webkit-font-smoothing: antialiased;
      text-rendering: geometricPrecision;
    }
    .lk-stage {
      position: relative;
      width: 1920px;
      height: 1080px;
      background: ${look.bgGradient};
      overflow: hidden;
      padding: 84px 96px;
      display: flex;
      flex-direction: column;
    }
    .lk-grid-layer {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 1;
    }
    .lk-grain-layer {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 50;
      opacity: ${look.grainOpacity};
      mix-blend-mode: ${look.mode === "dark" ? "screen" : "multiply"};
    }
    .lk-content {
      position: relative;
      z-index: 10;
      flex: 1;
      display: flex;
      flex-direction: column;
    }
    .lk-kicker {
      font-family: ${look.fontMono};
      font-size: 22px;
      font-weight: 600;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: ${look.inkMuted};
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .lk-kicker-dot {
      width: 9px;
      height: 9px;
      border-radius: ${look.kickerShape === "square" || parseFloat(look.radius) === 0 ? "0px" : "999px"};
      background: ${look.accent};
      display: inline-block;
    }
    .lk-hero {
      font-family: ${look.fontDisplay};
      font-weight: ${look.displayWeight};
      letter-spacing: ${look.displayTracking};
      line-height: 0.98;
      color: ${look.ink};
      margin: 0;
    }
    .lk-display {
      font-family: ${look.fontDisplay};
      font-size: 76px;
      font-weight: ${look.displayWeight};
      letter-spacing: ${look.displayTracking};
      line-height: 1.04;
      color: ${look.ink};
      margin: 0;
    }
    .lk-title {
      font-family: ${look.fontDisplay};
      font-size: 40px;
      font-weight: ${look.displayWeight};
      letter-spacing: -0.02em;
      line-height: 1.15;
      color: ${look.ink};
      margin: 0;
    }
    .lk-label {
      font-family: ${look.fontBody};
      font-size: 28px;
      font-weight: 500;
      line-height: 1.3;
      color: ${look.inkMuted};
      margin: 0;
    }
    .lk-mono {
      font-family: ${look.fontMono};
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.04em;
    }
    .lk-panel {
      background: ${look.surface};
      border: ${look.ruleWeight} solid ${look.line};
      border-radius: ${look.radius};
      box-shadow: ${look.shadow};
    }
    .lk-chip {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 8px 20px;
      border-radius: ${look.radiusSm};
      font-family: ${look.fontMono};
      font-size: 22px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      border: 1px solid ${look.line};
    }
  `;
}

export function applyLook(id = "obsidian") {
  const look = getLook(id);
  let style = document.getElementById("lk-theme-style");
  if (!style) {
    style = document.createElement("style");
    style.id = "lk-theme-style";
    document.head.appendChild(style);
  }
  style.textContent = lookCSS(look);
  return look;
}

export function grainSVG(id = "lk-noise") {
  return `
    <svg class="lk-grain-layer" width="1920" height="1080" viewBox="0 0 1920 1080" xmlns="http://www.w3.org/2000/svg">
      <filter id="${id}">
        <feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="3" stitchTiles="stitch" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <rect width="1920" height="1080" filter="url(#${id})" />
    </svg>
  `;
}

export function gridSVG(look) {
  if (!look.showGrid) return "";
  const cols = 12;
  const margin = 96;
  const usable = 1920 - margin * 2;
  const step = usable / cols;
  let lines = "";
  for (let i = 0; i <= cols; i++) {
    const x = Math.round(margin + i * step);
    lines += `<line x1="${x}" y1="0" x2="${x}" y2="1080" stroke="${look.gridColor}" stroke-width="1" />`;
  }
  for (const y of [84, 360, 540, 720, 996]) {
    lines += `<line x1="0" y1="${y}" x2="1920" y2="${y}" stroke="${look.gridColor}" stroke-width="1" />`;
  }
  return `<svg class="lk-grid-layer" width="1920" height="1080" viewBox="0 0 1920 1080" xmlns="http://www.w3.org/2000/svg">${lines}</svg>`;
}

export function stageShell(look, { kicker = "", content = "", extraStyle = "" } = {}) {
  return `
    <div class="lk-stage" style="${extraStyle}">
      ${gridSVG(look)}
      <div class="lk-content">
        ${kicker ? `<div class="lk-kicker"><span class="lk-kicker-dot"></span><span>${kicker}</span></div>` : ""}
        ${content}
      </div>
      ${grainSVG("lk-grain-" + look.id)}
    </div>
  `;
}

// Optional Canvas 2D helper for canvas-based storyboards needing the same atmospheric depth and grain.
export function drawCanvasAtmosphere(ctx, look, width = 1920, height = 1080) {
  ctx.save();
  ctx.fillStyle = look.bg;
  ctx.fillRect(0, 0, width, height);
  const g1 = ctx.createRadialGradient(width * 0.16, height * 0.12, 0, width * 0.16, height * 0.12, width * 0.65);
  g1.addColorStop(0, look.accentSoft);
  g1.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}
