// StorySmith Cinematic Data Choreography Engine — reusable offline-first Canvas2D primitives
// consuming StorySmith Look Kit tokens (production/kit/look-kit.js) and custom forged themes
// (production/kit/theme-forge.mjs) cleanly via 100% token-driven styling.
// Served automatically at /kit/story-charts.js by production/kit/draw.mjs and render-canvas.mjs.
//
// Enforces:
//   - 1/3-scale legibility floor (>= 24px mono metadata, >= 28px data labels, >= 42px titles, >= 68px display)
//   - Cross-Frame Semantic Color Lock (danger=incident, ok=verified, accent=focus, muted peers)
//   - Zero dashboard clutter (no chartjunk gridlines, no boxed legends, inline labeling, >= 35% negative space)
//   - Deterministic interpolation at any normalized progress p in [0, 1]
//
// Primitives:
//   1. morphBars           — ranked horizontal bar transition & reorder with spotlighted entity
//   2. slopeShift          — before -> after dual-band slopegraph exposing divergence
//   3. zoomOutlier         — full trace scatter zooming smoothly into the single explanatory outlier
//   4. annotatedTimeline   — milestone curve with timing-synced callout pulses and leader stems
//   5. counterfactualSplit — actual trajectory vs. "what-if" projection band peeling open on the turn

// ---------------------------------------------------------------------------
// 1. Stage Geometry, Legibility Floor, Math, Easing & Deterministic PRNG
// ---------------------------------------------------------------------------

export const W = 1920;
export const H = 1080;
export const MARGIN_X = 96;
export const MARGIN_Y = 104;

export const LEGIBILITY = {
  MIN_META_PX: 24,
  MIN_LABEL_PX: 28,
  MIN_TITLE_PX: 42,
  MIN_DISPLAY_PX: 68,
};

export function clamp(v, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function invLerp(a, b, v) {
  return b === a ? 0 : clamp((v - a) / (b - a), 0, 1);
}

export function easeOutCubic(t) {
  const u = clamp(t);
  return 1 - Math.pow(1 - u, 3);
}

export function easeInOutCubic(t) {
  const u = clamp(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

export function easeOutQuart(t) {
  const u = clamp(t);
  return 1 - Math.pow(1 - u, 4);
}

export function easeOutBack(t, s = 1.15) {
  const u = clamp(t);
  return 1 + (s + 1) * Math.pow(u - 1, 3) + s * Math.pow(u - 1, 2);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fmtInt(n) {
  return Math.round(n).toLocaleString("en-US");
}

export function parseCSV(csvText) {
  const lines = String(csvText)
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cells = line.split(",").map((c) => c.trim());
    const row = {};
    headers.forEach((h, i) => {
      const raw = cells[i] ?? "";
      const num = Number(raw);
      row[h] = raw !== "" && Number.isFinite(num) ? num : raw;
    });
    return row;
  });
}

// ---------------------------------------------------------------------------
// 2. Look Kit Token Resolution & Typography Guard
// ---------------------------------------------------------------------------

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 701;
}

function hexLuminance(color) {
  if (typeof color !== "string" || !color.startsWith("#")) return null;
  let hex = color.slice(1).trim();
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  if (hex.length !== 6) return null;
  const ch = [0, 2, 4].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function contrastInkOn(fillColor, look) {
  const lum = hexLuminance(fillColor);
  if (lum === null) return look.accentInk || "#FFFFFF";
  return lum > 0.28 ? (look.isDark ? look.bg : look.ink) : "#FFFFFF";
}

export function resolveLook(rawLook) {
  const look = rawLook && typeof rawLook === "object" && rawLook.lookKit ? rawLook.lookKit : rawLook;
  if (!look || typeof look !== "object" || !look.bg || !look.ink) {
    throw new Error(
      "resolveLook expects a Look Kit token object from production/kit/look-kit.js or production/kit/theme-forge.mjs.",
    );
  }
  const radius = parseFloat(look.radius) || 0;
  const radiusSm = parseFloat(look.radiusSm) || 0;
  const ruleWeight = parseFloat(look.ruleWeight) || 1;
  const datumWeight = parseFloat(look.datumWeight) || 2.5;
  const isDark = look.mode === "dark" || look.surface === "dark";

  const inkMuted = look.inkMuted || look.ink;
  const accent = look.accent || look.ink;
  const accent2 = look.accent2 || look.secondary || accent;
  const danger = look.danger || accent2;
  const ok = look.ok || look.good || accent;
  const warn = look.warn || accent2;
  const line = look.line || look.border || withAlpha(look.ink, isDark ? 0.14 : 0.14);
  const lineStrong = look.lineStrong || look.borderSolid || withAlpha(look.ink, isDark ? 0.30 : 0.36);
  const surface = look.surface || look.surfaceSolid || look.bg;
  const surfaceStrong = look.surfaceStrong || look.surfaceElevated || surface;
  const kickerShape = look.kickerShape || (radius === 0 ? "square" : "circle");
  const frameAccent =
    look.frameAccent || (radius === 0 ? "bar" : look.tone === "editorial" ? "rule" : "none");

  return {
    ...look,
    mode: isDark ? "dark" : "light",
    isDark,
    bgTop: look.bgTop || look.bg,
    bgBottom: look.bgBottom || look.bg,
    accent,
    accent2,
    secondary: look.secondary || accent2,
    ok,
    good: look.good || ok,
    warn,
    danger,
    inkMuted,
    line,
    lineStrong,
    surface,
    surfaceStrong,
    kickerShape,
    frameAccent,
    radiusPx: radius,
    radiusSmPx: radiusSm,
    rulePx: ruleWeight,
    datumPx: datumWeight,
    // 100% token-driven Cross-Frame Semantic Color Lock (zero preset-ID or ad-hoc overrides)
    sem: {
      incident: danger,
      incidentSoft: look.dangerSoft || withAlpha(danger, isDark ? 0.14 : 0.11),
      verified: ok,
      verifiedSoft: look.okSoft || withAlpha(ok, isDark ? 0.14 : 0.11),
      focus: accent,
      focusSoft: look.accentSoft || withAlpha(accent, isDark ? 0.16 : 0.12),
      accent2,
      warn,
      warnText: look.warnText || warn,
      warnSoft: look.warnSoft || withAlpha(warn, isDark ? 0.14 : 0.12),
      metaInk: look.metaInk || inkMuted,
      peerBar: look.peerBar || withAlpha(inkMuted, isDark ? 0.28 : 0.18),
      peerStroke: look.peerStroke || withAlpha(inkMuted, isDark ? 0.52 : 0.44),
      peerDot: look.peerDot || withAlpha(inkMuted, isDark ? 0.40 : 0.28),
      axisRule: lineStrong,
      hairline: line,
      panelFill: surface,
      panelStrong: surfaceStrong,
    },
  };
}

/**
 * Enforces Look Kit's 1/3-scale legibility floor across every canvas text call.
 */
export function fontSpec(look, role, px, weightOverride = null) {
  let minPx = LEGIBILITY.MIN_META_PX;
  let family = look.fontBody;
  let weight = 500;

  if (role === "display") {
    minPx = LEGIBILITY.MIN_DISPLAY_PX;
    family = look.fontDisplay;
    weight = look.displayWeight || 650;
  } else if (role === "hero") {
    minPx = LEGIBILITY.MIN_DISPLAY_PX;
    family = look.fontDisplay;
    weight = look.displayWeight || 700;
  } else if (role === "title") {
    minPx = LEGIBILITY.MIN_TITLE_PX;
    family = look.fontDisplay;
    weight = look.displayWeight || 600;
  } else if (role === "label") {
    minPx = LEGIBILITY.MIN_LABEL_PX;
    family = look.fontBody;
    weight = 500;
  } else if (role === "mono") {
    minPx = LEGIBILITY.MIN_META_PX;
    family = look.fontMono;
    weight = 600;
  }

  const safePx = Math.max(minPx, Math.round(px));
  const w = weightOverride ?? weight;
  return `${w} ${safePx}px ${family}`;
}

export function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (rr <= 0.01) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function withAlpha(color, alpha) {
  if (typeof color !== "string") return color;
  if (color.startsWith("#")) {
    let hex = color.slice(1);
    if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${clamp(alpha)})`;
  }
  if (color.startsWith("rgba(")) {
    return color.replace(/rgba\(([^,]+,[^,]+,[^,]+,)[^)]+\)/, `rgba($1 ${clamp(alpha)})`);
  }
  return color;
}

// ---------------------------------------------------------------------------
// 3. Procedural Film / Paper Grain Cache (Zero Flicker, Deterministic)
// ---------------------------------------------------------------------------

const grainCache = new Map();

function getGrainPattern(ctx, look) {
  const key = `${look.id}:${look.grainOpacity}`;
  if (grainCache.has(key)) return grainCache.get(key);
  if (typeof document === "undefined") return null;

  const size = 256;
  const tile = document.createElement("canvas");
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext("2d");
  const img = tctx.createImageData(size, size);
  const rand = mulberry32(
    Number.isFinite(look.grainSeed) ? look.grainSeed : hashString(String(look.id || look.bg)),
  );
  const alphaMax = Math.round(clamp(look.grainOpacity * 255 * 1.35, 0, 48));
  const isDark = look.mode === "dark";

  for (let i = 0; i < img.data.length; i += 4) {
    const v = rand();
    const shade = isDark ? (v > 0.5 ? 255 : 0) : (v > 0.5 ? 40 : 190);
    img.data[i] = shade;
    img.data[i + 1] = shade;
    img.data[i + 2] = shade;
    img.data[i + 3] = Math.round(rand() * alphaMax);
  }
  tctx.putImageData(img, 0, 0);
  const pat = ctx.createPattern(tile, "repeat");
  grainCache.set(key, pat);
  return pat;
}

// ---------------------------------------------------------------------------
// 4. Shared Stage Backdrop, Header & Editorial Annotations
// ---------------------------------------------------------------------------

const backdropCache = new Map();

export function drawStageBackdrop(ctx, rawLook, width = W, height = H) {
  const look = resolveLook(rawLook);
  const cacheKey = `${look.id}:${look.bg}:${look.bgTop}:${look.bgBottom}:${look.accent}:${look.accent2}:${look.showGrid ? 1 : 0}:${look.frameAccent}:${width}x${height}`;
  if (typeof document !== "undefined" && backdropCache.has(cacheKey)) {
    ctx.drawImage(backdropCache.get(cacheKey), 0, 0);
    return look;
  }

  let targetCtx = ctx;
  let off = null;
  if (typeof document !== "undefined") {
    off = document.createElement("canvas");
    off.width = width;
    off.height = height;
    targetCtx = off.getContext("2d");
  }

  targetCtx.save();

  const bg = targetCtx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, look.bgTop);
  bg.addColorStop(1, look.bgBottom);
  targetCtx.fillStyle = bg;
  targetCtx.fillRect(0, 0, width, height);

  const glows = Array.isArray(look.bgGlows)
    ? look.bgGlows
    : look.bgGlows === false
      ? []
      : [
          {
            x: 0.16,
            y: 0.12,
            r: 0.65,
            color: look.bgAccent || withAlpha(look.accent, look.isDark ? 0.14 : 0.08),
          },
          {
            x: 0.86,
            y: 0.88,
            r: 0.52,
            color: look.bgAccent2 || withAlpha(look.accent2, look.isDark ? 0.11 : 0.08),
          },
        ];

  for (const glow of glows) {
    if (!glow || !glow.color) continue;
    const gx = width * (glow.x ?? 0.16);
    const gy = height * (glow.y ?? 0.12);
    const gr = width * (glow.r ?? 0.62);
    const grad = targetCtx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    grad.addColorStop(0, glow.color);
    grad.addColorStop(1, withAlpha(glow.color, 0));
    targetCtx.fillStyle = grad;
    targetCtx.fillRect(0, 0, width, height);
  }

  // Architectural 12-column grid when enabled by look tokens
  if (look.showGrid) {
    const cols = 12;
    const usable = width - MARGIN_X * 2;
    const step = usable / cols;
    targetCtx.strokeStyle = look.gridColor || look.sem.hairline;
    targetCtx.lineWidth = 1;
    targetCtx.beginPath();
    for (let i = 0; i <= cols; i++) {
      const x = Math.round(MARGIN_X + i * step) + 0.5;
      targetCtx.moveTo(x, 0);
      targetCtx.lineTo(x, height);
    }
    for (const y of [MARGIN_Y, 360, 540, 720, height - MARGIN_Y]) {
      targetCtx.moveTo(0, y + 0.5);
      targetCtx.lineTo(width, y + 0.5);
    }
    targetCtx.stroke();
  }

  // Token-driven architectural frame accent (zero slide chrome)
  if (look.frameAccent === "bar") {
    targetCtx.fillStyle = look.lineStrong;
    targetCtx.fillRect(MARGIN_X, MARGIN_Y - 26, width - MARGIN_X * 2, 4);
  } else if (look.frameAccent === "rule") {
    targetCtx.strokeStyle = look.line;
    targetCtx.lineWidth = 1;
    targetCtx.beginPath();
    targetCtx.moveTo(MARGIN_X, MARGIN_Y - 20);
    targetCtx.lineTo(width - MARGIN_X, MARGIN_Y - 20);
    targetCtx.stroke();
  }

  targetCtx.restore();
  if (off) {
    backdropCache.set(cacheKey, off);
    ctx.drawImage(off, 0, 0);
  }
  return look;
}

const grainLayerCache = new Map();

export function drawStageGrain(ctx, rawLook, width = W, height = H) {
  const look = resolveLook(rawLook);
  const key = `${look.id}:${look.grainOpacity}:${width}x${height}`;
  if (typeof document !== "undefined") {
    if (!grainLayerCache.has(key)) {
      const pat = getGrainPattern(ctx, look);
      if (!pat) return;
      const layer = document.createElement("canvas");
      layer.width = width;
      layer.height = height;
      const lctx = layer.getContext("2d");
      lctx.fillStyle = pat;
      lctx.fillRect(0, 0, width, height);
      grainLayerCache.set(key, layer);
    }
    ctx.drawImage(grainLayerCache.get(key), 0, 0);
    return;
  }
  const pat = getGrainPattern(ctx, look);
  if (!pat) return;
  ctx.save();
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

export function drawEditorialHeader(
  ctx,
  look,
  { kicker, headline, accentColor = null, x = MARGIN_X, y = MARGIN_Y, alpha = 1, maxWidth = 1600 },
) {
  ctx.save();
  ctx.globalAlpha = clamp(alpha);
  const dotColor = accentColor || look.accent;

  const dotSize = 10;
  ctx.fillStyle = dotColor;
  if (look.kickerShape === "square") {
    ctx.fillRect(x, y + 6, dotSize, dotSize);
  } else {
    ctx.beginPath();
    ctx.arc(x + dotSize / 2, y + 11, dotSize / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = fontSpec(look, "mono", 24, 700);
  ctx.fillStyle = look.sem.metaInk;
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillText(String(kicker || "").toUpperCase(), x + dotSize + 14, y);

  if (headline) {
    ctx.font = fontSpec(look, "display", 68);
    ctx.fillStyle = look.ink;
    ctx.textBaseline = "top";
    const lines = String(headline).split("\n");
    lines.forEach((line, idx) => {
      ctx.fillText(line, x, y + 40 + idx * 74, maxWidth);
    });
  }

  ctx.restore();
}

/**
 * Draws a clean pill/chip callout with guaranteed internal horizontal padding
 * and >= 24px monospace/label type so text never crowds a border.
 */
export function drawBadge(
  ctx,
  look,
  { text, x, y, bg, fg, border = null, align = "left", fontSize = 24, role = "mono" },
) {
  ctx.save();
  ctx.font = fontSpec(look, role, fontSize, 600);
  const textW = ctx.measureText(text).width;
  const padX = 22;
  const h = Math.max(44, Math.max(LEGIBILITY.MIN_META_PX, fontSize) + 20);
  const w = textW + padX * 2;
  const bx = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
  const by = y;

  roundRectPath(ctx, bx, by, w, h, look.radiusSmPx);
  ctx.fillStyle = bg;
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(1.25, look.rulePx);
    ctx.stroke();
  }

  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bx + w / 2, by + h / 2 + 1);
  ctx.restore();
  return { x: bx, y: by, w, h };
}

// ---------------------------------------------------------------------------
// 5. PRIMITIVE 1 — morphBars (Ranked Bar Transition + Spotlight Entity)
// ---------------------------------------------------------------------------

export function morphBars(ctx, rawLook, data, opts = {}) {
  const look = drawStageBackdrop(ctx, rawLook);
  const progress = clamp(opts.progress ?? 1);
  const services = Array.isArray(data?.services) ? data.services : [];
  const unit = opts.unit || data?.units?.latency || "ms";

  // Phase choreography:
  // 0.00 -> 0.24: Reveal calm baseline board
  // 0.24 -> 0.34: Hold calm average so viewer absorbs the false calm
  // 0.34 -> 0.72: Smooth rank reorder + bar expansion from baseline -> tail
  // 0.72 -> 1.00: Lock spotlight hero figure
  const enterT = easeOutCubic(invLerp(0.0, 0.22, progress));
  const morphT = easeInOutCubic(invLerp(0.32, 0.72, progress));
  const revealT = easeOutCubic(invLerp(0.66, 0.88, progress));

  const p50Order = [...services].sort((a, b) => b.sepP50 - a.sepP50);
  const p99Order = [...services].sort((a, b) => b.sepP99 - a.sepP99);
  const p50RankMap = new Map(p50Order.map((s, i) => [s.id, i]));
  const p99RankMap = new Map(p99Order.map((s, i) => [s.id, i]));

  const spotSvc = services.find((s) => s.spotlight) || p99Order[0] || {
    id: "spotlight",
    name: "Spotlight",
    sepP50: 0,
    sepP99: 0,
  };
  const spotStartRank = (p50RankMap.get(spotSvc.id) ?? 0) + 1;
  const spotEndRank = (p99RankMap.get(spotSvc.id) ?? 0) + 1;
  const spotUpper = String(spotSvc.name || "SPOTLIGHT").toUpperCase();
  const fleetDelta = data?.summary?.fleetMeanP50DeltaPct;
  const deltaLabel = Number.isFinite(fleetDelta)
    ? `${fleetDelta >= 0 ? "+" : ""}${Math.round(fleetDelta)}%`
    : "STABLE";

  const headline =
    opts.headline ||
    (morphT < 0.04
      ? "Median latency looked calm"
      : morphT < 0.72
        ? `${spotSvc.name} vaults from #${spotStartRank} to #${spotEndRank}`
        : "Tail latency broke the ceiling");
  const kicker =
    opts.kicker ||
    (morphT < 0.04
      ? "CHECKOUT FLEET · MEDIAN (P50)"
      : morphT < 0.72
        ? "CHECKOUT FLEET · SHIFTING TO P99 TAIL"
        : "CHECKOUT FLEET · TAIL (P99)");

  drawEditorialHeader(ctx, look, {
    kicker,
    headline,
    accentColor: morphT < 0.04 ? look.accent : look.sem.incident,
    alpha: clamp(invLerp(0, 0.04, progress)),
  });

  const maxP50 = Math.max(1, ...services.map((s) => s.sepP50 || 0));
  const maxP99 = Math.max(1, ...services.map((s) => s.sepP99 || 0));
  const domainMax = lerp(
    Math.max(220, Math.ceil((maxP50 * 1.44) / 10) * 10),
    Math.max(2000, Math.ceil((maxP99 * 1.075) / 100) * 100),
    morphT,
  );

  const chartLeft = MARGIN_X + 290;
  const chartRight = W - MARGIN_X - 510;
  const chartW = chartRight - chartLeft;
  const chartTop = 330;
  const rowPitch = 102;
  const barH = 54;

  // Baseline vertical datum rule (zero interior gridlines)
  ctx.save();
  ctx.strokeStyle = look.sem.axisRule;
  ctx.lineWidth = look.datumPx;
  ctx.beginPath();
  ctx.moveTo(chartLeft, chartTop - 22);
  ctx.lineTo(chartLeft, chartTop + Math.max(1, services.length) * rowPitch - 32);
  ctx.stroke();

  drawBadge(ctx, look, {
    text:
      morphT < 0.04
        ? opts.calmBadge || `FLEET AVG ${deltaLabel} · ALL BOARDS GREEN`
        : morphT < 0.72
          ? opts.morphBadge || `SWITCHING TO P99 TAIL · ${spotUpper} SURGING`
          : opts.tailBadge || `P99 TAIL · #${spotEndRank} ${spotUpper}`,
    x: chartLeft,
    y: chartTop - 78,
    bg: morphT < 0.04 ? look.sem.focusSoft : look.sem.incidentSoft,
    fg: morphT < 0.04 ? look.accent : look.sem.incident,
    border: morphT < 0.04 ? withAlpha(look.accent, 0.4) : withAlpha(look.sem.incident, 0.5),
    fontSize: 24,
  });

  // Draw peers first, spotlight last so spotlight glides cleanly on top during reorder
  const orderedDraw = [...services].sort((a, b) => Number(Boolean(a.spotlight)) - Number(Boolean(b.spotlight)));
  const spotSlot = lerp(p50RankMap.get(spotSvc.id) ?? 0, p99RankMap.get(spotSvc.id) ?? 0, morphT);

  for (const s of orderedDraw) {
    const r0 = p50RankMap.get(s.id) ?? 0;
    const r1 = p99RankMap.get(s.id) ?? 0;
    const slot = lerp(r0, r1, morphT);
    const y = chartTop + slot * rowPitch;

    const val = lerp(s.sepP50, s.sepP99, morphT);
    const barW = Math.max(12, (val / domainMax) * chartW) * enterT;
    const isSpot = s.id === spotSvc.id;

    if (isSpot && morphT > 0.05) {
      ctx.save();
      const glow = ctx.createLinearGradient(chartLeft, y, chartLeft + barW, y);
      glow.addColorStop(0, withAlpha(look.sem.incident, look.isDark ? 0.24 * morphT : 0.14 * morphT));
      glow.addColorStop(1, withAlpha(look.sem.incident, 0));
      roundRectPath(ctx, chartLeft - 6, y - 6, barW + 12, barH + 12, look.radiusSmPx + 4);
      ctx.fillStyle = glow;
      ctx.fill();
      ctx.restore();
    }

    // Dim peer label slightly only during exact vertical pass-through with spotlight
    const crossingFade = !isSpot && Math.abs(slot - spotSlot) < 0.45 ? 0.25 : 1.0;

    ctx.save();
    ctx.globalAlpha = crossingFade;
    const displayRank = Math.round(slot) + 1;
    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = isSpot ? (morphT >= 0.04 ? look.sem.incident : look.accent) : look.sem.metaInk;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`#${displayRank}`, MARGIN_X, y + barH / 2);

    ctx.font = fontSpec(look, "label", 28, isSpot ? 700 : 500);
    ctx.fillStyle = isSpot ? look.ink : look.sem.metaInk;
    ctx.fillText(s.name, MARGIN_X + 56, y + barH / 2);
    ctx.restore();

    const barColor = isSpot
      ? morphT < 0.04
        ? look.accent
        : look.sem.incident
      : look.sem.peerBar;
    roundRectPath(ctx, chartLeft, y, barW, barH, look.radiusSmPx);
    ctx.fillStyle = barColor;
    ctx.fill();

    if (!isSpot) {
      ctx.strokeStyle = look.sem.hairline;
      ctx.lineWidth = look.rulePx;
      ctx.stroke();
    }

    ctx.font = fontSpec(look, "mono", isSpot ? 28 : 24, isSpot ? 700 : 600);
    ctx.fillStyle = isSpot ? (morphT >= 0.04 ? look.sem.incident : look.ink) : look.sem.metaInk;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`${fmtInt(val)} ${unit}`, chartLeft + barW + 18, y + barH / 2);
  }

  // Right-column editorial focal readout (live animated during morph so hero never disagrees with bar tip)
  const heroX = W - MARGIN_X;
  const heroY = 400;
  const liveVal = lerp(spotSvc.sepP50, spotSvc.sepP99, morphT);
  const ratioVal = spotSvc.sepP50 > 0 ? Math.round((spotSvc.sepP99 / spotSvc.sepP50) * 10) / 10 : 0;
  const ratioLabel = Number.isInteger(ratioVal) ? `${ratioVal}×` : `${ratioVal.toFixed(1)}×`;

  ctx.save();
  ctx.textAlign = "right";
  ctx.textBaseline = "top";

  if (morphT < 0.04) {
    ctx.globalAlpha = clamp(enterT);
    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.metaInk;
    ctx.fillText(`${spotUpper} MEDIAN`, heroX, heroY);

    ctx.font = fontSpec(look, "hero", 118, look.displayWeight);
    ctx.fillStyle = look.accent;
    ctx.fillText(`${fmtInt(spotSvc.sepP50)} ${unit}`, heroX, heroY + 42);

    ctx.font = fontSpec(look, "label", 30, 500);
    ctx.fillStyle = look.sem.metaInk;
    ctx.fillText(`Rank #${spotStartRank} of ${services.length}`, heroX, heroY + 178);
  } else if (morphT < 0.72) {
    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.incident;
    ctx.fillText(`${spotUpper} · P50 → P99`, heroX, heroY);

    ctx.font = fontSpec(look, "hero", 118, look.displayWeight);
    ctx.fillStyle = look.sem.incident;
    ctx.fillText(`${fmtInt(liveVal)} ${unit}`, heroX, heroY + 42);

    ctx.font = fontSpec(look, "label", 30, 600);
    ctx.fillStyle = look.ink;
    ctx.fillText(`Vaulting #${spotStartRank} → #${spotEndRank} ↑`, heroX, heroY + 178);
  } else {
    ctx.globalAlpha = clamp(Math.max(0.85, revealT));
    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.incident;
    ctx.fillText(`${spotUpper} P99 TAIL`, heroX, heroY);

    ctx.font = fontSpec(look, "hero", 122, look.displayWeight);
    ctx.fillStyle = look.sem.incident;
    ctx.fillText(`${fmtInt(spotSvc.sepP99)} ${unit}`, heroX, heroY + 42);

    ctx.font = fontSpec(look, "label", 32, 600);
    ctx.fillStyle = look.ink;
    ctx.fillText(`${ratioLabel} its own median`, heroX, heroY + 180);

    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.metaInk;
    ctx.fillText(`VAULTED #${spotStartRank} → #${spotEndRank}`, heroX, heroY + 230);
  }
  ctx.restore();

  ctx.restore();
  drawStageGrain(ctx, look);
}

// ---------------------------------------------------------------------------
// 6. PRIMITIVE 2 — slopeShift (Before -> After Dual-Band Slopegraph)
// ---------------------------------------------------------------------------

export function slopeShift(ctx, rawLook, data, opts = {}) {
  const look = drawStageBackdrop(ctx, rawLook);
  const progress = clamp(opts.progress ?? 1);
  const services = Array.isArray(data?.services) ? data.services : [];
  const unit = opts.unit || data?.units?.latency || "ms";
  const fromLabel = opts.fromLabel || "JUN";
  const toLabel = opts.toLabel || "SEP";

  const peerDrawT = easeOutCubic(invLerp(0.03, 0.3, progress));
  const spotDrawT = easeInOutCubic(invLerp(0.22, 0.68, progress));
  const calloutT = easeOutCubic(invLerp(0.56, 0.8, progress));

  const peers = services.filter((s) => !s.spotlight).sort((a, b) => b.sepP99 - a.sepP99);
  const spot = services.find((s) => s.spotlight) || services[0];

  const peerJunMin = peers.length ? Math.min(...peers.map((p) => p.junP99)) : 0;
  const peerJunMax = peers.length ? Math.max(...peers.map((p) => p.junP99)) : 0;
  const peerSepMin = peers.length ? Math.min(...peers.map((p) => p.sepP99)) : 0;
  const peerSepMax = peers.length ? Math.max(...peers.map((p) => p.sepP99)) : 0;
  const peerDrops = peers
    .filter((p) => p.junP99 > 0)
    .map((p) => Math.round(((p.junP99 - p.sepP99) / p.junP99) * 100));
  const minDrop = peerDrops.length ? Math.min(...peerDrops) : 0;
  const maxDrop = peerDrops.length ? Math.max(...peerDrops) : 0;
  const spotRatio = spot && spot.junP99 > 0 ? (spot.sepP99 / spot.junP99).toFixed(1) : "0.0";
  const spotUpper = String(spot?.name || "SPOTLIGHT").toUpperCase();

  drawEditorialHeader(ctx, look, {
    kicker: opts.kicker || `${fromLabel} → ${toLabel} · P99 LATENCY`,
    headline: opts.headline || `${peers.length === 5 ? "Five" : peers.length} services improved.\nOne broke away.`,
    accentColor: look.sem.incident,
    maxWidth: 680,
    alpha: clamp(invLerp(0, 0.04, progress)),
  });

  // Left-side narrative anchor
  ctx.save();
  ctx.globalAlpha = clamp(Math.max(peerDrawT * 0.9, calloutT));
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  if (spotDrawT < 0.55) {
    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.verified;
    ctx.fillText(`${peers.length} HEALTHY PEERS · IMPROVED`, MARGIN_X, 550);

    ctx.font = fontSpec(look, "hero", 96, look.displayWeight);
    ctx.fillStyle = look.sem.verified;
    ctx.fillText(`↓ ${minDrop}–${maxDrop}%`, MARGIN_X, 592);

    ctx.font = fontSpec(look, "label", 28, 500);
    ctx.fillStyle = look.ink;
    ctx.fillText(
      `${fromLabel} ${peerJunMin}–${peerJunMax} ${unit} → ${toLabel} ${peerSepMin}–${peerSepMax} ${unit}`,
      MARGIN_X,
      718,
    );
  } else if (spot) {
    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.incident;
    ctx.fillText(`${spotUpper} DIVERGENCE`, MARGIN_X, 540);

    ctx.font = fontSpec(look, "hero", 142, look.displayWeight);
    ctx.fillStyle = look.sem.incident;
    ctx.fillText(`${spotRatio}×`, MARGIN_X, 582);

    ctx.font = fontSpec(look, "label", 32, 600);
    ctx.fillStyle = look.ink;
    ctx.fillText(`${fmtInt(spot.junP99)} ${unit} → ${fmtInt(spot.sepP99)} ${unit}`, MARGIN_X, 746);

    ctx.font = fontSpec(look, "label", 28, 500);
    ctx.fillStyle = look.sem.verified;
    ctx.fillText(`${peers.length} peers fell ↓ to ${peerSepMin}–${peerSepMax} ${unit}`, MARGIN_X, 798);
  }
  ctx.restore();

  // Right-side dual-band vertical scale so healthy peers visibly slope downward
  // while the outlier rockets upward across the explicit SCALE BREAK rule.
  const xJun = 930;
  const xSep = 1455;
  const yTop = 215;
  const yBreakTop = 535;
  const yBreakBot = 590;
  const yBot = 955;

  const lowMin = opts.lowMin ?? Math.max(0, Math.floor((Math.min(peerSepMin || 140, peerJunMin || 140) * 0.85) / 10) * 10);
  const breakVal = opts.scaleBreak ?? Math.max(270, Math.ceil((Math.max(peerJunMax, peerSepMax, spot?.junP99 ?? 0) * 1.1) / 10) * 10);
  const breakLabelVal = opts.scaleBreakLabel ?? Math.max(300, Math.ceil((breakVal * 1.1) / 50) * 50);
  const highMax = opts.highMax ?? Math.max(2000, Math.ceil(((spot?.sepP99 ?? 1860) * 1.075) / 100) * 100);

  const yFor = (val) => {
    if (val <= breakVal) {
      const u = clamp((val - lowMin) / Math.max(1, breakVal - lowMin), 0, 1);
      return lerp(yBot, yBreakBot, u);
    }
    const u = clamp((val - breakVal) / Math.max(1, highMax - breakVal), 0, 1);
    return lerp(yBreakTop, yTop, u);
  };

  // Vertical period datum rules
  ctx.save();
  ctx.strokeStyle = look.sem.axisRule;
  ctx.lineWidth = look.datumPx;
  for (const [x, label] of [
    [xJun, fromLabel],
    [xSep, toLabel],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x, yTop - 16);
    ctx.lineTo(x, yBot + 16);
    ctx.stroke();

    ctx.font = fontSpec(look, "mono", 26, 700);
    ctx.fillStyle = look.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(label, x, yTop - 30);
  }

  // Architectural scale-break rule separating lower peer band from upper breakout band
  const breakMid = (yBreakTop + yBreakBot) / 2;
  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = look.sem.hairline;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(xJun - 18, breakMid);
  ctx.lineTo(xSep + 18, breakMid);
  ctx.stroke();
  ctx.restore();

  ctx.font = fontSpec(look, "mono", 24, 600);
  ctx.fillStyle = look.sem.metaInk;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillText(`SCALE BREAK · ${fmtInt(breakLabelVal)} ${unit}`, xSep - 16, breakMid - 10);

  // De-overlap right-hand labels for peers (strict >= 46px vertical spacing)
  const peerLabelYs = [];
  peers.forEach((p, idx) => {
    let targetY = yFor(p.sepP99);
    if (idx > 0 && targetY - peerLabelYs[idx - 1] < 46) {
      targetY = peerLabelYs[idx - 1] + 46;
    }
    peerLabelYs.push(targetY);
  });

  if (peerLabelYs.length) {
    const overflow = peerLabelYs[peerLabelYs.length - 1] - (yBot + 16);
    if (overflow > 0) {
      for (let i = 0; i < peerLabelYs.length; i++) peerLabelYs[i] -= overflow;
    }
  }

  // Peer starting range callout on left of starting axis
  if (peers.length) {
    ctx.font = fontSpec(look, "mono", 24, 600);
    ctx.fillStyle = look.sem.metaInk;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(`${peers.length} PEERS · ${fromLabel}`, xJun - 22, yFor(peerJunMax) - 8);
    ctx.fillText(`${peerJunMin}–${peerJunMax} ${unit}`, xJun - 22, yFor(peerJunMax) + 22);
  }

  peers.forEach((p, idx) => {
    const y0 = yFor(p.junP99);
    const y1 = yFor(p.sepP99);
    const curX = lerp(xJun, xSep, peerDrawT);
    const curY = lerp(y0, y1, peerDrawT);
    const dropPct = p.junP99 > 0 ? Math.round(((p.junP99 - p.sepP99) / p.junP99) * 100) : 0;

    ctx.strokeStyle = withAlpha(look.sem.verified, look.isDark ? 0.52 : 0.6);
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(xJun, y0);
    ctx.lineTo(curX, curY);
    ctx.stroke();

    ctx.fillStyle = look.sem.metaInk;
    ctx.beginPath();
    ctx.arc(xJun, y0, 6, 0, Math.PI * 2);
    ctx.fill();

    if (peerDrawT > 0.88) {
      ctx.fillStyle = look.sem.verified;
      ctx.beginPath();
      ctx.arc(xSep, y1, 6, 0, Math.PI * 2);
      ctx.fill();

      const ly = peerLabelYs[idx];
      ctx.save();
      ctx.globalAlpha = invLerp(0.88, 1.0, peerDrawT);
      if (Math.abs(ly - y1) > 4) {
        ctx.strokeStyle = look.sem.hairline;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(xSep + 10, y1);
        ctx.lineTo(xSep + 26, ly);
        ctx.stroke();
      }
      ctx.font = fontSpec(look, "label", 28, 600);
      ctx.fillStyle = look.sem.metaInk;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`${p.name} · ${p.sepP99} ${unit} ↓${dropPct}%`, xSep + 30, ly);
      ctx.restore();
    }
  });

  // Spotlight slope slicing diagonally upward across the scale break
  if (spot) {
    const y0 = yFor(spot.junP99);
    const y1 = yFor(spot.sepP99);
    const curX = lerp(xJun, xSep, spotDrawT);
    const curY = lerp(y0, y1, spotDrawT);

    ctx.save();
    ctx.strokeStyle = withAlpha(look.sem.incident, look.isDark ? 0.3 : 0.18);
    ctx.lineWidth = 18;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(xJun, y0);
    ctx.lineTo(curX, curY);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = look.sem.incident;
    ctx.lineWidth = 6.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(xJun, y0);
    ctx.lineTo(curX, curY);
    ctx.stroke();

    ctx.fillStyle = look.sem.incident;
    ctx.beginPath();
    ctx.arc(xJun, y0, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = fontSpec(look, "mono", 26, 700);
    ctx.fillStyle = look.sem.incident;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(`${fmtInt(spot.junP99)} ${unit}`, xJun - 22, y0);

    ctx.beginPath();
    ctx.arc(curX, curY, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = look.bg;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    if (spotDrawT > 0.7) {
      ctx.save();
      ctx.globalAlpha = invLerp(0.7, 0.92, spotDrawT);
      ctx.font = fontSpec(look, "label", 34, 700);
      ctx.fillStyle = look.ink;
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(spot.name, xSep + 28, y1 - 8);

      ctx.font = fontSpec(look, "mono", 32, 700);
      ctx.fillStyle = look.sem.incident;
      ctx.textBaseline = "top";
      ctx.fillText(`${fmtInt(spot.sepP99)} ${unit}`, xSep + 28, y1 + 4);
      ctx.restore();
    }
  }

  ctx.restore();
  drawStageGrain(ctx, look);
}

// ---------------------------------------------------------------------------
// 7. PRIMITIVE 3 — zoomOutlier (Full Scatter Cloud -> Outlier Camera Zoom)
// ---------------------------------------------------------------------------

function buildTraceCloud(data) {
  const cfg = data?.traces || {};
  const outlier = cfg.outlier || {
    traceId: 1,
    totalMs: 1860,
    dbMs: 14,
    lockWaitMs: 1846,
    stalledWorkers: 18,
  };
  const cluster = cfg.cluster || {
    totalMsMin: 72,
    totalMsMax: 310,
    dbMsMin: 12,
    dbMsMax: 96,
  };
  const rand = mulberry32(cfg.seed || 41701);
  const pts = [];
  const total = Math.max(1, (cfg.count || 480) - 1);
  for (let i = 0; i < total; i++) {
    const u1 = (rand() + rand() + rand()) / 3;
    const u2 = (rand() + rand() + rand()) / 3;
    const totalMs = Math.round(
      lerp(cluster.totalMsMin, cluster.totalMsMax, u1) + (rand() < 0.06 ? rand() * 240 : 0),
    );
    const dbMs = Math.round(
      clamp(lerp(cluster.dbMsMin, cluster.dbMsMax, u2) + totalMs * 0.14, 10, Math.min(totalMs - 10, 175)),
    );
    pts.push({ totalMs, dbMs, r: 4.5 + rand() * 2.5, outlier: false });
  }
  pts.push({
    totalMs: outlier.totalMs,
    dbMs: outlier.dbMs,
    r: 12,
    outlier: true,
    ...outlier,
  });
  return pts;
}

const traceCloudCache = new WeakMap();
function getTraceCloud(data) {
  if (!data || typeof data !== "object") return buildTraceCloud({});
  if (!traceCloudCache.has(data)) {
    traceCloudCache.set(data, buildTraceCloud(data));
  }
  return traceCloudCache.get(data);
}

export function zoomOutlier(ctx, rawLook, data, opts = {}) {
  const look = drawStageBackdrop(ctx, rawLook);
  const progress = clamp(opts.progress ?? 1);
  const pts = getTraceCloud(data);
  const outlier = data?.traces?.outlier || pts[pts.length - 1];
  const lockWaitMs = outlier.lockWaitMs ?? Math.max(0, outlier.totalMs - outlier.dbMs);
  const totalCount = data?.traces?.count || pts.length;
  const normalCount = Math.max(0, totalCount - 1);

  const enterT = easeOutCubic(invLerp(0.0, 0.2, progress));
  const zoomT = easeInOutCubic(invLerp(0.24, 0.56, progress));
  const dissectT = easeOutCubic(invLerp(0.42, 0.68, progress));

  drawEditorialHeader(ctx, look, {
    kicker:
      opts.kicker ||
      (zoomT < 0.45
        ? `${fmtInt(totalCount)} SAMPLED CHECKOUT TRACES`
        : `OUTLIER ANATOMY · TRACE #${outlier.traceId}`),
    headline:
      opts.headline ||
      (zoomT < 0.45
        ? "Not the database."
        : `${fmtInt(outlier.dbMs)} ms database. ${fmtInt(lockWaitMs)} ms locked.`),
    accentColor: zoomT < 0.45 ? look.accent : look.sem.incident,
    alpha: clamp(invLerp(0, 0.04, progress)),
  });

  const plotL = MARGIN_X + 76;
  const plotR = W - MARGIN_X;
  const plotT = 300;
  const plotB = 900;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;

  const fullXMax = Math.max(2050, Math.ceil((outlier.totalMs * 1.1) / 50) * 50);
  const zoomXMin = Math.max(0, Math.round(outlier.totalMs * 0.785));
  const zoomXMax = Math.max(outlier.totalMs + 160, Math.round(outlier.totalMs * 1.086));
  const zoomYMax = Math.max(56, Math.round(outlier.dbMs * 4));

  const xMin = lerp(0, zoomXMin, zoomT);
  const xMax = lerp(fullXMax, zoomXMax, zoomT);
  const yMin = 0;
  const yMax = lerp(190, zoomYMax, zoomT);

  const sx = (v) => plotL + ((v - xMin) / Math.max(1, xMax - xMin)) * plotW;
  const sy = (v) => plotB - ((v - yMin) / Math.max(1, yMax - yMin)) * plotH;

  // Minimal architectural L-axes (zero interior gridlines)
  ctx.save();
  ctx.strokeStyle = look.sem.axisRule;
  ctx.lineWidth = look.datumPx;
  ctx.beginPath();
  ctx.moveTo(plotL, plotT);
  ctx.lineTo(plotL, plotB);
  ctx.lineTo(plotR, plotB);
  ctx.stroke();

  ctx.font = fontSpec(look, "mono", 24, 700);
  ctx.fillStyle = look.sem.metaInk;
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText("TOTAL TRACE LATENCY (MS) →", plotR, plotB + 28);

  ctx.save();
  ctx.translate(MARGIN_X + 10, plotT + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("DATABASE TIME (MS) →", 0, 0);
  ctx.restore();

  ctx.font = fontSpec(look, "mono", 24, 600);
  ctx.fillStyle = look.sem.metaInk;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(zoomT < 0.35 ? "0 ms" : "ZOOMED · OUTLIER REGION", plotL, plotB + 28);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(`${Math.round(yMax)}`, plotL - 16, plotT + 8);
  ctx.fillText("0", plotL - 16, plotB);

  // Clip scatter points to plot region
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotL + 2, plotT - 10, plotW + 10, plotH + 12);
  ctx.clip();

  const peerAlpha = enterT * (1 - zoomT * 0.78);
  if (peerAlpha > 0.02) {
    ctx.fillStyle = withAlpha(look.sem.metaInk, look.isDark ? 0.42 * peerAlpha : 0.28 * peerAlpha);
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      const px = sx(p.totalMs);
      const py = sy(p.dbMs);
      if (px < plotL - 20 || px > plotR + 20 || py < plotT - 20 || py > plotB + 20) continue;
      ctx.beginPath();
      ctx.arc(px, py, p.r * lerp(1, 1.45, zoomT), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (zoomT < 0.4) {
    const cx = sx(195);
    const cy = sy(118);
    ctx.save();
    ctx.globalAlpha = enterT * (1 - invLerp(0.12, 0.38, zoomT));
    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.metaInk;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(`${fmtInt(normalCount)} NORMAL TRACES`, cx + 28, cy - 18);
    ctx.restore();
  }

  const ox = sx(outlier.totalMs);
  const oy = sy(outlier.dbMs);
  const pulse = 0.5 + 0.5 * Math.sin(progress * Math.PI * 6);

  const haloR = lerp(30, 56, zoomT) + pulse * 10;
  ctx.strokeStyle = withAlpha(look.sem.incident, 0.38 + 0.25 * zoomT);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(ox, oy, haloR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = withAlpha(look.sem.incident, look.isDark ? 0.24 : 0.16);
  ctx.beginPath();
  ctx.arc(ox, oy, haloR * 0.62, 0, Math.PI * 2);
  ctx.fill();

  const nodeR = lerp(11, 18, zoomT);
  ctx.fillStyle = look.sem.incident;
  ctx.beginPath();
  ctx.arc(ox, oy, nodeR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = look.bg;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  if (zoomT > 0.3) {
    ctx.save();
    ctx.globalAlpha = invLerp(0.3, 0.65, zoomT) * 0.75;
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = look.sem.incident;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ox, oy + nodeR);
    ctx.lineTo(ox, plotB);
    ctx.moveTo(plotL, oy);
    ctx.lineTo(ox - nodeR, oy);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore(); // end clip

  if (zoomT > 0.45) {
    ctx.save();
    ctx.globalAlpha = invLerp(0.45, 0.7, zoomT);
    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.incident;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(`${fmtInt(outlier.totalMs)} ms`, ox, plotB + 28);

    ctx.fillStyle = look.accent;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(`${fmtInt(outlier.dbMs)} ms DB`, plotL + 16, oy - 10);
    ctx.restore();
  }

  const badgeX = Math.min(ox - 12, plotR - 230);
  const badgeY = Math.max(plotT + 26, oy - 144);
  drawBadge(ctx, look, {
    text: `TRACE #${outlier.traceId} · ${fmtInt(outlier.totalMs)} ms`,
    x: badgeX,
    y: badgeY,
    bg: look.sem.incident,
    fg: contrastInkOn(look.sem.incident, look),
    align: "center",
    fontSize: 26,
  });

  // Zoomed-in Anatomy Dissection Panel (proportional bar + stalled-worker queue)
  if (dissectT > 0.02) {
    ctx.save();
    ctx.globalAlpha = dissectT;
    const dx = plotL + 48;
    const dy = plotT + 26;
    const barTotalW = 860;
    const dbFrac = outlier.totalMs > 0 ? clamp(outlier.dbMs / outlier.totalMs, 0, 1) : 0;
    const lockPct = ((1 - dbFrac) * 100).toFixed(1);
    const dbPct = (dbFrac * 100).toFixed(1);
    const dbDrawW = Math.max(20, barTotalW * dbFrac);
    const lockDrawW = barTotalW - dbDrawW - 8;

    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.metaInk;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`INSIDE TRACE #${outlier.traceId} · PROPORTIONAL TIME SPLIT`, dx, dy);

    const by = dy + 42;
    const bh = 58;
    roundRectPath(ctx, dx, by, dbDrawW, bh, Math.min(4, look.radiusSmPx));
    ctx.fillStyle = look.accent;
    ctx.fill();

    roundRectPath(ctx, dx + dbDrawW + 8, by, lockDrawW * dissectT, bh, look.radiusSmPx);
    ctx.fillStyle = look.sem.incident;
    ctx.fill();

    if (dissectT > 0.45) {
      ctx.font = fontSpec(look, "mono", 26, 700);
      ctx.fillStyle = contrastInkOn(look.sem.incident, look);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`${lockPct}% RETRY LOCK WAIT`, dx + dbDrawW + 28, by + bh / 2 + 1);
    }

    ctx.font = fontSpec(look, "mono", 26, 700);
    ctx.fillStyle = look.accent;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`${fmtInt(outlier.dbMs)} ms DB (${dbPct}%)`, dx, by + bh + 18);

    ctx.fillStyle = look.sem.incident;
    ctx.fillText(`${fmtInt(lockWaitMs)} ms RETRY LOCK`, dx + 260, by + bh + 18);

    // Explicit stalled-worker queue blocks
    const wy = by + bh + 86;
    const workers = Math.max(1, outlier.stalledWorkers || 18);
    const slotW = 36;
    const slotH = 44;
    const slotGap = 9;
    const litCount = Math.round(workers * easeOutCubic(clamp(dissectT * 1.15)));

    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.incident;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`${workers} WORKERS STALLED IN LINE · WAITING ON 1 LOCK`, dx, wy);

    const rowY = wy + 38;
    for (let i = 0; i < workers; i++) {
      const sxSlot = dx + i * (slotW + slotGap);
      const active = i < litCount;
      roundRectPath(ctx, sxSlot, rowY, slotW, slotH, look.radiusSmPx);
      ctx.fillStyle = active ? look.sem.incident : look.sem.incidentSoft;
      ctx.fill();
      if (!active) {
        ctx.strokeStyle = withAlpha(look.sem.incident, 0.4);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    const barrierX = dx + workers * (slotW + slotGap) + 6;
    ctx.fillStyle = look.ink;
    ctx.fillRect(barrierX, rowY - 6, 8, slotH + 12);

    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("LOCK", barrierX + 18, rowY + slotH / 2);

    ctx.restore();
  }

  ctx.restore();
  drawStageGrain(ctx, look);
}

// ---------------------------------------------------------------------------
// 8. PRIMITIVE 4 — annotatedTimeline (Milestone Curve + Timing-Synced Pulses)
// ---------------------------------------------------------------------------

export function annotatedTimeline(ctx, rawLook, data, opts = {}) {
  const look = drawStageBackdrop(ctx, rawLook);
  const progress = clamp(opts.progress ?? 1);
  const rows = Array.isArray(data?.timeline) ? data.timeline : [];
  const unit = opts.unit || data?.units?.latency || "ms";

  const marks = opts.milestoneMarks || { peak: 0.34, fix: 0.56, recovery: 0.8 };
  const drawT = easeOutCubic(invLerp(0.0, 0.68, progress));

  const peakIdx = rows.reduce((best, r, i) => (r.p99 > rows[best].p99 ? i : best), 0);
  const fixIdx = Math.max(
    0,
    rows.findIndex((r) => r.phase === "fix" || r.week === data?.summary?.fixWeek),
  );
  const recIdx = Math.max(0, rows.length - 1);
  const peakRow = rows[peakIdx] || { week: 1, label: "W01", p99: 0 };
  const fixRow = rows[fixIdx] || peakRow;
  const recRow = rows[recIdx] || peakRow;
  const dropPct = peakRow.p99 > 0 ? Math.round(((peakRow.p99 - recRow.p99) / peakRow.p99) * 100) : 0;

  drawEditorialHeader(ctx, look, {
    kicker: opts.kicker || `${rows.length}-WEEK LIVE TELEMETRY · P99`,
    headline:
      opts.headline ||
      (drawT < 0.72
        ? "Nine weeks climbing. One line shipped."
        : `Down ${dropPct}% in ${Math.max(1, recRow.week - fixRow.week)} weeks.`),
    accentColor: drawT < 0.72 ? look.sem.incident : look.sem.verified,
    alpha: clamp(invLerp(0, 0.04, progress)),
  });

  const plotL = MARGIN_X + 20;
  const plotR = W - MARGIN_X - 20;
  const plotT = 320;
  const plotB = 900;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;
  const maxY = Math.max(2050, Math.ceil(((peakRow.p99 || 1860) * 1.1) / 50) * 50);

  const xAt = (idx) => plotL + (idx / Math.max(1, rows.length - 1)) * plotW;
  const yAt = (val) => plotB - (val / maxY) * plotH;

  ctx.save();
  ctx.strokeStyle = look.sem.axisRule;
  ctx.lineWidth = look.datumPx;
  ctx.beginPath();
  ctx.moveTo(plotL, plotB);
  ctx.lineTo(plotR, plotB);
  ctx.stroke();

  if (!rows.length) {
    ctx.restore();
    drawStageGrain(ctx, look);
    return;
  }

  const keyWeeks = new Set([rows[0].week, rows[Math.min(3, recIdx)].week, peakRow.week, fixRow.week, recRow.week]);
  rows.forEach((r, idx) => {
    const x = xAt(idx);
    const isKey = keyWeeks.has(r.week);
    ctx.strokeStyle = isKey ? look.sem.axisRule : look.sem.hairline;
    ctx.lineWidth = isKey ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, plotB);
    ctx.lineTo(x, plotB + (isKey ? 14 : 8));
    ctx.stroke();

    if (isKey) {
      ctx.font = fontSpec(look, "mono", 25, 700);
      ctx.fillStyle =
        idx === peakIdx ? look.sem.incident : idx === recIdx ? look.sem.verified : look.sem.metaInk;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(r.label, x, plotB + 22);
    }
  });

  const startFloat = Math.min(2.2, rows.length - 1);
  const maxFloatIdx = lerp(startFloat, rows.length - 1, drawT);

  const pointAt = (fIdx) => {
    const i0 = clamp(Math.floor(fIdx), 0, rows.length - 1);
    const i1 = clamp(i0 + 1, 0, rows.length - 1);
    const u = fIdx - i0;
    return {
      x: lerp(xAt(i0), xAt(i1), u),
      y: lerp(yAt(rows[i0].p99), yAt(rows[i1].p99), u),
      val: lerp(rows[i0].p99, rows[i1].p99, u),
    };
  };

  // Vertical fix-deploy marker
  if (fixIdx >= 0 && maxFloatIdx >= fixIdx - 0.1) {
    const fx = xAt(fixIdx);
    const fixVis = easeOutCubic(invLerp(fixIdx - 0.1, fixIdx + 0.5, maxFloatIdx));
    ctx.save();
    ctx.globalAlpha = fixVis;
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = look.sem.verified;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(fx, plotT + 20);
    ctx.lineTo(fx, plotB);
    ctx.stroke();
    ctx.restore();
  }

  const drawSegment = (startIdx, endFloat, strokeColor, fillColor) => {
    if (endFloat <= startIdx) return;
    const pts = [];
    for (let i = startIdx; i <= Math.floor(endFloat); i++) {
      pts.push({ x: xAt(i), y: yAt(rows[i].p99) });
    }
    if (endFloat > Math.floor(endFloat)) {
      const p = pointAt(endFloat);
      pts.push({ x: p.x, y: p.y });
    }
    if (pts.length < 2) return;

    const grad = ctx.createLinearGradient(0, plotT, 0, plotB);
    grad.addColorStop(0, fillColor);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.beginPath();
    ctx.moveTo(pts[0].x, plotB);
    pts.forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.lineTo(pts[pts.length - 1].x, plotB);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  };

  drawSegment(0, Math.min(maxFloatIdx, peakIdx), look.sem.incident, look.sem.incidentSoft);
  if (maxFloatIdx > peakIdx) {
    drawSegment(peakIdx, maxFloatIdx, look.sem.verified, look.sem.verifiedSoft);
  }

  const head = pointAt(maxFloatIdx);
  const headColor = maxFloatIdx > peakIdx ? look.sem.verified : look.sem.incident;
  ctx.fillStyle = headColor;
  ctx.beginPath();
  ctx.arc(head.x, head.y, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = look.bg;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Pulsing milestone beacon: reveals across [rowIdx - 0.35, rowIdx] so the final index always reaches alpha=1
  const drawBeacon = (rowIdx, pulseMark, color, title, sub, offset = { dx: 0, dy: -66, align: "center" }) => {
    if (rowIdx < 0 || maxFloatIdx < rowIdx - 0.35) return;
    const x = xAt(rowIdx);
    const y = yAt(rows[rowIdx].p99);
    const appear = easeOutCubic(invLerp(rowIdx - 0.35, rowIdx, maxFloatIdx));

    const dt = progress - pulseMark;
    if (dt >= -0.02 && dt <= 0.24) {
      const u = clamp((dt + 0.02) / 0.26);
      ctx.save();
      ctx.strokeStyle = withAlpha(color, (1 - u) * 0.8);
      ctx.lineWidth = 3.5 * (1 - u * 0.5);
      ctx.beginPath();
      ctx.arc(x, y, 14 + u * 54, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = appear;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = look.bg;
    ctx.lineWidth = 3;
    ctx.stroke();

    const badgeRect = drawBadge(ctx, look, {
      text: sub ? `${title} · ${sub}` : title,
      x: x + offset.dx,
      y: y + offset.dy,
      bg: look.sem.panelStrong,
      fg: color,
      border: withAlpha(color, 0.65),
      align: offset.align,
      fontSize: 25,
    });

    if (offset.stem) {
      ctx.save();
      ctx.strokeStyle = withAlpha(color, 0.8);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y - 12);
      ctx.lineTo(x, badgeRect.y + badgeRect.h);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  };

  drawBeacon(peakIdx, marks.peak, look.sem.incident, `${peakRow.label} PEAK`, `${fmtInt(peakRow.p99)} ${unit}`, {
    dx: -24,
    dy: -78,
    align: "right",
  });

  drawBeacon(fixIdx, marks.fix, look.sem.verified, `${fixRow.label} RETRY CAP`, "SHIPPED", {
    dx: 16,
    dy: -250,
    align: "left",
    stem: true,
  });

  drawBeacon(recIdx, marks.recovery, look.sem.verified, recRow.label, `${fmtInt(recRow.p99)} ${unit} (-${dropPct}%)`, {
    dx: 0,
    dy: -120,
    align: "right",
    stem: true,
  });

  ctx.font = fontSpec(look, "mono", 25, 700);
  ctx.fillStyle = look.sem.metaInk;
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText(`${fmtInt(rows[0].p99)} ${unit}`, xAt(0), yAt(rows[0].p99) - 18);

  ctx.restore();
  drawStageGrain(ctx, look);
}

// ---------------------------------------------------------------------------
// 9. PRIMITIVE 5 — counterfactualSplit (Actual vs. "What-If" Projection Band)
// ---------------------------------------------------------------------------

export function counterfactualSplit(ctx, rawLook, data, opts = {}) {
  const look = drawStageBackdrop(ctx, rawLook);
  const progress = clamp(opts.progress ?? 1);
  const cf = data?.counterfactual || { months: [], splitIndex: 0, timeoutThresholdMs: 2000, reclaimedHoursPerQuarter: 0 };
  const months = Array.isArray(cf.months) ? cf.months : [];
  const splitIdx = clamp(cf.splitIndex ?? 2, 0, Math.max(0, months.length - 1));
  const unit = opts.unit || data?.units?.latency || "ms";

  const histT = easeOutCubic(invLerp(0.0, 0.09, progress));
  const peelT = easeInOutCubic(invLerp(0.06, 0.46, progress));
  const actualT = easeOutCubic(invLerp(0.46, 0.78, progress));
  const impactT = easeOutCubic(invLerp(0.68, 0.9, progress));

  const projMonths = Math.max(1, months.length - 1 - splitIdx);
  const firstProj = months[Math.min(months.length - 1, splitIdx + 1)]?.label || "OCT";
  const lastProj = months[months.length - 1]?.label || "MAR";

  drawEditorialHeader(ctx, look, {
    kicker: opts.kicker || `${projMonths}-MONTH COUNTERFACTUAL · ${firstProj.toUpperCase()} → ${lastProj.toUpperCase()}`,
    headline:
      opts.headline ||
      (actualT < 0.35
        ? "Unpatched, checkout breaks."
        : `Calm at the tail. ${fmtInt(cf.reclaimedHoursPerQuarter || 0)} hours reclaimed.`),
    accentColor: actualT < 0.35 ? look.sem.incident : look.sem.verified,
    alpha: clamp(invLerp(0, 0.03, progress)),
  });

  const plotL = MARGIN_X + 20;
  const plotR = W - MARGIN_X - 380;
  const plotT = 305;
  const plotB = 910;
  const plotW = plotR - plotL;
  const plotH = plotB - plotT;
  const peakBand = Math.max(
    cf.timeoutThresholdMs || 2000,
    ...months.map((m) => Math.max(m.bandHi ?? 0, m.unpatched ?? 0, m.actual ?? 0)),
  );
  const maxY = Math.max(5400, Math.ceil((peakBand * 1.04) / 100) * 100);

  const xAt = (idx) => plotL + (idx / Math.max(1, months.length - 1)) * plotW;
  const yAt = (val) => plotB - (val / maxY) * plotH;

  ctx.save();

  ctx.strokeStyle = look.sem.axisRule;
  ctx.lineWidth = look.datumPx;
  ctx.beginPath();
  ctx.moveTo(plotL, plotB);
  ctx.lineTo(plotR, plotB);
  ctx.stroke();

  if (!months.length) {
    ctx.restore();
    drawStageGrain(ctx, look);
    return;
  }

  months.forEach((m, idx) => {
    const x = xAt(idx);
    ctx.font = fontSpec(look, "mono", 25, idx === splitIdx || idx === months.length - 1 ? 700 : 600);
    ctx.fillStyle = idx === splitIdx || idx === months.length - 1 ? look.ink : look.sem.metaInk;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(String(m.label || "").toUpperCase(), x, plotB + 22);
  });

  // Timeout cliff reference rule
  if (Number.isFinite(cf.timeoutThresholdMs)) {
    const cliffY = yAt(cf.timeoutThresholdMs);
    ctx.save();
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = look.sem.warn;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(plotL, cliffY);
    ctx.lineTo(plotR, cliffY);
    ctx.stroke();
    ctx.restore();

    ctx.font = fontSpec(look, "mono", 25, 700);
    ctx.fillStyle = look.sem.warnText;
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(`TIMEOUT CLIFF · ${fmtInt(cf.timeoutThresholdMs)} ${unit}`, plotL, cliffY - 12);
  }

  // Split vertical hairline
  const splitX = xAt(splitIdx);
  ctx.strokeStyle = look.sem.hairline;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(splitX, plotT + 10);
  ctx.lineTo(splitX, plotB);
  ctx.stroke();

  const interpMonth = (field, fIdx) => {
    const i0 = clamp(Math.floor(fIdx), 0, months.length - 1);
    const i1 = clamp(i0 + 1, 0, months.length - 1);
    const u = fIdx - i0;
    return {
      x: lerp(xAt(i0), xAt(i1), u),
      y: lerp(yAt(months[i0][field]), yAt(months[i1][field]), u),
    };
  };

  // 1. Shared history (0 -> splitIdx)
  const histEnd = histT * splitIdx;
  if (histEnd > 0.01) {
    ctx.strokeStyle = look.inkMuted;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(xAt(0), yAt(months[0].actual));
    for (let i = 1; i <= Math.floor(histEnd); i++) {
      ctx.lineTo(xAt(i), yAt(months[i].actual));
    }
    if (histEnd > Math.floor(histEnd)) {
      const p = interpMonth("actual", histEnd);
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }

  // 2. Peel open counterfactual "what-if" band (splitIdx -> end)
  const projSpan = Math.max(1, months.length - 1 - splitIdx);
  const cfEnd = splitIdx + peelT * projSpan;
  if (peelT > 0.02 && months.length > splitIdx + 1) {
    const hiPts = [];
    const loPts = [];
    const midPts = [];
    const openScale = easeOutCubic(clamp(peelT * 1.25));
    const base = months[splitIdx].unpatched;

    for (let i = splitIdx; i <= Math.floor(cfEnd); i++) {
      const hiVal = lerp(base, months[i].bandHi ?? months[i].unpatched, openScale);
      const loVal = lerp(base, months[i].bandLo ?? months[i].unpatched, openScale);
      const midVal = lerp(base, months[i].unpatched, openScale);
      hiPts.push({ x: xAt(i), y: yAt(hiVal) });
      loPts.push({ x: xAt(i), y: yAt(loVal) });
      midPts.push({ x: xAt(i), y: yAt(midVal) });
    }
    if (cfEnd > Math.floor(cfEnd)) {
      const i0 = Math.floor(cfEnd);
      const i1 = Math.min(months.length - 1, i0 + 1);
      const u = cfEnd - i0;
      const x = lerp(xAt(i0), xAt(i1), u);
      const hi = lerp(months[i0].bandHi ?? months[i0].unpatched, months[i1].bandHi ?? months[i1].unpatched, u);
      const lo = lerp(months[i0].bandLo ?? months[i0].unpatched, months[i1].bandLo ?? months[i1].unpatched, u);
      const mid = lerp(months[i0].unpatched, months[i1].unpatched, u);
      hiPts.push({ x, y: yAt(lerp(base, hi, openScale)) });
      loPts.push({ x, y: yAt(lerp(base, lo, openScale)) });
      midPts.push({ x, y: yAt(lerp(base, mid, openScale)) });
    }

    if (hiPts.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(hiPts[0].x, hiPts[0].y);
      hiPts.forEach((p) => ctx.lineTo(p.x, p.y));
      for (let i = loPts.length - 1; i >= 0; i--) ctx.lineTo(loPts[i].x, loPts[i].y);
      ctx.closePath();
      ctx.fillStyle = look.sem.incidentSoft;
      ctx.fill();

      ctx.save();
      ctx.setLineDash([12, 8]);
      ctx.strokeStyle = look.sem.incident;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(midPts[0].x, midPts[0].y);
      midPts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.stroke();
      ctx.restore();

      const tip = midPts[midPts.length - 1];
      ctx.fillStyle = look.sem.incident;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 9, 0, Math.PI * 2);
      ctx.fill();

      if (peelT > 0.65) {
        ctx.save();
        ctx.globalAlpha = invLerp(0.65, 0.9, peelT);
        ctx.font = fontSpec(look, "mono", 24, 700);
        ctx.fillStyle = look.sem.incident;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillText("UNPATCHED PROJECTION", plotR + 24, tip.y - 10);

        ctx.font = fontSpec(look, "title", 48, look.displayWeight);
        ctx.fillStyle = look.sem.incident;
        ctx.textBaseline = "top";
        ctx.fillText(`${fmtInt(months[months.length - 1].unpatched)} ${unit}`, plotR + 24, tip.y - 2);
        ctx.restore();
      }
    }
  }

  // 3. Verified actual patched curve (splitIdx -> end)
  const actEnd = splitIdx + actualT * projSpan;
  if (actualT > 0.02 && months.length > splitIdx + 1) {
    const pts = [];
    for (let i = splitIdx; i <= Math.floor(actEnd); i++) {
      pts.push({ x: xAt(i), y: yAt(months[i].actual) });
    }
    if (actEnd > Math.floor(actEnd)) {
      pts.push(interpMonth("actual", actEnd));
    }

    if (pts.length >= 2) {
      ctx.save();
      ctx.strokeStyle = withAlpha(look.sem.verified, look.isDark ? 0.25 : 0.14);
      ctx.lineWidth = 16;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      pts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = look.sem.verified;
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      pts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.stroke();

      const tip = pts[pts.length - 1];
      ctx.fillStyle = look.sem.verified;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = look.bg;
      ctx.lineWidth = 3;
      ctx.stroke();

      if (actualT > 0.65) {
        ctx.save();
        ctx.globalAlpha = invLerp(0.65, 0.9, actualT);
        ctx.font = fontSpec(look, "mono", 24, 700);
        ctx.fillStyle = look.sem.verified;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillText("PATCHED ACTUAL", plotR + 24, tip.y - 12);

        ctx.font = fontSpec(look, "title", 48, look.displayWeight);
        ctx.fillStyle = look.sem.verified;
        ctx.textBaseline = "top";
        ctx.fillText(`${fmtInt(months[months.length - 1].actual)} ${unit}`, plotR + 24, tip.y - 4);
        ctx.restore();
      }
    }
  }

  if (histT > 0.85) {
    ctx.fillStyle = look.ink;
    ctx.beginPath();
    ctx.arc(splitX, yAt(months[splitIdx].actual), 8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bookend impact anchor
  if (impactT > 0.02 && Number.isFinite(cf.reclaimedHoursPerQuarter)) {
    ctx.save();
    ctx.globalAlpha = impactT;
    const ix = plotR + 24;
    const iy = 530;
    ctx.font = fontSpec(look, "mono", 24, 700);
    ctx.fillStyle = look.sem.metaInk;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("WAIT RECLAIMED", ix, iy);

    ctx.font = fontSpec(look, "hero", 96, look.displayWeight);
    ctx.fillStyle = look.sem.verified;
    ctx.fillText(`${fmtInt(cf.reclaimedHoursPerQuarter)} hrs`, ix, iy + 36);

    ctx.font = fontSpec(look, "label", 28, 600);
    ctx.fillStyle = look.sem.metaInk;
    ctx.fillText("every quarter", ix, iy + 144);
    ctx.restore();
  }

  ctx.restore();
  drawStageGrain(ctx, look);
}

// ---------------------------------------------------------------------------
// 10. Registry & Metadata
// ---------------------------------------------------------------------------

export const PRIMITIVES = {
  morphBars,
  slopeShift,
  zoomOutlier,
  annotatedTimeline,
  counterfactualSplit,
};

export const PRIMITIVE_META = [
  { id: "morphBars", label: "01 · Morph Bars", beatId: "rank-morph", summary: "Ranked bar transition & spotlight" },
  { id: "slopeShift", label: "02 · Slope Shift", beatId: "slope-divergence", summary: "Before → after dual-band divergence" },
  { id: "zoomOutlier", label: "03 · Zoom Outlier", beatId: "outlier-zoom", summary: "Distribution zoom to single trace" },
  { id: "annotatedTimeline", label: "04 · Timeline Pulse", beatId: "timeline-fix", summary: "Timing-synced milestone curve" },
  { id: "counterfactualSplit", label: "05 · Counterfactual", beatId: "counterfactual-close", summary: "Actual vs. what-if band split" },
];
