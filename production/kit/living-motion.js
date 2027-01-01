// StorySmith Studio — Restrained Living Motion Kit
// Zero-dependency ES Module (browser & Node compatible) served at /kit/living-motion.js.
//
// Preserves the executive-proven principles from Lab 17 while dialing back theatricality:
//   - Executive-first presets:
//       * executive (default): subtle micro-settle (0% coil, +1.6% peak overshoot <= 2%, 0 bounces)
//       * cinema (opt-in):     calibrated -2.6% phase-locked coil (145ms) + +3.4% settle (clamp <= 6%, 0 bounces)
//       * minimal:             pure smooth ease-out (0% coil, 0% overshoot, 0 bounces)
//   - staggerWave:        purposeful lead-in choreography (65-85ms stagger, default 75ms)
//   - arcInterpolate:     gentle curved quadratic Bezier motion paths instead of rigid linear glides
//   - motionBudgetGuard:  hard cap of <= 4 concurrent moving elements and <= 6% peak overshoot

export const DEFAULT_MOTION_PRESET = "executive";

export const VALID_MOTION_PRESETS = Object.freeze(["executive", "cinema", "minimal"]);

export const EXECUTIVE_MOTION_BOUNDS = Object.freeze({
  MAX_COIL_DEPTH: 0.05,            // 5% hard architectural ceiling on anticipation coil
  EXECUTIVE_MAX_COIL_DEPTH: 0.01,  // <= 1.0% micro-breath ceiling for executive preset
  MIN_COIL_MS: 0,
  MAX_COIL_MS: 200,

  MAX_OVERSHOOT: 0.06,             // 6% hard architectural guardrail (>6% reads as bouncy cartoon)
  EXECUTIVE_MAX_OVERSHOOT: 0.02,   // <= 2.0% micro-settle ceiling for executive preset

  MIN_SETTLE_MS: 240,
  MAX_SETTLE_MS: 1100,

  MIN_STAGGER_STEP_MS: 45,         // <45ms collapses into rigid lockstep
  MAX_STAGGER_STEP_MS: 160,        // >160ms drags like sequential slide bullet reveals
  SWEET_STAGGER_STEP_MS: Object.freeze([65, 85]),

  MAX_CONCURRENT_MOVERS: 4,        // Hard foveal attention cap for simultaneous moving elements
  MAX_ARC_CURVATURE: 0.22,         // Gentle organic arc ceiling
});

export const MOTION_PRESETS = Object.freeze({
  // Default: crisp, purposeful, critically-restrained micro-settle (zero bounce, never theatrical)
  executive: Object.freeze({
    id: "executive",
    name: "Living Motion (Executive)",
    coilDepth: 0,
    coilMs: 0,
    overshoot: 0.016,
    settleMs: 560,
    stepMs: 75,
    leadMs: 0,
    curvature: 0.07,
    maxConcurrentMovers: 4,
  }),
  // Opt-in cinema choreography: Lab 17 calibrated -2.6% phase-locked coil + +3.4% single overshoot
  cinema: Object.freeze({
    id: "cinema",
    name: "Living Motion (Cinema)",
    coilDepth: 0.026,
    coilMs: 145,
    overshoot: 0.034,
    settleMs: 640,
    stepMs: 85,
    leadMs: 0,
    curvature: 0.10,
    maxConcurrentMovers: 4,
  }),
  // Ultra-conservative / reduced-motion rooms: pure smooth ease-out, 0% coil, 0% overshoot
  minimal: Object.freeze({
    id: "minimal",
    name: "Minimal Ease-Out",
    coilDepth: 0,
    coilMs: 0,
    overshoot: 0,
    settleMs: 480,
    stepMs: 65,
    leadMs: 0,
    curvature: 0,
    maxConcurrentMovers: 4,
  }),
});

function clamp(v, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

function quinticEase(u) {
  const x = clamp(u, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Pure smooth cubic ease-out (matches production/kit/story-charts.js).
 */
export function standardEaseOutCubic(t) {
  const u = clamp(Number(t) || 0, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

/**
 * Resolves a preset name ("executive" | "cinema" | "minimal") or custom preset object.
 */
export function resolveMotionPreset(preset = DEFAULT_MOTION_PRESET) {
  if (preset && typeof preset === "object") {
    const base =
      typeof preset.id === "string" && MOTION_PRESETS[preset.id]
        ? MOTION_PRESETS[preset.id]
        : MOTION_PRESETS[DEFAULT_MOTION_PRESET];
    return { ...base, ...preset };
  }
  const key = String(preset ?? DEFAULT_MOTION_PRESET).trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(MOTION_PRESETS, key)) {
    throw new Error(
      `Unknown motion preset "${preset}". Valid presets: ${VALID_MOTION_PRESETS.join(", ")}.`,
    );
  }
  return { ...MOTION_PRESETS[key] };
}

/**
 * Restraint Guardrail: enforces hard non-cartoonish executive bounds:
 *   - concurrentMovers <= 4 (foveal attention cap)
 *   - overshoot <= 6% (architectural clamp; <= 2% when strictPreset is used on executive)
 *   - coilDepth <= 5% (<= 1% when strictPreset is used on executive)
 *   - stagger step within 45-160ms, arc curvature within +/-0.22
 *
 * Returns clamped safe parameters, structured warnings, 0-100 restraintScore, and verdict.
 */
export function motionBudgetGuard(params = {}, opts = {}) {
  const B = EXECUTIVE_MOTION_BOUNDS;
  const warnings = [];
  const safe = { ...params };
  let penalty = 0;

  const presetId =
    typeof (opts.preset ?? params.preset) === "string"
      ? String(opts.preset ?? params.preset).trim().toLowerCase()
      : null;
  const strictExec = Boolean(opts.strictPreset && presetId === "executive");
  const overshootCap = strictExec ? B.EXECUTIVE_MAX_OVERSHOOT : B.MAX_OVERSHOOT;
  const coilCap = strictExec ? B.EXECUTIVE_MAX_COIL_DEPTH : B.MAX_COIL_DEPTH;

  if (Number.isFinite(params.overshoot)) {
    if (params.overshoot < 0) {
      warnings.push({
        param: "overshoot",
        requested: params.overshoot,
        clamped: 0,
        severity: "warn",
        reason: "Negative overshoot is invalid; clamped to 0.",
      });
      safe.overshoot = 0;
      penalty += 8;
    } else if (params.overshoot > overshootCap) {
      warnings.push({
        param: "overshoot",
        requested: params.overshoot,
        clamped: overshootCap,
        severity: "error",
        reason: `Overshoot ${(params.overshoot * 100).toFixed(1)}% exceeds guardrail (${(overshootCap * 100).toFixed(0)}%); crosses into bouncy territory.`,
      });
      safe.overshoot = overshootCap;
      penalty += Math.min(45, Math.round((params.overshoot - overshootCap) * 350) + 18);
    }
  }

  if (Number.isFinite(params.coilDepth)) {
    if (params.coilDepth < 0) {
      warnings.push({
        param: "coilDepth",
        requested: params.coilDepth,
        clamped: 0,
        severity: "warn",
        reason: "Negative coilDepth is invalid; clamped to 0.",
      });
      safe.coilDepth = 0;
      penalty += 6;
    } else if (params.coilDepth > coilCap) {
      warnings.push({
        param: "coilDepth",
        requested: params.coilDepth,
        clamped: coilCap,
        severity: "error",
        reason: `Anticipation coil ${(params.coilDepth * 100).toFixed(1)}% exceeds ${(coilCap * 100).toFixed(0)}% cap; reads as cartoonish wind-up.`,
      });
      safe.coilDepth = coilCap;
      penalty += Math.min(35, Math.round((params.coilDepth - coilCap) * 300) + 14);
    }
  }

  if (Number.isFinite(params.coilMs)) {
    if (params.coilMs < B.MIN_COIL_MS || params.coilMs > B.MAX_COIL_MS) {
      const clamped = clamp(params.coilMs, B.MIN_COIL_MS, B.MAX_COIL_MS);
      warnings.push({
        param: "coilMs",
        requested: params.coilMs,
        clamped,
        severity: "warn",
        reason: `Anticipation duration ${params.coilMs}ms outside 0-${B.MAX_COIL_MS}ms executive window.`,
      });
      safe.coilMs = clamped;
      penalty += 10;
    }
  }

  if (Number.isFinite(params.settleMs)) {
    if (params.settleMs < B.MIN_SETTLE_MS || params.settleMs > B.MAX_SETTLE_MS) {
      const clamped = clamp(params.settleMs, B.MIN_SETTLE_MS, B.MAX_SETTLE_MS);
      warnings.push({
        param: "settleMs",
        requested: params.settleMs,
        clamped,
        severity: "warn",
        reason: `Settle time ${params.settleMs}ms outside ${B.MIN_SETTLE_MS}-${B.MAX_SETTLE_MS}ms window.`,
      });
      safe.settleMs = clamped;
      penalty += 8;
    }
  }

  if (Number.isFinite(params.stepMs) && params.stepMs !== 0) {
    if (params.stepMs < B.MIN_STAGGER_STEP_MS || params.stepMs > B.MAX_STAGGER_STEP_MS) {
      const clamped = clamp(params.stepMs, B.MIN_STAGGER_STEP_MS, B.MAX_STAGGER_STEP_MS);
      warnings.push({
        param: "stepMs",
        requested: params.stepMs,
        clamped,
        severity: "warn",
        reason:
          params.stepMs < B.MIN_STAGGER_STEP_MS
            ? `Stagger ${params.stepMs}ms is too tight (<${B.MIN_STAGGER_STEP_MS}ms); collapses into lockstep.`
            : `Stagger ${params.stepMs}ms is too sluggish (>${B.MAX_STAGGER_STEP_MS}ms); feels like sequential slide bullets.`,
      });
      safe.stepMs = clamped;
      penalty += 12;
    }
  }

  const requestedMovers = Number.isFinite(params.concurrentMovers)
    ? params.concurrentMovers
    : Array.isArray(params.movers)
      ? params.movers.length
      : null;

  if (requestedMovers !== null) {
    if (requestedMovers > B.MAX_CONCURRENT_MOVERS) {
      warnings.push({
        param: "concurrentMovers",
        requested: requestedMovers,
        clamped: B.MAX_CONCURRENT_MOVERS,
        severity: "error",
        reason: `${requestedMovers} concurrent moving elements exceed hard budget (${B.MAX_CONCURRENT_MOVERS}); splits foveal attention.`,
      });
      safe.concurrentMovers = B.MAX_CONCURRENT_MOVERS;
      if (Array.isArray(params.movers)) {
        safe.movers = params.movers.slice(0, B.MAX_CONCURRENT_MOVERS);
      }
      penalty += Math.min(35, (requestedMovers - B.MAX_CONCURRENT_MOVERS) * 8 + 10);
    } else if (requestedMovers < 0) {
      warnings.push({
        param: "concurrentMovers",
        requested: requestedMovers,
        clamped: 0,
        severity: "warn",
        reason: "Negative concurrentMovers is invalid; clamped to 0.",
      });
      safe.concurrentMovers = 0;
      penalty += 6;
    }
  }

  if (Number.isFinite(params.curvature)) {
    if (Math.abs(params.curvature) > B.MAX_ARC_CURVATURE) {
      const clamped = Math.sign(params.curvature) * B.MAX_ARC_CURVATURE;
      warnings.push({
        param: "curvature",
        requested: params.curvature,
        clamped,
        severity: "warn",
        reason: `Arc curvature ${params.curvature.toFixed(2)} exceeds +/-${B.MAX_ARC_CURVATURE}; feels swoopy rather than purposeful.`,
      });
      safe.curvature = clamped;
      penalty += 12;
    }
  }

  const restraintScore = clamp(100 - penalty, 0, 100);
  const hasError = warnings.some((w) => w.severity === "error");
  const verdict =
    warnings.length === 0
      ? "executive-clean"
      : hasError
        ? "over-budget"
        : "clamped-to-guardrail";

  return {
    safe,
    warnings,
    clamped: warnings.length > 0,
    restraintScore,
    verdict,
  };
}

/**
 * Executive-first Anticipation + Single-Overshoot Critically-Damped Settle.
 *
 * Defaults to the `executive` preset (0% coil, +1.6% micro-settle, 0 secondary bounces).
 * Opt into `preset: "cinema"` for Lab 17's calibrated -2.6% phase-locked coil + +3.4% settle
 * (clamped <= 6%, 0 secondary bounces), or `preset: "minimal"` for pure ease-out (0% coil, 0% overshoot).
 *
 * @param {number} t - Normalized progress in [0, 1]
 * @param {object} [opts]
 * @param {"executive"|"cinema"|"minimal"|object} [opts.preset="executive"]
 * @param {number} [opts.coilDepth]  - Override anticipation coil dip depth (0..0.05)
 * @param {number} [opts.coilMs]     - Override anticipation duration in ms (phase-locked to element start)
 * @param {number} [opts.overshoot]  - Override single peak overshoot above 1.0 (0..0.06)
 * @param {number} [opts.settleMs]   - Override primary rise + settle duration in ms
 * @param {boolean} [opts.guard=true] - Enforce motionBudgetGuard clamping
 * @returns {number} Interpolated curve value (0 at t=0, 1 at t=1, zero secondary bounces)
 */
export function anticipateAndSettle(t, opts = {}) {
  const uRaw = clamp(Number(t) || 0, 0, 1);
  if (uRaw <= 0) return 0;
  if (uRaw >= 1) return 1;

  const base = resolveMotionPreset(opts.preset ?? DEFAULT_MOTION_PRESET);
  const coilDepthIn = opts.coilDepth ?? base.coilDepth;
  const rawParams = {
    coilDepth: coilDepthIn,
    overshoot: opts.overshoot ?? base.overshoot,
    settleMs: opts.settleMs ?? base.settleMs,
    coilMs: opts.coilMs ?? (coilDepthIn === 0 ? 0 : base.coilMs || 145),
  };

  const p = opts.guard === false ? rawParams : motionBudgetGuard(rawParams).safe;
  const coilDepth = Math.max(0, p.coilDepth);
  const overshoot = Math.max(0, p.overshoot);
  const coilMs = coilDepth > 0 ? Math.max(0, p.coilMs) : 0;
  const settleMs = Math.max(100, p.settleMs);
  const totalMs = coilMs + settleMs;
  const coilFrac = coilDepth > 0 && coilMs > 0 ? clamp(coilMs / totalMs, 0.05, 0.28) : 0;

  // Phase 1: Phase-locked weighted anticipation coil dip (starts at element wave start only)
  if (coilFrac > 0 && uRaw < coilFrac) {
    const s = uRaw / coilFrac;
    return -coilDepth * Math.sin(Math.PI * s);
  }

  // Phase 2: Primary rise + single critically-damped settle (zero secondary bounce)
  const u = coilFrac > 0 ? (uRaw - coilFrac) / (1 - coilFrac) : uRaw;

  if (overshoot <= 1e-5) {
    if (coilFrac === 0) {
      return standardEaseOutCubic(u);
    }
    const m0 = Math.min(1.6, ((Math.PI * coilDepth) / coilFrac) * (1 - coilFrac));
    const h = (u * u * u - 2 * u * u + u) * m0 + (-2 * u * u * u + 3 * u * u);
    return clamp(h, 0, 1);
  }

  const peakU = 0.64;
  const Y = 1 + overshoot;

  if (u <= peakU) {
    // Monotonic C1 Hermite from (0, 0) to (peakU, 1 + overshoot) with zero slope at peak
    const w = u / peakU;
    const coilSlopeInW =
      coilFrac > 0 ? ((Math.PI * coilDepth) / coilFrac) * (1 - coilFrac) * peakU : 0;
    const m0 = Math.min(1.8 * Y, coilSlopeInW);
    return (w * w * w - 2 * w * w + w) * m0 + (-2 * w * w * w + 3 * w * w) * Y;
  }

  // Strictly monotonic quintic glide from (1 + overshoot) down to exact 1.0 (0 secondary bounces)
  const v = (u - peakU) / (1 - peakU);
  return Y - overshoot * quinticEase(v);
}

/**
 * Purposeful lead-in choreography wave generator (default 75ms stagger within 65-85ms band).
 *
 * @param {number} t - Global normalized beat/transition progress in [0, 1]
 * @param {number} index - Wave slot index (0 = primary geometry, 1 = tick, 2 = label, 3 = callout)
 * @param {object} [opts]
 * @param {"executive"|"cinema"|"minimal"|object} [opts.preset="executive"]
 * @param {number} [opts.stepMs] - Inter-element delay in ms (executive default 75ms; cinema 85ms; minimal 65ms)
 * @param {number} [opts.leadMs=0] - Base lead offset in ms
 * @param {number} [opts.totalDurationMs=1200] - Total window that t in [0, 1] spans
 * @param {number} [opts.windowMs=640] - Local motion duration per element in ms
 * @param {Function|null} [opts.easing=null] - Optional curve applied to local progress
 * @param {boolean} [opts.guard=true] - Enforce motionBudgetGuard
 * @returns {number} Local progress (or eased value)
 */
export function staggerWave(t, index, opts = {}) {
  const base = resolveMotionPreset(opts.preset ?? DEFAULT_MOTION_PRESET);
  const rawStep = opts.stepMs ?? base.stepMs;
  const leadMs = Math.max(0, opts.leadMs ?? base.leadMs);
  const totalDurationMs = Math.max(200, opts.totalDurationMs ?? 1200);
  const windowMs = Math.max(120, opts.windowMs ?? 640);
  const idx = Math.max(0, Number(index) || 0);

  const stepMs =
    opts.guard === false || rawStep === 0
      ? Math.max(0, rawStep)
      : motionBudgetGuard({ stepMs: rawStep }).safe.stepMs;

  const elapsedMs = clamp(Number(t) || 0, 0, 1) * totalDurationMs;
  const startMs = leadMs + idx * stepMs;
  const localT = clamp((elapsedMs - startMs) / windowMs, 0, 1);

  return typeof opts.easing === "function" ? opts.easing(localT) : localT;
}

/**
 * Secondary Action response envelope: smooth subtle glow/tick breath peaking
 * right as primary geometry lands and relaxing to a calm resting luminance.
 */
export function secondaryPulse(t, peakAt = 0.66, width = 0.20) {
  const u = clamp(Number(t) || 0, 0, 1);
  if (u <= 0) return 0;
  const z = (u - peakAt) / Math.max(0.04, width);
  const bell = Math.exp(-0.5 * z * z);
  const fadeIn = clamp(u / Math.max(0.05, peakAt * 0.45), 0, 1);
  return clamp(bell * fadeIn, 0, 1);
}

/**
 * Semantic choreography bundle for a single data beat (<= 4 concurrent movers):
 *   Wave 0: Primary geometry (bar / slope / curve) with preset-appropriate settle
 *   Wave 1: Secondary hairline tick / focus accent
 *   Wave 2: Numeric value labels trailing geometry cleanly
 *   Wave 3: Editorial takeaway callout landing as primary settles
 */
export function choreographBeat(t, opts = {}) {
  const base = resolveMotionPreset(opts.preset ?? DEFAULT_MOTION_PRESET);
  const totalDurationMs = opts.totalDurationMs ?? 1200;
  const stepMs = opts.stepMs ?? base.stepMs;
  const coilDepth = opts.coilDepth ?? base.coilDepth;
  const overshoot = opts.overshoot ?? base.overshoot;
  const settleMs = opts.settleMs ?? base.settleMs;
  const coilMs = opts.coilMs ?? base.coilMs;
  const guard = opts.guard !== false;

  const geoRaw = staggerWave(t, 0, {
    preset: base,
    stepMs,
    leadMs: 0,
    totalDurationMs,
    windowMs: coilMs + settleMs,
    guard,
  });
  const geo = anticipateAndSettle(geoRaw, {
    preset: base,
    coilDepth,
    overshoot,
    settleMs,
    coilMs,
    guard,
  });

  const tickRaw = staggerWave(t, 1, {
    preset: base,
    stepMs,
    leadMs: 0,
    totalDurationMs,
    windowMs: 420,
    guard,
  });
  const tick = quinticEase(tickRaw);

  const labelRaw = staggerWave(t, 2, {
    preset: base,
    stepMs,
    leadMs: 0,
    totalDurationMs,
    windowMs: 500,
    guard,
  });
  const label = anticipateAndSettle(labelRaw, {
    preset: base,
    coilDepth: 0,
    overshoot: overshoot * 0.45,
    settleMs: 480,
    coilMs: 0,
    guard,
  });

  const calloutRaw = staggerWave(t, 3, {
    preset: base,
    stepMs,
    leadMs: 0,
    totalDurationMs,
    windowMs: 540,
    guard,
  });
  const callout = anticipateAndSettle(calloutRaw, {
    preset: base,
    coilDepth: coilDepth * 0.4,
    overshoot: overshoot * 0.55,
    settleMs: 500,
    coilMs: Math.round(coilMs * 0.6),
    guard,
  });

  const settlePulse = secondaryPulse(geoRaw, 0.66, 0.20);

  return {
    preset: base.id || DEFAULT_MOTION_PRESET,
    geometry: geo,
    geometryRaw: geoRaw,
    tick,
    label,
    labelRaw,
    callout,
    calloutRaw,
    settlePulse,
  };
}

/**
 * Gentle organic arc path using quadratic Bezier displacement perpendicular to p0 -> p1.
 *
 * @param {{x:number,y:number}|[number,number]} p0 - Start point
 * @param {{x:number,y:number}|[number,number]} p1 - End point
 * @param {number} t - Progress (can slightly exceed [0,1] when fed from anticipateAndSettle)
 * @param {number} [curvature] - Signed perpendicular offset ratio (defaults to preset curvature; clamped to +/-0.22)
 * @param {{guard?:boolean, preset?:string|object}} [opts]
 * @returns {{x:number, y:number, angle:number, cx:number, cy:number}}
 */
export function arcInterpolate(p0, p1, t, curvature, opts = {}) {
  const x0 = Array.isArray(p0) ? p0[0] : p0.x;
  const y0 = Array.isArray(p0) ? p0[1] : p0.y;
  const x1 = Array.isArray(p1) ? p1[0] : p1.x;
  const y1 = Array.isArray(p1) ? p1[1] : p1.y;

  const base = resolveMotionPreset(opts.preset ?? DEFAULT_MOTION_PRESET);
  const rawCurv = Number.isFinite(curvature) ? curvature : base.curvature;
  const safeCurv =
    opts.guard === false ? rawCurv : motionBudgetGuard({ curvature: rawCurv }).safe.curvature;

  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);

  const nx = len > 1e-6 ? dy / len : 0;
  const ny = len > 1e-6 ? -dx / len : 0;
  const offset = len * safeCurv;
  const cx = (x0 + x1) * 0.5 + nx * offset;
  const cy = (y0 + y1) * 0.5 + ny * offset;

  const u = clamp(Number(t) || 0, -0.08, 1.08);
  const omt = 1 - u;
  const x = omt * omt * x0 + 2 * omt * u * cx + u * u * x1;
  const y = omt * omt * y0 + 2 * omt * u * cy + u * u * y1;

  const tx = 2 * omt * (cx - x0) + 2 * u * (x1 - cx);
  const ty = 2 * omt * (cy - y0) + 2 * u * (y1 - cy);
  const angle = Math.atan2(ty, tx);

  return { x, y, angle, cx, cy };
}

/**
 * Sample a motion curve across N frames and summarize empirical kinematics:
 * coilDipPct, overshootPct, peakAtProgress, endValue, secondaryBounce, and peakVelocity.
 */
export function profileMotionCurve(fn, steps = 120) {
  const values = [];
  for (let i = 0; i <= steps; i++) {
    values.push(fn(i / steps));
  }
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const maxIdx = values.indexOf(maxVal);

  let secondaryBounce = false;
  for (let i = maxIdx + 1; i < values.length; i++) {
    if (values[i] > values[i - 1] + 1e-6) {
      secondaryBounce = true;
      break;
    }
  }

  let peakVelocity = 0;
  for (let i = 1; i < values.length; i++) {
    peakVelocity = Math.max(peakVelocity, Math.abs(values[i] - values[i - 1]) * steps);
  }

  return {
    coilDipPct: Number((Math.max(0, -minVal) * 100).toFixed(2)),
    overshootPct: Number((Math.max(0, maxVal - 1) * 100).toFixed(2)),
    peakAtProgress: Number((maxIdx / steps).toFixed(3)),
    endValue: Number(values[values.length - 1].toFixed(6)),
    secondaryBounce,
    peakVelocity: Number(peakVelocity.toFixed(3)),
  };
}
