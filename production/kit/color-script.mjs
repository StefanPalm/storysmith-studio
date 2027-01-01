#!/usr/bin/env node
// StorySmith Studio — Brand-Aware Pixar Color Script Engine
// Zero-dependency Node ESM beat-by-beat emotional color & lighting arc solver.
// Modulates any Look-Kit preset or theme-forge.mjs brand identity across a story's
// narrative beats in Cartesian OkLab (a, b) space (preventing polar OkLCH magenta
// hue-wrapping on low-chroma dark grounds) while running theme-forge.mjs's APCA
// (SAPC 0.0.98G-4g) + WCAG 2.1 + Machado (2009) Deuteranopia solver on EVERY beat.
//
// Key v4 safeguards:
//   1. Brand-aware 3-position intensity dial (0.0 Static / 0.55 Executive / 1.0 Cinema):
//      - Unbranded Look-Kits default to 0.55 (Executive) so talks feel alive without overwhelm.
//      - Forged corporate brand templates (theme-forge / --brand-locked / --theme) default
//        to 0.0 (Static) unless the author explicitly opts in via intensity / --intensity.
//   2. Crisis-vs-resolution hue separation guard:
//      - Crisis beats lean crimson/terracotta while resolution beats lean cool daylight /
//        slate-emerald, with an explicit OkLab hue-angle separation guard (>= 60 deg) so
//        crisis and resolution never collapse into the same warm-amber hue.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  clamp,
  normalizeHex,
  hexToOklch,
  oklchToHex,
  mixHex,
  hexToRgba,
  apcaContrast,
  wcagContrast,
  oklabDistance,
  cvdDistance,
  solveContrastColor,
  auditChartSeries,
  auditTheme,
  forgeTheme,
  BRAND_PRESETS,
  HOSTILE_STRESS_CASES,
} from "./theme-forge.mjs";

const KIT_DIR = path.dirname(fileURLToPath(import.meta.url));

async function loadBrowserEsm(filename) {
  const src = fs.readFileSync(path.join(KIT_DIR, filename), "utf8");
  return import(`data:text/javascript;base64,${Buffer.from(src, "utf8").toString("base64")}`);
}

// production/kit/look-kit.js and stage-3d.js use browser ESM under repo "type": "commonjs".
const { LOOKS } = await loadBrowserEsm("look-kit.js");
const { STAGE_LOOKS } = await loadBrowserEsm("stage-3d.js");

// ---------------------------------------------------------------------------
// 1. Intensity Presets, Separation Guard & Emotional Roles
// ---------------------------------------------------------------------------

export const INTENSITY_PRESETS = Object.freeze({
  static: 0.0,
  executive: 0.55,
  cinema: 1.0,
});

export const MIN_CRISIS_RESOLUTION_HUE_DEG = 60;

/**
 * Each emotional role defines bounded Cartesian OkLab surface modulation,
 * directional atmospheric glow geometry, accent chroma envelope, and 3D stage
 * key/rim lighting cues. All values are scaled by `intensity` and then passed
 * through theme-forge's APCA + WCAG + Deuteranopia repair solver.
 */
export const EMOTIONAL_ROLES = Object.freeze({
  setup: {
    id: "setup",
    label: "Setup",
    mood: "Grounded neutral, crisp establishing clarity",
    temperature: -0.15, // -1 = cool, 0 = neutral, +1 = warm
    dark: {
      surfaceLDelta: 0.008,
      bgTopLDelta: 0.022,
      bgBottomLDelta: -0.012,
      tempHue: 235,
      tempBlend: 0.25,
      surfaceChromaScale: 1.05,
      surfaceChromaFloor: 0.014,
      accentChromaScale: 0.94,
      accentHueShift: -2,
      glowPrimary: { x: 0.16, y: 0.12, r: 0.64, hueMode: "brand", alpha: 0.13 },
      glowSecondary: { x: 0.86, y: 0.88, r: 0.50, hueMode: "cool", alpha: 0.09 },
      keyLightHex: "#EDF4FF",
      rimLightHex: "#60A5FA",
      exposureDelta: 0.0,
      fogDelta: 0.0,
    },
    light: {
      surfaceLDelta: 0.004,
      bgTopLDelta: 0.010,
      bgBottomLDelta: -0.010,
      tempHue: 230,
      tempBlend: 0.16,
      surfaceChromaScale: 0.95,
      surfaceChromaFloor: 0.008,
      accentChromaScale: 0.95,
      accentHueShift: -2,
      glowPrimary: { x: 0.16, y: 0.10, r: 0.64, hueMode: "brand", alpha: 0.075 },
      glowSecondary: { x: 0.86, y: 0.90, r: 0.50, hueMode: "cool", alpha: 0.06 },
      keyLightHex: "#F7FAFF",
      rimLightHex: "#93C5FD",
      exposureDelta: 0.0,
      fogDelta: 0.0,
    },
    keyAzimuthDeg: 35,
    keyElevationDeg: 48,
  },

  tension: {
    id: "tension",
    label: "Tension",
    mood: "Rising pressure, taut cool slate-indigo compression",
    temperature: -0.68,
    dark: {
      surfaceLDelta: -0.014,
      bgTopLDelta: 0.008,
      bgBottomLDelta: -0.024,
      tempHue: 258,
      tempBlend: 0.68,
      surfaceChromaScale: 1.55,
      surfaceChromaFloor: 0.024,
      accentChromaScale: 0.84,
      accentHueShift: 6,
      glowPrimary: { x: 0.84, y: 0.16, r: 0.60, hueMode: "indigo", alpha: 0.17 },
      glowSecondary: { x: 0.14, y: 0.86, r: 0.52, hueMode: "brand", alpha: 0.08 },
      keyLightHex: "#D4E0FF",
      rimLightHex: "#818CF8",
      exposureDelta: -0.06,
      fogDelta: 0.002,
    },
    light: {
      surfaceLDelta: -0.018,
      bgTopLDelta: -0.006,
      bgBottomLDelta: -0.026,
      tempHue: 252,
      tempBlend: 0.58,
      surfaceChromaScale: 1.45,
      surfaceChromaFloor: 0.014,
      accentChromaScale: 0.86,
      accentHueShift: 5,
      glowPrimary: { x: 0.84, y: 0.14, r: 0.60, hueMode: "indigo", alpha: 0.10 },
      glowSecondary: { x: 0.14, y: 0.88, r: 0.48, hueMode: "cool", alpha: 0.07 },
      keyLightHex: "#E8EEFA",
      rimLightHex: "#6366F1",
      exposureDelta: -0.04,
      fogDelta: 0.002,
    },
    keyAzimuthDeg: 118,
    keyElevationDeg: 34,
  },

  crisis: {
    id: "crisis",
    label: "Crisis",
    mood: "Deep dark contrast, crimson-terracotta alert spotlight",
    temperature: 0.68, // hot crimson-terracotta edge, unmistakably distinct from cool daylight resolution
    dark: {
      surfaceLDelta: -0.030,
      bgTopLDelta: -0.010,
      bgBottomLDelta: -0.036,
      tempHue: 20, // crimson-terracotta
      tempBlend: 0.72,
      surfaceChromaScale: 1.85,
      surfaceChromaFloor: 0.028,
      accentChromaScale: 1.12,
      accentHueShift: -8,
      glowPrimary: { x: 0.78, y: 0.20, r: 0.62, hueMode: "ember", alpha: 0.20 },
      glowSecondary: { x: 0.16, y: 0.86, r: 0.56, hueMode: "terracotta", alpha: 0.13 },
      keyLightHex: "#FFD4CC",
      rimLightHex: "#FB7185",
      exposureDelta: -0.10,
      fogDelta: 0.003,
    },
    light: {
      surfaceLDelta: -0.030,
      bgTopLDelta: -0.016,
      bgBottomLDelta: -0.036,
      tempHue: 22, // terracotta-crimson
      tempBlend: 0.68,
      surfaceChromaScale: 1.65,
      surfaceChromaFloor: 0.018,
      accentChromaScale: 1.10,
      accentHueShift: -7,
      glowPrimary: { x: 0.78, y: 0.18, r: 0.60, hueMode: "ember", alpha: 0.12 },
      glowSecondary: { x: 0.16, y: 0.86, r: 0.50, hueMode: "terracotta", alpha: 0.085 },
      keyLightHex: "#FFE6E0",
      rimLightHex: "#E11D48",
      exposureDelta: -0.06,
      fogDelta: 0.003,
    },
    keyAzimuthDeg: 148,
    keyElevationDeg: 22,
  },

  pivot: {
    id: "pivot",
    label: "Pivot",
    mood: "Clean luminous insight spark and color break",
    temperature: -0.05,
    dark: {
      surfaceLDelta: 0.024,
      bgTopLDelta: 0.044,
      bgBottomLDelta: 0.004,
      tempHue: 205,
      tempBlend: 0.42,
      surfaceChromaScale: 1.35,
      surfaceChromaFloor: 0.020,
      accentChromaScale: 1.16,
      accentHueShift: 0,
      glowPrimary: { x: 0.50, y: 0.10, r: 0.72, hueMode: "brand", alpha: 0.20 },
      glowSecondary: { x: 0.84, y: 0.84, r: 0.50, hueMode: "spark", alpha: 0.12 },
      keyLightHex: "#FFFFFF",
      rimLightHex: "#38BDF8",
      exposureDelta: 0.12,
      fogDelta: -0.002,
    },
    light: {
      surfaceLDelta: 0.014,
      bgTopLDelta: 0.020,
      bgBottomLDelta: 0.004,
      tempHue: 200,
      tempBlend: 0.26,
      surfaceChromaScale: 1.10,
      surfaceChromaFloor: 0.010,
      accentChromaScale: 1.14,
      accentHueShift: 0,
      glowPrimary: { x: 0.50, y: 0.10, r: 0.70, hueMode: "brand", alpha: 0.11 },
      glowSecondary: { x: 0.84, y: 0.84, r: 0.48, hueMode: "spark", alpha: 0.08 },
      keyLightHex: "#FFFFFF",
      rimLightHex: "#0EA5E9",
      exposureDelta: 0.08,
      fogDelta: -0.002,
    },
    keyAzimuthDeg: 0,
    keyElevationDeg: 62,
  },

  proof: {
    id: "proof",
    label: "Proof",
    mood: "Grounded empirical clarity, steady verified calm",
    temperature: -0.10,
    dark: {
      surfaceLDelta: 0.012,
      bgTopLDelta: 0.024,
      bgBottomLDelta: -0.006,
      tempHue: 170,
      tempBlend: 0.45,
      surfaceChromaScale: 1.30,
      surfaceChromaFloor: 0.018,
      accentChromaScale: 0.96,
      accentHueShift: 2,
      glowPrimary: { x: 0.20, y: 0.82, r: 0.66, hueMode: "verified", alpha: 0.15 },
      glowSecondary: { x: 0.82, y: 0.16, r: 0.50, hueMode: "brand", alpha: 0.10 },
      keyLightHex: "#EEFFF9",
      rimLightHex: "#34D399",
      exposureDelta: 0.04,
      fogDelta: -0.001,
    },
    light: {
      surfaceLDelta: 0.006,
      bgTopLDelta: 0.012,
      bgBottomLDelta: -0.006,
      tempHue: 168,
      tempBlend: 0.34,
      surfaceChromaScale: 1.15,
      surfaceChromaFloor: 0.010,
      accentChromaScale: 0.96,
      accentHueShift: 2,
      glowPrimary: { x: 0.20, y: 0.84, r: 0.64, hueMode: "verified", alpha: 0.10 },
      glowSecondary: { x: 0.82, y: 0.16, r: 0.48, hueMode: "brand", alpha: 0.065 },
      keyLightHex: "#F5FFF9",
      rimLightHex: "#10B981",
      exposureDelta: 0.03,
      fogDelta: -0.001,
    },
    keyAzimuthDeg: 28,
    keyElevationDeg: 54,
  },

  breath: {
    id: "breath",
    label: "Breath",
    mood: "Contemplative exhale, desaturated quiet space",
    temperature: 0.08,
    dark: {
      surfaceLDelta: 0.004,
      bgTopLDelta: 0.012,
      bgBottomLDelta: -0.008,
      tempHue: 220,
      tempBlend: 0.18,
      surfaceChromaScale: 0.65,
      surfaceChromaFloor: 0.007,
      accentChromaScale: 0.78,
      accentHueShift: 0,
      glowPrimary: { x: 0.50, y: 0.50, r: 0.70, hueMode: "brand", alpha: 0.075 },
      glowSecondary: { x: 0.18, y: 0.18, r: 0.45, hueMode: "cool", alpha: 0.045 },
      keyLightHex: "#F6F7FA",
      rimLightHex: "#94A3B8",
      exposureDelta: -0.02,
      fogDelta: 0.001,
    },
    light: {
      surfaceLDelta: 0.008,
      bgTopLDelta: 0.012,
      bgBottomLDelta: 0.000,
      tempHue: 210,
      tempBlend: 0.14,
      surfaceChromaScale: 0.60,
      surfaceChromaFloor: 0.005,
      accentChromaScale: 0.80,
      accentHueShift: 0,
      glowPrimary: { x: 0.50, y: 0.50, r: 0.68, hueMode: "brand", alpha: 0.055 },
      glowSecondary: { x: 0.82, y: 0.18, r: 0.44, hueMode: "cool", alpha: 0.04 },
      keyLightHex: "#FAFBFD",
      rimLightHex: "#CBD5E1",
      exposureDelta: 0.0,
      fogDelta: 0.0,
    },
    keyAzimuthDeg: 18,
    keyElevationDeg: 58,
  },

  resolution: {
    id: "resolution",
    label: "Resolution",
    mood: "Open cool daylight & slate-emerald clarity, crisp emotional closure",
    temperature: -0.24, // cool slate-emerald daylight, cleanly opposite crimson/terracotta crisis
    dark: {
      surfaceLDelta: 0.028,
      bgTopLDelta: 0.048,
      bgBottomLDelta: 0.008,
      tempHue: 184, // cool daylight slate-emerald (~164 deg away from crisis)
      tempBlend: 0.74,
      surfaceChromaScale: 1.38,
      surfaceChromaFloor: 0.018,
      accentChromaScale: 1.04,
      accentHueShift: 4,
      glowPrimary: { x: 0.22, y: 0.12, r: 0.72, hueMode: "daylight", alpha: 0.17 },
      glowSecondary: { x: 0.84, y: 0.86, r: 0.56, hueMode: "verified", alpha: 0.11 },
      keyLightHex: "#EEFFF9",
      rimLightHex: "#5EEAD4",
      exposureDelta: 0.10,
      fogDelta: -0.002,
    },
    light: {
      surfaceLDelta: 0.010,
      bgTopLDelta: 0.016,
      bgBottomLDelta: -0.004,
      tempHue: 180, // crisp daylight slate-emerald (~158 deg away from crisis)
      tempBlend: 0.76,
      surfaceChromaScale: 1.42,
      surfaceChromaFloor: 0.013,
      accentChromaScale: 1.04,
      accentHueShift: 4,
      glowPrimary: { x: 0.22, y: 0.10, r: 0.70, hueMode: "daylight", alpha: 0.12 },
      glowSecondary: { x: 0.84, y: 0.88, r: 0.54, hueMode: "verified", alpha: 0.08 },
      keyLightHex: "#F2FFFC",
      rimLightHex: "#0D9488",
      exposureDelta: 0.06,
      fogDelta: -0.002,
    },
    keyAzimuthDeg: -38,
    keyElevationDeg: 38,
  },
});

export const ROLE_IDS = Object.freeze(Object.keys(EMOTIONAL_ROLES));

export const ARC_PRESETS = Object.freeze({
  static: {
    id: "static",
    name: "Static Baseline",
    description: "Unchanged base Look-Kit across every beat (control baseline and default for locked corporate brands).",
    intensityDefault: INTENSITY_PRESETS.static,
    roles: ["setup", "setup", "setup", "setup", "setup", "setup"],
  },
  "classic-arc": {
    id: "classic-arc",
    name: "Classic Pixar Arc",
    description: "Grounded neutral -> rising cool tension -> crimson-terracotta crisis -> luminous pivot -> grounded proof -> cool daylight resolution.",
    intensityDefault: INTENSITY_PRESETS.executive,
    roles: ["setup", "tension", "crisis", "pivot", "proof", "resolution"],
  },
  "crisis-to-clarity": {
    id: "crisis-to-clarity",
    name: "Crisis to Clarity",
    description: "Opens in media res at crimson alert, unpacks tension, breaks into insight, verifies with proof, exhales, and resolves in cool daylight.",
    intensityDefault: INTENSITY_PRESETS.executive,
    roles: ["crisis", "tension", "pivot", "proof", "breath", "resolution"],
  },
  "kishotenketsu-turn": {
    id: "kishotenketsu-turn",
    name: "Kishotenketsu Turn",
    description: "East Asian 4-part twist structure without heavy dark crisis: setup -> quiet breath -> bright reframe -> proof -> subtle tension -> cool daylight synthesis.",
    intensityDefault: INTENSITY_PRESETS.executive,
    roles: ["setup", "breath", "pivot", "proof", "tension", "resolution"],
  },
  "quiet-revelation": {
    id: "quiet-revelation",
    name: "Quiet Revelation",
    description: "Restrained editorial cadence for executive briefings: subtle temperature & luminance breathing with zero theatrical shock.",
    intensityDefault: INTENSITY_PRESETS.executive,
    roles: ["breath", "setup", "tension", "breath", "pivot", "resolution"],
  },
});

export const ARC_IDS = Object.freeze(Object.keys(ARC_PRESETS));

// ---------------------------------------------------------------------------
// 2. Helpers: Circular Hue Math, Intensity Resolution & Theme Normalization
// ---------------------------------------------------------------------------

function shortestHueDelta(fromH, toH) {
  let d = ((toH - fromH + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

function parseColorToHex(color, fallback = "#121723") {
  if (typeof color === "string") {
    const s = color.trim();
    if (s.startsWith("#")) return normalizeHex(s);
    const m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
      const hex = [m[1], m[2], m[3]]
        .map((n) => clamp(Number(n), 0, 255).toString(16).padStart(2, "0"))
        .join("");
      return `#${hex.toUpperCase()}`;
    }
  }
  return normalizeHex(fallback);
}

/**
 * Resolves the 3-position brand-aware intensity dial:
 *   - Explicit numeric or preset ("static" | "executive" | "cinema") always wins.
 *   - Static arc defaults to 0.0.
 *   - Active corporate brand template (brandLocked = true) defaults to 0.0 (Static).
 *   - Unbranded Look-Kit (brandLocked = false) defaults to 0.55 (Executive).
 */
export function resolveIntensity({ intensity = null, brandLocked = false, arc = "classic-arc" } = {}) {
  const classifyPreset = (val) => {
    if (Math.abs(val - INTENSITY_PRESETS.static) < 1e-6) return "static";
    if (Math.abs(val - INTENSITY_PRESETS.executive) < 1e-6) return "executive";
    if (Math.abs(val - INTENSITY_PRESETS.cinema) < 1e-6) return "cinema";
    return "custom";
  };

  if (intensity !== null && intensity !== undefined && intensity !== "") {
    if (typeof intensity === "string") {
      const key = intensity.trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(INTENSITY_PRESETS, key)) {
        const value = INTENSITY_PRESETS[key];
        return { value, preset: key, source: "explicit" };
      }
    }
    const num = Number(intensity);
    if (!Number.isFinite(num)) {
      throw new Error(
        `Invalid intensity "${intensity}". Use 0.0..1.5 or preset: ${Object.keys(INTENSITY_PRESETS).join(", ")}.`,
      );
    }
    const value = Number(clamp(num, 0, 1.5).toFixed(4));
    return { value, preset: classifyPreset(value), source: "explicit" };
  }

  if (arc === "static") {
    return { value: INTENSITY_PRESETS.static, preset: "static", source: "static-arc-default" };
  }

  if (brandLocked) {
    return { value: INTENSITY_PRESETS.static, preset: "static", source: "brand-lock-default" };
  }

  return {
    value: INTENSITY_PRESETS.executive,
    preset: "executive",
    source: "unbranded-executive-default",
  };
}

/**
 * Resolves a Look-Kit ID, theme-forge preset name, Brand DNA object, forged bundle,
 * or raw lookKit object into a normalized { baseLook, baseStage3d, baseDna, source, brandLocked }.
 */
export function resolveBaseTheme(baseInput = "obsidian", { brandLocked = null } = {}) {
  const resolveLock = (inferred) => (typeof brandLocked === "boolean" ? brandLocked : inferred);

  if (typeof baseInput === "string") {
    const key = baseInput.trim().toLowerCase();
    if (LOOKS[key]) {
      const look = LOOKS[key];
      const stage = STAGE_LOOKS[key] || STAGE_LOOKS[look.mode === "dark" ? "obsidian" : "studio"];
      return {
        source: `look-kit:${key}`,
        brandLocked: resolveLock(false),
        baseLook: normalizeLookTokens(look),
        baseStage3d: { ...stage },
        baseDna: {
          id: look.id,
          name: look.name,
          primaryHex: normalizeHex(look.accent),
          accentHex: normalizeHex(look.accent2 || look.secondary || look.accent),
          surface: look.mode === "dark" ? "dark" : "light",
          tone:
            look.id === "editorial"
              ? "editorial"
              : look.id === "swiss"
                ? "bold"
                : look.id === "studio"
                  ? "warm"
                  : "technical",
          density: look.showGrid ? "structured" : "airy",
        },
      };
    }
    if (BRAND_PRESETS[key]) {
      const forged = forgeTheme(BRAND_PRESETS[key]);
      return {
        source: `theme-forge:${key}`,
        brandLocked: resolveLock(true),
        baseLook: normalizeLookTokens(forged.lookKit),
        baseStage3d: { ...forged.stage3d },
        baseDna: { ...forged.dna },
      };
    }
    throw new Error(
      `Unknown base theme "${baseInput}". Valid Look-Kits: ${Object.keys(LOOKS).join(", ")}. Valid Theme-Forge presets: ${Object.keys(BRAND_PRESETS).join(", ")}.`,
    );
  }

  if (baseInput && typeof baseInput === "object") {
    if (baseInput.lookKit && baseInput.stage3d) {
      const inferredLock = Boolean(baseInput.brandLocked ?? baseInput.dna ?? true);
      return {
        source: `forged:${baseInput.dna?.id || baseInput.lookKit.id || "custom"}`,
        brandLocked: resolveLock(inferredLock),
        baseLook: normalizeLookTokens(baseInput.lookKit),
        baseStage3d: { ...baseInput.stage3d },
        baseDna: baseInput.dna ? { ...baseInput.dna } : null,
      };
    }
    if (baseInput.primaryHex || baseInput.primary) {
      const forged = forgeTheme(baseInput);
      return {
        source: `forged-dna:${forged.dna.id}`,
        brandLocked: resolveLock(true),
        baseLook: normalizeLookTokens(forged.lookKit),
        baseStage3d: { ...forged.stage3d },
        baseDna: { ...forged.dna },
      };
    }
    if (baseInput.bg && baseInput.ink) {
      const norm = normalizeLookTokens(baseInput);
      const fallbackStage = STAGE_LOOKS[norm.mode === "dark" ? "obsidian" : "studio"];
      return {
        source: `look-object:${norm.id}`,
        brandLocked: resolveLock(Boolean(baseInput.brandLocked)),
        baseLook: norm,
        baseStage3d: { ...fallbackStage, id: norm.id, name: `${norm.name} 3D Stage` },
        baseDna: null,
      };
    }
  }

  throw new Error(
    "resolveBaseTheme requires a Look-Kit ID, Theme-Forge preset ID, Brand DNA object, forged theme, or lookKit object.",
  );
}

function normalizeLookTokens(raw) {
  const mode = raw.mode === "dark" || raw.surface === "dark" ? "dark" : "light";
  const bg = normalizeHex(raw.bg);
  const bgTop = normalizeHex(raw.bgTop || bg);
  const bgBottom = normalizeHex(raw.bgBottom || bg);
  const surfaceSolid = parseColorToHex(
    raw.surfaceSolid || raw.surface,
    mode === "dark" ? mixHex(bg, "#FFFFFF", 0.06) : "#FFFFFF",
  );
  const surfaceElevated = parseColorToHex(
    raw.surfaceElevated || raw.surfaceStrong,
    mode === "dark" ? mixHex(surfaceSolid, "#FFFFFF", 0.07) : mixHex(bg, "#000000", 0.05),
  );
  const accent = normalizeHex(raw.accent || raw.ink);
  const accent2 = normalizeHex(raw.accent2 || raw.secondary || accent);
  const good = normalizeHex(raw.good || raw.ok || (mode === "dark" ? "#34D399" : "#0F766E"));
  const warn = normalizeHex(raw.warn || (mode === "dark" ? "#FBBF24" : "#B7791F"));
  const danger = normalizeHex(raw.danger || (mode === "dark" ? "#FB7185" : "#B83227"));
  const ink = normalizeHex(raw.ink);
  const inkMuted = normalizeHex(raw.inkMuted || ink);
  const inkSubtle = normalizeHex(raw.inkSubtle || raw.inkFaint || inkMuted);
  const accentInk = normalizeHex(raw.accentInk || (mode === "dark" ? "#04131E" : "#FFFFFF"));
  const chartSeries =
    Array.isArray(raw.chartSeries) && raw.chartSeries.length >= 5
      ? raw.chartSeries.slice(0, 5).map(normalizeHex)
      : [accent, accent2, good, warn, danger];

  return {
    ...raw,
    id: String(raw.id || "custom"),
    name: String(raw.name || raw.id || "Custom Look"),
    mode,
    bg,
    bgTop,
    bgBottom,
    surfaceSolid,
    surfaceElevated,
    ink,
    inkMuted,
    inkSubtle,
    inkFaint: inkSubtle,
    accent,
    accent2,
    secondary: accent2,
    accentInk,
    good,
    ok: good,
    warn,
    danger,
    chartSeries,
  };
}

function pickVerifiedInverseInk(fillHex, brandHue) {
  const candidates = [
    oklchToHex({ L: 0.99, C: 0.005, H: brandHue }),
    "#FFFFFF",
    oklchToHex({ L: 0.08, C: 0.015, H: brandHue }),
    "#05070B",
  ];
  let best = null;
  let bestScore = -1;
  for (const c of candidates) {
    const absLc = Math.abs(apcaContrast(c, fillHex));
    const cr = wcagContrast(c, fillHex);
    const passes = absLc >= 60 && cr >= 4.5;
    const score = (passes ? 1000 : 0) + absLc + cr * 4;
    if (score > bestScore) {
      bestScore = score;
      best = { hex: c, absLc, cr, passes };
    }
  }
  return best;
}

function solveAccentWithInverse({ token, candidateHex, backgrounds, mode, brandHue, surfaceLabel }) {
  const first = solveContrastColor({
    token,
    candidateHex,
    backgrounds,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  const inv = pickVerifiedInverseInk(first.hex, brandHue);
  if (inv && inv.passes) {
    return { ...first, accentInk: inv.hex };
  }

  const lch = hexToOklch(first.hex);
  const dirs = mode === "dark" ? [1, -1] : [-1, 1];
  for (const dir of dirs) {
    for (let step = 1; step <= 26; step++) {
      const testL = clamp(lch.L + dir * step * 0.015, 0.14, 0.92);
      const testHex = oklchToHex({ L: testL, C: lch.C, H: lch.H });
      const bgPass = backgrounds.every(
        (b) => Math.abs(apcaContrast(testHex, b)) >= 60 && wcagContrast(testHex, b) >= 4.5,
      );
      if (!bgPass) continue;
      const testInv = pickVerifiedInverseInk(testHex, brandHue);
      if (testInv && testInv.passes) {
        return {
          ...first,
          hex: testHex,
          repaired: true,
          accentInk: testInv.hex,
          repair: {
            token,
            reason: "contrast-and-inverse-ink-repair",
            beforeHex: normalizeHex(candidateHex),
            afterHex: testHex,
            summary: `nudged ${token} L -> ${testL.toFixed(2)} (${candidateHex} -> ${testHex}) so both surface contrast and inverse badge ink (${testInv.hex}) pass APCA |Lc|>=60 & WCAG>=4.5`,
          },
        };
      }
    }
  }

  return { ...first, accentInk: inv?.hex || "#FFFFFF" };
}

function solveBeatChartSeries({ baseSeries, accent, accent2, good, warn, danger, backgrounds, mode, repairs }) {
  const preferredSlot1 =
    Array.isArray(baseSeries) &&
    baseSeries.length >= 2 &&
    cvdDistance(accent, baseSeries[1], "deuteranopia") > cvdDistance(accent, accent2, "deuteranopia")
      ? baseSeries[1]
      : accent2;

  const candidate = [
    accent,
    preferredSlot1,
    baseSeries?.[2] || good,
    baseSeries?.[3] || warn,
    baseSeries?.[4] || danger,
  ].map(normalizeHex);

  const initialAudit = auditChartSeries(candidate, backgrounds);
  if (initialAudit.pass) return initialAudit;

  const lightnessSteps =
    mode === "light" ? [0.30, 0.38, 0.46, 0.54, 0.61, 0.67] : [0.53, 0.61, 0.69, 0.77, 0.85, 0.92];
  const chromaSteps = [0.025, 0.065, 0.105, 0.145, 0.185];
  const pool = [];
  for (let H = 0; H < 360; H += 12) {
    for (const L of lightnessSteps) {
      for (const C of chromaSteps) {
        const hex = oklchToHex({ L, C, H });
        let worstLc = Infinity;
        let worstCr = Infinity;
        for (const bg of backgrounds) {
          const lc = Math.abs(apcaContrast(hex, bg));
          const cr = wcagContrast(hex, bg);
          if (lc < worstLc) worstLc = lc;
          if (cr < worstCr) worstCr = cr;
        }
        if (worstLc >= 50 && worstCr >= 3.0) {
          pool.push({ hex, L, C, H });
        }
      }
    }
  }

  const pickBestFromPool = (currentSeries, desiredHex, preferHue = true) => {
    const desiredLch = desiredHex ? hexToOklch(desiredHex) : null;
    let bestFeasible = null;
    let bestFeasibleScore = -Infinity;
    let bestFallback = null;
    let bestFallbackScore = -Infinity;

    for (const c of pool) {
      let minD = Infinity;
      let minN = Infinity;
      for (const ex of currentSeries) {
        const dd = cvdDistance(ex, c.hex, "deuteranopia");
        const nd = oklabDistance(ex, c.hex);
        if (dd < minD) minD = dd;
        if (nd < minN) minN = nd;
      }
      const huePenalty =
        preferHue && desiredLch ? (Math.abs(shortestHueDelta(desiredLch.H, c.H)) / 180) * 0.22 : 0;
      const score = Math.min(minD, 0.22) * 2.4 + Math.min(minN, 0.28) * 0.8 - huePenalty;
      if (minD >= 0.095 && minN >= 0.132) {
        if (score > bestFeasibleScore) {
          bestFeasibleScore = score;
          bestFeasible = c.hex;
        }
      } else if (score > bestFallbackScore) {
        bestFallbackScore = score;
        bestFallback = c.hex;
      }
    }
    return bestFeasible || bestFallback || (mode === "light" ? "#334155" : "#CBD5E1");
  };

  const series = [accent];
  for (let slot = 1; slot < 5; slot++) {
    const desired = candidate[slot];
    const okAsIs =
      backgrounds.every((b) => Math.abs(apcaContrast(desired, b)) >= 50) &&
      series.every(
        (ex) =>
          cvdDistance(ex, desired, "deuteranopia") >= 0.095 && oklabDistance(ex, desired) >= 0.132,
      );
    series.push(okAsIs ? desired : pickBestFromPool(series, desired, true));
  }

  let outAudit = auditChartSeries(series, backgrounds);

  if (!outAudit.pass) {
    const dispersed = [accent];
    for (let slot = 1; slot < 5; slot++) {
      dispersed.push(pickBestFromPool(dispersed, candidate[slot], false));
    }
    outAudit = auditChartSeries(dispersed, backgrounds);
    for (let slot = 1; slot < 5; slot++) {
      if (dispersed[slot] !== candidate[slot]) {
        repairs.push({
          token: `chartSeries[${slot}]`,
          reason: "beat-cvd-deuteranopia-dispersion",
          beforeHex: candidate[slot],
          afterHex: dispersed[slot],
          summary: `re-dispersed chartSeries[${slot}] on modulated beat surface (${candidate[slot]} -> ${dispersed[slot]}) for Deuteranopia safety`,
        });
      }
    }
    return outAudit;
  }

  for (let slot = 1; slot < 5; slot++) {
    if (series[slot] !== candidate[slot]) {
      repairs.push({
        token: `chartSeries[${slot}]`,
        reason: "beat-cvd-deuteranopia-repair",
        beforeHex: candidate[slot],
        afterHex: series[slot],
        summary: `re-separated chartSeries[${slot}] on modulated beat surface (${candidate[slot]} -> ${series[slot]}) for Deuteranopia safety`,
      });
    }
  }
  return outAudit;
}

// ---------------------------------------------------------------------------
// 3. Glow Color Resolver & Beat Modulation Solver (Cartesian OkLab a/b)
// ---------------------------------------------------------------------------

function resolveGlowHex(hueMode, { accent, accent2, good, warn, danger, mode }) {
  switch (hueMode) {
    case "brand":
      return accent;
    case "cool":
      return mode === "dark" ? "#60A5FA" : "#3B82F6";
    case "indigo":
      return mode === "dark" ? "#6366F1" : "#4F46E5";
    case "crisis":
    case "ember":
      return danger;
    case "terracotta":
      return mode === "dark" ? "#E06D44" : "#C2410C";
    case "daylight":
      return mode === "dark" ? "#5EEAD4" : "#0D9488";
    case "spark":
      return accent2;
    case "verified":
      return good;
    case "warm":
      return mode === "dark" ? "#F59E0B" : "#D97706";
    default:
      return accent;
  }
}

/**
 * Computes one beat's complete modulated theme (lookKit, stage3d, cssVars, audit, telemetry).
 */
export function solveBeatPalette({
  baseLook,
  baseStage3d,
  beatIndex,
  beatCount,
  beatInput,
  roleId,
  intensity = INTENSITY_PRESETS.executive,
  tempBlendFloor = null,
}) {
  const role = EMOTIONAL_ROLES[roleId];
  if (!role) {
    throw new Error(`Unknown emotional role "${roleId}". Valid: ${ROLE_IDS.join(", ")}`);
  }
  const mode = baseLook.mode === "dark" ? "dark" : "light";
  const isDark = mode === "dark";
  const spec = role[mode];
  const k = clamp(Number(intensity), 0, 1.5);
  const repairs = [];

  const baseBgLch = hexToOklch(baseLook.bg);
  const baseSurfaceLch = hexToOklch(baseLook.surfaceSolid);
  const baseElevLch = hexToOklch(baseLook.surfaceElevated);
  const baseAccentLch = hexToOklch(baseLook.accent);
  const baseAccent2Lch = hexToOklch(baseLook.accent2);

  // 1. Surface Temperature & Luminance Modulation in Cartesian OkLab (a, b)
  // Interpolating in Cartesian (a, b) routes low-chroma neutrals through true neutral (0, 0)
  // instead of wrapping around polar OkLCH hue angles through magenta/burgundy.
  const maxSurfC = isDark ? 0.036 : 0.022;
  const baseRad = (baseBgLch.H * Math.PI) / 180;
  const targetRad = (spec.tempHue * Math.PI) / 180;
  const targetChroma =
    k === 0
      ? baseBgLch.C
      : clamp(
          Math.max(
            baseBgLch.C * (1 + (spec.surfaceChromaScale - 1) * k),
            spec.surfaceChromaFloor * Math.max(k, tempBlendFloor ? 0.5 : 0),
          ),
          0,
          maxSurfC,
        );
  const rawBlendT = clamp(spec.tempBlend * Math.min(k, 1.15), 0, 1);
  const blendT = k === 0 ? 0 : clamp(Math.max(rawBlendT, tempBlendFloor || 0), 0, 0.94);
  const baseA = baseBgLch.C * Math.cos(baseRad);
  const baseB = baseBgLch.C * Math.sin(baseRad);
  const targA = targetChroma * Math.cos(targetRad);
  const targB = targetChroma * Math.sin(targetRad);
  const outA = k === 0 ? baseA : baseA * (1 - blendT) + targA * blendT;
  const outB = k === 0 ? baseB : baseB * (1 - blendT) + targB * blendT;
  const targetSurfHue = ((Math.atan2(outB, outA) * 180) / Math.PI + 360) % 360;
  const targetBgC =
    k === 0 ? baseBgLch.C : clamp(Math.max(Math.hypot(outA, outB), targetChroma * 0.65), 0, maxSurfC);

  const bgL = clamp(
    baseBgLch.L + spec.surfaceLDelta * k,
    isDark ? 0.105 : 0.905,
    isDark ? 0.215 : 0.985,
  );
  const bgTopL = clamp(
    baseBgLch.L + spec.bgTopLDelta * k,
    isDark ? 0.125 : 0.920,
    isDark ? 0.245 : 0.992,
  );
  const bgBottomL = clamp(
    baseBgLch.L + spec.bgBottomLDelta * k,
    isDark ? 0.088 : 0.885,
    isDark ? 0.195 : 0.975,
  );

  const bg = k === 0 ? baseLook.bg : oklchToHex({ L: bgL, C: targetBgC, H: targetSurfHue });
  const bgTop =
    k === 0
      ? baseLook.bgTop
      : oklchToHex({ L: bgTopL, C: clamp(targetBgC * 1.1, 0, maxSurfC), H: targetSurfHue });
  const bgBottom =
    k === 0
      ? baseLook.bgBottom
      : oklchToHex({ L: bgBottomL, C: clamp(targetBgC * 1.05, 0, maxSurfC), H: targetSurfHue });

  const surfOffset = Math.max(0.038, baseSurfaceLch.L - baseBgLch.L);
  const elevOffset = Math.max(0.075, baseElevLch.L - baseBgLch.L);
  const surfaceSolid =
    k === 0
      ? baseLook.surfaceSolid
      : oklchToHex({
          L: isDark
            ? clamp(bgL + surfOffset, 0.155, 0.275)
            : clamp(bgL + 0.025, 0.955, 0.995),
          C: clamp(targetBgC * (isDark ? 1.15 : 0.60), 0, maxSurfC),
          H: targetSurfHue,
        });
  const surfaceElevated =
    k === 0
      ? baseLook.surfaceElevated
      : oklchToHex({
          L: isDark
            ? clamp(bgL + elevOffset, 0.200, 0.320)
            : clamp(bgL - 0.032, 0.865, 0.955),
          C: clamp(targetBgC * 1.2, 0, maxSurfC),
          H: targetSurfHue,
        });

  const checkBgs = Array.from(new Set([bg, surfaceSolid, bgTop, bgBottom]));
  const surfaceLabel = `beat ${beatIndex + 1} (${role.id}) ${mode} surface (${bg})`;

  // 2. Ink Hierarchy (micro-tinted with beat temperature, APCA + WCAG solved)
  const inkCand =
    k === 0
      ? baseLook.ink
      : oklchToHex({
          L: isDark ? 0.968 : 0.155,
          C: isDark ? 0.009 : 0.012,
          H: targetSurfHue,
        });
  const inkSolved = solveContrastColor({
    token: "ink",
    candidateHex: inkCand,
    backgrounds: checkBgs,
    mode,
    targetLc: 85,
    targetWcag: 10.0,
    surfaceLabel,
  });
  if (inkSolved.repair) repairs.push(inkSolved.repair);

  const inkMutedCand =
    k === 0
      ? baseLook.inkMuted
      : oklchToHex({
          L: isDark ? 0.79 : 0.40,
          C: isDark ? 0.022 : 0.018,
          H: targetSurfHue,
        });
  const inkMutedSolved = solveContrastColor({
    token: "inkMuted",
    candidateHex: inkMutedCand,
    backgrounds: checkBgs,
    mode,
    targetLc: 62,
    targetWcag: 5.0,
    surfaceLabel,
  });
  if (inkMutedSolved.repair) repairs.push(inkMutedSolved.repair);

  const inkSubtleCand =
    k === 0
      ? baseLook.inkSubtle
      : oklchToHex({
          L: isDark ? 0.67 : 0.50,
          C: isDark ? 0.020 : 0.015,
          H: targetSurfHue,
        });
  const inkSubtleSolved = solveContrastColor({
    token: "inkSubtle",
    candidateHex: inkSubtleCand,
    backgrounds: checkBgs,
    mode,
    targetLc: 46,
    targetWcag: 3.5,
    surfaceLabel,
  });
  if (inkSubtleSolved.repair) repairs.push(inkSubtleSolved.repair);

  // 3. Brand Accent & Accent2 (hue drift capped <= 12 deg so brand DNA stays unmistakable)
  const accentHueDelta = clamp(spec.accentHueShift * k, -12, 12);
  const accentCand =
    k === 0
      ? baseLook.accent
      : oklchToHex({
          L: baseAccentLch.L,
          C: clamp(baseAccentLch.C * (1 + (spec.accentChromaScale - 1) * k), 0.02, 0.24),
          H: (((baseAccentLch.H + accentHueDelta) % 360) + 360) % 360,
        });
  const accentSolved = solveAccentWithInverse({
    token: "accent",
    candidateHex: accentCand,
    backgrounds: checkBgs,
    mode,
    brandHue: baseAccentLch.H,
    surfaceLabel,
  });
  if (accentSolved.repair) repairs.push(accentSolved.repair);

  const accent2Cand =
    k === 0
      ? baseLook.accent2
      : oklchToHex({
          L: baseAccent2Lch.L,
          C: clamp(baseAccent2Lch.C * (1 + (spec.accentChromaScale - 1) * 0.75 * k), 0.02, 0.23),
          H: (((baseAccent2Lch.H + accentHueDelta * 0.6) % 360) + 360) % 360,
        });
  const accent2Solved = solveContrastColor({
    token: "accent2",
    candidateHex: accent2Cand,
    backgrounds: checkBgs,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  if (accent2Solved.repair) repairs.push(accent2Solved.repair);

  // 4. Semantic Signals (good / warn / danger) locked in hue, re-verified on beat surface
  const goodSolved = solveContrastColor({
    token: "good",
    candidateHex: baseLook.good,
    backgrounds: checkBgs,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  if (goodSolved.repair) repairs.push(goodSolved.repair);

  const warnSolved = solveContrastColor({
    token: "warn",
    candidateHex: baseLook.warn,
    backgrounds: checkBgs,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  if (warnSolved.repair) repairs.push(warnSolved.repair);

  const dangerSolved = solveContrastColor({
    token: "danger",
    candidateHex: baseLook.danger,
    backgrounds: checkBgs,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  if (dangerSolved.repair) repairs.push(dangerSolved.repair);

  // 5. CVD-Safe 5-Color Chart Series verified on this beat's surfaces
  const cvdAudit = solveBeatChartSeries({
    baseSeries: baseLook.chartSeries,
    accent: accentSolved.hex,
    accent2: accent2Solved.hex,
    good: goodSolved.hex,
    warn: warnSolved.hex,
    danger: dangerSolved.hex,
    backgrounds: [bg, surfaceSolid],
    mode,
    repairs,
  });

  // 6. Directional Atmospheric Glows & Gradients (capped wash alpha to protect figure-ground pop)
  const glowPalette = {
    accent: accentSolved.hex,
    accent2: accent2Solved.hex,
    good: goodSolved.hex,
    warn: warnSolved.hex,
    danger: dangerSolved.hex,
    mode,
  };
  let bgGlows;
  let glowPrimaryHex = accentSolved.hex;
  let glowSecondaryHex = accent2Solved.hex;
  if (k === 0 && Array.isArray(baseLook.bgGlows)) {
    bgGlows = baseLook.bgGlows.map((g) => ({ ...g }));
  } else {
    glowPrimaryHex = resolveGlowHex(spec.glowPrimary.hueMode, glowPalette);
    glowSecondaryHex = resolveGlowHex(spec.glowSecondary.hueMode, glowPalette);
    const alphaScale = clamp(0.45 + 0.55 * k, 0, 1.25);
    bgGlows = [
      {
        x: spec.glowPrimary.x,
        y: spec.glowPrimary.y,
        r: spec.glowPrimary.r,
        color: hexToRgba(glowPrimaryHex, clamp(spec.glowPrimary.alpha * alphaScale, 0.02, 0.26)),
      },
      {
        x: spec.glowSecondary.x,
        y: spec.glowSecondary.y,
        r: spec.glowSecondary.r,
        color: hexToRgba(glowSecondaryHex, clamp(spec.glowSecondary.alpha * alphaScale, 0.02, 0.18)),
      },
    ];
  }

  const bgGradient =
    bgGlows.length >= 2
      ? `radial-gradient(1250px 760px at ${Math.round(bgGlows[0].x * 100)}% ${Math.round(bgGlows[0].y * 100)}%, ${bgGlows[0].color}, transparent 62%), radial-gradient(980px 700px at ${Math.round(bgGlows[1].x * 100)}% ${Math.round(bgGlows[1].y * 100)}%, ${bgGlows[1].color}, transparent 65%), linear-gradient(180deg, ${bgTop} 0%, ${bgBottom} 100%)`
      : `linear-gradient(180deg, ${bgTop} 0%, ${bgBottom} 100%)`;

  const surfaceRgba = hexToRgba(surfaceSolid, isDark ? 0.88 : 0.90);
  const surfaceStrongRgba = isDark ? hexToRgba(surfaceElevated, 0.95) : surfaceElevated;
  const line = hexToRgba(inkSolved.hex, isDark ? 0.13 : 0.15);
  const lineStrong = hexToRgba(inkSolved.hex, isDark ? 0.30 : 0.44);
  const borderSolid = mixHex(bg, inkSolved.hex, isDark ? 0.18 : 0.16);
  const gridColor = hexToRgba(inkSolved.hex, isDark ? 0.045 : 0.052);

  // 7. Beat Look-Kit Token Object
  const lookKit = {
    ...baseLook,
    id: `${baseLook.id}-b${beatIndex + 1}-${role.id}`,
    name: `${baseLook.name} · Beat ${beatIndex + 1} (${role.label})`,
    mode,
    bg,
    bgTop,
    bgBottom,
    bgAccent: bgGlows[0]?.color || null,
    bgAccent2: bgGlows[1]?.color || null,
    bgGlows,
    bgGradient,
    surface: surfaceRgba,
    surfaceSolid,
    surfaceElevated,
    surfaceStrong: surfaceStrongRgba,
    surfaceTint: hexToRgba(glowPrimaryHex, isDark ? 0.09 : 0.07),
    ink: inkSolved.hex,
    inkMuted: inkMutedSolved.hex,
    inkSubtle: inkSubtleSolved.hex,
    inkFaint: inkSubtleSolved.hex,
    border: line,
    borderSolid,
    line,
    lineStrong,
    gridColor,
    accent: accentSolved.hex,
    accent2: accent2Solved.hex,
    secondary: accent2Solved.hex,
    accentSoft: hexToRgba(accentSolved.hex, isDark ? 0.16 : 0.12),
    secondarySoft: hexToRgba(accent2Solved.hex, isDark ? 0.16 : 0.12),
    accentInk: accentSolved.accentInk,
    good: goodSolved.hex,
    ok: goodSolved.hex,
    okSoft: hexToRgba(goodSolved.hex, isDark ? 0.14 : 0.11),
    warn: warnSolved.hex,
    warnSoft: hexToRgba(warnSolved.hex, isDark ? 0.14 : 0.12),
    danger: dangerSolved.hex,
    dangerSoft: hexToRgba(dangerSolved.hex, isDark ? 0.14 : 0.11),
    chartSeries: cvdAudit.series,
    colorScriptRole: role.id,
    colorScriptBeat: beatIndex + 1,
    colorScriptIntensity: k,
  };

  // 8. Beat Stage-3D Lighting & Atmosphere Rig
  const keyLightHex =
    k === 0 ? baseStage3d.keyColor : mixHex(baseStage3d.keyColor || "#FFF6E8", spec.keyLightHex, clamp(0.75 * k, 0, 1));
  const rimLightHex =
    k === 0
      ? baseStage3d.rimColor
      : mixHex(baseStage3d.rimColor || accent2Solved.hex, spec.rimLightHex, clamp(0.78 * k, 0, 1));
  const fillLightHex = k === 0 ? baseStage3d.fillColor : glowPrimaryHex;
  const stage3d = {
    ...baseStage3d,
    id: lookKit.id,
    name: `${baseStage3d.name || baseLook.name} · Beat ${beatIndex + 1} (${role.label})`,
    mode,
    bgHex: bg,
    bgTop,
    bgBottom,
    fogHex: bg,
    fogDensity: Number(clamp((baseStage3d.fogDensity ?? 0.014) + spec.fogDelta * k, 0.006, 0.028).toFixed(4)),
    exposure: Number(
      clamp((baseStage3d.exposure ?? (isDark ? 1.22 : 1.05)) + spec.exposureDelta * k, 0.85, 1.55).toFixed(3),
    ),
    hemiSky: isDark ? mixHex("#FFFFFF", keyLightHex, 0.45) : keyLightHex,
    hemiGround: isDark ? mixHex(bgBottom, rimLightHex, 0.18) : mixHex(bgBottom, inkSolved.hex, 0.12),
    keyColor: keyLightHex,
    keyIntensity: Number(
      clamp((baseStage3d.keyIntensity ?? (isDark ? 2.85 : 2.35)) * (1 + spec.exposureDelta * 0.65 * k), 1.4, 3.8).toFixed(2),
    ),
    rimColor: rimLightHex,
    rimIntensity: Number(
      clamp((baseStage3d.rimIntensity ?? (isDark ? 1.85 : 0.90)) * (role.id === "crisis" ? 1.22 : 1.0), 0.5, 2.8).toFixed(2),
    ),
    fillColor: fillLightHex,
    keyAzimuthDeg: role.keyAzimuthDeg,
    keyElevationDeg: role.keyElevationDeg,
    accent: accentSolved.hex,
    accentSoft: lookKit.accentSoft,
    danger: dangerSolved.hex,
    dangerSoft: lookKit.dangerSoft,
    ok: goodSolved.hex,
    okSoft: lookKit.okSoft,
    ink: inkSolved.hex,
    inkMuted: inkMutedSolved.hex,
    inkFaint: inkSubtleSolved.hex,
    pillBg: hexToRgba(surfaceSolid, isDark ? 0.86 : 0.92),
    pillBorder: lineStrong,
    scrimColor: hexToRgba(bg, isDark ? 0.74 : 0.80),
  };

  // 9. Beat CSS Custom Properties
  const tempEffective = Number((role.temperature * Math.min(k, 1.25)).toFixed(3));
  const bgOutLch = hexToOklch(bg);
  const accentOutLch = hexToOklch(accentSolved.hex);
  const cssVarMap = {
    "--bg": bg,
    "--bg-top": bgTop,
    "--bg-bottom": bgBottom,
    "--bg-gradient": bgGradient,
    "--surface": surfaceRgba,
    "--surface-solid": surfaceSolid,
    "--surface-strong": surfaceStrongRgba,
    "--surface-tint": lookKit.surfaceTint,
    "--ink": inkSolved.hex,
    "--ink-muted": inkMutedSolved.hex,
    "--ink-subtle": inkSubtleSolved.hex,
    "--line": line,
    "--line-strong": lineStrong,
    "--accent": accentSolved.hex,
    "--accent-2": accent2Solved.hex,
    "--accent-soft": lookKit.accentSoft,
    "--accent-ink": accentSolved.accentInk,
    "--ok": goodSolved.hex,
    "--warn": warnSolved.hex,
    "--danger": dangerSolved.hex,
    "--chart-1": cvdAudit.series[0],
    "--chart-2": cvdAudit.series[1],
    "--chart-3": cvdAudit.series[2],
    "--chart-4": cvdAudit.series[3],
    "--chart-5": cvdAudit.series[4],
    "--stage-key-light": keyLightHex,
    "--stage-rim-light": rimLightHex,
    "--beat-role": role.id,
    "--beat-temperature": String(tempEffective),
    "--beat-luminance": bgOutLch.L.toFixed(3),
    "--beat-chroma": accentOutLch.C.toFixed(3),
  };
  const cssText = `:root[data-beat="${beatIndex + 1}"] {\n${Object.entries(cssVarMap)
    .map(([key, val]) => `  ${key}: ${val};`)
    .join("\n")}\n}`;

  // 10. Official theme-forge.mjs APCA + WCAG + Deuteranopia Audit
  const audit = auditTheme(lookKit, { repairs });

  const bodyPairs = audit.contrastMatrix.filter((r) => r.pair.startsWith("ink ") || r.pair.startsWith("inkMuted "));
  const accentPairs = audit.contrastMatrix.filter((r) => r.pair.startsWith("accent"));
  const minBodyApcaLc = Number(Math.min(...bodyPairs.map((r) => r.absLc)).toFixed(1));
  const minAccentApcaLc = Number(Math.min(...accentPairs.map((r) => r.absLc)).toFixed(1));
  const minWcag = Number(Math.min(...audit.contrastMatrix.map((r) => r.wcag)).toFixed(2));
  const brandDriftDeltaE = oklabDistance(baseLook.accent, accentSolved.hex);
  const surfaceDriftDeltaE = oklabDistance(baseLook.bg, bg);

  return {
    index: beatIndex,
    beatNumber: beatIndex + 1,
    totalBeats: beatCount,
    id: beatInput?.id || `beat-${beatIndex + 1}`,
    title: beatInput?.title || `Beat ${beatIndex + 1}: ${role.label}`,
    role: role.id,
    roleLabel: role.label,
    mood: role.mood,
    lookKit,
    stage3d,
    cssVars: { map: cssVarMap, cssText },
    audit,
    telemetry: {
      temperature: tempEffective,
      chromaIndex: Number(clamp(accentOutLch.C / 0.24, 0, 1).toFixed(3)),
      surfaceChroma: Number(bgOutLch.C.toFixed(4)),
      luminanceIndex: Number(bgOutLch.L.toFixed(4)),
      bgOklch: {
        L: Number(bgOutLch.L.toFixed(4)),
        C: Number(bgOutLch.C.toFixed(4)),
        H: Number(bgOutLch.H.toFixed(1)),
      },
      accentOklch: {
        L: Number(accentOutLch.L.toFixed(4)),
        C: Number(accentOutLch.C.toFixed(4)),
        H: Number(accentOutLch.H.toFixed(1)),
      },
      keyLightHex,
      rimLightHex,
      ambientGlowHex: glowPrimaryHex,
      brandDriftDeltaE,
      surfaceDriftDeltaE,
      minBodyApcaLc,
      minAccentApcaLc,
      minWcag,
      minDeutanDeltaE: audit.cvdAudit.minDeutanDeltaE,
      repairCount: audit.repairCount,
      failCount: audit.failCount,
      allPassed: audit.allPassed,
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Crisis-vs-Resolution Hue Separation Guard
// ---------------------------------------------------------------------------

/**
 * Verifies that crisis beats (crimson/terracotta) and resolution beats
 * (cool daylight/slate-emerald) stay cleanly separated in OkLab hue angle
 * (>= MIN_CRISIS_RESOLUTION_HUE_DEG) across both surface bg and primary ambient glow.
 */
export function checkCrisisResolutionSeparation(beats, { intensity = 1, minHueDeg = MIN_CRISIS_RESOLUTION_HUE_DEG } = {}) {
  const crisisBeats = beats.filter((b) => b.role === "crisis");
  const resolutionBeats = beats.filter((b) => b.role === "resolution");

  if (intensity <= 0 || crisisBeats.length === 0 || resolutionBeats.length === 0) {
    return {
      checked: false,
      passed: true,
      minHueDeg,
      minSurfaceHueDeltaDeg: null,
      minGlowHueDeltaDeg: null,
      crisisSurfaceHueDeg: crisisBeats[0]?.telemetry?.bgOklch?.H ?? null,
      resolutionSurfaceHueDeg: resolutionBeats[0]?.telemetry?.bgOklch?.H ?? null,
    };
  }

  let minSurfaceHueDeltaDeg = Infinity;
  let minGlowHueDeltaDeg = Infinity;
  for (const c of crisisBeats) {
    const cSurfH = c.telemetry.bgOklch.H;
    const cGlowH = hexToOklch(c.telemetry.ambientGlowHex).H;
    for (const r of resolutionBeats) {
      const rSurfH = r.telemetry.bgOklch.H;
      const rGlowH = hexToOklch(r.telemetry.ambientGlowHex).H;
      const dSurf = Math.abs(shortestHueDelta(cSurfH, rSurfH));
      const dGlow = Math.abs(shortestHueDelta(cGlowH, rGlowH));
      if (dSurf < minSurfaceHueDeltaDeg) minSurfaceHueDeltaDeg = dSurf;
      if (dGlow < minGlowHueDeltaDeg) minGlowHueDeltaDeg = dGlow;
    }
  }

  const roundedSurf = Number(minSurfaceHueDeltaDeg.toFixed(1));
  const roundedGlow = Number(minGlowHueDeltaDeg.toFixed(1));
  return {
    checked: true,
    passed: roundedSurf >= minHueDeg && roundedGlow >= minHueDeg,
    minHueDeg,
    minSurfaceHueDeltaDeg: roundedSurf,
    minGlowHueDeltaDeg: roundedGlow,
    crisisSurfaceHueDeg: crisisBeats[0].telemetry.bgOklch.H,
    resolutionSurfaceHueDeg: resolutionBeats[0].telemetry.bgOklch.H,
    crisisGlowHueDeg: Number(hexToOklch(crisisBeats[0].telemetry.ambientGlowHex).H.toFixed(1)),
    resolutionGlowHueDeg: Number(hexToOklch(resolutionBeats[0].telemetry.ambientGlowHex).H.toFixed(1)),
  };
}

// ---------------------------------------------------------------------------
// 5. Main Color Script Compiler: compileColorScript(options)
// ---------------------------------------------------------------------------

function mapPresetRolesToCount(presetRoles, count) {
  if (count === presetRoles.length) return [...presetRoles];
  if (count <= 1) return [presetRoles[0]];
  const out = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.round((i / (count - 1)) * (presetRoles.length - 1));
    out.push(presetRoles[idx]);
  }
  return out;
}

/**
 * Compiles a complete brand-aware Pixar Color Script across an ordered list of story beats.
 *
 * @param {object} options
 * @param {string|object} [options.base="obsidian"] Look-Kit ID, Theme-Forge preset, Brand DNA, or forged bundle
 * @param {string} [options.arc="classic-arc"] Arc preset ID (used when beats omit explicit roles)
 * @param {Array<string|object>} [options.beats] Ordered beat specs (`{ id, title, role }` or role strings)
 * @param {number} [options.beatCount] Beat count when `beats` is omitted (default 6)
 * @param {number|string|null} [options.intensity=null] Override intensity (0.0..1.5 or "static"|"executive"|"cinema")
 * @param {boolean|null} [options.brandLocked=null] Override brand-lock inference (default: true for theme-forge/forged, false for Look-Kit)
 */
export function compileColorScript({
  base = "obsidian",
  arc = "classic-arc",
  beats = null,
  beatCount = null,
  intensity = null,
  brandLocked = null,
} = {}) {
  const arcPreset = ARC_PRESETS[arc];
  if (!arcPreset) {
    throw new Error(`Unknown arc preset "${arc}". Valid: ${ARC_IDS.join(", ")}`);
  }
  const resolvedBase = resolveBaseTheme(base, { brandLocked });
  const intensityInfo = resolveIntensity({
    intensity,
    brandLocked: resolvedBase.brandLocked,
    arc: arcPreset.id,
  });
  const effectiveIntensity = intensityInfo.value;

  let normalizedBeats;
  if (Array.isArray(beats) && beats.length > 0) {
    const fallbackRoles = mapPresetRolesToCount(arcPreset.roles, beats.length);
    normalizedBeats = beats.map((b, i) => {
      if (typeof b === "string") {
        return { id: `beat-${i + 1}`, title: `Beat ${i + 1}`, role: b };
      }
      return {
        id: b.id || `beat-${i + 1}`,
        title: b.title || `Beat ${i + 1}`,
        role: b.role || fallbackRoles[i],
      };
    });
  } else {
    const n = Math.max(1, Number(beatCount) || arcPreset.roles.length);
    const mapped = mapPresetRolesToCount(arcPreset.roles, n);
    normalizedBeats = mapped.map((r, i) => ({
      id: `beat-${i + 1}`,
      title: `Beat ${i + 1}: ${EMOTIONAL_ROLES[r].label}`,
      role: r,
    }));
  }

  let solvedBeats = normalizedBeats.map((b, i) =>
    solveBeatPalette({
      baseLook: resolvedBase.baseLook,
      baseStage3d: resolvedBase.baseStage3d,
      beatIndex: i,
      beatCount: normalizedBeats.length,
      beatInput: b,
      roleId: b.role,
      intensity: effectiveIntensity,
    }),
  );

  // Enforce crisis-vs-resolution hue separation guard when both roles are present and intensity > 0.
  let separation = checkCrisisResolutionSeparation(solvedBeats, { intensity: effectiveIntensity });
  if (separation.checked && !separation.passed) {
    for (const blendFloor of [0.58, 0.72, 0.85, 0.92]) {
      solvedBeats = solvedBeats.map((beat, i) => {
        if (beat.role !== "crisis" && beat.role !== "resolution") return beat;
        return solveBeatPalette({
          baseLook: resolvedBase.baseLook,
          baseStage3d: resolvedBase.baseStage3d,
          beatIndex: i,
          beatCount: normalizedBeats.length,
          beatInput: normalizedBeats[i],
          roleId: beat.role,
          intensity: effectiveIntensity,
          tempBlendFloor: blendFloor,
        });
      });
      separation = checkCrisisResolutionSeparation(solvedBeats, { intensity: effectiveIntensity });
      if (separation.passed) break;
    }
  }

  // Whole-script arc telemetry (flatness / contrast / pacing diagnostics)
  const temps = solvedBeats.map((b) => b.telemetry.temperature);
  const lums = solvedBeats.map((b) => b.telemetry.luminanceIndex);
  const chromas = solvedBeats.map((b) => b.telemetry.chromaIndex);
  const totalFails = solvedBeats.reduce((s, b) => s + b.audit.failCount, 0);
  const totalCvdFails = solvedBeats.filter((b) => !b.audit.cvdAudit.pass).length;
  const totalRepairs = solvedBeats.reduce((s, b) => s + b.audit.repairCount, 0);
  const maxBrandDrift = Number(Math.max(...solvedBeats.map((b) => b.telemetry.brandDriftDeltaE)).toFixed(4));
  const maxSurfaceDrift = Number(Math.max(...solvedBeats.map((b) => b.telemetry.surfaceDriftDeltaE)).toFixed(4));
  const tempRange = Number((Math.max(...temps) - Math.min(...temps)).toFixed(3));
  const lumRange = Number((Math.max(...lums) - Math.min(...lums)).toFixed(4));

  const pacingWarnings = [];
  if (effectiveIntensity > 0 && tempRange < 0.25) {
    pacingWarnings.push("Flat emotional temperature arc (range < 0.25): beats may feel visually monotone.");
  }
  if (separation.checked && !separation.passed) {
    pacingWarnings.push(
      `Crisis/resolution hue separation below ${separation.minHueDeg} deg (surface=${separation.minSurfaceHueDeltaDeg} deg, glow=${separation.minGlowHueDeltaDeg} deg).`,
    );
  }
  for (let i = 1; i < solvedBeats.length; i++) {
    const prev = solvedBeats[i - 1];
    const curr = solvedBeats[i];
    const dL = Math.abs(curr.telemetry.luminanceIndex - prev.telemetry.luminanceIndex);
    if (dL > 0.12) {
      pacingWarnings.push(
        `Sharp luminance jump between Beat ${i} (${prev.role}) and Beat ${i + 1} (${curr.role}): ΔL=${dL.toFixed(3)}.`,
      );
    }
  }

  return {
    schemaVersion: "storysmith.color-script.v1",
    base: {
      source: resolvedBase.source,
      id: resolvedBase.baseLook.id,
      name: resolvedBase.baseLook.name,
      mode: resolvedBase.baseLook.mode,
      brandLocked: resolvedBase.brandLocked,
      bg: resolvedBase.baseLook.bg,
      accent: resolvedBase.baseLook.accent,
      accent2: resolvedBase.baseLook.accent2,
    },
    arc: {
      id: arcPreset.id,
      name: arcPreset.name,
      description: arcPreset.description,
      intensity: effectiveIntensity,
      intensityPreset: intensityInfo.preset,
      intensitySource: intensityInfo.source,
    },
    beats: solvedBeats,
    summary: {
      beatCount: solvedBeats.length,
      totalContrastFails: totalFails,
      totalCvdFails,
      totalRepairs,
      allBeatsPassed: totalFails === 0 && totalCvdFails === 0 && separation.passed,
      minBodyApcaLc: Number(Math.min(...solvedBeats.map((b) => b.telemetry.minBodyApcaLc)).toFixed(1)),
      minAccentApcaLc: Number(Math.min(...solvedBeats.map((b) => b.telemetry.minAccentApcaLc)).toFixed(1)),
      minWcag: Number(Math.min(...solvedBeats.map((b) => b.telemetry.minWcag)).toFixed(2)),
      minDeutanDeltaE: Number(Math.min(...solvedBeats.map((b) => b.telemetry.minDeutanDeltaE)).toFixed(4)),
      maxBrandDriftDeltaE: maxBrandDrift,
      maxSurfaceDriftDeltaE: maxSurfaceDrift,
      temperatureRange: tempRange,
      luminanceRange: lumRange,
      chromaRange: Number((Math.max(...chromas) - Math.min(...chromas)).toFixed(3)),
      crisisResolutionSeparation: separation,
      pacingWarnings,
    },
  };
}

// ---------------------------------------------------------------------------
// 6. Self-Test & Hostile-Brand Stress Verification Suite
// ---------------------------------------------------------------------------

export function runSelfTest() {
  const checks = [];
  let totalBeatsVerified = 0;
  let totalContrastFails = 0;
  let totalCvdFails = 0;

  // 1. All 4 Look-Kit presets x all 5 arc presets at default Executive intensity (0.55)
  for (const lookId of Object.keys(LOOKS)) {
    for (const arcId of ARC_IDS) {
      const script = compileColorScript({ base: lookId, arc: arcId });
      totalBeatsVerified += script.summary.beatCount;
      totalContrastFails += script.summary.totalContrastFails;
      totalCvdFails += script.summary.totalCvdFails;
      const sepOk = script.summary.crisisResolutionSeparation.passed;
      checks.push({
        group: "look-kit",
        label: `${lookId} x ${arcId} (k=${script.arc.intensity})`,
        beats: script.summary.beatCount,
        fails: script.summary.totalContrastFails + script.summary.totalCvdFails + (sepOk ? 0 : 1),
        minBodyLc: script.summary.minBodyApcaLc,
        minDeutan: script.summary.minDeutanDeltaE,
        maxBrandDrift: script.summary.maxBrandDriftDeltaE,
        tempRange: script.summary.temperatureRange,
        sepDeg: script.summary.crisisResolutionSeparation.minSurfaceHueDeltaDeg,
        passed: script.summary.allBeatsPassed && sepOk,
      });
    }
  }

  // 2. All 3 Theme-Forge reference brand presets: verify brand-lock default (0.0) AND opt-in modulation (0.55)
  for (const presetId of Object.keys(BRAND_PRESETS)) {
    const locked = compileColorScript({ base: presetId, arc: "classic-arc" });
    totalBeatsVerified += locked.summary.beatCount;
    totalContrastFails += locked.summary.totalContrastFails;
    totalCvdFails += locked.summary.totalCvdFails;
    const lockedOk =
      locked.base.brandLocked === true &&
      locked.arc.intensity === 0 &&
      locked.summary.maxSurfaceDriftDeltaE === 0 &&
      locked.summary.allBeatsPassed;
    checks.push({
      group: "brand-lock-default",
      label: `${presetId} brand-locked default (k=${locked.arc.intensity})`,
      beats: locked.summary.beatCount,
      fails: lockedOk ? 0 : 1,
      minBodyLc: locked.summary.minBodyApcaLc,
      minDeutan: locked.summary.minDeutanDeltaE,
      maxBrandDrift: locked.summary.maxBrandDriftDeltaE,
      tempRange: locked.summary.temperatureRange,
      sepDeg: locked.summary.crisisResolutionSeparation.minSurfaceHueDeltaDeg,
      passed: lockedOk,
    });

    for (const arcId of ["classic-arc", "crisis-to-clarity"]) {
      const optIn = compileColorScript({ base: presetId, arc: arcId, intensity: INTENSITY_PRESETS.executive });
      totalBeatsVerified += optIn.summary.beatCount;
      totalContrastFails += optIn.summary.totalContrastFails;
      totalCvdFails += optIn.summary.totalCvdFails;
      const sepOk = optIn.summary.crisisResolutionSeparation.passed;
      checks.push({
        group: "theme-forge-opt-in",
        label: `${presetId} x ${arcId} (opt-in k=0.55)`,
        beats: optIn.summary.beatCount,
        fails: optIn.summary.totalContrastFails + optIn.summary.totalCvdFails + (sepOk ? 0 : 1),
        minBodyLc: optIn.summary.minBodyApcaLc,
        minDeutan: optIn.summary.minDeutanDeltaE,
        maxBrandDrift: optIn.summary.maxBrandDriftDeltaE,
        tempRange: optIn.summary.temperatureRange,
        sepDeg: optIn.summary.crisisResolutionSeparation.minSurfaceHueDeltaDeg,
        passed: optIn.summary.allBeatsPassed && sepOk,
      });
    }
  }

  // 3. All 5 Hostile-Brand Stress Cases x classic-arc & crisis-to-clarity at Cinema/elevated k=1.15
  for (const hostileDna of HOSTILE_STRESS_CASES) {
    for (const arcId of ["classic-arc", "crisis-to-clarity"]) {
      const script = compileColorScript({ base: hostileDna, arc: arcId, intensity: 1.15 });
      totalBeatsVerified += script.summary.beatCount;
      totalContrastFails += script.summary.totalContrastFails;
      totalCvdFails += script.summary.totalCvdFails;
      const sepOk = script.summary.crisisResolutionSeparation.passed;
      checks.push({
        group: "hostile-brand-stress",
        label: `${hostileDna.id} x ${arcId} (k=1.15)`,
        beats: script.summary.beatCount,
        fails: script.summary.totalContrastFails + script.summary.totalCvdFails + (sepOk ? 0 : 1),
        minBodyLc: script.summary.minBodyApcaLc,
        minDeutan: script.summary.minDeutanDeltaE,
        maxBrandDrift: script.summary.maxBrandDriftDeltaE,
        tempRange: script.summary.temperatureRange,
        sepDeg: script.summary.crisisResolutionSeparation.minSurfaceHueDeltaDeg,
        passed: script.summary.allBeatsPassed && sepOk,
      });
    }
  }

  // 4. All 7 roles + Cinema 1.0 + brand-aware defaulting + crisis/resolution separation invariants
  const allSeven = compileColorScript({
    base: "obsidian",
    beats: ROLE_IDS,
    intensity: INTENSITY_PRESETS.cinema,
  });
  totalBeatsVerified += allSeven.summary.beatCount;
  totalContrastFails += allSeven.summary.totalContrastFails;
  totalCvdFails += allSeven.summary.totalCvdFails;

  const staticObsidian = compileColorScript({ base: "obsidian", arc: "static" });
  const execObsidian = compileColorScript({ base: "obsidian", arc: "classic-arc" });
  const cinemaObsidian = compileColorScript({ base: "obsidian", arc: "classic-arc", intensity: "cinema" });

  const invariantDefaults =
    staticObsidian.arc.intensity === 0 &&
    staticObsidian.summary.maxSurfaceDriftDeltaE === 0 &&
    execObsidian.arc.intensity === INTENSITY_PRESETS.executive &&
    execObsidian.base.brandLocked === false &&
    cinemaObsidian.arc.intensity === INTENSITY_PRESETS.cinema;
  const invariantArcSpan =
    execObsidian.summary.temperatureRange >= 0.7 &&
    cinemaObsidian.summary.temperatureRange >= 1.2 &&
    cinemaObsidian.summary.maxSurfaceDriftDeltaE > 0.025 &&
    cinemaObsidian.summary.maxBrandDriftDeltaE <= 0.14;
  const invariantSeparation =
    execObsidian.summary.crisisResolutionSeparation.passed &&
    cinemaObsidian.summary.crisisResolutionSeparation.passed &&
    allSeven.summary.crisisResolutionSeparation.passed &&
    allSeven.summary.allBeatsPassed &&
    allSeven.beats.length === 7;

  const invariantsOk = invariantDefaults && invariantArcSpan && invariantSeparation;
  checks.push({
    group: "invariants",
    label: "brand-aware dial, crisis-vs-resolution separation & all-7-roles",
    beats: allSeven.beats.length,
    fails: invariantsOk ? 0 : 1,
    minBodyLc: allSeven.summary.minBodyApcaLc,
    minDeutan: allSeven.summary.minDeutanDeltaE,
    maxBrandDrift: cinemaObsidian.summary.maxBrandDriftDeltaE,
    tempRange: cinemaObsidian.summary.temperatureRange,
    sepDeg: cinemaObsidian.summary.crisisResolutionSeparation.minSurfaceHueDeltaDeg,
    passed: invariantsOk,
  });

  const failedChecks = checks.filter((c) => !c.passed);
  return {
    passed: failedChecks.length === 0 && totalContrastFails === 0 && totalCvdFails === 0,
    totalChecks: checks.length,
    totalBeatsVerified,
    totalContrastFails,
    totalCvdFails,
    failedChecks,
    checks,
  };
}

// ---------------------------------------------------------------------------
// 7. CLI Interface
// ---------------------------------------------------------------------------

export const HELP = `Usage: node production/kit/color-script.mjs [options]

StorySmith Studio — Brand-Aware Pixar Color Script Engine
Modulates any Look-Kit or theme-forge.mjs brand identity beat-by-beat in Cartesian
OkLab (a, b) space while guaranteeing 0 APCA, WCAG 2.1, and Deuteranopia failures
on every beat and clean hue separation between crisis and resolution.

Intensity Dial (brand-aware defaults):
  - Unbranded Look-Kit (default):     0.55 (Executive)
  - Corporate brand (--theme / lock): 0.00 (Static unless --intensity is specified)
  - Cinema mode (opt-in):             1.00 (Cinema)

Options:
  --base <id|file.json>     Base Look-Kit (${Object.keys(LOOKS).join("|")}), Theme-Forge preset
                            (${Object.keys(BRAND_PRESETS).join("|")}), or Brand DNA / theme JSON path
                            (default: obsidian)
  --theme <id|file.json>    Corporate brand theme preset/JSON (activates --brand-locked;
                            defaults intensity to 0.0 Static unless --intensity is passed)
  --brand-locked            Lock brand default intensity to 0.0 (Static) unless overridden
  --no-brand-lock           Unlock brand default intensity (use 0.55 Executive default)
  --arc <preset>            Arc preset: ${ARC_IDS.join(" | ")}
                            (default: classic-arc)
  --roles <r1,r2,...>       Explicit comma-separated emotional roles:
                            ${ROLE_IDS.join(", ")}
  --beats <n>               Number of beats when --roles is omitted (default: 6)
  --intensity <val|preset>  0.0..1.5 or static (0.0) | executive (0.55) | cinema (1.0)
  --out <file.json>         Write compiled Color Script JSON to file instead of stdout
  --self-test               Run full APCA + WCAG + Deuteranopia + brand-lock + stress test
  -h, --help                Show this help message`;

export function parseArgs(argv) {
  const opts = {
    help: false,
    selfTest: false,
    base: "obsidian",
    brandLocked: null,
    arc: "classic-arc",
    roles: null,
    beats: null,
    intensity: null,
    out: null,
  };
  const next = (flag, i) => {
    const v = argv[i];
    if (v === undefined) throw new Error(`Missing value for ${flag}`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--self-test") opts.selfTest = true;
    else if (a === "--base") opts.base = next(a, ++i);
    else if (a === "--theme") {
      opts.base = next(a, ++i);
      if (opts.brandLocked === null) opts.brandLocked = true;
    } else if (a === "--brand-locked") opts.brandLocked = true;
    else if (a === "--no-brand-lock") opts.brandLocked = false;
    else if (a === "--arc") opts.arc = next(a, ++i);
    else if (a === "--roles") {
      opts.roles = next(a, ++i)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (a === "--beats") opts.beats = Number(next(a, ++i));
    else if (a === "--intensity") {
      const raw = next(a, ++i);
      const low = raw.trim().toLowerCase();
      opts.intensity = Object.prototype.hasOwnProperty.call(INTENSITY_PRESETS, low) ? low : Number(raw);
    } else if (a === "--out") opts.out = next(a, ++i);
    else throw new Error(`Unknown option: ${a}`);
  }
  return opts;
}

function loadBaseArg(baseArg) {
  const s = String(baseArg || "obsidian").trim();
  if (s.startsWith("{")) return JSON.parse(s);
  if (s.endsWith(".json") && fs.existsSync(s)) {
    return JSON.parse(fs.readFileSync(s, "utf8"));
  }
  return s;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(HELP);
      process.exit(0);
    }

    if (opts.selfTest) {
      const report = runSelfTest();
      console.log("StorySmith Studio — Brand-Aware Pixar Color Script Self-Test\n");
      for (const c of report.checks) {
        const badge = c.passed ? "[PASS]" : "[FAIL]";
        const sepText = c.sepDeg !== null && c.sepDeg !== undefined ? `${String(c.sepDeg).padStart(5)}°` : "  n/a ";
        console.log(
          `${badge} ${c.label.padEnd(50)} beats=${String(c.beats).padStart(2)}  fails=${c.fails}  minBodyLc=${String(c.minBodyLc).padStart(4)}  minDeutan=${c.minDeutan.toFixed(3)}  brandΔE=${c.maxBrandDrift.toFixed(3)}  sep=${sepText}`,
        );
      }
      console.log(
        `\nSummary: ${report.totalChecks} checks, ${report.totalBeatsVerified} beats verified, ${report.totalContrastFails} contrast fails, ${report.totalCvdFails} CVD fails -> ${report.passed ? "ALL PASSED" : "FAILED"}`,
      );
      process.exit(report.passed ? 0 : 1);
    }

    const script = compileColorScript({
      base: loadBaseArg(opts.base),
      arc: opts.arc,
      beats: opts.roles,
      beatCount: opts.beats,
      intensity: opts.intensity,
      brandLocked: opts.brandLocked,
    });

    const json = JSON.stringify(script, null, 2) + "\n";
    if (opts.out) {
      fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
      fs.writeFileSync(opts.out, json, "utf8");
      console.log(
        `Wrote ${opts.out} (${script.summary.beatCount} beats, intensity=${script.arc.intensity} [${script.arc.intensityPreset}], fails=${script.summary.totalContrastFails + script.summary.totalCvdFails})`,
      );
    } else {
      process.stdout.write(json);
    }
  } catch (err) {
    console.error(`color-script error: ${err.message}`);
    process.exit(1);
  }
}
