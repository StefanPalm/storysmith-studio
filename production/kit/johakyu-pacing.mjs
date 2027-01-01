#!/usr/bin/env node
/**
 * Jo-Ha-Kyū (序破急) Pacing & Selective "Signal-in-the-Void" Ma (間) Engine
 * for StorySmith Studio.
 *
 * Zero-dependency Node ESM module & CLI (`npm run cinema:pacing`) that transforms
 * a StorySmith beat plan (and optional preview/voice.py timing.json) into:
 *   1. A three-phase Jo-Ha-Kyū macro rhythm calibrated to StorySmith's calm Kokoro narrator
 *      band (0.78-0.88 speed, never > 0.90 by default):
 *        - Jo  (序): Unhurried orientation (~25-30% share, speed 0.78-0.82, gap 0.38-0.45s, pause 0.55-0.75s)
 *        - Ha  (破): Progressive development & complication (~45-50% share, speed 0.83-0.88, gap 0.28-0.36s, pause 0.35-0.50s; breath/quiet/dialogue/pivot beats decelerate back to calm Jo range)
 *        - Kyū (急): Decisive convergence & synthesis (~20-25% share, speed 0.78-0.83, gap 0.35-0.45s, earned Ma -> quiet landing)
 *   2. Selective "Signal-in-the-Void" Ma budget (`maBudget`, default 2, hard cap 1-2 earned
 *      turning points per story) so empty-space silence lands with authority instead of
 *      becoming a repetitive gimmick.
 *   3. Layout/rhythm anti-monotony variety checker flagging runs of >= 3 consecutive beats
 *      sharing the same spatial template, density tier, or pacing pattern.
 *   4. Hard silence-engineering & calm-narration guardrails:
 *        - Visual Ma ceiling:     1.3-1.6s (requires living visual micro-drift metadata)
 *        - Audio-only Ma ceiling: 0.9-1.2s (for deliver-audio.mjs / podcast rooms)
 *        - Soft harmonic / room-tone decay floor (~ -42 to -36 dBFS); never digital mute (-120 dBFS)
 *        - Mandatory two-pass linear normalization (`--linear-loudnorm`) so AGC never pumps Ma
 *        - Rushed-narration guardrail: flags speech speed > 0.92, sentence gap < 0.22s,
 *          zero inter-beat pause in johakyu mode, or measured WPM > 165 WPM
 *
 * Usage:
 *   node production/kit/johakyu-pacing.mjs --help
 *   node production/kit/johakyu-pacing.mjs --self-test
 *   node production/kit/johakyu-pacing.mjs --plan story.json --out timeline.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LOUDNORM_SPEC = Object.freeze({
  mode: "linear-two-pass",
  targetLufs: -16.0,
  targetTp: -1.5,
  lra: 7.0,
  foleyFlag: "--linear-loudnorm",
  rationale:
    "Two-pass linear loudnorm applies a single constant gain so Ma silences retain authentic -42..-36 dBFS harmonic room-tone decay instead of being pumped upward by dynamic AGC.",
});

export const MA_SILENCE_LIMITS = Object.freeze({
  visual: Object.freeze({
    minSec: 1.3,
    maxSec: 1.6,
    defaultSec: 1.45,
    deadAirCliffSec: 2.4,
    requiresVisualDrift: true,
  }),
  audioOnly: Object.freeze({
    minSec: 0.9,
    maxSec: 1.2,
    defaultSec: 1.05,
    deadAirCliffSec: 1.8,
    requiresVisualDrift: false,
  }),
});

export const ROOM_TONE_FLOOR_DBFS = Object.freeze({
  minDbfs: -42.0,
  maxDbfs: -36.0,
  defaultDbfs: -39.0,
  digitalMuteCliffDbfs: -90.0,
});

export const DEFAULT_MA_BUDGET = 2;
export const MAX_MA_BUDGET = 2;
export const MAX_CONSECUTIVE_RUN = 2;

export const CALM_NARRATION_LIMITS = Object.freeze({
  defaultSpeedBand: Object.freeze([0.78, 0.88]),
  defaultMaxSpeed: 0.9,
  maxSpeedCeiling: 0.92,
  minSentenceGapSec: 0.26,
  crushedGapFloorSec: 0.22,
  minInterBeatPauseSec: 0.35,
  maxMeasuredWpm: 165,
});

export const SPATIAL_TEMPLATES = Object.freeze([
  "asymmetric_void_left",
  "horizon_anchor",
  "focal_monolith",
  "diagonal_tension",
  "asymmetric_void_right",
  "signal_in_void",
  "quiet_landing",
]);

export const MOVEMENTS = Object.freeze({
  JO: Object.freeze({
    id: "JO",
    kanji: "序",
    label: "Jo — Unhurried Orientation",
    targetShare: 0.27,
    speedRange: [0.78, 0.82],
    gapRangeSec: [0.38, 0.45],
    pauseRangeSec: [0.55, 0.75],
    targetOpenCanvas: [0.58, 0.66],
    motionEnergy: 0.26,
    visualDensity: 0.32,
    description: "Unhurried, grounded entrance with generous Liúbái breathing space.",
  }),
  HA: Object.freeze({
    id: "HA",
    kanji: "破",
    label: "Ha — Progressive Development & Complication",
    targetShare: 0.48,
    speedRange: [0.83, 0.88],
    gapRangeSec: [0.28, 0.36],
    pauseRangeSec: [0.35, 0.5],
    targetOpenCanvas: [0.46, 0.56],
    motionEnergy: 0.72,
    visualDensity: 0.54,
    description: "Gently lifted forward momentum, calm human cadence, varied spatial rhythm.",
  }),
  KYU: Object.freeze({
    id: "KYU",
    kanji: "急",
    label: "Kyū — Decisive Convergence, Selective Ma & Synthesis",
    targetShare: 0.25,
    speedRange: [0.78, 0.83],
    gapRangeSec: [0.35, 0.45],
    pauseRangeSec: [0.55, 0.85],
    targetOpenCanvas: [0.58, 0.68],
    motionEnergy: 0.44,
    visualDensity: 0.3,
    description: "Grounded convergence into selective Signal-in-the-Void Ma and quiet landing.",
  }),
});

export const HELP = `node production/kit/johakyu-pacing.mjs [options]

Compiles a StorySmith beat plan into a Jo-Ha-Kyū (序破急) pacing timeline with
selective "Signal-in-the-Void" Ma (間) silence windows, anti-monotony variety
checks, living visual micro-drift metadata, and foley.py --linear-loudnorm cues.

Options:
  --plan <story.json>        Input story or beat plan JSON (positional also accepted)
  --timing <timing.json>     Optional preview/voice.py timing.json to lock exact timestamps
  --mode <johakyu|uniform>   Pacing profile (default: johakyu)
  --medium <visual|audio-only>
                             Delivery room: visual (Ma 1.3-1.6s + living micro-drift) or
                             audio-only (Ma 0.9-1.2s for podcast/deliver-audio.mjs)
  --ma-duration <sec>        Target Ma pause duration (visual: 1.3-1.6s, audio-only: 0.9-1.2s)
  --ma-budget <1|2>          Max earned Signal-in-the-Void Ma turning points (default: 2, max: 2)
  --ma-beat <id|index>       Explicit Ma anchor beat(s) (repeatable or comma-separated)
  --fps <number>             Timeline frame rate (default: 30)
  --out <timeline.json>      Output compiled timeline JSON (prints JSON to stdout if omitted)
  --story-out <story.json>   Optional voice-ready story.json with per-beat speed/pause applied
  --cues-out <cues.json>     Optional foley.py / score-presets.py acoustic decay cues JSON
  --strict                   Exit with code 1 if Ma budget, Ma silence, variety, or narration pacing audits fail
  --self-test                Run deterministic built-in verification suite
  --help, -h                 Show this help`;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function countWords(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function normalizeMedium(medium = "visual") {
  const m = String(medium || "visual").trim().toLowerCase();
  if (m === "audio-only" || m === "audio_only" || m === "audioonly" || m === "audio") {
    return "audioOnly";
  }
  if (m === "visual" || m === "video" || m === "film") {
    return "visual";
  }
  throw new Error(`Invalid medium "${medium}". Expected "visual" or "audio-only".`);
}

export function classifyDensityTier(visualDensity) {
  const d = Number(visualDensity);
  if (!Number.isFinite(d)) return "balanced";
  if (d < 0.36) return "sparse";
  if (d <= 0.56) return "balanced";
  return "dense";
}

const QUIET_BREATH_ROLES = new Set(["breath", "quiet", "quiet_breath", "dialogue", "intimate"]);
const PIVOT_ROLES = new Set(["pivot"]);

function classifyBeatRole(beat) {
  const role = String(beat?.role || "").trim().toLowerCase();
  if (QUIET_BREATH_ROLES.has(role)) return "breath";
  if (PIVOT_ROLES.has(role)) return "pivot";
  return role || null;
}

function derivePacingPattern(beat) {
  if (beat.pacingPattern) return String(beat.pacingPattern);
  const speed = Number(beat.speed ?? 0.82);
  const pause = Number(beat.pause ?? 0.45);
  const speedBand =
    speed <= 0.805 ? "calm" : speed <= 0.845 ? "steady" : speed <= 0.9 ? "lifted" : "brisk";
  const pauseBand =
    pause >= 0.9 ? "ma_hold" : pause >= 0.52 ? "breath" : pause >= 0.41 ? "measured" : "tight";
  return `${speedBand}:${pauseBand}`;
}

function deriveSpatialTemplate(beat, movement, idx, isMaAnchor, isFinalLanding) {
  if (beat.layoutTemplate) return String(beat.layoutTemplate);
  if (beat.spatialTemplate) return String(beat.spatialTemplate);
  if (beat.template) return String(beat.template);
  if (isMaAnchor) return "signal_in_void";
  if (isFinalLanding) return "quiet_landing";
  if (movement === "JO") {
    return idx % 2 === 0 ? "asymmetric_void_left" : "horizon_anchor";
  }
  if (movement === "HA") {
    const haCycle = ["focal_monolith", "diagonal_tension", "asymmetric_void_right", "horizon_anchor"];
    return haCycle[idx % haCycle.length];
  }
  return idx % 2 === 0 ? "asymmetric_void_right" : "focal_monolith";
}

/**
 * Partition beats into Jo (~25-30%), Ha (~45-50%), and Kyū (~20-25%) movements.
 */
export function assignMovements(beats) {
  const n = beats.length;
  if (n < 3) {
    throw new Error("Jo-Ha-Kyū pacing requires at least 3 beats.");
  }

  const words = beats.map((b) => Math.max(1, countWords(b.spoken || b.text || "")));
  const totalWords = words.reduce((a, b) => a + b, 0);

  const assigned = [];
  let cumWords = 0;

  for (let i = 0; i < n; i++) {
    const raw = beats[i];
    if (raw.movement && ["JO", "HA", "KYU"].includes(String(raw.movement).toUpperCase())) {
      assigned.push(String(raw.movement).toUpperCase());
      cumWords += words[i];
      continue;
    }

    const midFraction = (cumWords + words[i] * 0.5) / totalWords;
    cumWords += words[i];

    if (i === 0 || (midFraction <= 0.25 && i < n - 2)) {
      assigned.push("JO");
    } else if (i === n - 1 || (midFraction >= 0.74 && i >= n - 2)) {
      assigned.push("KYU");
    } else {
      assigned.push("HA");
    }
  }

  // Guarantee all 3 movements are represented for n >= 3
  assigned[0] = "JO";
  assigned[n - 1] = "KYU";
  if (!assigned.includes("HA")) {
    assigned[Math.max(1, Math.floor(n / 2))] = "HA";
  }
  return assigned;
}

/**
 * Evaluate whether a silence interval reads as earned Resonant Ma vs. Dead Air / Buffering.
 * Enforces Lab 19's hard silence-engineering guardrails:
 *   - Visual ceiling:     1.3-1.6s + living visual micro-drift metadata
 *   - Audio-only ceiling: 0.9-1.2s
 *   - Room-tone decay floor: ~ -42 to -36 dBFS (never -120 dBFS hard digital mute)
 *   - Linear two-pass loudnorm (`--linear-loudnorm`) required
 */
export function auditMaSilence({
  durationSec,
  medium = "visual",
  hasAcousticDecay = true,
  roomToneDbfs = ROOM_TONE_FLOOR_DBFS.defaultDbfs,
  linearLoudnorm = true,
  hasVisualDrift = true,
  precededByInsight = true,
}) {
  const normMedium = normalizeMedium(medium);
  const limits = MA_SILENCE_LIMITS[normMedium];
  const issues = [];
  let score = 100;
  let hardDigitalMute = false;

  if (durationSec < limits.minSec) {
    const deficit = limits.minSec - durationSec;
    score -= deficit > 0.3 ? 35 : 18;
    issues.push({
      code: "MA_TOO_BRIEF",
      message: `Silence (${durationSec.toFixed(2)}s) sits below the ${normMedium === "visual" ? "visual" : "audio-only"} Ma floor (${limits.minSec.toFixed(1)}-${limits.maxSec.toFixed(1)}s).`,
    });
  } else if (durationSec > limits.deadAirCliffSec) {
    score -= 42;
    issues.push({
      code: "DEAD_AIR_CLIFF",
      message: `Silence (${durationSec.toFixed(2)}s) exceeds the ${limits.deadAirCliffSec.toFixed(1)}s dead-air cliff for ${normMedium === "visual" ? "visual" : "audio-only"} delivery; listeners suspect buffering or audio dropout.`,
    });
  } else if (durationSec > limits.maxSec) {
    score -= 22;
    issues.push({
      code: "MA_EXCEEDS_CEILING",
      message: `Silence (${durationSec.toFixed(2)}s) exceeds the ${normMedium === "visual" ? "visual" : "audio-only"} Ma ceiling (${limits.minSec.toFixed(1)}-${limits.maxSec.toFixed(1)}s).`,
    });
  }

  if (!hasAcousticDecay) {
    score -= 35;
    hardDigitalMute = true;
    issues.push({
      code: "NO_ACOUSTIC_DECAY",
      message: "Hard digital silence without harmonic/room-tone decay triggers perceived audio glitch.",
    });
  }

  if (roomToneDbfs <= ROOM_TONE_FLOOR_DBFS.digitalMuteCliffDbfs) {
    score -= 45;
    hardDigitalMute = true;
    issues.push({
      code: "HARD_DIGITAL_MUTE",
      message: `Room tone (${roomToneDbfs} dBFS) hits a hard digital mute cliff (<= ${ROOM_TONE_FLOOR_DBFS.digitalMuteCliffDbfs} dBFS). Maintain a warm harmonic/room-tone floor of ${ROOM_TONE_FLOOR_DBFS.minDbfs} to ${ROOM_TONE_FLOOR_DBFS.maxDbfs} dBFS.`,
    });
  } else if (roomToneDbfs < ROOM_TONE_FLOOR_DBFS.minDbfs) {
    score -= 16;
    issues.push({
      code: "ROOM_TONE_TOO_LOW",
      message: `Room tone (${roomToneDbfs} dBFS) drops below the recommended presence floor (${ROOM_TONE_FLOOR_DBFS.minDbfs} to ${ROOM_TONE_FLOOR_DBFS.maxDbfs} dBFS).`,
    });
  } else if (roomToneDbfs > ROOM_TONE_FLOOR_DBFS.maxDbfs) {
    score -= 16;
    issues.push({
      code: "ROOM_TONE_TOO_LOUD",
      message: `Bed floor (${roomToneDbfs} dBFS) rises above ${ROOM_TONE_FLOOR_DBFS.maxDbfs} dBFS and masks the felt stillness of Ma.`,
    });
  }

  if (!linearLoudnorm) {
    score -= 26;
    issues.push({
      code: "LINEAR_LOUDNORM_REQUIRED",
      message: "Dynamic loudnorm (AGC) enabled: will pump room-tone upward during Ma, erasing quiet gravity. Enforce --linear-loudnorm.",
    });
  }

  if (limits.requiresVisualDrift && !hasVisualDrift) {
    score -= 28;
    issues.push({
      code: "MISSING_VISUAL_MICRO_DRIFT",
      message: "Static frozen frame during visual Ma reads as stalled playback; supply living visual micro-drift metadata (0.3-0.5%/s inhale or ambient drift).",
    });
  }

  if (!precededByInsight) {
    score -= 15;
    issues.push({
      code: "UNEARNED_MA_PLACEMENT",
      message: "Ma pause should follow an earned reveal, turning point, or convergence insight.",
    });
  }

  score = clamp(Math.round(score), 0, 100);
  if (hardDigitalMute && score >= 55) {
    score = 45;
  }

  const verdict =
    !hardDigitalMute && score >= 80 && issues.length === 0
      ? "RESONANT_MA"
      : !hardDigitalMute && score >= 60
        ? "BORDERLINE_PAUSE"
        : "DEAD_AIR_RISK";

  return {
    verdict,
    score,
    medium: normMedium === "audioOnly" ? "audio-only" : "visual",
    ceilingSec: [limits.minSec, limits.maxSec],
    durationSec: round3(durationSec),
    hasAcousticDecay,
    roomToneDbfs,
    roomToneTargetDbfs: [ROOM_TONE_FLOOR_DBFS.minDbfs, ROOM_TONE_FLOOR_DBFS.maxDbfs],
    linearLoudnorm,
    hasVisualDrift: limits.requiresVisualDrift ? Boolean(hasVisualDrift) : null,
    hardDigitalMute,
    issues,
  };
}

/**
 * Audit Ma ("Signal-in-the-Void") selectivity budget.
 * Caps dedicated Ma turning-point beats to 1-2 per story (default maxMaBeats = 2)
 * so empty-space reveals hit hard instead of repeating every beat.
 */
export function auditMaBudget(beats, opts = {}) {
  const maxMaBeats = clamp(Math.floor(Number(opts.maxMaBeats ?? DEFAULT_MA_BUDGET)), 1, MAX_MA_BUDGET);
  const medium = normalizeMedium(opts.medium || "visual");
  const maThresholdSec = MA_SILENCE_LIMITS[medium].minSec;
  const list = Array.isArray(beats) ? beats : [];

  const marked = [];
  list.forEach((b, idx) => {
    const isLast = idx === list.length - 1;
    const explicit = b?.isMaAnchor === true || b?.maAfter === true;
    const longInteriorPause = !isLast && Number(b?.pause ?? 0) >= maThresholdSec;
    if (explicit || longInteriorPause) {
      marked.push({
        index: idx,
        id: b?.id || `beat-${idx + 1}`,
        reason: explicit ? "explicit_ma_anchor" : "ma_duration_pause",
      });
    }
  });

  const issues = [];
  const overBudget = marked.length > maxMaBeats;
  const missingMa = opts.requireAtLeastOne !== false && marked.length === 0;

  if (overBudget) {
    issues.push({
      code: "MA_OVERUSE",
      severity: "error",
      count: marked.length,
      maxMaBeats,
      beatIds: marked.map((m) => m.id),
      message: `Signal-in-the-Void Ma budget exceeded: ${marked.length} Ma beats found (max ${maxMaBeats}). Reserve empty-space silence for 1-2 earned turning points so the reveal hits hard.`,
    });
  }
  if (missingMa) {
    issues.push({
      code: "MA_MISSING",
      severity: "warning",
      count: 0,
      maxMaBeats,
      beatIds: [],
      message: "No Signal-in-the-Void Ma turning-point beat scheduled; reserve 1-2 earned turning points for resonant stillness.",
    });
  }

  return {
    passed: !overBudget && !missingMa,
    overBudget,
    missingMa,
    maxMaBeats,
    count: marked.length,
    maBeats: marked,
    issues,
  };
}

/**
 * Audit layout & rhythm variety across consecutive beats.
 * Flags runs of >= 3 consecutive beats sharing the exact same spatial template,
 * density tier, or pacing pattern so Jo -> Ha -> Kyū breathes visually and rhythmically.
 */
export function auditVariety(beats, opts = {}) {
  const maxConsecutiveRun = Math.max(1, Math.floor(Number(opts.maxConsecutiveRun ?? MAX_CONSECUTIVE_RUN)));
  const list = Array.isArray(beats) ? beats : [];
  const violations = [];

  const checkDimension = (dimension, code, extractor) => {
    if (list.length <= maxConsecutiveRun) return;
    let runStart = 0;
    let prevVal = extractor(list[0], 0);

    for (let i = 1; i <= list.length; i++) {
      const val = i < list.length ? extractor(list[i], i) : null;
      if (i < list.length && val !== null && val === prevVal) {
        continue;
      }
      const runLength = i - runStart;
      if (prevVal !== null && runLength > maxConsecutiveRun) {
        const beatIds = list.slice(runStart, i).map((b, k) => b?.id || `beat-${runStart + k + 1}`);
        violations.push({
          code,
          dimension,
          value: prevVal,
          runLength,
          maxAllowedRun: maxConsecutiveRun,
          startIndex: runStart,
          endIndex: i - 1,
          beatIds,
          message: `Monotony detected: ${runLength} consecutive beats (${beatIds.join(" -> ")}) share the same ${dimension} ("${prevVal}"). Vary layout, density, or cadence so Signal-in-the-Void turning points stand out.`,
        });
      }
      runStart = i;
      prevVal = val;
    }
  };

  checkDimension("spatial template", "SPATIAL_TEMPLATE_RUN", (b) => {
    const t = b?.layoutTemplate || b?.spatialTemplate || b?.template || b?.shotScale || null;
    return t ? String(t) : null;
  });

  checkDimension("density tier", "DENSITY_TIER_RUN", (b) => {
    if (b?.densityTier) return String(b.densityTier);
    if (b?.visualDensity !== undefined && b?.visualDensity !== null) {
      return classifyDensityTier(b.visualDensity);
    }
    return null;
  });

  checkDimension("pacing pattern", "PACING_PATTERN_RUN", (b) => derivePacingPattern(b));

  const uniqueTemplates = new Set(
    list
      .map((b) => b?.layoutTemplate || b?.spatialTemplate || b?.template || b?.shotScale)
      .filter(Boolean),
  );
  const uniqueDensities = new Set(
    list
      .map((b) => b?.densityTier || (b?.visualDensity != null ? classifyDensityTier(b.visualDensity) : null))
      .filter(Boolean),
  );
  const uniquePacingPatterns = new Set(list.map((b) => derivePacingPattern(b)));

  return {
    passed: violations.length === 0,
    maxConsecutiveRun,
    violationCount: violations.length,
    uniqueSpatialTemplates: uniqueTemplates.size,
    uniqueDensityTiers: uniqueDensities.size,
    uniquePacingPatterns: uniquePacingPatterns.size,
    violations,
  };
}

/**
 * Audit compiled or supplied beats against StorySmith's calm-narrator guardrails
 * so v4 films never silently slip back into stressed, auctioneer pacing.
 * Flags:
 *   - speech speed > maxSpeed (default 0.92)
 *   - sentence gap < minGapSec (default 0.22s)
 *   - measured/realized WPM > maxWpm (default 165 WPM)
 *   - zero inter-beat pause (pause <= 0) when disallowZeroPause is enabled
 */
export function auditNarrationPacing(beats, opts = {}) {
  const maxSpeed = Number(opts.maxSpeed ?? CALM_NARRATION_LIMITS.maxSpeedCeiling);
  const minGapSec = Number(opts.minGapSec ?? CALM_NARRATION_LIMITS.crushedGapFloorSec);
  const maxWpm = Number(opts.maxWpm ?? CALM_NARRATION_LIMITS.maxMeasuredWpm);
  const disallowZeroPause = opts.disallowZeroPause !== false;
  const list = Array.isArray(beats) ? beats : [];
  const violations = [];
  const speeds = [];
  const gaps = [];
  const wpms = [];

  list.forEach((b, idx) => {
    const beatId = b?.id || `beat-${idx + 1}`;

    if (b?.speed !== undefined && b?.speed !== null && Number.isFinite(Number(b.speed))) {
      const sp = Number(b.speed);
      speeds.push(sp);
      if (sp > maxSpeed) {
        violations.push({
          code: "RUSHED_SPEECH_SPEED",
          severity: "error",
          beatId,
          index: idx,
          value: round3(sp),
          limit: maxSpeed,
          message: `Beat "${beatId}" speech speed (${sp.toFixed(2)}) exceeds calm Kokoro ceiling (${maxSpeed.toFixed(2)}). Stay inside the 0.78-0.88 calm narrator band.`,
        });
      }
    }

    if (b?.gap !== undefined && b?.gap !== null && Number.isFinite(Number(b.gap))) {
      const gp = Number(b.gap);
      gaps.push(gp);
      if (gp < minGapSec) {
        violations.push({
          code: "CRUSHED_SENTENCE_GAP",
          severity: "error",
          beatId,
          index: idx,
          value: round3(gp),
          limit: minGapSec,
          message: `Beat "${beatId}" sentence gap (${gp.toFixed(2)}s) drops below natural breathing floor (${minGapSec.toFixed(2)}s).`,
        });
      }
    }

    const wpmRaw = b?.measuredWpm ?? b?.realizedWpm ?? b?.wpm;
    if (wpmRaw !== undefined && wpmRaw !== null && Number.isFinite(Number(wpmRaw))) {
      const wpm = Number(wpmRaw);
      wpms.push(wpm);
      if (wpm > maxWpm) {
        violations.push({
          code: "RUSHED_MEASURED_WPM",
          severity: "error",
          beatId,
          index: idx,
          value: Math.round(wpm),
          limit: maxWpm,
          message: `Beat "${beatId}" measured speaking rate (${Math.round(wpm)} WPM) exceeds calm narration ceiling (${maxWpm} WPM).`,
        });
      }
    }

    if (
      disallowZeroPause &&
      b?.pause !== undefined &&
      b?.pause !== null &&
      Number.isFinite(Number(b.pause)) &&
      Number(b.pause) <= 0
    ) {
      violations.push({
        code: "ZERO_INTER_BEAT_PAUSE",
        severity: "error",
        beatId,
        index: idx,
        value: round3(Number(b.pause)),
        limit: CALM_NARRATION_LIMITS.minInterBeatPauseSec,
        message: `Beat "${beatId}" sets inter-beat pause to ${Number(b.pause).toFixed(2)}s; keep real breathing room (>= ${CALM_NARRATION_LIMITS.minInterBeatPauseSec.toFixed(2)}s) between distinct beats.`,
      });
    }
  });

  return {
    passed: violations.length === 0,
    violationCount: violations.length,
    limits: {
      maxSpeed,
      minGapSec,
      maxWpm,
    },
    maxObservedSpeed: speeds.length ? round3(Math.max(...speeds)) : null,
    minObservedGapSec: gaps.length ? round3(Math.min(...gaps)) : null,
    maxObservedWpm: wpms.length ? Math.round(Math.max(...wpms)) : null,
    violations,
  };
}

function resolveRequestedMaIndices(rawBeats, movements, opts, minMaSec = 1.3) {
  const n = rawBeats.length;
  const maxIdx = n - 2; // Ma sits between an interior/penultimate beat and the following landing beat
  const requested = [];

  const pushUnique = (idx) => {
    if (Number.isInteger(idx) && idx >= 0 && idx <= maxIdx && !requested.includes(idx)) {
      requested.push(idx);
    }
  };

  // 1. Explicit CLI/API opts.maBeats or opts.maBeat
  const explicitList = [];
  if (Array.isArray(opts.maBeats)) {
    explicitList.push(...opts.maBeats);
  }
  if (opts.maBeat !== undefined && opts.maBeat !== null) {
    if (Array.isArray(opts.maBeat)) explicitList.push(...opts.maBeat);
    else if (typeof opts.maBeat === "string" && opts.maBeat.includes(",")) {
      explicitList.push(...opts.maBeat.split(",").map((s) => s.trim()).filter(Boolean));
    } else {
      explicitList.push(opts.maBeat);
    }
  }

  for (const ref of explicitList) {
    const byId = rawBeats.findIndex((b) => b.id === ref);
    if (byId >= 0) {
      pushUnique(Math.min(byId, maxIdx));
    } else if (Number.isInteger(Number(ref))) {
      pushUnique(clamp(Number(ref), 0, maxIdx));
    }
  }

  // 2. Explicit beat markers or Ma-length interior pauses in story JSON
  if (requested.length === 0) {
    rawBeats.forEach((b, i) => {
      if (i > maxIdx) return;
      if (
        b.maAfter === true ||
        b.isMaAnchor === true ||
        (b.maAfter !== false && Number(b.pause ?? 0) >= minMaSec)
      ) {
        pushUnique(i);
      }
    });
  }

  // 3. Semantic turning-point roles if no explicit maAfter markers
  if (requested.length === 0) {
    rawBeats.forEach((b, i) => {
      if (i > maxIdx) return;
      const role = String(b.role || "").toLowerCase();
      if (["kyu_peak", "reveal", "signal", "turning_point"].includes(role)) {
        pushUnique(i);
      }
    });
  }

  // 4. Default: single earned Signal-in-the-Void turning point at penultimate beat (Kyū peak -> landing)
  if (requested.length === 0) {
    pushUnique(maxIdx);
  }

  // Score candidates to select the most earned turning points if requested exceeds maBudget
  const priorityScore = (idx) => {
    let score = 0;
    const b = rawBeats[idx] || {};
    const role = String(b.role || "").toLowerCase();
    if (idx === maxIdx) score += 50;
    if (movements[idx] === "KYU") score += 35;
    if (["kyu_peak", "reveal", "signal", "turning_point", "turn"].includes(role)) score += 30;
    if (b.maAfter === true || b.isMaAnchor === true) score += 10;
    // Prefer later turning points over early setup beats
    score += (idx / Math.max(1, n)) * 15;
    return score;
  };

  return {
    requestedIndices: requested.slice().sort((a, b) => a - b),
    priorityScore,
  };
}

/**
 * Compile a Jo-Ha-Kyū (or uniform baseline) pacing timeline with selective Ma
 * budget enforcement, anti-monotony variety auditing, living visual micro-drift
 * metadata, and two-pass --linear-loudnorm acoustic decay cues.
 */
export function compileJoHaKyuTimeline(story, timing = null, opts = {}) {
  const mode = opts.mode === "uniform" ? "uniform" : "johakyu";
  const normMedium = normalizeMedium(opts.medium || "visual");
  const mediumLabel = normMedium === "audioOnly" ? "audio-only" : "visual";
  const limits = MA_SILENCE_LIMITS[normMedium];
  const fps = Number(opts.fps || 30);

  const requestedMaBudget = opts.maBudget ?? DEFAULT_MA_BUDGET;
  const maBudget = clamp(Math.floor(Number(requestedMaBudget)), 1, MAX_MA_BUDGET);

  const rawRequestedMaSec =
    opts.maDurationSec !== undefined && opts.maDurationSec !== null
      ? Number(opts.maDurationSec)
      : limits.defaultSec;
  const maDurationSec = round3(clamp(rawRequestedMaSec, limits.minSec, limits.maxSec));
  const maDurationClamped = Math.abs(maDurationSec - rawRequestedMaSec) > 0.001;

  const rawBeats = Array.isArray(story?.beats) ? story.beats : [];
  if (rawBeats.length < 3) {
    throw new Error("Story must contain at least 3 beats.");
  }

  const movements = assignMovements(rawBeats);
  const { requestedIndices, priorityScore } = resolveRequestedMaIndices(
    rawBeats,
    movements,
    opts,
    limits.minSec,
  );

  const budgetExceededByRequest = requestedIndices.length > maBudget;
  let activeMaIndices;
  if (mode === "uniform") {
    activeMaIndices = [];
  } else if (budgetExceededByRequest) {
    activeMaIndices = requestedIndices
      .slice()
      .sort((a, b) => priorityScore(b) - priorityScore(a))
      .slice(0, maBudget)
      .sort((a, b) => a - b);
  } else {
    activeMaIndices = requestedIndices.slice();
  }
  const activeMaSet = new Set(activeMaIndices);
  const primaryMaIdx = activeMaIndices.length > 0 ? activeMaIndices[activeMaIndices.length - 1] : rawBeats.length - 2;

  const joIndices = movements
    .map((m, i) => (m === "JO" ? i : -1))
    .filter((i) => i >= 0);
  const haIndices = movements
    .map((m, i) => (m === "HA" ? i : -1))
    .filter((i) => i >= 0);

  const timingById = new Map();
  if (Array.isArray(timing)) {
    timing.forEach((t, idx) => {
      if (t?.id) timingById.set(t.id, t);
      timingById.set(idx, t);
    });
  }

  let cursor = 0;
  const beats = [];

  for (let i = 0; i < rawBeats.length; i++) {
    const rb = rawBeats[i];
    const spoken = String(rb.spoken || rb.text || "").trim();
    const words = countWords(spoken);
    const movement = movements[i];
    const isMaAnchor = mode === "johakyu" && activeMaSet.has(i);
    const isFinalLanding = i === rawBeats.length - 1;
    const beatRole = classifyBeatRole(rb);

    let speed;
    let sentenceGap;
    let pauseAfterSec;
    let targetWpm;
    let motionEnergy;
    let visualDensity;
    let targetOpenCanvas;
    let shotScale;
    let transition;
    let layoutTemplate;
    let densityTier;

    if (mode === "uniform") {
      speed = 0.82;
      sentenceGap = 0.36;
      targetWpm = 140;
      pauseAfterSec = isFinalLanding ? 0.55 : 0.4;
      motionEnergy = 0.52;
      visualDensity = Number(rb.visualDensity ?? 0.72);
      targetOpenCanvas = 0.34;
      shotScale = rb.shotScale || "DATA_PROOF";
      transition = i === 0 ? "fade_in" : "crossfade";
      layoutTemplate = rb.layoutTemplate || rb.spatialTemplate || rb.template || "uniform_card_grid";
      densityTier = rb.densityTier || classifyDensityTier(visualDensity);
    } else {
      if (isMaAnchor) {
        speed = 0.83;
        sentenceGap = normMedium === "audioOnly" ? 0.35 : 0.36;
        targetWpm = 144;
        pauseAfterSec = maDurationSec;
        motionEnergy = 0.76;
        visualDensity = Number(rb.visualDensity ?? 0.32);
        targetOpenCanvas = 0.62;
        shotScale = rb.shotScale || "HERO_STAT";
        transition = "camera_push_through";
      } else if (movement === "JO") {
        const joRank = joIndices.indexOf(i);
        const u = joIndices.length > 1 ? joRank / (joIndices.length - 1) : 0;
        speed = round3(0.78 + u * 0.04); // 0.78 -> 0.82
        sentenceGap = round3(0.44 - u * 0.05); // 0.44s -> 0.39s
        targetWpm = Math.round(130 + u * 6); // 130 -> 136 WPM
        pauseAfterSec = round3(0.72 - u * 0.14); // 0.72s -> 0.58s
        if (beatRole === "breath") {
          speed = Math.min(speed, 0.79);
          sentenceGap = Math.max(sentenceGap, 0.42);
          pauseAfterSec = Math.max(pauseAfterSec, 0.65);
          targetWpm = 132;
        }
        motionEnergy = round3(0.24 + u * 0.12);
        visualDensity = Number(rb.visualDensity ?? (joRank === 0 ? 0.28 : 0.44));
        targetOpenCanvas = round3(0.64 - u * 0.06);
        shotScale = rb.shotScale || (i === 0 ? "MACRO_WORLD" : "HUMAN_ARTIFACT");
        transition = i === 0 ? "fade_in" : "match_dissolve";
      } else if (movement === "HA") {
        const haRank = haIndices.indexOf(i);
        const u = haIndices.length > 1 ? haRank / (haIndices.length - 1) : 0.5;
        if (beatRole === "breath") {
          speed = 0.8; // Gently ease back to Jo calm band (0.79-0.82)
          sentenceGap = 0.4; // Generous breathing gap (>= 0.38s)
          targetWpm = 134;
          pauseAfterSec = 0.54; // Generous beat pause (>= 0.45s)
          motionEnergy = 0.3;
          visualDensity = Number(rb.visualDensity ?? 0.32);
          targetOpenCanvas = 0.62;
          shotScale = rb.shotScale || "QUIET_BREATH";
          transition = "match_dissolve";
        } else if (beatRole === "pivot") {
          speed = 0.82; // Measured pivot inside calm Jo/Ha hinge
          sentenceGap = 0.38;
          targetWpm = 138;
          pauseAfterSec = 0.5;
          motionEnergy = 0.46;
          visualDensity = Number(rb.visualDensity ?? 0.42);
          targetOpenCanvas = 0.58;
          shotScale = rb.shotScale || "TENSION_CONTRAST";
          transition = "match_dissolve";
        } else {
          speed = round3(0.83 + u * 0.05); // 0.83 -> 0.88 calm momentum lift
          sentenceGap = round3(0.35 - u * 0.07); // 0.35s -> 0.28s natural breathing
          targetWpm = Math.round(144 + u * 10); // 144 -> 154 WPM
          pauseAfterSec = round3(0.48 - u * 0.12); // 0.48s -> 0.36s
          motionEnergy = round3(0.62 + u * 0.24);
          // Alternate balanced <-> dense across Ha beats so density tiers breathe visually
          const defaultHaDensity = haRank % 2 === 0 ? 0.62 : 0.46;
          visualDensity = Number(rb.visualDensity ?? defaultHaDensity);
          targetOpenCanvas = round3(0.54 - u * 0.05);
          shotScale =
            rb.shotScale ||
            (haRank % 3 === 0 ? "DATA_PROOF" : haRank % 3 === 1 ? "TENSION_CONTRAST" : "HUMAN_ARTIFACT");
          transition = haRank % 2 === 0 ? "clean_cut" : "camera_push_through";
        }
      } else {
        if (isFinalLanding) {
          speed = 0.78;
          sentenceGap = 0.44;
          targetWpm = 130;
          pauseAfterSec = normMedium === "audioOnly" ? 0.72 : 0.82;
          motionEnergy = 0.16;
          visualDensity = Number(rb.visualDensity ?? 0.24);
          targetOpenCanvas = 0.66;
          shotScale = rb.shotScale || "QUIET_BREATH";
          transition = "darkness_breath";
        } else {
          speed = beatRole === "breath" ? 0.79 : 0.82;
          sentenceGap = beatRole === "breath" ? 0.4 : 0.36;
          targetWpm = beatRole === "breath" ? 134 : 138;
          pauseAfterSec = beatRole === "breath" ? 0.68 : 0.6;
          motionEnergy = beatRole === "breath" ? 0.32 : 0.64;
          visualDensity = Number(rb.visualDensity ?? (beatRole === "breath" ? 0.32 : 0.44));
          targetOpenCanvas = beatRole === "breath" ? 0.62 : 0.56;
          shotScale = rb.shotScale || (beatRole === "breath" ? "QUIET_BREATH" : "TENSION_CONTRAST");
          transition = beatRole === "breath" ? "match_dissolve" : "clean_cut";
        }
      }
      layoutTemplate = deriveSpatialTemplate(rb, movement, i, isMaAnchor, isFinalLanding);
      densityTier = rb.densityTier || classifyDensityTier(visualDensity);
    }

    // Honor explicit per-beat speed/gap overrides so narrationAudit can guard rushed inputs
    if (rb.speed !== undefined && rb.speed !== null && Number.isFinite(Number(rb.speed))) {
      const baseSpeed = speed;
      speed = round3(Number(rb.speed));
      if (baseSpeed > 0) {
        targetWpm = Math.max(80, Math.round(targetWpm * (speed / baseSpeed)));
      }
    }
    if (rb.gap !== undefined && rb.gap !== null && Number.isFinite(Number(rb.gap))) {
      sentenceGap = round3(Number(rb.gap));
    }

    const tRec = timingById.get(rb.id) || timingById.get(i);
    let speechStart;
    let speechEnd;
    let audioStart;
    let audioEnd;
    let actualPauseAfter;

    if (tRec && Number.isFinite(Number(tRec.seconds)) && Number(tRec.seconds) > 0) {
      audioStart = round3(Number(tRec.start ?? cursor));
      const totalBeatSec = Number(tRec.seconds);
      audioEnd = round3(audioStart + totalBeatSec);
      const sents = Array.isArray(tRec.sentences) ? tRec.sentences : [];
      if (sents.length > 0) {
        speechStart = round3(Number(sents[0].start));
        speechEnd = round3(Number(sents[sents.length - 1].end));
      } else {
        const recPause = Number(tRec.pause ?? pauseAfterSec);
        speechStart = audioStart;
        speechEnd = round3(Math.max(audioStart + 0.3, audioEnd - recPause));
      }
      actualPauseAfter = round3(Math.max(0, audioEnd - speechEnd));
      cursor = audioEnd;
    } else {
      const estSpeechSec = Math.max(1.4, (words / targetWpm) * 60);
      audioStart = round3(cursor);
      speechStart = audioStart;
      speechEnd = round3(audioStart + estSpeechSec);
      actualPauseAfter = round3(pauseAfterSec);
      audioEnd = round3(speechEnd + actualPauseAfter);
      cursor = audioEnd;
    }

    const actualSpeechSec = Math.max(0.2, speechEnd - speechStart);
    const realizedWpm = Math.round((words / actualSpeechSec) * 60);

    const beatObj = {
      index: i,
      id: rb.id || `beat-${i + 1}`,
      movement,
      movementKanji: MOVEMENTS[movement].kanji,
      role: rb.role || null,
      isMaAnchor,
      spoken,
      words,
      speed,
      gap: sentenceGap,
      targetWpm,
      realizedWpm,
      pause: actualPauseAfter,
      audioStart,
      audioEnd,
      audioDuration: round3(audioEnd - audioStart),
      speechStart,
      speechEnd,
      speechDuration: round3(actualSpeechSec),
      shotScale,
      layoutTemplate,
      densityTier,
      pacingPattern: rb.pacingPattern || derivePacingPattern({ speed, pause: actualPauseAfter }),
      motionEnergy,
      visualDensity: round3(visualDensity),
      targetOpenCanvas,
      transition,
      kicker: rb.kicker || "",
      headline: rb.headline || "",
      subline: rb.subline || "",
      metric: rb.metric || null,
      visualPayload: rb.visualPayload || {},
      sentences: tRec?.sentences || [],
    };
    beats.push(beatObj);
  }

  const totalDuration = round3(beats[beats.length - 1].audioEnd);

  // Visual cut timing (cinematic J/L breathing in johakyu mode, hard lock in uniform mode)
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (i === 0) {
      b.visualStart = 0;
      b.avOffsetSec = 0;
      b.cutType = "OPEN";
    } else if (mode === "uniform") {
      b.visualStart = b.audioStart;
      b.avOffsetSec = 0;
      b.cutType = "HARD_LOCK";
    } else {
      const prev = beats[i - 1];
      if (prev.isMaAnchor) {
        const offset = -0.28;
        b.visualStart = round3(Math.max(prev.speechEnd + 0.65, b.audioStart + offset));
        b.avOffsetSec = round3(b.visualStart - b.audioStart);
        b.cutType = "MA_L_CUT";
      } else if (b.movement === "HA") {
        const offset = 0.3;
        b.visualStart = round3(Math.min(b.speechEnd - 0.6, b.audioStart + offset));
        b.avOffsetSec = round3(b.visualStart - b.audioStart);
        b.cutType = "J_CUT";
      } else {
        const offset = -0.25;
        b.visualStart = round3(Math.max(prev.visualStart + 1.4, b.audioStart + offset));
        b.avOffsetSec = round3(b.visualStart - b.audioStart);
        b.cutType = "L_CUT";
      }
    }
  }

  for (let i = 0; i < beats.length; i++) {
    beats[i].visualEnd = i < beats.length - 1 ? beats[i + 1].visualStart : totalDuration;
    beats[i].visualDuration = round3(beats[i].visualEnd - beats[i].visualStart);
    beats[i].transitionDurationSec =
      beats[i].transition === "clean_cut"
        ? 0.08
        : beats[i].transition === "darkness_breath"
          ? 0.55
          : 0.38;
    beats[i].speechToNextSpeechGapSec =
      i < beats.length - 1
        ? round3(Math.max(0, beats[i + 1].speechStart - beats[i].speechEnd))
        : round3(Math.max(0, beats[i].audioEnd - beats[i].speechEnd));
  }

  // Construct selective Signal-in-the-Void Ma events (1-2 earned turning points)
  const buildMaEventForIdx = (idx, isJohakyu) => {
    const anchorBeat = beats[idx];
    const nextBeat = beats[idx + 1] || null;
    const maStartSec = round3(anchorBeat.speechEnd);
    const maEndSec = round3(nextBeat ? nextBeat.speechStart : anchorBeat.audioEnd);
    const realizedMaSec = round3(Math.max(0, maEndSec - maStartSec));
    const roomToneDbfs = ROOM_TONE_FLOOR_DBFS.defaultDbfs;

    if (!isJohakyu) {
      return {
        afterBeatId: anchorBeat.id,
        beforeBeatId: nextBeat?.id || null,
        medium: mediumLabel,
        startSec: maStartSec,
        endSec: maEndSec,
        durationSec: realizedMaSec,
        acousticDecay: null,
        visualDrift: null,
        audit: auditMaSilence({
          durationSec: realizedMaSec,
          medium: mediumLabel,
          hasAcousticDecay: false,
          roomToneDbfs: -34.0,
          linearLoudnorm: true,
          hasVisualDrift: false,
          precededByInsight: true,
        }),
      };
    }

    const visualDrift =
      normMedium === "visual"
        ? {
            required: true,
            kind: "breathing_parallax",
            scaleDeltaPerSec: 0.0045,
            driftPxPerSec: 4.5,
            glowPulseHz: 0.22,
            minLumaMadPerStep: 0.3,
            maxLumaMadPerStep: 1.5,
            inkRippleDecaySec: realizedMaSec,
            rationale:
              "Living visual micro-drift keeps the open canvas alive during Ma so viewers never suspect playback froze.",
          }
        : null;

    const ev = {
      afterBeatId: anchorBeat.id,
      beforeBeatId: nextBeat?.id || null,
      medium: mediumLabel,
      startSec: maStartSec,
      endSec: maEndSec,
      durationSec: realizedMaSec,
      acousticDecay: {
        kind: "harmonic_room_decay",
        rootNote: "C3",
        overtoneNote: "G4",
        decayTauSec: 1.65,
        roomToneDbfs,
        roomToneRangeDbfs: [ROOM_TONE_FLOOR_DBFS.minDbfs, ROOM_TONE_FLOOR_DBFS.maxDbfs],
        forbidDigitalMute: true,
        hushDepth: 0.12,
        linearLoudnormRequired: true,
        foleyFlag: LOUDNORM_SPEC.foleyFlag,
      },
      visualDrift,
      audit: auditMaSilence({
        durationSec: realizedMaSec,
        medium: mediumLabel,
        hasAcousticDecay: true,
        roomToneDbfs,
        linearLoudnorm: true,
        hasVisualDrift: normMedium === "visual",
        precededByInsight: true,
      }),
    };
    anchorBeat.maWindow = {
      startSec: maStartSec,
      endSec: maEndSec,
      durationSec: realizedMaSec,
      roomToneDbfs,
      linearLoudnormRequired: true,
    };
    if (visualDrift) {
      anchorBeat.visualDrift = visualDrift;
    }
    return ev;
  };

  const maEvents =
    mode === "johakyu"
      ? activeMaIndices.map((idx) => buildMaEventForIdx(idx, true))
      : [buildMaEventForIdx(primaryMaIdx, false)];
  const maEvent = maEvents[maEvents.length - 1] || null;

  // Anti-repetition guard: audit both the input request's Ma budget and compiled variety
  const requestMaAudit = auditMaBudget(
    rawBeats.map((rb, idx) => ({
      ...rb,
      id: rb.id || `beat-${idx + 1}`,
      isMaAnchor: requestedIndices.includes(idx),
    })),
    { maxMaBeats: maBudget, medium: mediumLabel, requireAtLeastOne: mode === "johakyu" },
  );
  const activeMaAudit = auditMaBudget(beats, {
    maxMaBeats: maBudget,
    medium: mediumLabel,
    requireAtLeastOne: mode === "johakyu",
  });
  const varietyAudit = auditVariety(beats);
  const narrationAudit = auditNarrationPacing(beats, {
    disallowZeroPause: mode === "johakyu",
  });

  const antiRepetition = {
    passed: !budgetExceededByRequest && activeMaAudit.passed && varietyAudit.passed,
    maBudget: {
      maxMaBeats: maBudget,
      requestedCount: requestedIndices.length,
      requestedBeatIds: requestedIndices.map((idx) => beats[idx].id),
      activeCount: activeMaIndices.length,
      activeBeatIds: activeMaIndices.map((idx) => beats[idx].id),
      overBudget: budgetExceededByRequest || activeMaAudit.overBudget,
      passed: !budgetExceededByRequest && activeMaAudit.passed,
      issues: budgetExceededByRequest ? requestMaAudit.issues : activeMaAudit.issues,
    },
    variety: varietyAudit,
  };

  // Movement telemetry
  const movementTotals = { JO: 0, HA: 0, KYU: 0 };
  const movementBeatDurs = { JO: [], HA: [], KYU: [] };
  const movementWpm = { JO: [], HA: [], KYU: [] };
  const movementSpeed = { JO: [], HA: [], KYU: [] };
  for (const b of beats) {
    movementTotals[b.movement] += b.audioDuration;
    movementBeatDurs[b.movement].push(b.audioDuration);
    movementWpm[b.movement].push(b.realizedWpm);
    movementSpeed[b.movement].push(b.speed);
  }
  const avg = (arr) => (arr.length ? round3(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);

  const shares = {
    JO: round3(movementTotals.JO / totalDuration),
    HA: round3(movementTotals.HA / totalDuration),
    KYU: round3(movementTotals.KYU / totalDuration),
  };

  const cutDensityPer10s = {
    JO: movementTotals.JO > 0 ? round3((movementBeatDurs.JO.length / movementTotals.JO) * 10) : 0,
    HA: movementTotals.HA > 0 ? round3((movementBeatDurs.HA.length / movementTotals.HA) * 10) : 0,
    KYU: movementTotals.KYU > 0 ? round3((movementBeatDurs.KYU.length / movementTotals.KYU) * 10) : 0,
  };

  const primaryAnchorBeat = beats[primaryMaIdx];
  const scoreCues = {
    theme: story.look || "editorial",
    mode,
    medium: mediumLabel,
    duck: mode === "johakyu" ? 0.54 : 0.6,
    targetLufs: LOUDNORM_SPEC.targetLufs,
    linearLoudnorm: LOUDNORM_SPEC,
    openingBeat: beats[0].id,
    tensionRamp: {
      fromBeat: beats[haIndices[0] ?? 1].id,
      toBeat: beats[haIndices[haIndices.length - 1] ?? Math.max(1, beats.length - 2)].id,
    },
    hushBefore: {
      beat: beats[Math.min(beats.length - 1, primaryMaIdx + 1)].id,
      leadSec: round3(Math.max(0.5, maEvent?.durationSec ?? maDurationSec)),
      depth: mode === "johakyu" ? 0.1 : 0.35,
    },
    turnMoment: {
      beat: primaryAnchorBeat.id,
      sentenceIndex: 0,
      accentSentenceIndex: Math.max(0, (primaryAnchorBeat.sentences?.length || 1) - 1),
    },
    maWindows:
      mode === "johakyu"
        ? maEvents.map((ev) => ({
            afterBeatId: ev.afterBeatId,
            beforeBeatId: ev.beforeBeatId,
            startSec: ev.startSec,
            endSec: ev.endSec,
            durationSec: ev.durationSec,
            roomToneDbfs: ev.acousticDecay.roomToneDbfs,
            decayTauSec: ev.acousticDecay.decayTauSec,
            rootNote: ev.acousticDecay.rootNote,
            overtoneNote: ev.acousticDecay.overtoneNote,
            linearLoudnormRequired: true,
            foleyFlag: LOUDNORM_SPEC.foleyFlag,
          }))
        : [],
    maDecayCue:
      mode === "johakyu" && maEvent
        ? {
            atSec: maEvent.startSec,
            durationSec: maEvent.durationSec,
            rootNote: "C3",
            bellOvertone: "G4",
            felt: 0.92,
            roomWet: 0.42,
            roomToneDbfs: ROOM_TONE_FLOOR_DBFS.defaultDbfs,
            note: "Strike soft felt C3 harmonic right as final consonant of turning point decays; hold -42..-36 dBFS room-tone air through Ma under --linear-loudnorm.",
          }
        : null,
    resolveChord: {
      beat: beats[beats.length - 1].id,
      sentenceIndex: Math.max(0, (beats[beats.length - 1].sentences?.length || 1) - 1),
      offsetSec: 0.15,
    },
  };

  // Voice-ready story JSON preserving calm sentence gaps and non-zero inter-beat pauses;
  // Ma anchor pauses compensate for preview/voice.py's 0.35s leading pad + sentence gap
  // so realized Ma silence stays inside its medium ceiling.
  const VOICE_PY_LEAD_PAD = 0.35;
  const voiceReadyStory = {
    ...story,
    pacingMode: mode,
    pacingMedium: mediumLabel,
    beats: rawBeats.map((rb, i) => {
      const b = beats[i];
      const voicePause = b.isMaAnchor
        ? round3(
            Math.max(
              CALM_NARRATION_LIMITS.minInterBeatPauseSec,
              b.pause - VOICE_PY_LEAD_PAD - b.gap,
            ),
          )
        : round3(Math.max(CALM_NARRATION_LIMITS.minInterBeatPauseSec, b.pause));
      return {
        ...rb,
        speed: b.speed,
        gap: b.gap,
        pause: voicePause,
        movement: b.movement,
      };
    }),
  };

  return {
    schemaVersion: "storysmith.cinema-timeline.johakyu.v1",
    title: story.title || "Untitled Story",
    mode,
    medium: mediumLabel,
    fps,
    durationSec: totalDuration,
    loudnorm: LOUDNORM_SPEC,
    maPolicy: {
      maBudget,
      ceilingSec: [limits.minSec, limits.maxSec],
      appliedMaDurationSec: maDurationSec,
      requestedMaDurationSec: round3(rawRequestedMaSec),
      maDurationClamped,
      roomToneFloorDbfs: [ROOM_TONE_FLOOR_DBFS.minDbfs, ROOM_TONE_FLOOR_DBFS.maxDbfs],
      forbidDigitalMute: true,
      requiresVisualDrift: limits.requiresVisualDrift,
    },
    movementShares: shares,
    pacingSummary: {
      avgSpeedByMovement: {
        JO: avg(movementSpeed.JO),
        HA: avg(movementSpeed.HA),
        KYU: avg(movementSpeed.KYU),
      },
      avgWpmByMovement: {
        JO: avg(movementWpm.JO),
        HA: avg(movementWpm.HA),
        KYU: avg(movementWpm.KYU),
      },
      avgBeatSecByMovement: {
        JO: avg(movementBeatDurs.JO),
        HA: avg(movementBeatDurs.HA),
        KYU: avg(movementBeatDurs.KYU),
      },
      cutDensityPer10s,
      haAccelerationRatio:
        avg(movementWpm.JO) > 0 ? round3(avg(movementWpm.HA) / avg(movementWpm.JO)) : 1.0,
      maxPauseSec: round3(Math.max(...beats.map((b) => b.pause))),
      pauseStdDevSec: round3(
        Math.sqrt(
          beats.slice(0, -1).reduce((acc, b, _, arr) => {
            const mean = arr.reduce((s, x) => s + x.pause, 0) / arr.length;
            return acc + (b.pause - mean) ** 2;
          }, 0) / Math.max(1, beats.length - 1),
        ),
      ),
    },
    antiRepetition,
    narrationAudit,
    maEvent,
    maEvents,
    scoreCues,
    beats,
    voiceReadyStory,
  };
}

// ---------------------------------------------------------------------------
// Built-In Self-Test
// ---------------------------------------------------------------------------

export function buildSelfTestStory() {
  return {
    title: "The Quietest Minute",
    look: "editorial",
    voice: "bm_fable",
    beats: [
      {
        id: "b1-jo-room",
        spoken:
          "Every incident review starts the same way: twelve engineers, forty graphs, and nobody taking a breath.",
      },
      {
        id: "b2-jo-habit",
        spoken: "We mistake speed of speech for speed of understanding.",
      },
      {
        id: "b3-ha-rush",
        spoken:
          "The first voice blames the deploy. The second cites latency. The third opens a ticket.",
      },
      {
        id: "b4-ha-trap",
        spoken:
          "In ninety seconds the room locks onto the loudest symptom, while the real cause sits untouched.",
      },
      {
        id: "b5-kyu-signal",
        role: "kyu_peak",
        spoken:
          "Then one lead asks for sixty quiet seconds before anyone speaks again, and the hidden retry loop appears.",
      },
      {
        id: "b6-kyu-landing",
        spoken: "Silence did not slow the team down. It gave the truth room to surface.",
      },
    ],
  };
}

export function runSelfTest() {
  const sampleStory = buildSelfTestStory();

  // 1. Visual Jo-Ha-Kyū compilation (1.3-1.6s Ma + living micro-drift + anti-monotony clean)
  const jhk = compileJoHaKyuTimeline(sampleStory, null, {
    mode: "johakyu",
    medium: "visual",
    maDurationSec: 1.45,
    maBudget: 2,
  });

  // 2. Audio-only Jo-Ha-Kyū compilation (0.9-1.2s Ma ceiling)
  const audioJhk = compileJoHaKyuTimeline(sampleStory, null, {
    mode: "johakyu",
    medium: "audio-only",
    maDurationSec: 1.05,
    maBudget: 2,
  });

  // 3. Uniform baseline comparison
  const uni = compileJoHaKyuTimeline(sampleStory, null, { mode: "uniform" });

  // 4. Hard digital mute (-120 dBFS) & dynamic AGC failure checks
  const digitalMuteAudit = auditMaSilence({
    durationSec: 1.45,
    medium: "visual",
    hasAcousticDecay: false,
    roomToneDbfs: -120.0,
    linearLoudnorm: false,
    hasVisualDrift: false,
  });
  const visualOverCeilingAudit = auditMaSilence({
    durationSec: 1.85,
    medium: "visual",
    hasAcousticDecay: true,
    roomToneDbfs: -39.0,
    linearLoudnorm: true,
    hasVisualDrift: true,
  });
  const audioOverCeilingAudit = auditMaSilence({
    durationSec: 1.45,
    medium: "audio-only",
    hasAcousticDecay: true,
    roomToneDbfs: -39.0,
    linearLoudnorm: true,
    hasVisualDrift: false,
  });

  // 5. Anti-monotony variety check: >= 3 consecutive identical spatial templates / density / pacing
  const repetitiveBeats = [
    { id: "r1", layoutTemplate: "card_grid", densityTier: "dense", speed: 1.0, pause: 0.35 },
    { id: "r2", layoutTemplate: "card_grid", densityTier: "dense", speed: 1.0, pause: 0.35 },
    { id: "r3", layoutTemplate: "card_grid", densityTier: "dense", speed: 1.0, pause: 0.35 },
    { id: "r4", layoutTemplate: "signal_in_void", densityTier: "sparse", speed: 0.9, pause: 1.45 },
  ];
  const monotonyCheck = auditVariety(repetitiveBeats);

  // 6. Ma budget overuse check (> 2 Ma beats flagged)
  const overusedStory = {
    ...sampleStory,
    beats: sampleStory.beats.map((b, i) => ({
      ...b,
      maAfter: i < 3,
    })),
  };
  const overusedCompiled = compileJoHaKyuTimeline(overusedStory, null, {
    mode: "johakyu",
    maBudget: 2,
  });

  // 7. Breath / quiet beat inside HA decelerates cleanly into calm Jo band
  const breathStory = {
    ...sampleStory,
    beats: [
      ...sampleStory.beats.slice(0, 3),
      {
        id: "b3b-ha-breath",
        role: "breath",
        spoken: "Hold on. Listen to what the room is actually saying.",
      },
      ...sampleStory.beats.slice(3),
    ],
  };
  const breathCompiled = compileJoHaKyuTimeline(breathStory, null, {
    mode: "johakyu",
    medium: "visual",
    maDurationSec: 1.45,
  });
  const haBreathBeat = breathCompiled.beats.find((b) => b.id === "b3b-ha-breath");

  // 8. Rushed-narration guardrail catches over-sped (> 0.92), crushed-gap (< 0.22s), and > 165 WPM
  const rushedAudit = auditNarrationPacing([
    { id: "fast-1", speed: 1.08, gap: 0.06, pause: 0, realizedWpm: 185 },
  ]);

  const checks = [
    ["schemaVersion compatible with cinema-timeline", jhk.schemaVersion.includes("cinema-timeline")],
    ["Jo share in 20-35% range", jhk.movementShares.JO >= 0.2 && jhk.movementShares.JO <= 0.35],
    ["Ha share is the largest movement (>=40%)", jhk.movementShares.HA >= 0.4],
    ["Calm speed ceiling (<= 0.90) across all compiled and voiceReady beats", jhk.beats.every((b) => b.speed >= 0.78 && b.speed <= 0.9) && jhk.voiceReadyStory.beats.every((b) => b.speed >= 0.78 && b.speed <= 0.9)],
    ["Ha gently lifts WPM over Jo (1.05-1.15x ratio)", jhk.pacingSummary.haAccelerationRatio >= 1.05 && jhk.pacingSummary.haAccelerationRatio <= 1.15 && jhk.pacingSummary.avgWpmByMovement.HA > jhk.pacingSummary.avgWpmByMovement.JO],
    ["Natural sentence gap >= 0.26s across all beats", jhk.beats.every((b) => b.gap >= 0.26) && jhk.voiceReadyStory.beats.every((b) => b.gap >= 0.26)],
    ["Non-zero inter-beat pause >= 0.35s across all beats", jhk.beats.every((b) => b.pause >= 0.35) && jhk.voiceReadyStory.beats.every((b) => b.pause >= 0.35)],
    ["role: breath beat inside HA decelerates to calm band with generous gap/pause", Boolean(haBreathBeat && haBreathBeat.movement === "HA" && haBreathBeat.speed <= 0.82 && haBreathBeat.gap >= 0.38 && haBreathBeat.pause >= 0.45)],
    ["Compiled Jo-Ha-Kyū timeline passes calm narrationAudit", jhk.narrationAudit.passed && audioJhk.narrationAudit.passed],
    ["Rushed-narration guardrail flags speed > 0.92, gap < 0.22s, zero pause, and WPM > 165", !rushedAudit.passed && rushedAudit.violations.some((v) => v.code === "RUSHED_SPEECH_SPEED") && rushedAudit.violations.some((v) => v.code === "CRUSHED_SENTENCE_GAP") && rushedAudit.violations.some((v) => v.code === "ZERO_INTER_BEAT_PAUSE") && rushedAudit.violations.some((v) => v.code === "RUSHED_MEASURED_WPM")],
    ["Visual Ma duration inside 1.3-1.6s ceiling", jhk.maEvent.durationSec >= 1.3 && jhk.maEvent.durationSec <= 1.6],
    ["Visual Ma includes living micro-drift metadata", Boolean(jhk.maEvent.visualDrift?.required && jhk.maEvent.visualDrift.scaleDeltaPerSec > 0)],
    ["Visual Ma room-tone floor inside -42..-36 dBFS", jhk.maEvent.acousticDecay.roomToneDbfs >= -42 && jhk.maEvent.acousticDecay.roomToneDbfs <= -36],
    ["Visual Ma audit verdict is RESONANT_MA", jhk.maEvent.audit.verdict === "RESONANT_MA"],
    ["Audio-only Ma duration inside 0.9-1.2s ceiling", audioJhk.maEvent.durationSec >= 0.9 && audioJhk.maEvent.durationSec <= 1.2],
    ["Audio-only Ma audit verdict is RESONANT_MA", audioJhk.maEvent.audit.verdict === "RESONANT_MA"],
    ["Visual silence > 1.6s flagged by auditMaSilence", visualOverCeilingAudit.issues.some((i) => i.code === "MA_EXCEEDS_CEILING")],
    ["Audio-only silence > 1.2s flagged by auditMaSilence", audioOverCeilingAudit.issues.some((i) => i.code === "MA_EXCEEDS_CEILING")],
    ["Hard digital mute (-120 dBFS) rejected as DEAD_AIR_RISK", digitalMuteAudit.verdict === "DEAD_AIR_RISK" && digitalMuteAudit.hardDigitalMute],
    ["Linear loudnorm flag enforced", jhk.loudnorm.foleyFlag === "--linear-loudnorm"],
    ["Compiled Jo-Ha-Kyū timeline passes anti-monotony variety check", jhk.antiRepetition.passed && jhk.antiRepetition.variety.passed],
    ["Anti-monotony checker flags >= 3 consecutive identical beats", !monotonyCheck.passed && monotonyCheck.violations.some((v) => v.code === "SPATIAL_TEMPLATE_RUN") && monotonyCheck.violations.some((v) => v.code === "DENSITY_TIER_RUN") && monotonyCheck.violations.some((v) => v.code === "PACING_PATTERN_RUN")],
    ["Ma budget guard flags > 2 Ma beats and caps active Ma to budget", overusedCompiled.antiRepetition.maBudget.overBudget && !overusedCompiled.antiRepetition.maBudget.passed && overusedCompiled.maEvents.length === 2],
    ["Uniform baseline has zero pause variance", uni.pacingSummary.pauseStdDevSec < 0.01],
    ["All beats have visualStart < visualEnd", jhk.beats.every((b) => b.visualEnd > b.visualStart)],
  ];

  const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length) {
    throw new Error(`johakyu-pacing.mjs --self-test FAILED: ${failed.join("; ")}`);
  }

  return {
    passed: true,
    assertions: checks.length,
    shares: jhk.movementShares,
    wpm: jhk.pacingSummary.avgWpmByMovement,
    visualMaSec: jhk.maEvent.durationSec,
    audioOnlyMaSec: audioJhk.maEvent.durationSec,
    roomToneDbfs: jhk.maEvent.acousticDecay.roomToneDbfs,
    monotonyViolationsCaught: monotonyCheck.violationCount,
    overusedMaRequested: overusedCompiled.antiRepetition.maBudget.requestedCount,
    overusedMaCappedTo: overusedCompiled.maEvents.length,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

export function parseArgs(argv) {
  const opts = {
    help: false,
    selfTest: false,
    strict: false,
    plan: null,
    timing: null,
    mode: "johakyu",
    medium: "visual",
    maDurationSec: null,
    maBudget: DEFAULT_MA_BUDGET,
    maBeats: [],
    fps: 30,
    out: null,
    storyOut: null,
    cuesOut: null,
  };

  const nextValue = (flag, i) => {
    const val = argv[i + 1];
    if (val === undefined || val.startsWith("--")) {
      throw new Error(`${flag} requires a value`);
    }
    return val;
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--self-test") opts.selfTest = true;
    else if (a === "--strict") opts.strict = true;
    else if (a === "--plan") opts.plan = nextValue(a, i++);
    else if (a === "--timing") opts.timing = nextValue(a, i++);
    else if (a === "--mode") {
      const m = nextValue(a, i++);
      if (m !== "johakyu" && m !== "uniform") {
        throw new Error("--mode must be 'johakyu' or 'uniform'");
      }
      opts.mode = m;
    } else if (a === "--medium") {
      const med = nextValue(a, i++);
      normalizeMedium(med);
      opts.medium = med;
    } else if (a === "--ma-duration") {
      const d = Number(nextValue(a, i++));
      if (!Number.isFinite(d) || d <= 0) {
        throw new Error("--ma-duration must be a positive number");
      }
      opts.maDurationSec = d;
    } else if (a === "--ma-budget") {
      const b = Number(nextValue(a, i++));
      if (!Number.isInteger(b) || b < 1 || b > MAX_MA_BUDGET) {
        throw new Error(`--ma-budget must be an integer between 1 and ${MAX_MA_BUDGET}`);
      }
      opts.maBudget = b;
    } else if (a === "--ma-beat") {
      const raw = nextValue(a, i++);
      opts.maBeats.push(...raw.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (a === "--fps") {
      const f = Number(nextValue(a, i++));
      if (!Number.isFinite(f) || f <= 0) {
        throw new Error("--fps must be a positive number");
      }
      opts.fps = f;
    } else if (a === "--out") opts.out = nextValue(a, i++);
    else if (a === "--story-out") opts.storyOut = nextValue(a, i++);
    else if (a === "--cues-out") opts.cuesOut = nextValue(a, i++);
    else if (!a.startsWith("-") && !opts.plan) opts.plan = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(HELP);
      process.exit(0);
    }
    if (opts.selfTest) {
      const res = runSelfTest();
      console.log(
        `  Jo-Ha-Kyū shares: JO=${(res.shares.JO * 100).toFixed(1)}%  HA=${(res.shares.HA * 100).toFixed(1)}%  KYU=${(res.shares.KYU * 100).toFixed(1)}%`,
      );
      console.log(
        `  WPM curve: JO=${res.wpm.JO} -> HA=${res.wpm.HA} -> KYU=${res.wpm.KYU}  |  Ma visual=${res.visualMaSec}s  audio-only=${res.audioOnlyMaSec}s  floor=${res.roomToneDbfs} dBFS`,
      );
      console.log(
        `johakyu-pacing.mjs --self-test PASSED (${res.assertions}/${res.assertions} assertions)`,
      );
      process.exit(0);
    }
    if (!opts.plan) {
      console.error("Missing --plan <story.json>. Run with --help for usage.");
      process.exit(2);
    }

    const story = JSON.parse(fs.readFileSync(path.resolve(opts.plan), "utf8"));
    const timing = opts.timing
      ? JSON.parse(fs.readFileSync(path.resolve(opts.timing), "utf8"))
      : null;
    const compiled = compileJoHaKyuTimeline(story, timing, opts);

    const { voiceReadyStory, ...timelinePayload } = compiled;
    if (opts.out) {
      fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
      fs.writeFileSync(path.resolve(opts.out), JSON.stringify(timelinePayload, null, 2) + "\n");
    } else {
      console.log(JSON.stringify(timelinePayload, null, 2));
    }
    if (opts.storyOut) {
      fs.mkdirSync(path.dirname(path.resolve(opts.storyOut)), { recursive: true });
      fs.writeFileSync(path.resolve(opts.storyOut), JSON.stringify(voiceReadyStory, null, 2) + "\n");
    }
    if (opts.cuesOut) {
      fs.mkdirSync(path.dirname(path.resolve(opts.cuesOut)), { recursive: true });
      fs.writeFileSync(path.resolve(opts.cuesOut), JSON.stringify(compiled.scoreCues, null, 2) + "\n");
    }

    if (opts.strict) {
      const maOk = compiled.maEvents.every((ev) => ev.audit.verdict === "RESONANT_MA");
      const narrationOk = compiled.narrationAudit.passed;
      if (!compiled.antiRepetition.passed || !maOk || !narrationOk) {
        console.error(
          "Strict pacing audit failed:",
          JSON.stringify(
            {
              antiRepetition: compiled.antiRepetition,
              narrationAudit: compiled.narrationAudit,
              maAudits: compiled.maEvents.map((ev) => ev.audit),
            },
            null,
            2,
          ),
        );
        process.exit(1);
      }
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
