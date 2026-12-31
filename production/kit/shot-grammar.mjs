#!/usr/bin/env node
// Deterministic Shot-Scale Grammar, Monotony & Micro-Label Legibility Linter,
// and Pacing Heartbeat Analyzer for StorySmith Studio.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MIN_MICRO_LABEL_PX = 18;

export const SHOT_SCALES = Object.freeze({
  MACRO_WORLD: {
    id: "MACRO_WORLD",
    label: "Macro World",
    cameraDistance: "wide",
    typicalMotion: 0.48,
    typicalDensity: 0.55,
    purpose: "Establishes spatial geography, system topology, and stakes at scale.",
    color: "#38BDF8",
  },
  HERO_STAT: {
    id: "HERO_STAT",
    label: "Hero Stat",
    cameraDistance: "extreme-close",
    typicalMotion: 0.76,
    typicalDensity: 0.42,
    purpose: "Delivers a single visceral numerical shock at monumental scale.",
    color: "#FB7185",
  },
  DATA_PROOF: {
    id: "DATA_PROOF",
    label: "Data Proof",
    cameraDistance: "medium",
    typicalMotion: 0.65,
    typicalDensity: 0.85,
    purpose: "Shows empirical trajectory, anomaly, or evidence curve with precision.",
    color: "#818CF8",
  },
  HUMAN_ARTIFACT: {
    id: "HUMAN_ARTIFACT",
    label: "Human Artifact",
    cameraDistance: "close",
    typicalMotion: 0.44,
    typicalDensity: 0.68,
    purpose: "Grounds abstract data in a tangible human document, log, quote, or tool.",
    color: "#FBBF24",
  },
  TENSION_CONTRAST: {
    id: "TENSION_CONTRAST",
    label: "Tension Contrast",
    cameraDistance: "medium-tight",
    typicalMotion: 0.86,
    typicalDensity: 0.78,
    purpose: "Juxtaposes before/after, myth/reality, or counterfactual divergence.",
    color: "#F97316",
  },
  QUIET_BREATH: {
    id: "QUIET_BREATH",
    label: "Quiet Breath",
    cameraDistance: "intimate-open",
    typicalMotion: 0.14,
    typicalDensity: 0.18,
    purpose: "Intentional tension-release pause with high negative space for synthesis.",
    color: "#34D399",
  },
});

export const VALID_SCALES = Object.freeze(Object.keys(SHOT_SCALES));

export const HELP = `node production/kit/shot-grammar.mjs [options]

Audits a StorySmith beat plan or compiled cinema timeline against the 6-scale
cinema shot grammar (MACRO_WORLD, HERO_STAT, DATA_PROOF, HUMAN_ARTIFACT,
TENSION_CONTRAST, QUIET_BREATH), checks monotony, missing QUIET_BREATH troughs,
flat motion energy, 0ms A/V cut lock, uniform transitions, and <18px micro-label
legibility violations, and emits a Pacing Heartbeat report + 0-100 health score.

Options:
  --plan <file.json>     Input storyboard, beat plan, or compiled timeline JSON
                         (also accepted as first positional argument)
  --timing <file.json>   Optional voice timing.json to merge with beat plan
  --json [out.json]      Write full Pacing Heartbeat JSON to <out.json>
                         (or print JSON to stdout when no file path is given)
  --out <file.json>      Alias for --json <file.json>
  --min-label-px <n>     Minimum micro-label font floor in px @ 1080p (default: 18)
  --strict               Exit with code 1 if any diagnostic violation is found
  --self-test            Run deterministic built-in verification suite
  --help, -h             Show this help`;

function clamp(v, lo = 0, hi = 1) {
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

function stdDev(values) {
  if (!values.length) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Deterministically classify a beat into one of the 6 cinema shot scales.
 * Respects any explicit valid beat.shotScale verbatim.
 */
export function classifyShotScale(beat = {}, idx = 0, totalBeats = 1) {
  if (beat?.shotScale && VALID_SCALES.includes(beat.shotScale)) {
    return beat.shotScale;
  }

  const hay = [
    beat.id,
    beat.role,
    beat.chapter,
    beat.visual,
    beat.cue,
    beat.headline,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const spoken = String(beat.spoken || beat.text || "");
  const words = countWords(spoken);
  const pause = Number(beat.pause ?? 0);

  if (
    /\b(breath|quiet|silence|exhale|stillness|pause)\b/.test(hay) ||
    (pause >= 1.2 && words <= 18 && idx > 0 && idx < totalBeats - 1)
  ) {
    return "QUIET_BREATH";
  }
  if (
    /\b(contrast|counterfactual|before|after|versus|vs\.?|split|divergence|tradeoff)\b/.test(
      hay,
    )
  ) {
    return "TENSION_CONTRAST";
  }
  if (
    beat.metric ||
    /\b(hero.?stat|monolith|shock|headline.?number|stat)\b/.test(hay)
  ) {
    return "HERO_STAT";
  }
  if (
    /\b(artifact|log|quote|ticket|receipt|dispatch|email|note|memo|transcript|human|operator|engineer|call)\b/.test(
      hay,
    )
  ) {
    return "HUMAN_ARTIFACT";
  }
  if (
    idx === 0 ||
    idx === totalBeats - 1 ||
    /\b(macro|world|system|topology|establish|resolve|closing|opening|overview|map)\b/.test(
      hay,
    )
  ) {
    return "MACRO_WORLD";
  }
  return "DATA_PROOF";
}

/**
 * Extract all declared typography / micro-label sizes (in px) from a beat or
 * storyboard for <18px legibility auditing.
 */
function collectLabelSizes(target, scopeLabel) {
  const found = [];
  if (!target || typeof target !== "object") return found;

  const directKeys = [
    "minLabelPx",
    "microLabelPx",
    "labelFontPx",
    "captionPx",
    "tickFontPx",
    "axisLabelPx",
    "annotationPx",
    "fontSizePx",
  ];
  for (const key of directKeys) {
    const val = Number(target[key]);
    if (Number.isFinite(val) && val > 0) {
      found.push({ field: `${scopeLabel}.${key}`, px: val, text: key });
    }
  }

  const typoSources = [
    { obj: target.typography, prefix: `${scopeLabel}.typography` },
    { obj: target.visualPayload?.typography, prefix: `${scopeLabel}.visualPayload.typography` },
    { obj: target.visualPayload?.fontSizes, prefix: `${scopeLabel}.visualPayload.fontSizes` },
  ];
  for (const { obj, prefix } of typoSources) {
    if (!obj || typeof obj !== "object") continue;
    for (const [k, raw] of Object.entries(obj)) {
      const val = Number(raw);
      if (Number.isFinite(val) && val > 0) {
        found.push({ field: `${prefix}.${k}`, px: val, text: k });
      }
    }
  }

  const vpDirect = Number(target.visualPayload?.minLabelPx ?? target.visualPayload?.microLabelPx);
  if (Number.isFinite(vpDirect) && vpDirect > 0) {
    found.push({
      field: `${scopeLabel}.visualPayload.minLabelPx`,
      px: vpDirect,
      text: "minLabelPx",
    });
  }

  const labelArrays = [
    { arr: target.labels, prefix: `${scopeLabel}.labels` },
    { arr: target.visualPayload?.labels, prefix: `${scopeLabel}.visualPayload.labels` },
    { arr: target.annotations, prefix: `${scopeLabel}.annotations` },
  ];
  for (const { arr, prefix } of labelArrays) {
    if (!Array.isArray(arr)) continue;
    arr.forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const val = Number(
        item.fontSizePx ?? item.sizePx ?? item.fontPx ?? item.px ?? item.fontSize,
      );
      if (Number.isFinite(val) && val > 0) {
        found.push({
          field: `${prefix}[${idx}]`,
          px: val,
          text: String(item.text || item.label || `label#${idx + 1}`),
        });
      }
    });
  }

  return found;
}

/**
 * Normalize storyboard beats + optional timing.json into canonical timed beats.
 */
export function mergeTiming(storyboard, timing = null) {
  const rawBeats = Array.isArray(storyboard?.beats) ? storyboard.beats : [];
  const timingById = new Map();
  const timingList = Array.isArray(timing) ? timing : [];
  timingList.forEach((t, idx) => {
    if (t?.id) timingById.set(t.id, t);
    timingById.set(idx, t);
  });

  let cursor = 0;
  return rawBeats.map((beat, idx) => {
    const t = timingById.get(beat.id) || timingById.get(idx) || null;
    const spoken = beat.spoken || beat.text || "";
    const words = countWords(spoken);
    const audioStart = t
      ? Number(t.start)
      : Number(beat.audioStart ?? cursor);
    const audioDuration = t
      ? Number(t.seconds)
      : Number(
          beat.audioDuration ??
            beat.seconds ??
            Math.max(2.6, (words / 145) * 60 + Number(beat.pause ?? 0.5)),
        );
    const audioEnd = audioStart + audioDuration;

    const sentences = t?.sentences || beat.sentences || [];
    const speechDuration = sentences.length
      ? sentences.reduce(
          (acc, s) => acc + Number(s.duration || s.end - s.start || 0),
          0,
        )
      : Math.max(0.8, audioDuration - Number(beat.pause ?? 0.4));
    const speechStart = sentences.length
      ? Number(sentences[0].start)
      : audioStart;
    const speechEnd = sentences.length
      ? Number(sentences[sentences.length - 1].end)
      : Math.max(speechStart + 0.5, audioEnd - Number(beat.pause ?? 0.4));

    const wpm = speechDuration > 0.1 ? (words / speechDuration) * 60 : 0;
    const scale = classifyShotScale(beat, idx, rawBeats.length);
    const scaleMeta = SHOT_SCALES[scale];

    const visualStart =
      beat.visualStart !== undefined ? Number(beat.visualStart) : audioStart;
    const visualEnd =
      beat.visualEnd !== undefined ? Number(beat.visualEnd) : audioEnd;

    cursor = audioEnd;

    return {
      index: idx,
      id: beat.id || `beat-${idx + 1}`,
      role:
        beat.role ||
        (idx === 0 ? "hook" : idx === rawBeats.length - 1 ? "resolve" : "body"),
      shotScale: scale,
      spoken,
      words,
      wpm: round3(wpm),
      audioStart: round3(audioStart),
      audioEnd: round3(audioEnd),
      audioDuration: round3(audioDuration),
      speechStart: round3(speechStart),
      speechEnd: round3(speechEnd),
      pauseTail: round3(Math.max(0, audioEnd - speechEnd)),
      visualStart: round3(visualStart),
      visualEnd: round3(visualEnd),
      visualDuration: round3(Math.max(0.1, visualEnd - visualStart)),
      avOffsetSec: round3(visualStart - audioStart),
      cutType: beat.cutType || (idx === 0 ? "OPEN" : "HARD_LOCK"),
      transition: beat.transition || (idx === 0 ? "fade_in" : "crossfade"),
      motionEnergy: clamp(
        beat.motionEnergy !== undefined
          ? Number(beat.motionEnergy)
          : scaleMeta.typicalMotion,
      ),
      sonicDensity: clamp(
        beat.sonicDensity !== undefined
          ? Number(beat.sonicDensity)
          : scaleMeta.typicalDensity,
      ),
      visualDensity: clamp(
        beat.visualDensity !== undefined
          ? Number(beat.visualDensity)
          : scaleMeta.typicalDensity,
      ),
      sentences,
      wordTimings: t?.words || beat.wordTimings || beat.wordsTiming || null,
      clauses: beat.clauses || null,
      labelSizes: collectLabelSizes(beat, beat.id || `beat-${idx + 1}`),
    };
  });
}

/**
 * Recommend a narrative-driven J/L-cut direction, offset, and micro-transition
 * for boundary (prev -> curr) rather than rigid mechanical alternation.
 */
export function recommendCutForBoundary(prev, curr) {
  const currText = `${curr.id} ${curr.role} ${curr.spoken}`.toLowerCase();

  // Entering QUIET_BREATH: L-cut visual exhale into stillness while prior vocal decays
  if (curr.shotScale === "QUIET_BREATH") {
    return {
      cutType: "L_CUT",
      recommendedOffsetSec: -0.85,
      transition: "darkness_breath",
      rationale:
        "L-cut dips into negative-space stillness before the previous phrase decays, creating a genuine exhale.",
    };
  }

  // Exiting QUIET_BREATH or entering TENSION_CONTRAST: J-cut breaks stillness with momentum
  if (prev.shotScale === "QUIET_BREATH" || curr.shotScale === "TENSION_CONTRAST") {
    return {
      cutType: "J_CUT",
      recommendedOffsetSec: 0.9,
      transition: "clean_cut",
      rationale:
        "J-cut brings the turning narration and sonic swell 0.90s before picture cuts, breaking stillness with momentum.",
    };
  }

  // Entering HERO_STAT or HUMAN_ARTIFACT: J-cut vocal hook pre-laps the reveal
  if (curr.shotScale === "HERO_STAT" || curr.shotScale === "HUMAN_ARTIFACT") {
    return {
      cutType: "J_CUT",
      recommendedOffsetSec: curr.shotScale === "HERO_STAT" ? 0.82 : 0.86,
      transition: "clean_cut",
      rationale:
        "J-cut pre-laps the incoming vocal hook 0.82-0.86s over the outgoing shot so the visual cut lands as an answer.",
    };
  }

  // Leaving HERO_STAT into DATA_PROOF: L-cut visual push lets headline stat linger in ear
  if (prev.shotScale === "HERO_STAT" && curr.shotScale === "DATA_PROOF") {
    return {
      cutType: "L_CUT",
      recommendedOffsetSec: -0.76,
      transition: "camera_push_through",
      rationale:
        "L-cut pushes visually into the evidence curve 0.76s before narration shifts, carrying resonant decay across the cut.",
    };
  }

  // Closing MACRO_WORLD bookend: L-cut match dissolve opens the resolved wide world
  if (curr.shotScale === "MACRO_WORLD" && curr.role === "resolve") {
    return {
      cutType: "L_CUT",
      recommendedOffsetSec: -0.72,
      transition: "match_dissolve",
      rationale:
        "L-cut opens the resolved wide world 0.72s early while the preceding beat finishes, landing on the closing chord.",
    };
  }

  // Syntactic pivot / contrast turn in incoming spoken line -> J-cut audio lead
  if (
    /\b(but|yet|however|instead|until|suddenly|then|reveal|turn|pivot)\b/.test(
      currText,
    ) ||
    curr.motionEnergy > prev.motionEnergy + 0.1
  ) {
    return {
      cutType: "J_CUT",
      recommendedOffsetSec: 0.78,
      transition: "clean_cut",
      rationale:
        "Narrative energy rises or pivots syntactically; J-cut leads with voice so the picture snaps in as confirmation.",
    };
  }

  // Reflective decay or downward energy shift -> L-cut visual linger
  return {
    cutType: "L_CUT",
    recommendedOffsetSec: -0.74,
    transition:
      curr.shotScale === "DATA_PROOF" ? "camera_push_through" : "match_dissolve",
    rationale:
      "L-cut lets the outgoing image/acoustic resonance linger while transitioning smoothly into the incoming visual frame.",
  };
}

/**
 * Analyze a storyboard or compiled timeline and output a Pacing Heartbeat report
 * with diagnostics, 0-100 health score, and 0.25s time-series.
 */
export function analyzePacing(storyboard, timing = null, opts = {}) {
  const stepSec = Number(opts.stepSec || 0.25);
  const minLabelPx = Number(opts.minLabelPx || MIN_MICRO_LABEL_PX);
  const beats = mergeTiming(storyboard, timing);
  if (beats.length === 0) {
    throw new Error("Storyboard contains no beats to analyze.");
  }

  const totalDuration = round3(
    Math.max(...beats.map((b) => Math.max(b.audioEnd, b.visualEnd))),
  );
  const diagnostics = [];

  // 1. Consecutive identical shot scales
  let consecutiveRepeats = 0;
  for (let i = 1; i < beats.length; i++) {
    if (beats[i].shotScale === beats[i - 1].shotScale) {
      consecutiveRepeats++;
      diagnostics.push({
        code: "CONSECUTIVE_SCALE_REPEAT",
        severity: "high",
        beatId: beats[i].id,
        atSec: beats[i].visualStart,
        message: `Shot scale '${beats[i].shotScale}' repeats consecutively from '${beats[i - 1].id}' to '${beats[i].id}'.`,
      });
    }
  }

  // 2. Missing QUIET_BREATH trough after high-density stretch
  const hasQuietBreath = beats.some((b) => b.shotScale === "QUIET_BREATH");
  let highDensityStreak = 0;
  let highDensitySeconds = 0;
  let missedBreathCount = 0;
  for (const beat of beats) {
    const isHighDensity =
      beat.shotScale !== "QUIET_BREATH" &&
      (beat.visualDensity >= 0.65 || beat.motionEnergy >= 0.6 || beat.wpm >= 150);
    if (isHighDensity) {
      highDensityStreak++;
      highDensitySeconds += beat.audioDuration;
    } else if (beat.shotScale === "QUIET_BREATH") {
      highDensityStreak = 0;
      highDensitySeconds = 0;
    }
    if (highDensityStreak >= 4 && highDensitySeconds >= 24) {
      missedBreathCount++;
      diagnostics.push({
        code: "MISSING_QUIET_BREATH",
        severity: "high",
        beatId: beat.id,
        atSec: beat.audioEnd,
        message: `${highDensityStreak} consecutive high-density beats (${round3(highDensitySeconds)}s) without a QUIET_BREATH release.`,
      });
      highDensityStreak = 0;
      highDensitySeconds = 0;
    }
  }
  if (!hasQuietBreath && totalDuration >= 30) {
    diagnostics.push({
      code: "NO_QUIET_BREATH_IN_FILM",
      severity: "high",
      beatId: beats[Math.floor(beats.length * 0.65)].id,
      atSec: round3(totalDuration * 0.65),
      message: `Film runs ${totalDuration}s with zero QUIET_BREATH release beats; viewers experience sustained cognitive load.`,
    });
  }

  // 3. Pacing variance & shot-scale diversity
  const uniqueScales = [...new Set(beats.map((b) => b.shotScale))];
  const motionValues = beats.map((b) => b.motionEnergy);
  const wpmValues = beats.map((b) => b.wpm);
  const sonicValues = beats.map((b) => b.sonicDensity);
  const motionStd = round3(stdDev(motionValues));
  const wpmStd = round3(stdDev(wpmValues));
  const sonicStd = round3(stdDev(sonicValues));
  const motionRange = round3(Math.max(...motionValues) - Math.min(...motionValues));

  if (motionStd < 0.14 || (beats.length >= 3 && uniqueScales.length < 3)) {
    diagnostics.push({
      code: "FLAT_PACING_VARIANCE",
      severity: "high",
      beatId: beats[0].id,
      atSec: 0,
      message: `Flat visual pacing detected: motion σ=${motionStd} (<0.14), unique scales=${uniqueScales.length}/6.`,
    });
  }

  // 4. Audio/Video cut-lock detector (0ms lock = slide-deck cadence)
  const internalCuts = beats.slice(1).map((curr, idx) => {
    const prev = beats[idx];
    const rec = recommendCutForBoundary(prev, curr);
    const absOffset = Math.abs(curr.avOffsetSec);
    const locked = absOffset < 0.15;
    return {
      index: idx + 1,
      fromBeatId: prev.id,
      toBeatId: curr.id,
      audioBoundarySec: curr.audioStart,
      visualBoundarySec: curr.visualStart,
      avOffsetSec: curr.avOffsetSec,
      absOffsetSec: round3(absOffset),
      locked,
      actualCutType: locked
        ? "HARD_LOCK"
        : curr.avOffsetSec > 0
          ? "J_CUT"
          : "L_CUT",
      transition: curr.transition,
      recommended: rec,
    };
  });

  const lockedCutCount = internalCuts.filter((c) => c.locked).length;
  const lockedCutRatio = internalCuts.length
    ? round3(lockedCutCount / internalCuts.length)
    : 0;
  const meanAbsAvOffsetSec = internalCuts.length
    ? round3(
        internalCuts.reduce((acc, c) => acc + c.absOffsetSec, 0) /
          internalCuts.length,
      )
    : 0;

  if (internalCuts.length > 0 && lockedCutRatio > 0.5) {
    diagnostics.push({
      code: "RIGID_AV_LOCK",
      severity: "critical",
      beatId:
        internalCuts.find((c) => c.locked)?.toBeatId ||
        beats[1]?.id ||
        beats[0].id,
      atSec: internalCuts.find((c) => c.locked)?.visualBoundarySec || 0,
      message: `${lockedCutCount}/${internalCuts.length} cuts (${Math.round(lockedCutRatio * 100)}%) lock audio and video to 0ms boundaries ("narrated slide deck" cadence).`,
    });
  }

  // 5. Transition uniformity detector
  const uniqueTransitions = [...new Set(internalCuts.map((c) => c.transition))];
  if (internalCuts.length >= 3 && uniqueTransitions.length === 1) {
    diagnostics.push({
      code: "UNIFORM_TRANSITIONS",
      severity: "medium",
      beatId: internalCuts[0].toBeatId,
      atSec: internalCuts[0].visualBoundarySec,
      message: `All ${internalCuts.length} transitions use '${uniqueTransitions[0]}' instead of matching emotional beat shifts.`,
    });
  }

  // 6. <18px micro-label legibility floor detector (blind-critic refinement)
  const storyboardLabels = collectLabelSizes(storyboard, "storyboard");
  let microLabelViolationCount = 0;
  for (const item of storyboardLabels) {
    if (item.px < minLabelPx) {
      microLabelViolationCount++;
      diagnostics.push({
        code: "MICRO_LABEL_BELOW_FLOOR",
        severity: "high",
        beatId: beats[0].id,
        atSec: 0,
        measuredPx: item.px,
        minPx: minLabelPx,
        field: item.field,
        message: `Micro-label '${item.text}' (${item.field}) is ${item.px}px (<${minLabelPx}px floor at 1080p); raise label size to >=${minLabelPx}px for small-screen legibility.`,
      });
    }
  }
  for (const beat of beats) {
    for (const item of beat.labelSizes) {
      if (item.px < minLabelPx) {
        microLabelViolationCount++;
        diagnostics.push({
          code: "MICRO_LABEL_BELOW_FLOOR",
          severity: "high",
          beatId: beat.id,
          atSec: beat.visualStart,
          measuredPx: item.px,
          minPx: minLabelPx,
          field: item.field,
          message: `Beat '${beat.id}' micro-label '${item.text}' (${item.field}) is ${item.px}px (<${minLabelPx}px floor at 1080p); raise label size to >=${minLabelPx}px.`,
        });
      }
    }
  }

  // 7. Compute quantitative Cinema Rhythm & Health Scores (0..100)
  const scaleCoverage = clamp(uniqueScales.length / 6, 0, 1);
  const repeatPenalty =
    internalCuts.length > 0 ? consecutiveRepeats / internalCuts.length : 0;
  const scaleVarietyScore = Math.round(
    clamp(scaleCoverage * 0.65 + (1 - repeatPenalty) * 0.35, 0, 1) * 100,
  );

  const breathabilityScore = Math.round(
    clamp(
      (hasQuietBreath ? 0.65 : 0.1) +
        (missedBreathCount === 0
          ? 0.35
          : Math.max(0, 0.35 - missedBreathCount * 0.18)),
      0,
      1,
    ) * 100,
  );

  const pacingDynamicRangeScore = Math.round(
    clamp(
      clamp(motionStd / 0.22, 0, 1) * 0.45 +
        clamp(motionRange / 0.6, 0, 1) * 0.3 +
        clamp(sonicStd / 0.22, 0, 1) * 0.25,
      0,
      1,
    ) * 100,
  );

  const idealOffsetMatch = internalCuts.length
    ? internalCuts.filter(
        (c) => c.absOffsetSec >= 0.55 && c.absOffsetSec <= 1.2,
      ).length / internalCuts.length
    : 0;
  const hasBothJAndL =
    internalCuts.some((c) => c.actualCutType === "J_CUT") &&
    internalCuts.some((c) => c.actualCutType === "L_CUT");
  const transitionDiversity = clamp((uniqueTransitions.length - 1) / 3, 0, 1);
  const avDecouplingScore = Math.round(
    clamp(
      (1 - lockedCutRatio) * 0.45 +
        idealOffsetMatch * 0.3 +
        (hasBothJAndL ? 0.15 : 0) +
        transitionDiversity * 0.1,
      0,
      1,
    ) * 100,
  );

  const legibilityScore = Math.max(0, 100 - microLabelViolationCount * 25);
  const baseRhythmScore =
    scaleVarietyScore * 0.28 +
    breathabilityScore * 0.22 +
    pacingDynamicRangeScore * 0.22 +
    avDecouplingScore * 0.28;
  const legibilityPenalty = Math.min(35, microLabelViolationCount * 12);
  const cinemaRhythmScore = Math.max(
    0,
    Math.round(baseRhythmScore - legibilityPenalty),
  );

  // 8. Generate Pacing Heartbeat time-series (every stepSec)
  const series = [];
  for (let t = 0; t <= totalDuration + 1e-6; t += stepSec) {
    const time = round3(Math.min(t, totalDuration));
    const vBeat =
      beats.find((b) => time >= b.visualStart && time < b.visualEnd) ||
      beats[beats.length - 1];
    const aBeat =
      beats.find((b) => time >= b.audioStart && time < b.audioEnd) ||
      beats[beats.length - 1];

    const vProgress = clamp(
      (time - vBeat.visualStart) / Math.max(0.1, vBeat.visualDuration),
    );
    const intraWave =
      vBeat.shotScale === "QUIET_BREATH"
        ? 0.8 + 0.2 * Math.sin(vProgress * Math.PI)
        : 0.78 + 0.26 * Math.sin(Math.min(1, vProgress * 1.15) * Math.PI);

    const motionVelocity = round3(clamp(vBeat.motionEnergy * intraWave, 0, 1));

    const speaking = aBeat.sentences.length
      ? aBeat.sentences.some((s) => time >= s.start && time <= s.end)
      : time >= aBeat.speechStart && time <= aBeat.speechEnd;
    const spokenWpm = round3(speaking ? aBeat.wpm : 0);

    let sonicMod = 1.0;
    let activeCutEvent = null;
    for (const c of internalCuts) {
      const lo = Math.min(c.audioBoundarySec, c.visualBoundarySec);
      const hi = Math.max(c.audioBoundarySec, c.visualBoundarySec);
      if (!c.locked && time >= lo && time <= hi) {
        activeCutEvent = c.actualCutType;
        sonicMod = c.actualCutType === "J_CUT" ? 1.18 : 0.92;
      }
    }
    const sonicDensity = round3(clamp(aBeat.sonicDensity * sonicMod, 0, 1));
    const tension = round3(
      clamp(
        motionVelocity * 0.42 +
          clamp(spokenWpm / 190, 0, 1) * 0.28 +
          sonicDensity * 0.3,
        0,
        1,
      ),
    );

    series.push({
      t: time,
      visualBeatId: vBeat.id,
      audioBeatId: aBeat.id,
      shotScale: vBeat.shotScale,
      motionVelocity,
      spokenWpm,
      sonicDensity,
      tension,
      avOverlap: vBeat.id !== aBeat.id,
      cutEvent: activeCutEvent,
    });
  }

  return {
    schemaVersion: "storysmith-pacing-heartbeat/v1",
    title: storyboard.title || "Untitled Story",
    mode: storyboard.mode || (lockedCutRatio > 0.5 ? "baseline" : "cinema"),
    totalDurationSec: totalDuration,
    beatCount: beats.length,
    wordCount: beats.reduce((acc, b) => acc + b.words, 0),
    summary: {
      healthScore: cinemaRhythmScore,
      cinemaRhythmScore,
      scaleVarietyScore,
      breathabilityScore,
      pacingDynamicRangeScore,
      avDecouplingScore,
      legibilityScore,
      minLabelPxFloor: minLabelPx,
      microLabelViolationCount,
      uniqueScaleCount: uniqueScales.length,
      uniqueScales,
      consecutiveScaleRepeats: consecutiveRepeats,
      hasQuietBreath,
      motionStdDev: motionStd,
      motionRange,
      wpmStdDev: wpmStd,
      sonicStdDev: sonicStd,
      lockedCutCount,
      totalInternalCuts: internalCuts.length,
      lockedCutRatio,
      meanAbsAvOffsetSec,
      jCutCount: internalCuts.filter((c) => c.actualCutType === "J_CUT").length,
      lCutCount: internalCuts.filter((c) => c.actualCutType === "L_CUT").length,
      uniqueTransitions,
    },
    diagnostics,
    cuts: internalCuts,
    beats: beats.map((b, i) => ({
      ...b,
      recommendedCut: i === 0 ? null : internalCuts[i - 1].recommended,
    })),
    series,
  };
}

export function parseArgs(argv) {
  const opts = {
    help: false,
    selfTest: false,
    strict: false,
    plan: null,
    timing: null,
    jsonOut: null,
    jsonStdout: false,
    minLabelPx: MIN_MICRO_LABEL_PX,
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
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if (a === "--self-test") {
      opts.selfTest = true;
    } else if (a === "--strict") {
      opts.strict = true;
    } else if (a === "--plan") {
      opts.plan = nextValue(a, i++);
    } else if (a === "--timing") {
      opts.timing = nextValue(a, i++);
    } else if (a === "--out") {
      opts.jsonOut = nextValue(a, i++);
    } else if (a === "--json") {
      const peek = argv[i + 1];
      if (peek !== undefined && !peek.startsWith("-")) {
        opts.jsonOut = argv[++i];
      } else {
        opts.jsonStdout = true;
      }
    } else if (a === "--min-label-px") {
      const val = Number(nextValue(a, i++));
      if (!Number.isFinite(val) || val <= 0) {
        throw new Error("--min-label-px must be a positive number");
      }
      opts.minLabelPx = val;
    } else if (a.startsWith("-")) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!opts.plan) {
      opts.plan = a;
    } else {
      throw new Error(`Unexpected positional argument: ${a}`);
    }
  }

  return opts;
}

export function buildSelfTestFixtures() {
  const monotonousPlan = {
    title: "Slide-Deck Baseline (Synthetic)",
    mode: "baseline",
    beats: [
      {
        id: "b1",
        shotScale: "DATA_PROOF",
        spoken: "At ten past four the regional transfer queue crossed eighty percent load.",
        audioStart: 0,
        audioDuration: 7.0,
        visualStart: 0,
        visualEnd: 7.0,
        motionEnergy: 0.48,
        sonicDensity: 0.6,
        visualDensity: 0.74,
        transition: "fade_in",
        labels: [{ text: "substation-tag", fontSizePx: 12 }],
      },
      {
        id: "b2",
        shotScale: "DATA_PROOF",
        spoken: "Three hundred thousand households lost power inside ninety seconds.",
        audioStart: 7.0,
        audioDuration: 7.2,
        visualStart: 7.0,
        visualEnd: 14.2,
        motionEnergy: 0.5,
        sonicDensity: 0.62,
        visualDensity: 0.74,
        transition: "crossfade",
        minLabelPx: 14,
      },
      {
        id: "b3",
        shotScale: "DATA_PROOF",
        spoken: "Frequency dipped below fifty-nine point four hertz on every feeder.",
        audioStart: 14.2,
        audioDuration: 8.0,
        visualStart: 14.2,
        visualEnd: 22.2,
        motionEnergy: 0.47,
        sonicDensity: 0.61,
        visualDensity: 0.75,
        transition: "crossfade",
      },
      {
        id: "b4",
        shotScale: "DATA_PROOF",
        spoken: "An operator wrote a hand note beside the tripped relay panel.",
        audioStart: 22.2,
        audioDuration: 7.8,
        visualStart: 22.2,
        visualEnd: 30.0,
        motionEnergy: 0.49,
        sonicDensity: 0.59,
        visualDensity: 0.73,
        transition: "crossfade",
      },
      {
        id: "b5",
        shotScale: "DATA_PROOF",
        spoken: "No alarm cleared until the manual tie breaker opened eleven minutes later.",
        audioStart: 30.0,
        audioDuration: 7.5,
        visualStart: 30.0,
        visualEnd: 37.5,
        motionEnergy: 0.5,
        sonicDensity: 0.6,
        visualDensity: 0.74,
        transition: "crossfade",
      },
    ],
  };

  const cinemaPlan = {
    title: "Cinema Cut Showcase (Synthetic)",
    mode: "cinema",
    beats: [
      {
        id: "b1-world",
        role: "hook",
        shotScale: "MACRO_WORLD",
        spoken: "At ten past four, one feeder switch stood between calm and darkness.",
        audioStart: 0.0,
        audioDuration: 7.4,
        visualStart: 0.0,
        visualEnd: 8.22,
        motionEnergy: 0.44,
        sonicDensity: 0.52,
        visualDensity: 0.55,
        transition: "fade_in",
        minLabelPx: 22,
      },
      {
        id: "b2-stat",
        role: "shock",
        shotScale: "HERO_STAT",
        spoken: "Ninety seconds later, four hundred twenty thousand homes went dark.",
        audioStart: 7.4,
        audioDuration: 7.0,
        visualStart: 8.22,
        visualEnd: 13.64,
        motionEnergy: 0.8,
        sonicDensity: 0.45,
        visualDensity: 0.42,
        transition: "clean_cut",
        minLabelPx: 28,
      },
      {
        id: "b3-proof",
        role: "evidence",
        shotScale: "DATA_PROOF",
        spoken: "Telemetry shows voltage sagged across four corridors before any alarm sounded.",
        audioStart: 14.4,
        audioDuration: 8.6,
        visualStart: 13.64,
        visualEnd: 23.86,
        motionEnergy: 0.68,
        sonicDensity: 0.84,
        visualDensity: 0.85,
        transition: "camera_push_through",
        labels: [{ text: "59.4 Hz floor", fontSizePx: 20 }],
      },
      {
        id: "b4-human",
        role: "artifact",
        shotScale: "HUMAN_ARTIFACT",
        spoken: "In the shift log, one penciled line circled Relay Seven B twice.",
        audioStart: 23.0,
        audioDuration: 9.0,
        visualStart: 23.86,
        visualEnd: 31.15,
        motionEnergy: 0.46,
        sonicDensity: 0.64,
        visualDensity: 0.68,
        transition: "clean_cut",
        minLabelPx: 20,
      },
      {
        id: "b5-breath",
        role: "breath",
        shotScale: "QUIET_BREATH",
        spoken: "Nobody missed the failure. They missed the one wire that linked both buses.",
        audioStart: 32.0,
        audioDuration: 7.2,
        visualStart: 31.15,
        visualEnd: 40.1,
        motionEnergy: 0.14,
        sonicDensity: 0.16,
        visualDensity: 0.18,
        transition: "darkness_breath",
        minLabelPx: 24,
      },
      {
        id: "b6-contrast",
        role: "turn",
        shotScale: "TENSION_CONTRAST",
        spoken: "Isolate that tie early and the outage lasts zero minutes instead of eleven.",
        audioStart: 39.2,
        audioDuration: 7.6,
        visualStart: 40.1,
        visualEnd: 46.08,
        motionEnergy: 0.88,
        sonicDensity: 0.86,
        visualDensity: 0.78,
        transition: "clean_cut",
        minLabelPx: 22,
      },
      {
        id: "b7-resolve",
        role: "resolve",
        shotScale: "MACRO_WORLD",
        spoken: "One isolated relay turned a regional cascade into a quiet local trip.",
        audioStart: 46.8,
        audioDuration: 8.6,
        visualStart: 46.08,
        visualEnd: 55.4,
        motionEnergy: 0.36,
        sonicDensity: 0.42,
        visualDensity: 0.5,
        transition: "match_dissolve",
        minLabelPx: 20,
      },
    ],
  };

  return { monotonousPlan, cinemaPlan };
}

export function runSelfTest() {
  const { monotonousPlan, cinemaPlan } = buildSelfTestFixtures();
  const bad = analyzePacing(monotonousPlan);
  const good = analyzePacing(cinemaPlan);

  const badCodes = new Set(bad.diagnostics.map((d) => d.code));
  const requiredBadCodes = [
    "CONSECUTIVE_SCALE_REPEAT",
    "NO_QUIET_BREATH_IN_FILM",
    "FLAT_PACING_VARIANCE",
    "RIGID_AV_LOCK",
    "UNIFORM_TRANSITIONS",
    "MICRO_LABEL_BELOW_FLOOR",
  ];
  for (const code of requiredBadCodes) {
    if (!badCodes.has(code)) {
      throw new Error(`Self-test failed: baseline did not trigger ${code}`);
    }
  }
  if (bad.summary.healthScore >= 40) {
    throw new Error(
      `Self-test failed: expected monotonous baseline score < 40, got ${bad.summary.healthScore}`,
    );
  }
  if (good.diagnostics.length !== 0) {
    throw new Error(
      `Self-test failed: clean cinema plan had ${good.diagnostics.length} diagnostics: ${JSON.stringify(good.diagnostics)}`,
    );
  }
  if (good.summary.healthScore !== 100) {
    throw new Error(
      `Self-test failed: expected clean cinema plan score 100/100, got ${good.summary.healthScore}`,
    );
  }
  if (good.series.length < 100) {
    throw new Error(
      `Self-test failed: expected detailed pacing series, got ${good.series.length} samples`,
    );
  }

  return {
    passed: true,
    baselineScore: bad.summary.healthScore,
    baselineViolations: bad.diagnostics.length,
    cinemaScore: good.summary.healthScore,
    cinemaViolations: good.diagnostics.length,
  };
}

function formatSummary(result) {
  const s = result.summary;
  const lines = [
    `Shot-Scale Grammar & Pacing Heartbeat — ${result.title}`,
    `  Health Score: ${s.healthScore}/100 (scales ${s.uniqueScaleCount}/6, J-cuts ${s.jCutCount}, L-cuts ${s.lCutCount}, locked ${s.lockedCutCount}/${s.totalInternalCuts})`,
    `  Sub-scores:   variety=${s.scaleVarietyScore} · breath=${s.breathabilityScore} · dynamics=${s.pacingDynamicRangeScore} · av=${s.avDecouplingScore} · legibility=${s.legibilityScore}`,
    `  Diagnostics:  ${result.diagnostics.length} violation(s) (micro-label <${s.minLabelPxFloor}px: ${s.microLabelViolationCount})`,
  ];
  for (const d of result.diagnostics) {
    lines.push(`  [${d.severity.toUpperCase()}] ${d.code} @ ${d.atSec}s (${d.beatId}): ${d.message}`);
  }
  return lines.join("\n");
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(HELP);
      process.exit(0);
    }
    if (opts.selfTest) {
      const res = runSelfTest();
      console.log(
        `shot-grammar.mjs --self-test PASSED (baseline: ${res.baselineScore}/100 with ${res.baselineViolations} violations; cinema: ${res.cinemaScore}/100 with ${res.cinemaViolations} violations)`,
      );
      process.exit(0);
    }
    if (!opts.plan) {
      console.error(HELP);
      process.exit(1);
    }
    const storyboard = JSON.parse(fs.readFileSync(path.resolve(opts.plan), "utf8"));
    const timing = opts.timing
      ? JSON.parse(fs.readFileSync(path.resolve(opts.timing), "utf8"))
      : null;
    const result = analyzePacing(storyboard, timing, {
      minLabelPx: opts.minLabelPx,
    });

    if (opts.jsonOut) {
      const outPath = path.resolve(opts.jsonOut);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(result, null, 2) + "\n");
      console.log(
        `${formatSummary(result)}\n  Wrote JSON:   ${opts.jsonOut}`,
      );
    } else if (opts.jsonStdout) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatSummary(result));
    }

    if (opts.strict && result.diagnostics.length > 0) {
      process.exit(1);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
