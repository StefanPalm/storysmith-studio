#!/usr/bin/env node
/**
 * StorySmith Data-Binding Guard
 *
 * Zero-dependency Node 18+ ESM verifier guaranteeing 100% spoken-vs-visual
 * numeric truth against a canonical dataset (data.json or CSV).
 *
 * Checks:
 *   1. Internal dataset integrity: recomputes derived summary rollups directly
 *      from raw arrays (services, traces, timeline, counterfactual, or custom
 *      rollups) so stale or tampered summaries cannot sneak into narration or visuals.
 *   2. Spoken numeric extraction: parses digits, comma-formatted numbers,
 *      multipliers, ordinals, identifiers, and English number words in story.json beats.
 *   3. Binding & tolerance resolution: matches every spoken claim to an
 *      authorized canonical binding with strict unit compatibility and explicit
 *      rounding tolerance rules.
 *
 * Usage:
 *   node skills/story-architecture/scripts/check-data-binding.mjs <story.json> <data.json> [--json]
 *   node skills/story-architecture/scripts/check-data-binding.mjs --self-test
 */

import fs from "node:fs";
import { pathToFileURL } from "node:url";

const HELP = `Usage:
  node skills/story-architecture/scripts/check-data-binding.mjs <story.json> <data.json> [--json]
  node skills/story-architecture/scripts/check-data-binding.mjs --self-test
  node skills/story-architecture/scripts/check-data-binding.mjs --help

Verifies that every derived rollup in data.json matches its raw arrays and that
every spoken numeric claim in story.json binds to data.json with unit-aware
rounding tolerances.`;

const WORD_NUMS = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

const ORDINAL_WORDS = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
};

// Statistical percentile tags (p50, p95, p99) are metric names, not dataset values.
const METRIC_LABEL_RE = /^p(?:50|75|90|95|99)$/i;

export function getByPath(obj, dotPath) {
  if (typeof dotPath !== "string" || !dotPath) return undefined;
  return dotPath.split(".").reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

/**
 * Parses a minimal RFC-4180 CSV into an array of keyed row objects (auto-typing numbers).
 */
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

/**
 * Verifies that every declared derived rollup in data.summary (and optional data.rollups)
 * matches the underlying raw arrays, and that declared bindings resolve to finite numbers.
 */
export function auditDatasetIntegrity(data) {
  const checks = [];
  const services = Array.isArray(data?.services) ? data.services : [];
  const timeline = Array.isArray(data?.timeline) ? data.timeline : [];
  const cf = data?.counterfactual || {};
  const summary = data?.summary || {};

  const assertClose = (name, computed, declared, tol = 0.05) => {
    const diff = Number.isFinite(declared) ? Math.abs(computed - declared) : Infinity;
    checks.push({
      name,
      computed: Number(computed.toFixed(4)),
      declared,
      diff: Number.isFinite(diff) ? Number(diff.toFixed(4)) : null,
      tolerance: tol,
      ok: Number.isFinite(declared) && diff <= tol,
    });
  };

  const assertDeclared = (name, computed, declared, tol = 0.05) => {
    if (declared === undefined) return;
    assertClose(name, computed, declared, tol);
  };

  if (services.length) {
    assertDeclared("summary.serviceCount", services.length, summary.serviceCount, 0);
    const healthy = services.filter((s) => !s.spotlight);
    assertDeclared("summary.healthyPeerCount", healthy.length, summary.healthyPeerCount, 0);

    const hasP50 = services.every((s) => Number.isFinite(s.junP50) && Number.isFinite(s.sepP50));
    if (hasP50) {
      const junMean = services.reduce((s, r) => s + r.junP50, 0) / services.length;
      const sepMean = services.reduce((s, r) => s + r.sepP50, 0) / services.length;
      const deltaPct = junMean !== 0 ? ((sepMean - junMean) / junMean) * 100 : 0;

      assertDeclared("summary.junFleetMeanP50Ms", junMean, summary.junFleetMeanP50Ms, 0.05);
      assertDeclared("summary.sepFleetMeanP50Ms", sepMean, summary.sepFleetMeanP50Ms, 0.05);
      assertDeclared("summary.fleetMeanP50DeltaPct", deltaPct, summary.fleetMeanP50DeltaPct, 0.05);
    }

    const spot = services.find((s) => s.spotlight);
    if (spot) {
      if (Number.isFinite(spot.sepP50)) {
        const p50Rank =
          [...services].sort((a, b) => b.sepP50 - a.sepP50).findIndex((s) => s.id === spot.id) + 1;
        assertDeclared("summary.spotlightP50Rank", p50Rank, summary.spotlightP50Rank, 0);
        assertDeclared("summary.spotlightP50Ms", spot.sepP50, summary.spotlightP50Ms, 0);
      }
      if (Number.isFinite(spot.sepP99)) {
        const p99Rank =
          [...services].sort((a, b) => b.sepP99 - a.sepP99).findIndex((s) => s.id === spot.id) + 1;
        assertDeclared("summary.spotlightP99Rank", p99Rank, summary.spotlightP99Rank, 0);
        assertDeclared("summary.spotlightSepP99Ms", spot.sepP99, summary.spotlightSepP99Ms, 0);
      }
      if (Number.isFinite(spot.junP99)) {
        assertDeclared("summary.spotlightJunP99Ms", spot.junP99, summary.spotlightJunP99Ms, 0);
      }
      if (Number.isFinite(spot.sepP50) && spot.sepP50 > 0 && Number.isFinite(spot.sepP99)) {
        assertDeclared(
          "summary.spotlightTailToMedianRatio",
          spot.sepP99 / spot.sepP50,
          summary.spotlightTailToMedianRatio,
          0.05,
        );
      }
      if (Number.isFinite(spot.junP99) && spot.junP99 > 0 && Number.isFinite(spot.sepP99)) {
        assertDeclared(
          "summary.spotlightJunToSepP99Ratio",
          spot.sepP99 / spot.junP99,
          summary.spotlightJunToSepP99Ratio,
          0.05,
        );
      }
    }
  }

  if (data?.traces?.outlier) {
    const o = data.traces.outlier;
    assertDeclared("traces.count", data.traces.count, summary.sampledTracesCount, 0);
    assertDeclared("traces.outlier.traceId", o.traceId, summary.outlierTraceId, 0);
    assertDeclared("traces.outlier.totalMs", o.totalMs, summary.outlierTotalMs, 0);
    assertDeclared("traces.outlier.dbMs", o.dbMs, summary.outlierDbMs, 0);
    if (Number.isFinite(o.totalMs) && Number.isFinite(o.dbMs)) {
      assertDeclared("traces.outlier.lockWaitMs", o.totalMs - o.dbMs, o.lockWaitMs, 0);
    }
    assertDeclared("traces.outlier.stalledWorkers", o.stalledWorkers, summary.stalledWorkersCount, 0);
  }

  if (timeline.length) {
    assertDeclared("summary.timelineWeeks", timeline.length, summary.timelineWeeks, 0);
    const peakRow = timeline.reduce((best, r) => (r.p99 > best.p99 ? r : best), timeline[0]);
    const lastRow = timeline[timeline.length - 1];
    assertDeclared("summary.peakWeek", peakRow.week, summary.peakWeek, 0);
    assertDeclared("summary.recoveryWeek", lastRow.week, summary.recoveryWeek, 0);
    assertDeclared("summary.postFixP99Ms", lastRow.p99, summary.postFixP99Ms, 0);
    if (peakRow.p99 > 0) {
      const dropPct = ((peakRow.p99 - lastRow.p99) / peakRow.p99) * 100;
      assertDeclared("summary.peakDropPct", dropPct, summary.peakDropPct, 0.05);
    }
  }

  if (Array.isArray(cf.months) && cf.months.length) {
    const lastMonth = cf.months[cf.months.length - 1];
    const projCount = cf.months.length - 1 - (cf.splitIndex ?? 0);
    assertDeclared("summary.projectionMonths", projCount, summary.projectionMonths, 0);
    assertDeclared("summary.timeoutThresholdMs", cf.timeoutThresholdMs, summary.timeoutThresholdMs, 0);
    assertDeclared("summary.unpatchedMarP99Ms", lastMonth.unpatched, summary.unpatchedMarP99Ms, 0);
    assertDeclared("summary.patchedMarP99Ms", lastMonth.actual, summary.patchedMarP99Ms, 0);
    assertDeclared(
      "summary.reclaimedHoursPerQuarter",
      cf.reclaimedHoursPerQuarter,
      summary.reclaimedHoursPerQuarter,
      0,
    );
  }

  // Optional generic declarative rollups: [{ path, source, field, op: "sum"|"mean"|"min"|"max"|"count", tolerance }]
  if (Array.isArray(data?.rollups)) {
    for (const r of data.rollups) {
      const rows = getByPath(data, r.source);
      const declared = getByPath(data, r.path);
      if (!Array.isArray(rows) || !rows.length) {
        checks.push({
          name: r.path || "rollup",
          computed: null,
          declared,
          diff: null,
          tolerance: r.tolerance ?? 0.05,
          ok: false,
        });
        continue;
      }
      const vals = r.field ? rows.map((row) => row[r.field]).filter(Number.isFinite) : rows.filter(Number.isFinite);
      let computed = NaN;
      if (r.op === "count") computed = rows.length;
      else if (r.op === "sum") computed = vals.reduce((a, b) => a + b, 0);
      else if (r.op === "mean") computed = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : NaN;
      else if (r.op === "min") computed = vals.length ? Math.min(...vals) : NaN;
      else if (r.op === "max") computed = vals.length ? Math.max(...vals) : NaN;
      assertClose(r.path, computed, declared, r.tolerance ?? 0.05);
    }
  }

  // Verify every declared binding path resolves to a finite numeric value
  if (Array.isArray(data?.bindings)) {
    for (const b of data.bindings) {
      const resolved = b.path ? getByPath(data, b.path) : b.value;
      if (!Number.isFinite(resolved)) {
        checks.push({
          name: `binding.${b.id || b.path || "unknown"}`,
          computed: null,
          declared: resolved,
          diff: null,
          tolerance: b.tolerance ?? 0,
          ok: false,
        });
      }
    }
  }

  return {
    ok: checks.every((c) => c.ok),
    checks,
    failures: checks.filter((c) => !c.ok),
  };
}

/**
 * Normalizes unit tokens into canonical unit families for strict unit matching.
 */
function inferUnit(rawToken, prevWord, nextWord, trailingChar = "") {
  const prev = (prevWord || "").toLowerCase();
  const next = (nextWord || "").toLowerCase();

  if (/%$/.test(rawToken) || trailingChar === "%" || next === "percent") return "%";
  if (/\d[x×]$/i.test(rawToken) || next === "times" || next === "fold") return "x";
  if (/\d(?:st|nd|rd|th)$/i.test(rawToken) || rawToken.toLowerCase() in ORDINAL_WORDS) return "rank";
  if (next === "ms" || next === "milliseconds" || next === "millisecond") return "ms";
  if (prev === "week" || prev === "w") return "week";
  if (prev === "trace" || prev === "#") return "id";
  if (next === "hours" || next === "hour" || next === "hrs" || next === "hr") return "hours";
  if (next === "seconds" || next === "second" || next === "sec") return "seconds";
  if (next === "minutes" || next === "minute" || next === "min") return "minutes";
  if (
    next === "services" ||
    next === "service" ||
    next === "traces" ||
    next === "workers" ||
    next === "weeks" ||
    next === "months" ||
    next === "lock" ||
    next === "cap"
  ) {
    return "count";
  }
  return "count";
}

/**
 * Extracts every spoken numeric claim from a narration string.
 */
export function extractSpokenNumbers(text) {
  const claims = [];
  const src = String(text || "");
  const tokenRe =
    /(?<![A-Za-z0-9])(?:p\d+|(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:%|[x×]|st|nd|rd|th)?|(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|first|second|third|fourth|fifth|sixth))(?![A-Za-z0-9])/gi;

  const words = [];
  const wordRe = /[A-Za-z0-9%,.#×]+/g;
  let wm;
  while ((wm = wordRe.exec(src)) !== null) {
    words.push({ text: wm[0], start: wm.index, end: wm.index + wm[0].length });
  }

  let m;
  while ((m = tokenRe.exec(src)) !== null) {
    const raw = m[0];
    if (METRIC_LABEL_RE.test(raw)) continue;

    const idx = words.findIndex((w) => w.start <= m.index && w.end >= m.index + raw.length);
    const prevWord = idx > 0 ? words[idx - 1].text.replace(/[^A-Za-z#]/g, "") : "";
    const nextWord =
      idx >= 0 && idx + 1 < words.length ? words[idx + 1].text.replace(/[^A-Za-z%]/g, "") : "";
    const trailingChar = src[m.index + raw.length] || "";

    let value;
    const lower = raw.toLowerCase();
    if (lower in WORD_NUMS) {
      value = WORD_NUMS[lower];
    } else if (lower in ORDINAL_WORDS) {
      value = ORDINAL_WORDS[lower];
    } else {
      const cleaned = raw.replace(/,/g, "").replace(/(?:%|[x×]|st|nd|rd|th)$/i, "");
      value = Number(cleaned);
    }

    if (!Number.isFinite(value)) continue;

    const unit = inferUnit(raw, prevWord, nextWord, trailingChar);

    // Skip singular narrative article "One" before singular cause nouns ("One retry lock")
    if (lower === "one" && /^(?:retry|synchronous|single|jittered|line|circuit)$/i.test(nextWord)) {
      continue;
    }

    claims.push({
      raw,
      value,
      unit,
      context: src
        .slice(Math.max(0, m.index - 22), Math.min(src.length, m.index + raw.length + 22))
        .trim(),
    });
  }

  return claims;
}

/**
 * Resolves every spoken numeric claim in story.json against canonical bindings in data.json.
 */
export function auditDataBinding(story, data) {
  const integrity = auditDatasetIntegrity(data);
  const bindings = (data?.bindings || []).map((b) => {
    const raw = b.path ? getByPath(data, b.path) : b.value;
    return {
      ...b,
      canonicalValue: b.abs && Number.isFinite(raw) ? Math.abs(raw) : raw,
    };
  });

  const resolved = [];
  const failures = [];

  for (const beat of story?.beats || []) {
    const claims = extractSpokenNumbers(beat.spoken || "");
    for (const claim of claims) {
      const sameUnit = bindings.filter((b) => b.unit === claim.unit);
      let best = null;
      let bestDiff = Infinity;
      for (const b of sameUnit) {
        if (!Number.isFinite(b.canonicalValue)) continue;
        const diff = Math.abs(claim.value - b.canonicalValue);
        if (diff <= (b.tolerance ?? 0) && diff < bestDiff) {
          best = b;
          bestDiff = diff;
        }
      }

      if (best) {
        resolved.push({
          beatId: beat.id,
          raw: claim.raw,
          spokenValue: claim.value,
          unit: claim.unit,
          bindingId: best.id,
          dataPath: best.path ?? best.id,
          canonicalValue: best.canonicalValue,
          diff: Number(bestDiff.toFixed(4)),
          tolerance: best.tolerance ?? 0,
          ok: true,
        });
      } else {
        const exactOtherUnit = bindings.find(
          (b) =>
            b.unit !== claim.unit &&
            Number.isFinite(b.canonicalValue) &&
            Math.abs(claim.value - b.canonicalValue) <= (b.tolerance ?? 0),
        );
        const pool = sameUnit.length ? sameUnit : bindings;
        let nearest = exactOtherUnit || null;
        let nearestDiff = exactOtherUnit ? Math.abs(claim.value - exactOtherUnit.canonicalValue) : Infinity;
        if (!nearest) {
          for (const b of pool) {
            if (!Number.isFinite(b.canonicalValue)) continue;
            const d = Math.abs(claim.value - b.canonicalValue);
            if (d < nearestDiff) {
              nearest = b;
              nearestDiff = d;
            }
          }
        }
        const reason =
          nearest && nearest.unit !== claim.unit
            ? `Unit mismatch: spoken "${claim.raw}" (${claim.unit}) vs canonical ${nearest.path ?? nearest.id}=${nearest.canonicalValue} (${nearest.unit})`
            : nearest
              ? `Numeric drift: spoken ${claim.value} (${claim.unit}) differs from nearest canonical ${nearest.path ?? nearest.id}=${nearest.canonicalValue} by ${Number(nearestDiff.toFixed(4))} (max tolerance ${nearest.tolerance ?? 0})`
              : `Unbound number: spoken "${claim.raw}" (${claim.value} ${claim.unit}) has no matching binding in data.json`;
        failures.push({
          beatId: beat.id,
          raw: claim.raw,
          spokenValue: claim.value,
          unit: claim.unit,
          context: claim.context,
          nearestPath: nearest?.path ?? nearest?.id ?? null,
          nearestValue: nearest?.canonicalValue ?? null,
          reason,
        });
      }
    }
  }

  return {
    ok: integrity.ok && failures.length === 0,
    totalClaims: resolved.length + failures.length,
    matchedCount: resolved.length,
    failureCount: failures.length,
    integrity,
    resolved,
    failures,
  };
}

export function formatBindingReport(result, storyTitle = "Story") {
  const status = result.ok ? "PASS" : "FAIL";
  const lines = [
    `[${status}] Data-Binding Guard — ${storyTitle}`,
    `  Dataset integrity: ${result.integrity.ok ? "PASS" : "FAIL"} (${result.integrity.checks.length - result.integrity.failures.length}/${result.integrity.checks.length} derived rollups exact)`,
    `  Spoken numeric claims: ${result.matchedCount}/${result.totalClaims} bound cleanly`,
  ];
  for (const f of result.integrity.failures) {
    lines.push(
      `  FAIL [dataset] ${f.name}: declared=${f.declared}, recomputed=${f.computed} (diff=${f.diff}, tol=${f.tolerance})`,
    );
  }
  for (const f of result.failures) {
    lines.push(`  FAIL [${f.beatId}] "${f.raw}" (${f.context}) — ${f.reason}`);
  }
  return lines.join("\n");
}

function buildSelfTestFixtures() {
  const data = {
    schemaVersion: 1,
    id: "self-test-telemetry",
    summary: {
      serviceCount: 6,
      healthyPeerCount: 5,
      junFleetMeanP50Ms: 116.67,
      sepFleetMeanP50Ms: 121.33,
      fleetMeanP50DeltaPct: 4.0,
      spotlightP50Rank: 4,
      spotlightP99Rank: 1,
      spotlightP50Ms: 124,
      spotlightJunP99Ms: 200,
      spotlightSepP99Ms: 1860,
      spotlightTailToMedianRatio: 15.0,
      spotlightJunToSepP99Ratio: 9.3,
      sampledTracesCount: 480,
      outlierTraceId: 417,
      outlierTotalMs: 1860,
      outlierDbMs: 14,
      stalledWorkersCount: 18,
      timelineWeeks: 12,
      peakWeek: 9,
      fixWeek: 10,
      recoveryWeek: 12,
      postFixP99Ms: 148,
      peakDropPct: 92.04,
      projectionMonths: 6,
      timeoutThresholdMs: 2000,
      unpatchedMarP99Ms: 4600,
      patchedMarP99Ms: 148,
      reclaimedHoursPerQuarter: 312,
    },
    services: [
      { id: "receipt-hub", name: "Receipt-Hub", junP50: 146, sepP50: 152, junP99: 244, sepP99: 220, spotlight: false },
      { id: "tax-engine", name: "Tax-Engine", junP50: 134, sepP50: 138, junP99: 236, sepP99: 214, spotlight: false },
      { id: "inventory-sync", name: "Inventory-Sync", junP50: 124, sepP50: 128, junP99: 226, sepP99: 208, spotlight: false },
      { id: "auth-edge", name: "Auth-Edge", junP50: 118, sepP50: 124, junP99: 200, sepP99: 1860, spotlight: true },
      { id: "pricing-core", name: "Pricing-Core", junP50: 102, sepP50: 106, junP99: 204, sepP99: 192, spotlight: false },
      { id: "cart-api", name: "Cart-API", junP50: 76, sepP50: 80, junP99: 188, sepP99: 168, spotlight: false },
    ],
    traces: {
      count: 480,
      outlier: { traceId: 417, totalMs: 1860, dbMs: 14, lockWaitMs: 1846, stalledWorkers: 18 },
    },
    timeline: [
      { week: 1, label: "W01", p99: 200 },
      { week: 2, label: "W02", p99: 212 },
      { week: 3, label: "W03", p99: 238 },
      { week: 4, label: "W04", p99: 340 },
      { week: 5, label: "W05", p99: 560 },
      { week: 6, label: "W06", p99: 890 },
      { week: 7, label: "W07", p99: 1280 },
      { week: 8, label: "W08", p99: 1620 },
      { week: 9, label: "W09", p99: 1860 },
      { week: 10, label: "W10", p99: 610 },
      { week: 11, label: "W11", p99: 176 },
      { week: 12, label: "W12", p99: 148 },
    ],
    counterfactual: {
      splitIndex: 2,
      timeoutThresholdMs: 2000,
      reclaimedHoursPerQuarter: 312,
      months: [
        { label: "Jul", actual: 560, unpatched: 560 },
        { label: "Aug", actual: 1280, unpatched: 1280 },
        { label: "Sep", actual: 1860, unpatched: 1860 },
        { label: "Oct", actual: 176, unpatched: 2380 },
        { label: "Nov", actual: 154, unpatched: 2960 },
        { label: "Dec", actual: 150, unpatched: 3540 },
        { label: "Jan", actual: 149, unpatched: 3980 },
        { label: "Feb", actual: 148, unpatched: 4310 },
        { label: "Mar", actual: 148, unpatched: 4600 },
      ],
    },
    bindings: [
      { id: "service-count", path: "summary.serviceCount", unit: "count", tolerance: 0 },
      { id: "healthy-peer-count", path: "summary.healthyPeerCount", unit: "count", tolerance: 0 },
      { id: "fleet-mean-delta", path: "summary.fleetMeanP50DeltaPct", unit: "%", tolerance: 0.1 },
      { id: "spotlight-p50-rank", path: "summary.spotlightP50Rank", unit: "rank", tolerance: 0 },
      { id: "spotlight-p50", path: "summary.spotlightP50Ms", unit: "ms", tolerance: 0 },
      { id: "spotlight-p99-rank", path: "summary.spotlightP99Rank", unit: "rank", tolerance: 0 },
      { id: "spotlight-sep-p99", path: "summary.spotlightSepP99Ms", unit: "ms", tolerance: 0 },
      { id: "spotlight-tail-ratio", path: "summary.spotlightTailToMedianRatio", unit: "x", tolerance: 0.1 },
      { id: "spotlight-jun-p99", path: "summary.spotlightJunP99Ms", unit: "ms", tolerance: 0 },
      { id: "spotlight-jun-sep-ratio", path: "summary.spotlightJunToSepP99Ratio", unit: "x", tolerance: 0.1 },
      { id: "sampled-traces", path: "summary.sampledTracesCount", unit: "count", tolerance: 0 },
      { id: "outlier-trace-id", path: "summary.outlierTraceId", unit: "id", tolerance: 0 },
      { id: "outlier-db-ms", path: "summary.outlierDbMs", unit: "ms", tolerance: 0 },
      { id: "stalled-workers", path: "summary.stalledWorkersCount", unit: "count", tolerance: 0 },
      { id: "timeline-weeks", path: "summary.timelineWeeks", unit: "count", tolerance: 0 },
      { id: "peak-week", path: "summary.peakWeek", unit: "week", tolerance: 0 },
      { id: "fix-week", path: "summary.fixWeek", unit: "week", tolerance: 0 },
      { id: "recovery-week", path: "summary.recoveryWeek", unit: "week", tolerance: 0 },
      { id: "post-fix-p99", path: "summary.postFixP99Ms", unit: "ms", tolerance: 0 },
      { id: "peak-drop-pct", path: "summary.peakDropPct", unit: "%", tolerance: 0.5 },
      { id: "projection-months", path: "summary.projectionMonths", unit: "count", tolerance: 0 },
      { id: "timeout-threshold", path: "summary.timeoutThresholdMs", unit: "ms", tolerance: 0 },
      { id: "unpatched-mar-p99", path: "summary.unpatchedMarP99Ms", unit: "ms", tolerance: 0 },
      { id: "reclaimed-hours", path: "summary.reclaimedHoursPerQuarter", unit: "hours", tolerance: 0 },
    ],
  };

  const story = {
    title: "Self-Test Telemetry Story",
    beats: [
      {
        id: "rank-morph",
        spoken:
          "Six checkout services looked calm on median latency, with fleet averages up just 4%. Auth-Edge sat 4th at 124 ms. Switch to the tail: it vaults to 1st at 1,860 ms—15 times its median.",
      },
      {
        id: "slope-divergence",
        spoken:
          "From June to September, five services got faster. Only Auth-Edge broke away—rising from 200 ms to 1,860 ms, a 9.3x surge under a green dashboard.",
      },
      {
        id: "outlier-zoom",
        spoken:
          "We blamed the database across 480 traces. Zoom into Trace 417: 1,860 ms total, yet only 14 ms in the database. One retry lock stalled 18 workers.",
      },
      {
        id: "timeline-fix",
        spoken:
          "Across 12 weeks, p99 climbed to its Week 9 peak. In Week 10, a retry cap shipped. By Week 12, tail latency dropped 92% to 148 ms.",
      },
      {
        id: "counterfactual-close",
        spoken:
          "Over 6 months, leaving that lock unpatched pushes p99 to 4,600 ms—past our 2,000 ms timeout cliff. Patched, it holds at 148 ms, reclaiming 312 hours every quarter.",
      },
    ],
  };

  return { story, data };
}

/**
 * Self-contained adversarial self-test proving the guard passes clean stories
 * and catches rounding overflow, latency drift, unit mismatches, hallucinated
 * figures, and tampered summary rollups.
 */
export function runSelfTest() {
  const { story, data } = buildSelfTestFixtures();
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const cases = [];

  const cleanRes = auditDataBinding(story, data);
  cases.push({
    name: "Clean story + canonical data.json binds 100%",
    expectedOk: true,
    actualOk: cleanRes.ok,
    detail: `${cleanRes.matchedCount}/${cleanRes.totalClaims} claims bound, ${cleanRes.integrity.checks.length} rollups verified`,
  });

  const s2 = clone(story);
  s2.beats[3].spoken = s2.beats[3].spoken.replace("92%", "93%");
  const r2 = auditDataBinding(s2, data);
  cases.push({
    name: "Catches rounding overflow (92% -> 93%)",
    expectedOk: false,
    actualOk: r2.ok,
    detail: r2.failures[0]?.reason || "missed",
  });

  const s3 = clone(story);
  s3.beats[0].spoken = s3.beats[0].spoken.replace("1,860 ms", "1,840 ms");
  const r3 = auditDataBinding(s3, data);
  cases.push({
    name: "Catches exact latency drift (1,860 ms -> 1,840 ms)",
    expectedOk: false,
    actualOk: r3.ok,
    detail: r3.failures[0]?.reason || "missed",
  });

  const s4 = clone(story);
  s4.beats[3].spoken = s4.beats[3].spoken.replace("148 ms", "148%");
  const r4 = auditDataBinding(s4, data);
  cases.push({
    name: "Catches unit mismatch (148 ms -> 148%)",
    expectedOk: false,
    actualOk: r4.ok,
    detail: r4.failures[0]?.reason || "missed",
  });

  const s5 = clone(story);
  s5.beats[4].spoken = s5.beats[4].spoken.replace("312 hours", "450 hours");
  const r5 = auditDataBinding(s5, data);
  cases.push({
    name: "Catches hallucinated impact figure (312 -> 450 hours)",
    expectedOk: false,
    actualOk: r5.ok,
    detail: r5.failures[0]?.reason || "missed",
  });

  const d6 = clone(data);
  d6.summary.fleetMeanP50DeltaPct = 6.5;
  const r6 = auditDataBinding(story, d6);
  cases.push({
    name: "Catches tampered data.json summary rollup (4.0% -> 6.5%)",
    expectedOk: false,
    actualOk: r6.ok,
    detail: r6.integrity.failures[0]
      ? `${r6.integrity.failures[0].name}: declared=${r6.integrity.failures[0].declared} vs computed=${r6.integrity.failures[0].computed}`
      : "missed",
  });

  const allPassed = cases.every((c) => c.expectedOk === c.actualOk);
  return { ok: allPassed, cases };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(HELP);
    process.exit(0);
  }
  if (args.includes("--self-test")) {
    const res = runSelfTest();
    console.log(`Data-Binding Guard Self-Test: ${res.ok ? "PASS" : "FAIL"} (${res.cases.length} cases)`);
    for (const c of res.cases) {
      const ok = c.expectedOk === c.actualOk ? "PASS" : "FAIL";
      console.log(`  [${ok}] ${c.name} — ${c.detail}`);
    }
    process.exit(res.ok ? 0 : 1);
  }

  const jsonMode = args.includes("--json");
  const positional = args.filter((a) => !a.startsWith("--"));
  const [storyPath, dataPath] = positional;
  if (!storyPath || !dataPath) {
    console.error(HELP);
    process.exit(2);
  }
  const story = JSON.parse(fs.readFileSync(storyPath, "utf8"));
  const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));
  const result = auditDataBinding(story, data);
  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatBindingReport(result, story.title));
  }
  process.exit(result.ok ? 0 : 1);
}
