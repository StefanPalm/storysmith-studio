// StorySmith Studio — Deterministic Bounded Sensitivity & Epistemic Precision Engine
// Zero-dependency Node ESM shared between Node compilers / coherence checks and
// browser Live Stage HTML bundles (via buildBrowserEngineSource(), zero eval/CDN).

/**
 * Resolve optional interactive model from a canonical story.json.
 * Supports canonical `story.interactiveModel` and legacy `story.sensitivityModel`.
 */
export function getInteractiveModel(story) {
  if (!story || typeof story !== "object") return null;
  const raw = story.interactiveModel || story.sensitivityModel || null;
  if (!raw || typeof raw !== "object") return null;
  return raw;
}

/**
 * Returns self-contained browser-compatible JS implementing the safe expression
 * evaluator, precision degradation formatter, and deterministic bounded model engine.
 */
export function buildBrowserEngineSource() {
  return `
// --- Safe deterministic expression evaluator (no eval / no Function) ---
function tokenizeFormula(expr) {
  const tokens = [];
  const s = String(expr ?? "");
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let start = i;
      while (i < s.length && /[0-9.]/.test(s[i])) i++;
      if (i < s.length && (s[i] === "e" || s[i] === "E")) {
        i++;
        if (i < s.length && (s[i] === "+" || s[i] === "-")) i++;
        while (i < s.length && /[0-9]/.test(s[i])) i++;
      }
      const num = Number(s.slice(start, i));
      if (!Number.isFinite(num)) throw new Error("Invalid number in formula: " + s.slice(start, i));
      tokens.push({ type: "num", value: num });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let start = i;
      while (i < s.length && /[A-Za-z0-9_]/.test(s[i])) i++;
      const id = s.slice(start, i);
      if (id === "true") tokens.push({ type: "bool", value: true });
      else if (id === "false") tokens.push({ type: "bool", value: false });
      else if (id === "null") tokens.push({ type: "null", value: null });
      else if (id === "Infinity") tokens.push({ type: "num", value: Infinity });
      else tokens.push({ type: "id", value: id });
      continue;
    }
    const two = s.slice(i, i + 2);
    if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    if ("+-*/%()<>,?:!".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    throw new Error("Unsupported token in formula: " + ch);
  }
  return tokens;
}

const SAFE_FORMULA_FNS = {
  min: (...args) => Math.min(...args),
  max: (...args) => Math.max(...args),
  abs: (x) => Math.abs(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  sqrt: (x) => Math.sqrt(x),
  pow: (a, b) => Math.pow(a, b),
  clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  round: (x, decimals) => {
    if (!Number.isFinite(x)) return x;
    if (decimals === undefined || decimals === 0) return Math.round(x);
    const f = Math.pow(10, decimals);
    return Math.round(x * f) / f;
  }
};

function evaluateFormula(expr, scope) {
  if (typeof expr === "number") return expr;
  if (typeof expr === "function") return expr(scope);
  const tokens = tokenizeFormula(expr);
  let pos = 0;
  const peek = () => tokens[pos] || null;
  const next = () => tokens[pos++] || null;
  const matchOp = (op) => {
    const t = peek();
    if (t && t.type === "op" && t.value === op) { pos++; return true; }
    return false;
  };

  function parseTernary() {
    const cond = parseOr();
    if (matchOp("?")) {
      const whenTrue = parseTernary();
      if (!matchOp(":")) throw new Error("Expected ':' in ternary formula");
      const whenFalse = parseTernary();
      return cond ? whenTrue : whenFalse;
    }
    return cond;
  }
  function parseOr() {
    let left = parseAnd();
    while (matchOp("||")) { const r = parseAnd(); left = Boolean(left) || Boolean(r); }
    return left;
  }
  function parseAnd() {
    let left = parseEq();
    while (matchOp("&&")) { const r = parseEq(); left = Boolean(left) && Boolean(r); }
    return left;
  }
  function parseEq() {
    let left = parseRel();
    while (true) {
      if (matchOp("==")) left = left === parseRel();
      else if (matchOp("!=")) left = left !== parseRel();
      else break;
    }
    return left;
  }
  function parseRel() {
    let left = parseAdd();
    while (true) {
      if (matchOp("<")) left = left < parseAdd();
      else if (matchOp("<=")) left = left <= parseAdd();
      else if (matchOp(">")) left = left > parseAdd();
      else if (matchOp(">=")) left = left >= parseAdd();
      else break;
    }
    return left;
  }
  function parseAdd() {
    let left = parseMul();
    while (true) {
      if (matchOp("+")) left = Number(left) + Number(parseMul());
      else if (matchOp("-")) left = Number(left) - Number(parseMul());
      else break;
    }
    return left;
  }
  function parseMul() {
    let left = parseUnary();
    while (true) {
      if (matchOp("*")) left = Number(left) * Number(parseUnary());
      else if (matchOp("/")) {
        const d = Number(parseUnary());
        left = d === 0 ? (Number(left) >= 0 ? Infinity : -Infinity) : Number(left) / d;
      } else if (matchOp("%")) {
        left = Number(left) % Number(parseUnary());
      } else break;
    }
    return left;
  }
  function parseUnary() {
    if (matchOp("-")) return -Number(parseUnary());
    if (matchOp("+")) return +Number(parseUnary());
    if (matchOp("!")) return !parseUnary();
    return parsePrimary();
  }
  function parsePrimary() {
    const t = next();
    if (!t) throw new Error("Unexpected end of formula");
    if (t.type === "num" || t.type === "bool" || t.type === "null") return t.value;
    if (t.type === "id") {
      if (matchOp("(")) {
        const fn = SAFE_FORMULA_FNS[t.value];
        if (!fn) throw new Error("Unknown formula function: " + t.value);
        const args = [];
        if (!matchOp(")")) {
          do { args.push(parseTernary()); } while (matchOp(","));
          if (!matchOp(")")) throw new Error("Expected ')' after arguments to " + t.value);
        }
        return fn(...args);
      }
      if (Object.prototype.hasOwnProperty.call(scope, t.value)) return scope[t.value];
      throw new Error("Unknown variable in formula: " + t.value);
    }
    if (t.type === "op" && t.value === "(") {
      const val = parseTernary();
      if (!matchOp(")")) throw new Error("Expected ')' in formula");
      return val;
    }
    throw new Error("Unexpected token in formula: " + JSON.stringify(t));
  }

  const out = parseTernary();
  if (pos < tokens.length) throw new Error("Trailing tokens in formula");
  return out;
}

function fmtUsdCompact(n, coarse) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "N/A";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (coarse) {
    if (abs >= 1e6) return sign + "$" + (Math.round((abs / 1e6) * 10) / 10).toFixed(1) + "M";
    if (abs >= 1e5) return sign + "$" + Math.round(abs / 1e4) * 10 + "k";
    if (abs >= 1e3) return sign + "$" + Math.round(abs / 1e3) + "k";
    return sign + "$" + Math.round(abs / 10) * 10;
  }
  if (abs >= 1e6) return sign + "$" + (abs / 1e6).toFixed(2) + "M";
  if (abs >= 1e3) return sign + "$" + Math.round(abs / 1e3) + "k";
  return sign + "$" + Math.round(abs);
}

function roundCoarseValue(n, format) {
  if (!Number.isFinite(n)) return n;
  if (format === "usd_compact" || format === "usd") {
    const abs = Math.abs(n);
    const step = abs >= 1e6 ? 1e5 : abs >= 1e5 ? 1e4 : abs >= 1e4 ? 1e3 : abs >= 1e3 ? 500 : 10;
    return Math.round(n / step) * step;
  }
  if (format === "percent") return Math.round(n);
  if (format === "months") return Math.round(n * 2) / 2;
  if (Math.abs(n) >= 100) return Math.round(n / 10) * 10;
  return Math.round(n);
}

function formatMetricExact(val, spec) {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return spec.nonFiniteLabel || "N/A";
  }
  const fmt = spec.format || "number";
  const unit = spec.unit || "";
  if (fmt === "usd_compact") return fmtUsdCompact(val, false) + unit;
  if (fmt === "usd") return (val < 0 ? "-$" : "$") + Math.round(Math.abs(val)).toLocaleString("en-US") + unit;
  if (fmt === "percent") {
    const dec = spec.decimals !== undefined ? spec.decimals : 1;
    return Number(val).toFixed(dec) + "%";
  }
  if (fmt === "months") {
    const dec = spec.decimals !== undefined ? spec.decimals : 1;
    return Number(val).toFixed(dec) + (unit || " mo");
  }
  if (fmt === "integer") return Math.round(val).toLocaleString("en-US") + unit;
  const dec = spec.decimals !== undefined ? spec.decimals : (Math.abs(val) < 10 ? 1 : 0);
  return Number(val).toFixed(dec) + unit;
}

function formatMetricDegraded(val, spec, breachCount) {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    const fallback = spec.nonFiniteLabel || "N/A (extrapolated)";
    return { approxDisplay: fallback, rangeDisplay: fallback, low: null, high: null };
  }
  const fmt = spec.format || "number";
  const unit = spec.unit || "";
  const approx = roundCoarseValue(val, fmt);
  const bandPct = Number.isFinite(spec.precisionBandPct)
    ? spec.precisionBandPct
    : Math.min(0.25, 0.12 + Math.max(0, (breachCount || 1) - 1) * 0.04);

  let lo, hi;
  if (fmt === "percent") {
    const pad = Math.max(1, Math.round(Math.max(1.5, Math.abs(val) * 0.02 * (breachCount || 1))));
    lo = Math.max(0, Math.round(val - pad));
    hi = Math.min(100, Math.round(val + pad));
  } else {
    const delta = Math.max(Math.abs(val) * bandPct, fmt === "months" ? 0.5 : 1);
    lo = roundCoarseValue(val - delta, fmt);
    hi = roundCoarseValue(val + delta, fmt);
    if (lo > hi) { const tmp = lo; lo = hi; hi = tmp; }
    if (lo === hi) {
      const step = fmt === "months" ? 0.5 : (fmt === "usd_compact" || fmt === "usd") ? 1e4 : 1;
      lo = lo - step;
      hi = hi + step;
    }
  }

  const fmtPoint = (v) => {
    if (fmt === "usd_compact" || fmt === "usd") return fmtUsdCompact(v, true);
    if (fmt === "percent") return Math.round(v) + "%";
    if (fmt === "months") return (Math.round(v * 2) / 2).toFixed(1) + (unit || " mo");
    return Math.round(v).toLocaleString("en-US") + unit;
  };

  const approxDisplay = "~" + fmtPoint(approx) + (fmt === "usd_compact" && unit ? unit : "");
  const rangeDisplay = "~" + fmtPoint(lo) + "–" + fmtPoint(hi) + (fmt === "usd_compact" && unit ? unit : "");
  return { approxDisplay, rangeDisplay, low: lo, high: hi };
}

function normalizeInteractiveModel(rawModel, sources) {
  if (!rawModel || typeof rawModel !== "object") return null;
  const srcById = new Map((sources || []).map((s) => [s.id, s]));
  const rawLevers = Array.isArray(rawModel.levers)
    ? rawModel.levers
    : Array.isArray(rawModel.parameters)
      ? rawModel.parameters
      : [];

  const levers = rawLevers.map((p) => {
    const verifiedMin = p.verifiedMin !== undefined ? Number(p.verifiedMin) : Number(p.observedMin ?? p.min);
    const verifiedMax = p.verifiedMax !== undefined ? Number(p.verifiedMax) : Number(p.observedMax ?? p.max);
    const src = p.sourceId ? srcById.get(p.sourceId) : null;
    return {
      id: String(p.id),
      label: String(p.label || p.id),
      unit: String(p.unit || ""),
      baseline: Number(p.baseline),
      min: Number(p.min),
      max: Number(p.max),
      step: Number(p.step || 1),
      verifiedMin,
      verifiedMax,
      observedMin: verifiedMin,
      observedMax: verifiedMax,
      sourceId: p.sourceId || null,
      limitNote: p.limitNote || (src && src.limit) || "Exceeds verified pilot bounds.",
    };
  });

  const constants = { ...(rawModel.constants || {}) };

  let outputs = Array.isArray(rawModel.outputs)
    ? rawModel.outputs
    : Array.isArray(rawModel.derived)
      ? rawModel.derived
      : null;

  // Support Lab 13's unit-economics shorthand when outputs[] is omitted
  if (!outputs && levers.some((l) => l.id === "adoptionRate") && levers.some((l) => l.id === "qualityThreshold")) {
    outputs = [
      {
        id: "bounceRatePct",
        label: "Bounce-Back Rate",
        formula: "round(clamp(0.08 + max(0, 88 - qualityThreshold) * 0.016 - max(0, qualityThreshold - 88) * 0.005, 0.03, 0.45) * 100, 1)",
        format: "percent",
        decimals: 1
      },
      {
        id: "csatPct",
        label: "Rolling CSAT",
        formula: "round(clamp(91.4 - max(0, 88 - qualityThreshold) * 0.75 + max(0, qualityThreshold - 88) * 0.18 - churnShockPp * 1.4, 65.0, 96.0), 1)",
        format: "percent",
        decimals: 1,
        primary: true
      },
      {
        id: "totalChurnPp",
        label: "Total Churn Impact",
        formula: "round(max(0, 86 - qualityThreshold) * 0.18 + churnShockPp, 2)",
        format: "number",
        unit: "pp",
        decimals: 1
      },
      {
        id: "automatedTicketsMonthly",
        label: "Automated Tickets / Mo",
        formula: "round(monthlyTickets * (adoptionRate / 100))",
        format: "integer"
      },
      {
        id: "netMonthly",
        label: "Net Monthly Value",
        formula: "round(automatedTicketsMonthly * (humanCostPerTicket - aiCostPerTicket) - round(automatedTicketsMonthly * (bounceRatePct / 100)) * escalationCost - platformFixedMonthly - (totalChurnPp / 100) * portfolioArr / 12)",
        format: "usd_compact",
        unit: "/mo"
      },
      {
        id: "netAnnual",
        label: "Net Annual Value",
        formula: "round(netMonthly * 12)",
        format: "usd_compact",
        unit: "/yr",
        primary: true
      },
      {
        id: "paybackMonths",
        label: "Payback Period",
        formula: "netMonthly > 0 ? round(buildCostOneTime / netMonthly, 1) : null",
        format: "months",
        unit: " mo",
        nonFiniteLabel: "No payback",
        primary: true
      }
    ];
  }
  outputs = (outputs || []).map((o) => ({
    id: String(o.id),
    label: String(o.label || o.id),
    formula: o.formula,
    format: o.format || "number",
    unit: o.unit || "",
    decimals: o.decimals,
    primary: Boolean(o.primary),
    nonFiniteLabel: o.nonFiniteLabel,
    precisionBandPct: o.precisionBandPct,
  }));

  let killSwitches = Array.isArray(rawModel.killSwitches) ? rawModel.killSwitches : null;
  if (!killSwitches && constants.killSwitchCsat !== undefined) {
    killSwitches = [
      {
        id: "csat_floor",
        label: "CSAT Kill-Switch",
        metric: "csatPct",
        operator: "<",
        threshold: Number(constants.killSwitchCsat),
        unit: "%",
        severity: "abort",
        message: "Rolling CSAT falls below " + Number(constants.killSwitchCsat).toFixed(1) + "%; auto-route back to human queue."
      }
    ];
  }
  killSwitches = (killSwitches || []).map((ks, idx) => ({
    id: String(ks.id || "ks_" + (idx + 1)),
    label: String(ks.label || ks.metric || "Kill-Switch"),
    metric: String(ks.metric),
    operator: String(ks.operator || ks.op || "<"),
    threshold: Number(ks.threshold),
    unit: String(ks.unit || ""),
    sourceId: ks.sourceId || null,
    severity: ks.severity === "caution" ? "caution" : "abort",
    message: String(ks.message || (ks.label || ks.metric) + " breached threshold " + ks.threshold + (ks.unit || "")),
  }));

  const presets = Array.isArray(rawModel.presets)
    ? rawModel.presets.map((pr, idx) => ({
        id: String(pr.id || "preset_" + (idx + 1)),
        label: String(pr.label || pr.id || "Preset " + (idx + 1)),
        tag: String(pr.tag || ""),
        values: { ...(pr.values || {}) },
        ...(pr.expectedKillSwitch !== undefined ? { expectedKillSwitch: pr.expectedKillSwitch } : {}),
        ...(pr.killSwitchTripped !== undefined ? { killSwitchTripped: pr.killSwitchTripped } : {}),
      }))
    : [];

  return {
    version: rawModel.version || 1,
    label: rawModel.label || "Interactive Bounded Model",
    epistemicNotice:
      rawModel.epistemicNotice ||
      "Deterministic sensitivity model bounded by verified sources[].limit. Values outside pilot bounds automatically degrade precision.",
    constants,
    levers,
    parameters: levers,
    outputs,
    killSwitches,
    presets,
  };
}

function testKillSwitch(val, op, threshold) {
  if (val === null || val === undefined || !Number.isFinite(val)) return false;
  if (op === "<") return val < threshold;
  if (op === "<=") return val <= threshold;
  if (op === ">") return val > threshold;
  if (op === ">=") return val >= threshold;
  return false;
}

function evaluateModel(rawModel, rawParams, sources) {
  const model = normalizeInteractiveModel(rawModel, sources);
  if (!model) return null;

  const leverValues = {};
  for (const p of model.levers) {
    const rawVal = rawParams && rawParams[p.id] !== undefined ? Number(rawParams[p.id]) : p.baseline;
    const clamped = Math.max(p.min, Math.min(p.max, Number.isFinite(rawVal) ? rawVal : p.baseline));
    leverValues[p.id] = clamped;
  }

  const isBaseline = model.levers.every((p) => Math.abs(leverValues[p.id] - p.baseline) < 1e-6);

  const boundaryWarnings = [];
  const nearBoundaries = [];
  for (const p of model.levers) {
    const val = leverValues[p.id];
    const span = Math.max(0, p.verifiedMax - p.verifiedMin);
    const edgeMargin = Math.max(p.step, span * 0.08);
    if (val < p.verifiedMin - 1e-6 || val > p.verifiedMax + 1e-6) {
      boundaryWarnings.push({
        leverId: p.id,
        paramId: p.id,
        label: p.label,
        value: val,
        unit: p.unit,
        verifiedMin: p.verifiedMin,
        verifiedMax: p.verifiedMax,
        observedMin: p.verifiedMin,
        observedMax: p.verifiedMax,
        sourceId: p.sourceId,
        limitNote: p.limitNote,
        direction: val < p.verifiedMin ? "below" : "above",
      });
    } else if (!isBaseline && span > 0 && (val <= p.verifiedMin + edgeMargin || val >= p.verifiedMax - edgeMargin)) {
      nearBoundaries.push({
        leverId: p.id,
        paramId: p.id,
        label: p.label,
        value: val,
        unit: p.unit,
        verifiedMin: p.verifiedMin,
        verifiedMax: p.verifiedMax,
        sourceId: p.sourceId,
      });
    }
  }

  const scope = { ...model.constants, ...leverValues };
  const rawValues = {};
  for (const out of model.outputs) {
    const computed = evaluateFormula(out.formula, scope);
    const val = typeof computed === "number" && Number.isFinite(computed) ? computed : null;
    scope[out.id] = val === null ? 0 : val;
    rawValues[out.id] = val;
  }

  const inBounds = boundaryWarnings.length === 0;
  let epistemicState = "verified";
  let epistemicBadge = "Verified Baseline";
  let precisionMode = "exact";
  if (!isBaseline) {
    if (!inBounds) {
      epistemicState = "extrapolated";
      epistemicBadge = "Extrapolated — Outside Pilot Bounds";
      precisionMode = "degraded";
    } else {
      epistemicState = "in-bounds";
      epistemicBadge = "In-Bounds Modeled";
      precisionMode = "modeled";
    }
  }

  const degraded = !inBounds;
  const metrics = {};
  for (const out of model.outputs) {
    const val = rawValues[out.id];
    const exactDisplay = formatMetricExact(val, out);
    const deg = degraded ? formatMetricDegraded(val, out, boundaryWarnings.length) : null;
    metrics[out.id] = {
      id: out.id,
      label: out.label,
      value: val,
      unit: out.unit,
      format: out.format,
      primary: out.primary,
      exactDisplay,
      display: degraded ? deg.rangeDisplay : exactDisplay,
      approxDisplay: degraded ? deg.approxDisplay : exactDisplay,
      rangeDisplay: degraded ? deg.rangeDisplay : exactDisplay,
      degraded,
      low: degraded ? deg.low : val,
      high: degraded ? deg.high : val,
    };
  }

  const triggeredKillSwitches = [];
  for (const ks of model.killSwitches) {
    const actual = Object.prototype.hasOwnProperty.call(rawValues, ks.metric)
      ? rawValues[ks.metric]
      : leverValues[ks.metric];
    if (testKillSwitch(actual, ks.operator, ks.threshold)) {
      triggeredKillSwitches.push({
        ...ks,
        actualValue: actual,
      });
    }
  }
  const killSwitchTripped = triggeredKillSwitches.length > 0;
  const abortTriggered = triggeredKillSwitches.some((k) => k.severity === "abort");

  let verdictStatus = "go";
  let verdictText = "Verified Baseline — Operating within pilot evidence bounds and safety gates.";
  if (abortTriggered) {
    verdictStatus = "abort";
    verdictText = "KILL-SWITCH TRIPPED — " + triggeredKillSwitches[0].message;
  } else if (killSwitchTripped) {
    verdictStatus = "caution";
    verdictText = "GUARDRAIL CAUTION — " + triggeredKillSwitches[0].message;
  } else if (!inBounds) {
    verdictStatus = "caution";
    verdictText =
      "Extrapolated — Outside Pilot Bounds: precision degraded to approximate ranges; do not cite as measured facts.";
  } else if (!isBaseline) {
    verdictStatus = "go";
    verdictText = "In-Bounds Modeled — All levers remain inside verified sources[].limit bounds.";
  }

  return {
    modelLabel: model.label,
    levers: leverValues,
    params: leverValues,
    values: rawValues,
    metrics,
    isBaseline,
    inBounds,
    degraded,
    precisionMode,
    epistemicState,
    epistemicBadge,
    epistemicLabel: epistemicBadge,
    warningBanner: !inBounds
      ? "Extrapolated — Outside Pilot Bounds (" +
        boundaryWarnings.map((w) => w.label + " [" + (w.sourceId || "limit") + "]").join(", ") +
        ")"
      : null,
    verdictStatus,
    verdictText,
    killSwitchTripped,
    triggeredKillSwitches,
    boundaryWarnings,
    nearBoundaries,
  };
}
`.trim();
}

// Compile once for Node runtime so Node and browser share 100% identical logic (no drift possible).
const _nodeEngine = new Function(
  `${buildBrowserEngineSource()}\nreturn { evaluateFormula, normalizeInteractiveModel, evaluateModel, fmtUsdCompact };`,
)();

export const evaluateFormula = _nodeEngine.evaluateFormula;
export const normalizeInteractiveModel = _nodeEngine.normalizeInteractiveModel;
export const evaluateModel = _nodeEngine.evaluateModel;
export const evaluateSensitivity = _nodeEngine.evaluateModel;
export const fmtUsdCompact = _nodeEngine.fmtUsdCompact;
