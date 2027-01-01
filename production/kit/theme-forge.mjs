#!/usr/bin/env node
// StorySmith Studio — Parametric Brand DNA & Multi-Modal Theme Forge
// Zero-dependency Node ESM synthesizer turning 2 brand hexes + 3 mood knobs into
// APCA (SAPC 0.0.98G-4g) + WCAG 2.1 + Machado (2009) Deuteranopia-verified theme tokens
// across all 5 Studio modalities:
//   1. lookKit      (production/kit/look-kit.js & story-charts.js compatible)
//   2. stage3d      (production/kit/stage-3d.js STAGE_LOOKS compatible)
//   3. cssVars      (delivery/deliver-brief.mjs & deliver-scrolly.mjs compatible)
//   4. pptxPalette  (delivery/deliver-pptx.mjs compatible)
//   5. sonicRecipe  (production/kit/score-presets.py & foley.py compatible)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// 1. Color Space Math: sRGB <-> Linear RGB <-> Oklab <-> OkLCH (Ottosson 2020)
// ---------------------------------------------------------------------------

export function clamp(v, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

export function normalizeHex(hex) {
  const s = String(hex ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return "#" + s.split("").map((c) => c + c).join("").toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return "#" + s.toUpperCase();
  }
  throw new Error(`Invalid hex color: "${hex}"`);
}

export function hexToRgb(hex) {
  const h = normalizeHex(hex).slice(1);
  return {
    r: parseInt(h.slice(0, 2), 16) / 255,
    g: parseInt(h.slice(2, 4), 16) / 255,
    b: parseInt(h.slice(4, 6), 16) / 255,
  };
}

export function rgbToHex({ r, g, b }) {
  const toByte = (c) =>
    Math.round(clamp(c, 0, 1) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`.toUpperCase();
}

export function hexToRgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  const a = Number(clamp(alpha, 0, 1).toFixed(3));
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
}

export function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c) {
  if (c <= 0) return 0;
  if (c >= 1) return 1;
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

export function linearRgbToOklab({ r, g, b }) {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(Math.max(0, l));
  const m_ = Math.cbrt(Math.max(0, m));
  const s_ = Math.cbrt(Math.max(0, s));

  return {
    L: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  };
}

export function oklabToLinearRgb({ L, a, b }) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

export function hexToOklab(hex) {
  const rgb = hexToRgb(hex);
  return linearRgbToOklab({
    r: srgbToLinear(rgb.r),
    g: srgbToLinear(rgb.g),
    b: srgbToLinear(rgb.b),
  });
}

export function hexToOklch(hex) {
  const { L, a, b } = hexToOklab(hex);
  const C = Math.hypot(a, b);
  let H = (Math.atan2(b, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H };
}

export function oklchToOklab({ L, C, H }) {
  const rad = (H * Math.PI) / 180;
  return { L, a: C * Math.cos(rad), b: C * Math.sin(rad) };
}

function isInSrgbGamut({ r, g, b }, eps = 1e-4) {
  return (
    r >= -eps && r <= 1 + eps &&
    g >= -eps && g <= 1 + eps &&
    b >= -eps && b <= 1 + eps
  );
}

/**
 * Converts OkLCH to sRGB hex with hue-preserving chroma gamut mapping.
 */
export function oklchToHex({ L, C, H }) {
  const safeL = clamp(L, 0, 1);
  const normH = ((H % 360) + 360) % 360;
  if (safeL <= 0.0001) return "#000000";
  if (safeL >= 0.9999) return "#FFFFFF";

  const tryLin = oklabToLinearRgb(oklchToOklab({ L: safeL, C: Math.max(0, C), H: normH }));
  if (isInSrgbGamut(tryLin)) {
    return rgbToHex({
      r: linearToSrgb(clamp(tryLin.r)),
      g: linearToSrgb(clamp(tryLin.g)),
      b: linearToSrgb(clamp(tryLin.b)),
    });
  }

  let lo = 0;
  let hi = Math.max(0, C);
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) * 0.5;
    const lin = oklabToLinearRgb(oklchToOklab({ L: safeL, C: mid, H: normH }));
    if (isInSrgbGamut(lin)) lo = mid;
    else hi = mid;
  }
  const bestLin = oklabToLinearRgb(oklchToOklab({ L: safeL, C: lo, H: normH }));
  return rgbToHex({
    r: linearToSrgb(clamp(bestLin.r)),
    g: linearToSrgb(clamp(bestLin.g)),
    b: linearToSrgb(clamp(bestLin.b)),
  });
}

export function mixHex(hexA, hexB, t) {
  const a = hexToOklab(hexA);
  const b = hexToOklab(hexB);
  const u = clamp(t, 0, 1);
  const lab = {
    L: a.L + (b.L - a.L) * u,
    a: a.a + (b.a - a.a) * u,
    b: a.b + (b.b - a.b) * u,
  };
  const C = Math.hypot(lab.a, lab.b);
  let H = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return oklchToHex({ L: lab.L, C, H });
}

// ---------------------------------------------------------------------------
// 2. Perceptual Contrast: APCA (SAPC 0.0.98G-4g) + WCAG 2.1 Ratio
// ---------------------------------------------------------------------------

export function wcagLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function wcagContrast(fgHex, bgHex) {
  const l1 = wcagLuminance(fgHex);
  const l2 = wcagLuminance(bgHex);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}

function apcaLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  let Y =
    0.2126729 * Math.pow(r, 2.4) +
    0.7151522 * Math.pow(g, 2.4) +
    0.072175 * Math.pow(b, 2.4);
  if (Y < 0.022) {
    Y += Math.pow(0.022 - Y, 1.414);
  }
  return Y;
}

/**
 * Signed APCA Lightness Contrast (Lc).
 * Positive = dark text on light background; negative = light text on dark background.
 */
export function apcaContrast(fgHex, bgHex) {
  const Ytxt = apcaLuminance(fgHex);
  const Ybg = apcaLuminance(bgHex);
  if (Math.abs(Ybg - Ytxt) < 0.0005) return 0;

  let Sapc;
  if (Ybg > Ytxt) {
    Sapc = (Math.pow(Ybg, 0.56) - Math.pow(Ytxt, 0.57)) * 1.14;
    if (Sapc < 0.1) return 0;
    return Number(((Sapc - 0.027) * 100).toFixed(1));
  } else {
    Sapc = (Math.pow(Ybg, 0.65) - Math.pow(Ytxt, 0.62)) * 1.14;
    if (Sapc > -0.1) return 0;
    return Number(((Sapc + 0.027) * 100).toFixed(1));
  }
}

// ---------------------------------------------------------------------------
// 3. CVD Simulation (Machado, Oliveira & Fernandes 2009, severity = 1.0)
// ---------------------------------------------------------------------------

const CVD_MATRICES = {
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

export function simulateCvd(hex, type = "deuteranopia") {
  const mat = CVD_MATRICES[type];
  if (!mat) throw new Error(`Unknown CVD type: ${type}`);
  const rgb = hexToRgb(hex);
  const lr = srgbToLinear(rgb.r);
  const lg = srgbToLinear(rgb.g);
  const lb = srgbToLinear(rgb.b);
  const sr = mat[0][0] * lr + mat[0][1] * lg + mat[0][2] * lb;
  const sg = mat[1][0] * lr + mat[1][1] * lg + mat[1][2] * lb;
  const sb = mat[2][0] * lr + mat[2][1] * lg + mat[2][2] * lb;
  return rgbToHex({
    r: linearToSrgb(clamp(sr)),
    g: linearToSrgb(clamp(sg)),
    b: linearToSrgb(clamp(sb)),
  });
}

export function oklabDistance(hexA, hexB) {
  const a = hexToOklab(hexA);
  const b = hexToOklab(hexB);
  return Number(Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b).toFixed(4));
}

export function cvdDistance(hexA, hexB, type = "deuteranopia") {
  return oklabDistance(simulateCvd(hexA, type), simulateCvd(hexB, type));
}

// ---------------------------------------------------------------------------
// 4. APCA + WCAG Auto-Repair Solver (OkLCH Lightness-Shifting + Chroma Guard)
// ---------------------------------------------------------------------------

function minAbsLc(fgHex, bgHexes) {
  let worst = Infinity;
  let signed = 0;
  for (const bg of bgHexes) {
    const lc = apcaContrast(fgHex, bg);
    if (Math.abs(lc) < worst) {
      worst = Math.abs(lc);
      signed = lc;
    }
  }
  return { absLc: worst, lc: signed };
}

function minWcag(fgHex, bgHexes) {
  let worst = Infinity;
  for (const bg of bgHexes) {
    const cr = wcagContrast(fgHex, bg);
    if (cr < worst) worst = cr;
  }
  return worst;
}

/**
 * Repairs a foreground color against one or more background surfaces to satisfy
 * both target APCA |Lc| and minimum WCAG 2.1 contrast ratio, preserving OkLCH hue
 * as faithfully as possible while keeping perceptual richness.
 */
export function solveContrastColor({
  token,
  candidateHex,
  backgrounds,
  mode,
  targetLc = 60,
  targetWcag = 4.5,
  surfaceLabel = "",
  allowChromaBoost = true,
}) {
  const originalHex = normalizeHex(candidateHex);
  const origLch = hexToOklch(originalHex);
  const beforeLcInfo = minAbsLc(originalHex, backgrounds);
  const beforeWcag = minWcag(originalHex, backgrounds);

  if (beforeLcInfo.absLc >= targetLc && beforeWcag >= targetWcag) {
    return {
      hex: originalHex,
      repaired: false,
      repair: null,
      lc: beforeLcInfo.lc,
      absLc: beforeLcInfo.absLc,
      wcag: beforeWcag,
    };
  }

  const darken = mode === "light";
  const chromaFactors = allowChromaBoost
    ? [1.0, 0.92, 0.82, 0.68, 0.5, 0.3, 0.0]
    : [1.0, 0.85, 0.6, 0.0];

  let bestHex = null;
  let bestLch = null;
  let bestLcInfo = null;
  let bestWcag = 0;

  for (const cf of chromaFactors) {
    const targetC = origLch.C * cf;
    const extremeL = darken ? 0.05 : 0.97;
    const extremeHex = oklchToHex({ L: extremeL, C: targetC, H: origLch.H });
    const extLc = minAbsLc(extremeHex, backgrounds);
    const extWcag = minWcag(extremeHex, backgrounds);
    if (extLc.absLc < targetLc || extWcag < targetWcag) {
      continue;
    }

    let passL = extremeL;
    let failL = clamp(origLch.L, 0.05, 0.97);
    if ((darken && failL < passL) || (!darken && failL > passL)) {
      failL = darken ? 0.85 : 0.25;
    }

    for (let iter = 0; iter < 24; iter++) {
      const midL = (passL + failL) * 0.5;
      const hex = oklchToHex({ L: midL, C: targetC, H: origLch.H });
      const lcInfo = minAbsLc(hex, backgrounds);
      const cr = minWcag(hex, backgrounds);
      if (lcInfo.absLc >= targetLc && cr >= targetWcag) {
        passL = midL;
      } else {
        failL = midL;
      }
    }

    // Nudge slightly into safe margin so hex rounding never dips below target.
    const safeL = clamp(passL + (darken ? -0.008 : 0.008), 0.04, 0.98);
    const solvedHex = oklchToHex({ L: safeL, C: targetC, H: origLch.H });
    const lcInfo = minAbsLc(solvedHex, backgrounds);
    const cr = minWcag(solvedHex, backgrounds);

    if (lcInfo.absLc >= targetLc && cr >= targetWcag) {
      bestHex = solvedHex;
      bestLch = hexToOklch(solvedHex);
      bestLcInfo = lcInfo;
      bestWcag = cr;
      break;
    }
  }

  if (!bestHex) {
    bestHex = darken ? "#111318" : "#F5F7FA";
    bestLch = hexToOklch(bestHex);
    bestLcInfo = minAbsLc(bestHex, backgrounds);
    bestWcag = minWcag(bestHex, backgrounds);
  }

  const label = surfaceLabel || `${mode} surface`;
  const summary = `shifted ${token} L from ${origLch.L.toFixed(2)} -> ${bestLch.L.toFixed(2)} on ${label} (${originalHex} -> ${bestHex}) to reach APCA |Lc| ${bestLcInfo.absLc.toFixed(1)} (was ${beforeLcInfo.absLc.toFixed(1)}) & WCAG ${bestWcag}:1 (was ${beforeWcag}:1)`;

  return {
    hex: bestHex,
    repaired: true,
    lc: bestLcInfo.lc,
    absLc: bestLcInfo.absLc,
    wcag: bestWcag,
    repair: {
      token,
      reason: `contrast-repair (target |Lc|>=${targetLc}, WCAG>=${targetWcag})`,
      beforeHex: originalHex,
      afterHex: bestHex,
      beforeOklch: {
        L: Number(origLch.L.toFixed(3)),
        C: Number(origLch.C.toFixed(3)),
        H: Number(origLch.H.toFixed(1)),
      },
      afterOklch: {
        L: Number(bestLch.L.toFixed(3)),
        C: Number(bestLch.C.toFixed(3)),
        H: Number(bestLch.H.toFixed(1)),
      },
      beforeLc: beforeLcInfo.lc,
      afterLc: bestLcInfo.lc,
      beforeWcag,
      afterWcag: bestWcag,
      summary,
    },
  };
}

function solveInverseInk(fillHex, brandHue) {
  const lightCand = oklchToHex({ L: 0.99, C: 0.005, H: brandHue });
  const darkCand = oklchToHex({ L: 0.09, C: 0.015, H: brandHue });
  const candidates = [lightCand, "#FFFFFF", darkCand, "#05070B"];
  let best = "#FFFFFF";
  let bestScore = -1;
  for (const c of candidates) {
    const lc = Math.abs(apcaContrast(c, fillHex));
    const cr = wcagContrast(c, fillHex);
    const score = cr >= 4.5 ? lc + 100 : lc;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// 5. Deuteranopia-Safe 5-Color Chart Series Solver & Standalone Theme Auditor
// ---------------------------------------------------------------------------

export function auditChartSeries(series, backgrounds) {
  const pairs = [];
  let minNormalDeltaE = Infinity;
  let minDeutanDeltaE = Infinity;
  let minSeriesLc = Infinity;

  for (const hex of series) {
    const lc = minAbsLc(hex, backgrounds).absLc;
    if (lc < minSeriesLc) minSeriesLc = lc;
  }

  for (let i = 0; i < series.length; i++) {
    for (let j = i + 1; j < series.length; j++) {
      const normal = oklabDistance(series[i], series[j]);
      const deutan = cvdDistance(series[i], series[j], "deuteranopia");
      const protan = cvdDistance(series[i], series[j], "protanopia");
      if (normal < minNormalDeltaE) minNormalDeltaE = normal;
      if (deutan < minDeutanDeltaE) minDeutanDeltaE = deutan;
      pairs.push({
        i,
        j,
        hexA: series[i],
        hexB: series[j],
        normalDeltaE: normal,
        deutanDeltaE: deutan,
        protanDeltaE: protan,
      });
    }
  }

  return {
    series,
    deutanPreview: series.map((c) => simulateCvd(c, "deuteranopia")),
    minNormalDeltaE: Number((Number.isFinite(minNormalDeltaE) ? minNormalDeltaE : 0).toFixed(4)),
    minDeutanDeltaE: Number((Number.isFinite(minDeutanDeltaE) ? minDeutanDeltaE : 0).toFixed(4)),
    minSeriesLc: Number((Number.isFinite(minSeriesLc) ? minSeriesLc : 0).toFixed(1)),
    pairs,
    pass: minNormalDeltaE >= 0.12 && minDeutanDeltaE >= 0.085 && minSeriesLc >= 48,
  };
}

function solveCvdChartSeries({ primaryRepaired, accentRepaired, backgrounds, mode, tone = "technical", repairs }) {
  const aLch = hexToOklch(accentRepaired);
  const series = [primaryRepaired];

  const maxC = tone === "editorial" || tone === "warm" ? 0.145 : 0.175;
  const targetC = tone === "editorial" || tone === "warm" ? 0.105 : 0.135;

  const candidatePool = [];
  const lightnessSteps = mode === "light"
    ? [0.36, 0.43, 0.50, 0.57, 0.63]
    : [0.58, 0.66, 0.74, 0.81, 0.87];
  const chromaSteps = [0.045, 0.085, 0.125, maxC];

  for (let H = 0; H < 360; H += 15) {
    for (const L of lightnessSteps) {
      for (const C of chromaSteps) {
        const hex = oklchToHex({ L, C, H });
        const lc = minAbsLc(hex, backgrounds).absLc;
        const cr = minWcag(hex, backgrounds);
        if (lc >= 52 && cr >= 3.0) {
          candidatePool.push({ hex, L, C, H, lc });
        }
      }
    }
  }

  let slot1 = accentRepaired;
  const initDeutan01 = cvdDistance(series[0], slot1, "deuteranopia");
  const initNorm01 = oklabDistance(series[0], slot1);
  if (initDeutan01 < 0.105 || initNorm01 < 0.14) {
    let bestCand = slot1;
    let bestScore = -Infinity;
    for (const cand of candidatePool) {
      const dd = cvdDistance(series[0], cand.hex, "deuteranopia");
      const nd = oklabDistance(series[0], cand.hex);
      if (dd < 0.105 || nd < 0.14) continue;
      const dh = Math.min(Math.abs(cand.H - aLch.H), 360 - Math.abs(cand.H - aLch.H));
      const huePenalty = aLch.C > 0.04 ? (dh / 180) * 0.16 : 0;
      const chromaFit = -Math.abs(cand.C - targetC) * 0.5;
      const score = Math.min(dd, nd * 0.85) - huePenalty + chromaFit;
      if (score > bestScore) {
        bestScore = score;
        bestCand = cand.hex;
      }
    }
    if (bestCand !== slot1) {
      const afterDeutan = cvdDistance(series[0], bestCand, "deuteranopia");
      repairs.push({
        token: "chartSeries[1]",
        reason: "cvd-deuteranopia-separation",
        beforeHex: slot1,
        afterHex: bestCand,
        beforeDeutanDeltaE: initDeutan01,
        afterDeutanDeltaE: afterDeutan,
        summary: `separated chartSeries[1] from primary under Deuteranopia (${slot1} -> ${bestCand}, deutan ΔE ${initDeutan01.toFixed(3)} -> ${afterDeutan.toFixed(3)})`,
      });
      slot1 = bestCand;
    }
  }
  series.push(slot1);

  for (let slot = 2; slot < 5; slot++) {
    let best = null;
    let bestObj = -Infinity;

    for (const cand of candidatePool) {
      let minDeutan = Infinity;
      let minNormal = Infinity;
      for (const existing of series) {
        const dd = cvdDistance(existing, cand.hex, "deuteranopia");
        const nd = oklabDistance(existing, cand.hex);
        if (dd < minDeutan) minDeutan = dd;
        if (nd < minNormal) minNormal = nd;
      }
      const meetsCvd = minDeutan >= 0.10 && minNormal >= 0.14;
      const passBonus = meetsCvd ? 1.0 : 0;

      const distScore = Math.min(minDeutan, 0.16) * 1.4 + Math.min(minNormal, 0.22) * 0.6;
      const desiredC = slot === 4 ? 0.045 : targetC;
      const chromaFit = -Math.abs(cand.C - desiredC) * 1.2;
      const harshHuePenalty =
        (tone === "editorial" || tone === "warm") && cand.H >= 290 && cand.H <= 335 && cand.C > 0.10
          ? -0.06
          : 0;
      const obj = passBonus + distScore + chromaFit + harshHuePenalty;
      if (obj > bestObj) {
        bestObj = obj;
        best = { ...cand, minDeutan, minNormal };
      }
    }

    if (best) {
      series.push(best.hex);
    } else {
      series.push(mode === "light" ? "#475569" : "#94A3B8");
    }
  }

  return auditChartSeries(series, backgrounds);
}

/**
 * Audits either a full forged theme bundle or a standalone lookKit token object
 * against the 13-pair APCA + WCAG 2.1 contrast matrix and CVD series separation checks.
 */
export function auditTheme(themeOrLookKit, { repairs = null } = {}) {
  const look =
    themeOrLookKit && typeof themeOrLookKit === "object" && themeOrLookKit.lookKit
      ? themeOrLookKit.lookKit
      : themeOrLookKit;
  if (!look || typeof look !== "object" || !look.bg || !look.ink) {
    throw new Error("auditTheme expects a forged theme object or lookKit token object with bg and ink.");
  }

  const bg = normalizeHex(look.bg);
  const surfaceSolid = normalizeHex(
    look.surfaceSolid || (String(look.surface || "").startsWith("#") ? look.surface : bg),
  );
  const ink = normalizeHex(look.ink);
  const inkMuted = normalizeHex(look.inkMuted || ink);
  const inkSubtle = normalizeHex(look.inkSubtle || look.inkFaint || inkMuted);
  const accent = normalizeHex(look.accent || ink);
  const accent2 = normalizeHex(look.accent2 || look.secondary || accent);
  const accentInk = normalizeHex(look.accentInk || "#FFFFFF");
  const good = normalizeHex(look.good || look.ok || accent);
  const warn = normalizeHex(look.warn || accent2);
  const danger = normalizeHex(look.danger || accent2);

  const auditPairs = [
    { pair: "ink / bg", fg: ink, bg, targetLc: 75, targetWcag: 7.0 },
    { pair: "ink / surface", fg: ink, bg: surfaceSolid, targetLc: 75, targetWcag: 7.0 },
    { pair: "inkMuted / bg", fg: inkMuted, bg, targetLc: 60, targetWcag: 4.5 },
    { pair: "inkMuted / surface", fg: inkMuted, bg: surfaceSolid, targetLc: 60, targetWcag: 4.5 },
    { pair: "inkSubtle / bg", fg: inkSubtle, bg, targetLc: 45, targetWcag: 3.0 },
    { pair: "accent / bg", fg: accent, bg, targetLc: 60, targetWcag: 4.5 },
    { pair: "accent / surface", fg: accent, bg: surfaceSolid, targetLc: 60, targetWcag: 4.5 },
    { pair: "accent2 / bg", fg: accent2, bg, targetLc: 60, targetWcag: 4.5 },
    { pair: "accent2 / surface", fg: accent2, bg: surfaceSolid, targetLc: 60, targetWcag: 4.5 },
    { pair: "accentInk / accent", fg: accentInk, bg: accent, targetLc: 60, targetWcag: 4.5 },
    { pair: "good / bg", fg: good, bg, targetLc: 60, targetWcag: 4.5 },
    { pair: "warn / bg", fg: warn, bg, targetLc: 60, targetWcag: 4.5 },
    { pair: "danger / bg", fg: danger, bg, targetLc: 60, targetWcag: 4.5 },
  ];

  const contrastMatrix = auditPairs.map((p) => {
    const lc = apcaContrast(p.fg, p.bg);
    const absLc = Math.abs(lc);
    const wcag = wcagContrast(p.fg, p.bg);
    const pass = absLc >= p.targetLc && wcag >= p.targetWcag;
    return { ...p, lc, absLc, wcag, pass };
  });

  const contrastFailures = contrastMatrix.filter((r) => !r.pass);
  const series = Array.isArray(look.chartSeries) && look.chartSeries.length >= 2
    ? look.chartSeries.map(normalizeHex)
    : [accent, accent2, good, warn, danger];
  const cvdAudit = auditChartSeries(series, [bg, surfaceSolid]);

  const resolvedRepairs = Array.isArray(repairs)
    ? repairs
    : Array.isArray(themeOrLookKit?.repairs)
      ? themeOrLookKit.repairs
      : Array.isArray(themeOrLookKit?.audit?.repairs)
        ? themeOrLookKit.audit.repairs
        : [];

  const allContrastPassed = contrastFailures.length === 0;
  return {
    repairs: resolvedRepairs,
    repairCount: resolvedRepairs.length,
    contrastMatrix,
    contrastFailures,
    failCount: contrastFailures.length,
    cvdAudit,
    allContrastPassed,
    allPassed: allContrastPassed && cvdAudit.pass,
  };
}

// ---------------------------------------------------------------------------
// 6. Tone, Density, Typography, 3D Rig & Sonic Mappings
// ---------------------------------------------------------------------------

const TONE_PROFILES = {
  technical: {
    fontDisplay: "'SF Pro Display', 'Inter', 'Helvetica Neue', -apple-system, BlinkMacSystemFont, sans-serif",
    fontBody: "'SF Pro Text', 'Inter', 'Helvetica Neue', -apple-system, BlinkMacSystemFont, sans-serif",
    fontMono: "'SF Mono', 'JetBrains Mono', 'Menlo', 'Consolas', ui-monospace, monospace",
    pptxDisplay: "Helvetica Neue",
    pptxBody: "Helvetica Neue",
    pptxMono: "Menlo",
    displayWeight: 650,
    displayTracking: "-0.032em",
    radius: "8px",
    radiusSm: "5px",
    grainOpacity: 0.026,
    showGrid: true,
    ruleWeight: "1px",
    datumWeight: "2.5px",
    frameAccent: "none",
    kickerShape: "circle",
    surfaceChroma: { light: 0.008, dark: 0.016 },
    metalness: { light: 0.16, dark: 0.62 },
    roughness: { light: 0.52, dark: 0.24 },
    sonicMode: { light: "Lydian", dark: "Dorian" },
    sonicBasePreset: { light: "swiss", dark: "obsidian" },
    padWarmthHz: { light: 1650, dark: 920 },
    transientCrispness: 0.84,
    bpm: { light: 108, dark: 98 },
  },
  editorial: {
    fontDisplay: "'New York', 'Iowan Old Style', 'Palatino', 'Georgia', serif",
    fontBody: "'Avenir Next', 'Helvetica Neue', -apple-system, sans-serif",
    fontMono: "'SF Mono', 'Menlo', 'Courier New', ui-monospace, monospace",
    pptxDisplay: "Georgia",
    pptxBody: "Helvetica Neue",
    pptxMono: "Menlo",
    displayWeight: 600,
    displayTracking: "-0.022em",
    radius: "3px",
    radiusSm: "2px",
    grainOpacity: 0.038,
    showGrid: false,
    ruleWeight: "1px",
    datumWeight: "2.5px",
    frameAccent: "rule",
    kickerShape: "circle",
    surfaceChroma: { light: 0.014, dark: 0.010 },
    metalness: { light: 0.06, dark: 0.34 },
    roughness: { light: 0.74, dark: 0.44 },
    sonicMode: { light: "Ionian", dark: "Aeolian" },
    sonicBasePreset: { light: "editorial", dark: "editorial" },
    padWarmthHz: { light: 1120, dark: 760 },
    transientCrispness: 0.38,
    bpm: { light: 78, dark: 72 },
  },
  warm: {
    fontDisplay: "'Avenir Next', 'SF Pro Display', 'Inter', -apple-system, sans-serif",
    fontBody: "'Avenir Next', 'SF Pro Text', 'Inter', -apple-system, sans-serif",
    fontMono: "'SF Mono', 'Menlo', ui-monospace, monospace",
    pptxDisplay: "Avenir Next",
    pptxBody: "Avenir Next",
    pptxMono: "Menlo",
    displayWeight: 600,
    displayTracking: "-0.026em",
    radius: "14px",
    radiusSm: "8px",
    grainOpacity: 0.030,
    showGrid: false,
    ruleWeight: "1px",
    datumWeight: "2.5px",
    frameAccent: "none",
    kickerShape: "circle",
    surfaceChroma: { light: 0.015, dark: 0.014 },
    metalness: { light: 0.08, dark: 0.40 },
    roughness: { light: 0.68, dark: 0.38 },
    sonicMode: { light: "Major Pentatonic", dark: "Mixolydian" },
    sonicBasePreset: { light: "studio", dark: "obsidian" },
    padWarmthHz: { light: 1850, dark: 1050 },
    transientCrispness: 0.52,
    bpm: { light: 88, dark: 84 },
  },
  bold: {
    fontDisplay: "'Helvetica Neue', 'Avenir Next', 'Inter', Arial, sans-serif",
    fontBody: "'Helvetica Neue', 'Avenir Next', 'Inter', Arial, sans-serif",
    fontMono: "'SF Mono', 'Menlo', 'Consolas', ui-monospace, monospace",
    pptxDisplay: "Helvetica Neue",
    pptxBody: "Helvetica Neue",
    pptxMono: "Menlo",
    displayWeight: 700,
    displayTracking: "-0.038em",
    radius: "0px",
    radiusSm: "0px",
    grainOpacity: 0.020,
    showGrid: true,
    ruleWeight: "1.5px",
    datumWeight: "3.5px",
    frameAccent: "bar",
    kickerShape: "square",
    surfaceChroma: { light: 0.005, dark: 0.012 },
    metalness: { light: 0.14, dark: 0.68 },
    roughness: { light: 0.46, dark: 0.22 },
    sonicMode: { light: "Mixolydian", dark: "Phrygian" },
    sonicBasePreset: { light: "swiss", dark: "obsidian" },
    padWarmthHz: { light: 1520, dark: 880 },
    transientCrispness: 0.92,
    bpm: { light: 116, dark: 108 },
  },
};

const NOTE_TABLE = [
  { note: "C", hz: 130.81 },
  { note: "C#", hz: 138.59 },
  { note: "D", hz: 146.83 },
  { note: "Eb", hz: 155.56 },
  { note: "E", hz: 164.81 },
  { note: "F", hz: 174.61 },
  { note: "F#", hz: 185.0 },
  { note: "G", hz: 196.0 },
  { note: "Ab", hz: 207.65 },
  { note: "A", hz: 220.0 },
  { note: "Bb", hz: 233.08 },
  { note: "B", hz: 246.94 },
];

const SCALE_INTERVALS = {
  Ionian: [0, 2, 4, 5, 7, 9, 11],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
  Lydian: [0, 2, 4, 6, 7, 9, 11],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
  Aeolian: [0, 2, 3, 5, 7, 8, 10],
  "Major Pentatonic": [0, 2, 4, 7, 9],
};

function buildSonicRecipe(dna, primaryLch, accentLch, profile) {
  const mode = dna.surface;
  const rootIdx = Math.round(((primaryLch.H % 360) / 360) * 12) % 12;
  const rootEntry = NOTE_TABLE[rootIdx];
  const octave = mode === "dark" ? 2 : 3;
  const rootHz = Number((rootEntry.hz * (octave === 2 ? 0.5 : 1.0)).toFixed(2));
  const scaleName = profile.sonicMode[mode];
  const intervals = SCALE_INTERVALS[scaleName] || SCALE_INTERVALS.Dorian;
  const scaleNotes = intervals.map((semi) => {
    const idx = (rootIdx + semi) % 12;
    const oct = octave + Math.floor((rootIdx + semi) / 12);
    return `${NOTE_TABLE[idx].note}${oct}`;
  });

  const basePreset = profile.sonicBasePreset[mode];
  const warmthHz = Math.round(profile.padWarmthHz[mode] + (accentLch.C - 0.12) * 900);
  const crispness = Number(
    clamp(profile.transientCrispness + (dna.density === "structured" ? 0.08 : -0.06), 0.18, 0.96).toFixed(2),
  );
  const reverbWet = Number(
    clamp((dna.density === "airy" ? 0.44 : 0.24) + (mode === "dark" ? 0.06 : 0), 0.16, 0.56).toFixed(2),
  );
  const bpm = profile.bpm[mode] + (dna.density === "structured" ? 6 : -4);

  const instrumentation = {
    bed:
      mode === "dark"
        ? `Low resonant strings pad (${scaleNotes[0]}+${scaleNotes[4] || scaleNotes[3]}) @ ${warmthHz}Hz LPF`
        : dna.tone === "editorial"
          ? `Warm felt upright piano room (${scaleNotes[0]}-${scaleNotes[2]}-${scaleNotes[4] || scaleNotes[3]}) + archival paper air`
          : `Sunlit harmonic pad (${scaleNotes[0]}+${scaleNotes[4] || scaleNotes[3]}) @ ${warmthHz}Hz LPF`,
    pulse:
      crispness >= 0.75
        ? `Tight ${bpm} BPM architectural pluck/tick grid (soft=${(1 - crispness * 0.7).toFixed(2)})`
        : `Organic ${bpm} BPM breath-spaced marimba/felt cadence (soft=${(0.88 - crispness * 0.25).toFixed(2)})`,
    turnAccent:
      mode === "dark"
        ? `Sub thump (${Math.round(rootHz * 0.95)}Hz) + crystalline glass bell (${scaleNotes[4] || scaleNotes[2]})`
        : `Warm wood/dead-key strike + ${scaleNotes[4] || scaleNotes[2]} harmonic bell`,
    shiftFoley:
      dna.tone === "editorial"
        ? "Archival paper turn + subtle fingertip tap"
        : dna.tone === "technical" || dna.tone === "bold"
          ? "Precision tactile switch + stereo whoosh"
          : "Soft breath swell + warm wood chime",
    resolveChord: [scaleNotes[0], scaleNotes[2], scaleNotes[4] || scaleNotes[3]].filter(Boolean),
  };

  return {
    basePreset,
    rootNote: `${rootEntry.note}${octave}`,
    rootHz,
    scaleName,
    scaleIntervals: intervals,
    scaleNotes,
    bpm,
    padWarmthHz: warmthHz,
    transientCrispness: crispness,
    reverbWet,
    duckDepth: 0.58,
    targetLufs: -16.0,
    instrumentation,
    scorePresetsOverride: {
      theme: basePreset,
      rootNote: `${rootEntry.note}${octave}`,
      scale: scaleName,
      padBrightHz: warmthHz,
      pluckSoft: Number((1 - crispness * 0.72).toFixed(2)),
      reverbWet,
      duck: 0.58,
      targetLufs: -16.0,
      resolveNotes: instrumentation.resolveChord,
    },
  };
}

function slugify(text) {
  return (
    String(text || "brand")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "brand"
  );
}

// ---------------------------------------------------------------------------
// 7. Main Parametric Synthesizer: forgeTheme(dna)
// ---------------------------------------------------------------------------

export function validateDna(raw) {
  if (!raw || typeof raw !== "object") {
    throw new Error("Brand DNA must be an object");
  }
  const name = String(raw.name || "Custom Brand").trim();
  const primaryHex = normalizeHex(raw.primaryHex ?? raw.primary);
  const accentHex = normalizeHex(raw.accentHex ?? raw.accent);
  const surface = raw.surface === "dark" ? "dark" : "light";
  const tone = TONE_PROFILES[raw.tone] ? raw.tone : "technical";
  const density = raw.density === "structured" ? "structured" : "airy";
  return {
    id: raw.id ? slugify(raw.id) : slugify(name),
    name,
    primaryHex,
    accentHex,
    surface,
    tone,
    density,
  };
}

export function forgeTheme(rawDna) {
  const dna = validateDna(rawDna);
  const profile = TONE_PROFILES[dna.tone];
  const mode = dna.surface;
  const isDark = mode === "dark";
  const primaryLch = hexToOklch(dna.primaryHex);
  const accentLch = hexToOklch(dna.accentHex);

  const repairs = [];

  // 1. Surface Hierarchy (micro-tinted from brand temperature)
  const surfaceHue =
    !isDark && (dna.tone === "editorial" || dna.tone === "warm")
      ? 78
      : primaryLch.C > 0.02
        ? primaryLch.H
        : 245;
  const surfC = profile.surfaceChroma[mode];

  const bg = oklchToHex({
    L: isDark ? 0.145 : dna.tone === "editorial" ? 0.955 : dna.tone === "warm" ? 0.968 : 0.975,
    C: surfC,
    H: surfaceHue,
  });
  const bgTop = oklchToHex({
    L: isDark ? 0.168 : clamp(hexToOklch(bg).L + 0.012, 0, 0.99),
    C: surfC * 1.1,
    H: surfaceHue,
  });
  const bgBottom = oklchToHex({
    L: isDark ? 0.122 : clamp(hexToOklch(bg).L - 0.018, 0.88, 0.98),
    C: surfC * 1.15,
    H: surfaceHue,
  });

  const surfaceSolid = oklchToHex({
    L: isDark ? (dna.density === "structured" ? 0.195 : 0.185) : 0.992,
    C: surfC * (isDark ? 1.2 : 0.55),
    H: surfaceHue,
  });
  const surfaceElevated = oklchToHex({
    L: isDark ? (dna.density === "structured" ? 0.245 : 0.230) : (dna.tone === "editorial" ? 0.922 : 0.942),
    C: surfC * (isDark ? 1.35 : 1.15),
    H: surfaceHue,
  });

  const checkBgs = [bg, surfaceSolid];
  const surfaceLabel = `${mode} ${dna.tone} surface (${bg})`;

  // 2. Ink Hierarchy (solved mathematically against BOTH bg and surfaceSolid)
  const inkCand = oklchToHex({
    L: isDark ? 0.965 : 0.165,
    C: isDark ? 0.008 : 0.012,
    H: surfaceHue,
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

  const inkMutedCand = oklchToHex({
    L: isDark ? 0.78 : 0.42,
    C: isDark ? 0.020 : 0.018,
    H: surfaceHue,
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

  const inkSubtleCand = oklchToHex({
    L: isDark ? 0.65 : 0.52,
    C: isDark ? 0.020 : 0.016,
    H: surfaceHue,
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

  // 3. Brand Primary -> accent & Brand Accent -> accent2 (APCA |Lc|>=60 + WCAG>=4.5)
  const primarySolved = solveContrastColor({
    token: "accent",
    candidateHex: dna.primaryHex,
    backgrounds: checkBgs,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  if (primarySolved.repair) repairs.push(primarySolved.repair);

  const accent2Solved = solveContrastColor({
    token: "accent2",
    candidateHex: dna.accentHex,
    backgrounds: checkBgs,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  if (accent2Solved.repair) repairs.push(accent2Solved.repair);

  const accentInk = solveInverseInk(primarySolved.hex, primaryLch.H);

  // 4. Semantic Tokens (shift good hue slightly if brand primary sits in the green band)
  const greenHueDelta = Math.min(Math.abs(primaryLch.H - 158), 360 - Math.abs(primaryLch.H - 158));
  const goodHue = primaryLch.C > 0.04 && greenHueDelta < 28 ? (primaryLch.H < 158 ? 182 : 134) : 158;
  const goodCand = oklchToHex({ L: isDark ? 0.78 : 0.45, C: 0.145, H: goodHue });
  const warnCand = oklchToHex({ L: isDark ? 0.82 : 0.54, C: 0.155, H: 74 });
  const dangerCand = oklchToHex({ L: isDark ? 0.72 : 0.48, C: 0.185, H: 24 });

  const goodSolved = solveContrastColor({
    token: "good",
    candidateHex: goodCand,
    backgrounds: checkBgs,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  if (goodSolved.repair) repairs.push(goodSolved.repair);

  const warnSolved = solveContrastColor({
    token: "warn",
    candidateHex: warnCand,
    backgrounds: checkBgs,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  if (warnSolved.repair) repairs.push(warnSolved.repair);

  const dangerSolved = solveContrastColor({
    token: "danger",
    candidateHex: dangerCand,
    backgrounds: checkBgs,
    mode,
    targetLc: 60,
    targetWcag: 4.5,
    surfaceLabel,
  });
  if (dangerSolved.repair) repairs.push(dangerSolved.repair);

  // 5. CVD-Safe 5-Color Chart Series
  const cvdAudit = solveCvdChartSeries({
    primaryRepaired: primarySolved.hex,
    accentRepaired: accent2Solved.hex,
    backgrounds: checkBgs,
    mode,
    tone: dna.tone,
    repairs,
  });

  // 6. Borders, Atmospheric Gradients, Shadows & Density Knobs
  const borderAlpha = dna.density === "structured" ? 0.18 : 0.12;
  const borderStrongAlpha = dna.density === "structured" ? (isDark ? 0.40 : 0.65) : (isDark ? 0.28 : 0.42);
  const border = hexToRgba(inkSolved.hex, borderAlpha);
  const borderStrong = hexToRgba(inkSolved.hex, borderStrongAlpha);
  const borderSolid = mixHex(bg, inkSolved.hex, isDark ? 0.18 : 0.16);
  const gridColor = hexToRgba(inkSolved.hex, isDark ? 0.048 : 0.055);
  const showGrid = dna.density === "structured" ? true : profile.showGrid;
  const stagePadding = dna.density === "airy" ? "88px 104px" : "72px 84px";

  const surfaceRgba = hexToRgba(surfaceSolid, isDark ? 0.88 : 0.90);
  const surfaceStrongRgba = isDark ? hexToRgba(surfaceElevated, 0.95) : surfaceElevated;
  const accentSoft = hexToRgba(primarySolved.hex, isDark ? 0.16 : 0.12);
  const secondarySoft = hexToRgba(accent2Solved.hex, isDark ? 0.16 : 0.12);
  const glowA = hexToRgba(primarySolved.hex, isDark ? 0.14 : 0.08);
  const glowB = hexToRgba(accent2Solved.hex, isDark ? 0.11 : 0.08);
  const bgGlows = [
    { x: 0.16, y: 0.12, r: 0.65, color: glowA },
    { x: 0.86, y: 0.88, r: 0.52, color: glowB },
  ];
  const bgGradient = `radial-gradient(1250px 760px at 16% 12%, ${glowA}, transparent 62%), radial-gradient(980px 700px at 86% 88%, ${glowB}, transparent 65%), linear-gradient(180deg, ${bgTop} 0%, ${bgBottom} 100%)`;

  const shadow =
    dna.tone === "bold" || dna.tone === "editorial"
      ? "none"
      : isDark
        ? "0 24px 64px rgba(0, 0, 0, 0.45)"
        : "0 18px 46px rgba(18, 20, 26, 0.07)";

  // 7. Modality 1 — Look-Kit Token Object (100% token-driven for look-kit.js & story-charts.js)
  const lookKit = {
    id: dna.id,
    name: dna.name,
    tagline: `${dna.tone} ${dna.surface} brand identity (${dna.density}) forged from ${dna.primaryHex} + ${dna.accentHex}.`,
    mode,
    tone: dna.tone,
    density: dna.density,
    bg,
    bgTop,
    bgBottom,
    bgAccent: glowA,
    bgAccent2: glowB,
    bgGlows,
    bgGradient,
    surface: surfaceRgba,
    surfaceSolid,
    surfaceElevated,
    surfaceStrong: surfaceStrongRgba,
    surfaceTint: hexToRgba(primarySolved.hex, isDark ? 0.09 : 0.07),
    ink: inkSolved.hex,
    inkMuted: inkMutedSolved.hex,
    inkSubtle: inkSubtleSolved.hex,
    inkFaint: inkSubtleSolved.hex,
    border,
    borderSolid,
    line: border,
    lineStrong: borderStrong,
    accent: primarySolved.hex,
    accent2: accent2Solved.hex,
    accentSoft,
    accentInk,
    secondary: accent2Solved.hex,
    secondarySoft,
    good: goodSolved.hex,
    ok: goodSolved.hex,
    okSoft: hexToRgba(goodSolved.hex, isDark ? 0.14 : 0.11),
    warn: warnSolved.hex,
    warnSoft: hexToRgba(warnSolved.hex, isDark ? 0.14 : 0.12),
    danger: dangerSolved.hex,
    dangerSoft: hexToRgba(dangerSolved.hex, isDark ? 0.14 : 0.11),
    chartSeries: cvdAudit.series,
    fontDisplay: profile.fontDisplay,
    fontBody: profile.fontBody,
    fontMono: profile.fontMono,
    displayWeight: profile.displayWeight,
    displayTracking: profile.displayTracking,
    radius: profile.radius,
    radiusSm: profile.radiusSm,
    shadow,
    grainOpacity: profile.grainOpacity,
    gridColor,
    showGrid,
    ruleWeight: profile.ruleWeight,
    datumWeight: profile.datumWeight,
    frameAccent: profile.frameAccent,
    kickerShape: profile.kickerShape,
    stagePadding,
    brandLocked: true,
  };

  // 8. Modality 2 — Three.js stage-3d.js STAGE_LOOKS Compatible Rig
  const towerBody = isDark
    ? mixHex(bg, primarySolved.hex, 0.18)
    : mixHex(surfaceSolid, bg, 0.25);
  const towerTrim = isDark
    ? mixHex(primarySolved.hex, inkSolved.hex, 0.35)
    : mixHex(inkSolved.hex, primarySolved.hex, 0.25);
  const plazaSolid = isDark ? mixHex(bg, primarySolved.hex, 0.10) : mixHex(bg, inkSolved.hex, 0.08);
  const plazaGlass = isDark ? mixHex(bg, primarySolved.hex, 0.16) : mixHex(bg, surfaceSolid, 0.55);
  const plazaGrid = isDark ? mixHex(bg, primarySolved.hex, 0.32) : mixHex(bg, inkSolved.hex, 0.26);

  const stage3d = {
    id: dna.id,
    name: `${dna.name} 3D Stage`,
    mode,
    bgHex: bg,
    bgTop,
    bgBottom,
    fogHex: bg,
    fogDensity: dna.density === "airy" ? 0.013 : 0.016,
    towerBody,
    towerMetalness: profile.metalness[mode],
    towerRoughness: profile.roughness[mode],
    towerTrim,
    towerFin: isDark ? mixHex(towerBody, inkSolved.hex, 0.14) : mixHex(bg, inkSolved.hex, 0.12),
    plazaSolid,
    plazaGlass,
    plazaGrid,
    vaultWall: isDark ? bgBottom : mixHex(bg, inkSolved.hex, 0.14),
    beamBase: isDark ? mixHex(bg, primarySolved.hex, 0.22) : mixHex(bg, inkSolved.hex, 0.15),
    conduitColor: isDark ? mixHex(primarySolved.hex, inkMutedSolved.hex, 0.45) : inkMutedSolved.hex,
    exposure: isDark ? 1.22 : 1.05,
    hemiSky: isDark ? mixHex("#FFFFFF", primarySolved.hex, 0.32) : "#FFFDF9",
    hemiGround: isDark ? mixHex("#181512", accent2Solved.hex, 0.18) : mixHex(bgBottom, inkSolved.hex, 0.14),
    hemiIntensity: isDark ? 0.88 : 1.04,
    keyColor: isDark ? mixHex("#FFF6E8", dna.accentHex, 0.10) : "#FFF8EC",
    keyIntensity: isDark ? 2.85 : 2.35,
    rimColor: accent2Solved.hex,
    rimIntensity: isDark ? 1.85 : 0.90,
    fillColor: primarySolved.hex,
    fillIntensity: isDark ? 0.88 : 0.55,
    accent: primarySolved.hex,
    accentSoft,
    danger: dangerSolved.hex,
    dangerCore: oklchToHex({ L: clamp(hexToOklch(dangerSolved.hex).L - 0.08, 0.25, 0.7), C: 0.20, H: 24 }),
    dangerSoft: lookKit.dangerSoft,
    ok: goodSolved.hex,
    okCore: oklchToHex({ L: clamp(hexToOklch(goodSolved.hex).L - 0.08, 0.25, 0.7), C: 0.15, H: goodHue }),
    okSoft: lookKit.okSoft,
    coolNeutral: cvdAudit.series[2] || primarySolved.hex,
    ink: inkSolved.hex,
    inkMuted: inkMutedSolved.hex,
    inkFaint: inkSubtleSolved.hex,
    pillBg: hexToRgba(surfaceSolid, isDark ? 0.86 : 0.92),
    pillBorder: borderStrong,
    pillRadius: parseFloat(profile.radiusSm) || 2,
    scrimColor: hexToRgba(bg, isDark ? 0.74 : 0.80),
    grainAlpha: profile.grainOpacity,
    fontDisplay: profile.fontDisplay,
    fontBody: profile.fontBody,
    fontMono: profile.fontMono,
  };

  // 9. Modality 3 — HTML/Scrolly/Brief CSS Variables
  const cssVarMap = {
    "--bg": bg,
    "--surface": surfaceRgba,
    "--surface-solid": surfaceSolid,
    "--surface-strong": surfaceStrongRgba,
    "--surface-elevated": surfaceElevated,
    "--surface-tint": lookKit.surfaceTint,
    "--ink": inkSolved.hex,
    "--ink-muted": inkMutedSolved.hex,
    "--ink-subtle": inkSubtleSolved.hex,
    "--ink-faint": inkSubtleSolved.hex,
    "--line": border,
    "--line-strong": borderStrong,
    "--accent": primarySolved.hex,
    "--accent-2": accent2Solved.hex,
    "--accent-soft": accentSoft,
    "--accent-ink": accentInk,
    "--secondary": accent2Solved.hex,
    "--ok": goodSolved.hex,
    "--warn": warnSolved.hex,
    "--warn-soft": lookKit.warnSoft,
    "--danger": dangerSolved.hex,
    "--danger-soft": lookKit.dangerSoft,
    "--chart-1": cvdAudit.series[0],
    "--chart-2": cvdAudit.series[1],
    "--chart-3": cvdAudit.series[2],
    "--chart-4": cvdAudit.series[3],
    "--chart-5": cvdAudit.series[4],
    "--font-display": profile.fontDisplay,
    "--font-body": profile.fontBody,
    "--font-mono": profile.fontMono,
    "--radius": profile.radius,
    "--radius-sm": profile.radiusSm,
    "--shadow": shadow,
    "--lk-bg": bg,
    "--lk-surface": surfaceRgba,
    "--lk-ink": inkSolved.hex,
    "--lk-ink-muted": inkMutedSolved.hex,
    "--lk-accent": primarySolved.hex,
    "--lk-secondary": accent2Solved.hex,
  };
  const cssText = `:root {\n${Object.entries(cssVarMap)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n")}\n}`;

  // 10. Modality 4 — PPTX Palette (deliver-pptx.mjs paletteForLook compatible)
  const bare = (h) => normalizeHex(h).slice(1);
  const pptxPalette = {
    bg: bare(bg),
    surface: bare(surfaceSolid),
    surfaceElevated: bare(surfaceElevated),
    ink: bare(inkSolved.hex),
    inkMuted: bare(inkMutedSolved.hex),
    inkFaint: bare(inkSubtleSolved.hex),
    accent: bare(primarySolved.hex),
    secondary: bare(accent2Solved.hex),
    accentInk: bare(accentInk),
    good: bare(goodSolved.hex),
    warn: bare(warnSolved.hex),
    danger: bare(dangerSolved.hex),
    chartSeries: cvdAudit.series.map(bare),
    cardFill: bare(surfaceSolid),
    cardTransparency: isDark ? 14 : 8,
    cardBorder: bare(borderSolid),
    fontDisplay: profile.pptxDisplay,
    fontBody: profile.pptxBody,
    fontMono: profile.pptxMono,
    isDark,
  };

  // 11. Modality 5 — Sonic Recipe (score-presets.py & foley.py compatible)
  const sonicRecipe = buildSonicRecipe(dna, primaryLch, accentLch, profile);

  // 12. Full APCA + WCAG + CVD Audit
  const audit = auditTheme(lookKit, { repairs });

  return {
    dna,
    brandLocked: true,
    colorScriptDefaults: {
      brandLocked: true,
      defaultIntensity: 0.0,
      intensityPreset: "static",
    },
    lookKit,
    stage3d,
    cssVars: { map: cssVarMap, cssText },
    pptxPalette,
    sonicRecipe,
    repairs,
    audit,
  };
}

/**
 * Applies a compiled Color Script beat (or full compiled Color Script + selector)
 * onto a forged corporate brand theme bundle without mutating the original theme.
 * Returns the original bundle unchanged when beatOrScript is omitted.
 */
export function applyBeatColorScript(forgedTheme, beatOrScript, selector = 0) {
  if (!forgedTheme || typeof forgedTheme !== "object") {
    throw new Error("applyBeatColorScript expects a forged theme bundle.");
  }
  if (!beatOrScript || typeof beatOrScript !== "object") return forgedTheme;
  let beat = beatOrScript;
  if (Array.isArray(beatOrScript.beats)) {
    const beats = beatOrScript.beats;
    if (beats.length === 0) return forgedTheme;
    if (typeof selector === "number" && Number.isInteger(selector)) {
      beat = beats[Math.max(0, Math.min(beats.length - 1, selector))];
    } else if (typeof selector === "string" && selector.trim()) {
      const needle = selector.trim().toLowerCase();
      beat =
        beats.find(
          (b) =>
            String(b.id || "").toLowerCase() === needle ||
            String(b.role || "").toLowerCase() === needle ||
            String(b.beatNumber ?? "") === needle,
        ) || beats[0];
    } else {
      beat = beats[0];
    }
  }
  if (!beat) return forgedTheme;
  const beatLook =
    beat.lookKit && typeof beat.lookKit === "object"
      ? beat.lookKit
      : beat.tokens && typeof beat.tokens === "object"
        ? beat.tokens
        : null;
  return {
    ...forgedTheme,
    lookKit: beatLook ? { ...forgedTheme.lookKit, ...beatLook } : forgedTheme.lookKit,
    stage3d: beat.stage3d ? { ...forgedTheme.stage3d, ...beat.stage3d } : forgedTheme.stage3d,
    cssVars: beat.cssVars || forgedTheme.cssVars,
    pptxPalette: beat.pptxPalette || forgedTheme.pptxPalette,
    activeBeat: {
      beatIndex: beat.beatIndex ?? 0,
      beatNumber: beat.beatNumber ?? (beat.beatIndex ?? 0) + 1,
      role: beat.role ?? beatLook?.colorScriptRole ?? null,
      label: beat.label ?? null,
      intensity: beatLook?.colorScriptIntensity ?? beat.intensity ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// 8. Naive Hex-Swap Baseline Builder (for Contrast/CVD Stress Comparison)
// ---------------------------------------------------------------------------

export function buildNaiveBaseline(rawDna) {
  const dna = validateDna(rawDna);
  const isDark = dna.surface === "dark";
  const bg = isDark ? "#090B10" : "#FBF8F3";
  const surfaceSolid = isDark ? "#121723" : "#FFFFFF";
  const surfaceElevated = isDark ? "#192031" : "#F2EAE0";
  const ink = isDark ? "#F5F7FA" : "#1E1B18";
  const inkMuted = isDark ? "#B0BCD0" : "#685F56";
  const inkSubtle = isDark ? "#6E7B94" : "#998F84";
  const accent = dna.primaryHex;
  const accent2 = dna.accentHex;
  const good = isDark ? "#34D399" : "#22C55E";
  const warn = isDark ? "#FBBF24" : "#F59E0B";
  const danger = isDark ? "#FB7185" : "#EF4444";
  const accentInk = "#FFFFFF";
  const chartSeries = [accent, accent2, "#6366F1", "#10B981", "#94A3B8"];

  const lookKit = {
    id: `${dna.id}-naive`,
    name: `${dna.name} (Naive Hex-Swap)`,
    tagline: `Raw hex swap onto generic ${isDark ? "obsidian" : "studio"} preset without contrast or surface repair.`,
    mode: dna.surface,
    tone: dna.tone,
    density: dna.density,
    bg,
    bgTop: bg,
    bgBottom: bg,
    bgGradient: `linear-gradient(180deg, ${bg} 0%, ${bg} 100%)`,
    surface: hexToRgba(surfaceSolid, 0.92),
    surfaceSolid,
    surfaceElevated,
    surfaceStrong: surfaceElevated,
    surfaceTint: hexToRgba(accent, 0.08),
    ink,
    inkMuted,
    inkSubtle,
    inkFaint: inkSubtle,
    border: isDark ? "rgba(255,255,255,0.12)" : "rgba(30,27,24,0.12)",
    borderSolid: isDark ? "#252D3F" : "#DED7CC",
    line: isDark ? "rgba(255,255,255,0.12)" : "rgba(30,27,24,0.12)",
    lineStrong: isDark ? "rgba(255,255,255,0.28)" : "rgba(30,27,24,0.34)",
    accent,
    accent2,
    accentSoft: hexToRgba(accent, 0.14),
    accentInk,
    secondary: accent2,
    secondarySoft: hexToRgba(accent2, 0.14),
    good,
    ok: good,
    okSoft: hexToRgba(good, 0.14),
    warn,
    warnSoft: hexToRgba(warn, 0.14),
    danger,
    dangerSoft: hexToRgba(danger, 0.14),
    chartSeries,
    fontDisplay: "'Helvetica Neue', Arial, sans-serif",
    fontBody: "'Helvetica Neue', Arial, sans-serif",
    fontMono: "'SF Mono', Menlo, monospace",
    displayWeight: 600,
    displayTracking: "-0.02em",
    radius: "10px",
    radiusSm: "6px",
    shadow: isDark ? "0 20px 50px rgba(0,0,0,0.4)" : "0 14px 36px rgba(0,0,0,0.06)",
    grainOpacity: 0.02,
    gridColor: isDark ? "rgba(255,255,255,0.04)" : "rgba(30,27,24,0.04)",
    showGrid: isDark,
    ruleWeight: "1px",
    datumWeight: "2.5px",
    stagePadding: "84px 96px",
  };

  const audit = auditTheme(lookKit, { repairs: [] });
  return { dna, lookKit, repairs: [], audit };
}

// ---------------------------------------------------------------------------
// 9. Reference Presets & Hostile-Color Stress Test Suite
// ---------------------------------------------------------------------------

export const BRAND_PRESETS = {
  fjordgrid: {
    id: "fjordgrid",
    name: "FjordGrid",
    primaryHex: "#0E5A6D",
    accentHex: "#E5A93C",
    surface: "light",
    tone: "technical",
    density: "airy",
  },
  aegisops: {
    id: "aegisops",
    name: "AegisOps",
    primaryHex: "#22D3EE",
    accentHex: "#FB5607",
    surface: "dark",
    tone: "bold",
    density: "structured",
  },
  lumencare: {
    id: "lumencare",
    name: "LumenCare",
    primaryHex: "#2D6A4F",
    accentHex: "#C85A32",
    surface: "light",
    tone: "editorial",
    density: "airy",
  },
};

export const HOSTILE_STRESS_CASES = [
  {
    id: "hostile-neon-yellow-light",
    name: "SolarVolt (Hostile Neon Yellow on Light)",
    primaryHex: "#FFE600",
    accentHex: "#00F5FF",
    surface: "light",
    tone: "bold",
    density: "structured",
  },
  {
    id: "hostile-dark-navy-dark",
    name: "AbyssSec (Hostile Dark Navy on Dark)",
    primaryHex: "#112244",
    accentHex: "#2D1038",
    surface: "dark",
    tone: "technical",
    density: "structured",
  },
  {
    id: "hostile-pastel-white-light",
    name: "CloudMist (Near-White Pastels on Light)",
    primaryHex: "#EAEFF5",
    accentHex: "#FDE68A",
    surface: "light",
    tone: "warm",
    density: "airy",
  },
  {
    id: "hostile-cvd-redgreen-dark",
    name: "SignalClash (Deuteranopia Red-Green Trap)",
    primaryHex: "#C0392B",
    accentHex: "#27AE60",
    surface: "dark",
    tone: "editorial",
    density: "airy",
  },
  {
    id: "hostile-charcoal-on-dark",
    name: "ObsidianZero (Near-Black on Dark)",
    primaryHex: "#1A1C22",
    accentHex: "#30343F",
    surface: "dark",
    tone: "bold",
    density: "structured",
  },
];

export function buildHostileStressSuite() {
  return HOSTILE_STRESS_CASES.map((dna) => ({ ...dna }));
}

export function runStressTests(suite = buildHostileStressSuite()) {
  const results = [];
  for (const dna of suite) {
    const naive = buildNaiveBaseline(dna);
    const forged = forgeTheme(dna);
    results.push({
      id: dna.id,
      name: dna.name,
      surface: dna.surface,
      input: { primaryHex: dna.primaryHex, accentHex: dna.accentHex },
      repaired: { accent: forged.lookKit.accent, accent2: forged.lookKit.accent2 },
      naiveContrastFails: naive.audit.failCount,
      forgedContrastFails: forged.audit.failCount,
      naiveCvdMinDeutan: naive.audit.cvdAudit.minDeutanDeltaE,
      forgedCvdMinDeutan: forged.audit.cvdAudit.minDeutanDeltaE,
      forgedCvdPass: forged.audit.cvdAudit.pass,
      repairCount: forged.audit.repairCount,
      repairs: forged.audit.repairs.map((r) => r.summary),
      passed: forged.audit.allPassed,
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// 10. CLI Runner
// ---------------------------------------------------------------------------

const HELP = `Usage: node production/kit/theme-forge.mjs [options]

Parametric Brand DNA & Multi-Modal Theme Forge for StorySmith Studio.
Synthesizes APCA (SAPC 0.0.98G-4g) + WCAG 2.1 + Machado (2009) Deuteranopia-verified
Look-Kit, Stage-3D, CSS Variables, PPTX Palette, and Sonic Score Recipe from 2 brand
hex colors and 3 mood knobs (surface, tone, density).

Options:
  --brand <file|json>   Brand DNA JSON file path or inline JSON string
  --dna <file|json>     Alias for --brand
  --preset <name>       Forge reference preset: fjordgrid | aegisops | lumencare | all
  --name <string>       Brand name (inline DNA mode)
  --primary <hex>       Brand primary hex, e.g. #0E5A6D
  --accent <hex>        Brand accent hex, e.g. #E5A93C
  --surface <mode>      light | dark (default: light)
  --tone <tone>         technical | editorial | warm | bold (default: technical)
  --density <density>   airy | structured (default: airy)
  --stress-test         Run 5-case hostile-color APCA + WCAG + CVD stress test suite
  --out <file.json>     Write JSON output to file instead of stdout
  -h, --help            Show this help message`;

export function parseArgs(argv) {
  const opts = {
    help: false,
    preset: null,
    brand: null,
    stressTest: false,
    out: null,
    inline: {},
  };
  const nextVal = (flag, idx) => {
    const val = argv[idx];
    if (val === undefined) throw new Error(`Missing value for ${flag}`);
    return val;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--stress-test") opts.stressTest = true;
    else if (a === "--preset") opts.preset = nextVal(a, ++i);
    else if (a === "--brand" || a === "--dna") opts.brand = nextVal(a, ++i);
    else if (a === "--out") opts.out = nextVal(a, ++i);
    else if (a === "--name") opts.inline.name = nextVal(a, ++i);
    else if (a === "--primary") opts.inline.primaryHex = nextVal(a, ++i);
    else if (a === "--accent") opts.inline.accentHex = nextVal(a, ++i);
    else if (a === "--surface") opts.inline.surface = nextVal(a, ++i);
    else if (a === "--tone") opts.inline.tone = nextVal(a, ++i);
    else if (a === "--density") opts.inline.density = nextVal(a, ++i);
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

function loadBrandSpec(spec) {
  const trimmed = String(spec || "").trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed);
  }
  return JSON.parse(fs.readFileSync(trimmed, "utf8"));
}

function writeOut(outPath, payload) {
  const dir = path.dirname(path.resolve(outPath));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help || (!opts.stressTest && !opts.preset && !opts.brand && !opts.inline.primaryHex)) {
      console.log(HELP);
      process.exit(0);
    }

    if (opts.stressTest) {
      const results = runStressTests();
      let allOk = true;
      console.log("StorySmith Theme-Forge — Hostile-Color APCA + WCAG + CVD Stress Test\n");
      for (const r of results) {
        const icon = r.passed ? "PASS" : "FAIL";
        if (!r.passed) allOk = false;
        console.log(
          `[${icon}] ${r.name}\n` +
            `       Input: ${r.input.primaryHex} / ${r.input.accentHex} (${r.surface})\n` +
            `       Forged: ${r.repaired.accent} / ${r.repaired.accent2} (${r.repairCount} repairs)\n` +
            `       Contrast Fails: Naive ${r.naiveContrastFails}/13 -> Forged ${r.forgedContrastFails}/13\n` +
            `       CVD Min Deutan ΔE: Naive ${r.naiveCvdMinDeutan.toFixed(4)} -> Forged ${r.forgedCvdMinDeutan.toFixed(4)} (${r.forgedCvdPass ? "PASS" : "FAIL"})`,
        );
        for (const msg of r.repairs.slice(0, 4)) {
          console.log(`       - ${msg}`);
        }
        console.log();
      }
      if (opts.out) {
        writeOut(opts.out, results);
      }
      process.exit(allOk ? 0 : 1);
    }

    let output;
    if (opts.preset === "all") {
      output = {};
      for (const [key, dna] of Object.entries(BRAND_PRESETS)) {
        output[key] = {
          forged: forgeTheme(dna),
          naive: buildNaiveBaseline(dna),
        };
      }
    } else if (opts.preset) {
      const dna = BRAND_PRESETS[opts.preset.toLowerCase()];
      if (!dna) {
        throw new Error(`Unknown preset "${opts.preset}". Valid: ${Object.keys(BRAND_PRESETS).join(", ")}, all`);
      }
      output = forgeTheme(dna);
    } else if (opts.brand) {
      output = forgeTheme({ ...loadBrandSpec(opts.brand), ...opts.inline });
    } else {
      output = forgeTheme(opts.inline);
    }

    if (opts.out) {
      writeOut(opts.out, output);
      console.log(`Wrote ${opts.out}`);
    } else {
      process.stdout.write(JSON.stringify(output, null, 2) + "\n");
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
