#!/usr/bin/env node
// Walter Murch J-Cut / L-Cut Cinema Timeline Compiler, Automatic WebVTT
// Captions Generator, and Offline NLE Pacing Heartbeat Visualizer.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SHOT_SCALES,
  analyzePacing,
  mergeTiming,
  recommendCutForBoundary,
} from "./shot-grammar.mjs";
import {
  DEFAULT_MA_BUDGET,
  MAX_MA_BUDGET,
  compileJoHaKyuTimeline,
  normalizeMedium,
} from "./johakyu-pacing.mjs";

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

export const TRANSITION_SPECS = Object.freeze({
  fade_in: {
    durationSec: 0.45,
    kind: "fade_in",
    description: "Opening emergence from stage ground",
  },
  crossfade: {
    durationSec: 0.35,
    kind: "crossfade",
    description: "Uniform slide-deck dissolve",
  },
  clean_cut: {
    durationSec: 0.06,
    kind: "clean_cut",
    description: "Crisp 2-frame editorial cut on vocal/motion energy",
  },
  darkness_breath: {
    durationSec: 0.46,
    kind: "darkness_breath",
    description: "Intentional negative-space breath dip before/after emotional pivot",
  },
  camera_push_through: {
    durationSec: 0.42,
    kind: "camera_push_through",
    description: "Forward lens push bridging headline to empirical proof",
  },
  match_dissolve: {
    durationSec: 0.38,
    kind: "match_dissolve",
    description: "Geometric anchor dissolve locking contrast back to world scale",
  },
});

export const LOUDNORM_SPEC = Object.freeze({
  mode: "linear-two-pass",
  targetLufs: -16.0,
  targetTp: -1.5,
  lra: 7.0,
  foleyFlag: "--linear-loudnorm",
});

export const HELP = `node production/kit/cinema-cut.mjs [options]

Compiles an overlapped Walter Murch J-cut / L-cut cinema timeline from a beat
plan (and optional voice timing.json), snaps offsets to word/clause anchors,
emits beat-matched micro-transitions, sonic bridges compatible with
score-presets.py & foley.py two-pass linear loudnorm, an automatic WebVTT
captions sidecar (.vtt), and an optional offline NLE pacing heartbeat HTML view.

Options:
  --plan <file.json>       Input storyboard or beat plan JSON
                           (also accepted as first positional argument)
  --timing <file.json>     Optional voice timing.json with sentence/word timings
  --mode <cinema|baseline> Editorial mode (default: cinema)
  --pacing <default|johakyu>
                           Optional macro pacing profile: 'johakyu' applies Jo-Ha-Kyū
                           tempo curves and selective Signal-in-the-Void Ma turning points
  --ma-budget <1|2>        Max earned Ma turning points when --pacing johakyu (default: 2)
  --ma-duration <sec>      Target Ma pause duration (visual: 1.3-1.6s, audio-only: 0.9-1.2s)
  --medium <visual|audio-only>
                           Delivery medium for Ma ceilings when --pacing johakyu (default: visual)
  --fps <number>           Timeline frame rate (default: 30)
  --out <timeline.json>    Output compiled cinema timeline JSON
                           (auto-emits sibling <name>.vtt unless --vtt or --no-vtt)
  --vtt <captions.vtt>     Explicit output path for WebVTT sidecar captions
  --no-vtt                 Disable automatic sibling .vtt emission with --out
  --heartbeat <out.html>   Emit self-contained offline interactive NLE & pacing
                           heartbeat HTML visualizer (zero external URLs)
  --self-test              Run deterministic built-in verification suite
  --help, -h               Show this help`;

const PIVOT_WORDS = new Set([
  "but",
  "yet",
  "however",
  "instead",
  "until",
  "then",
  "while",
  "when",
  "before",
  "after",
  "still",
  "only",
  "zero",
  "never",
  "suddenly",
  "not",
]);

const MAGNITUDE_WORDS = new Set([
  "hundred",
  "thousand",
  "million",
  "billion",
  "percent",
  "minutes",
  "seconds",
  "hours",
  "days",
  "weeks",
  "twice",
  "three",
  "four",
  "five",
  "nine",
  "ten",
  "eleven",
]);

/**
 * Derive word and clause timestamps for a beat using explicit wordTimings /
 * clauses / sentences when present, or deterministic proportional timing over
 * speechStart..speechEnd.
 */
export function extractWordAnchors(beat) {
  const anchors = [];

  if (Array.isArray(beat.clauses) && beat.clauses.length > 0) {
    for (const c of beat.clauses) {
      const start = Number(c.start ?? c.at);
      const end = Number(c.end ?? start);
      const token = String(c.text || c.clause || "").trim();
      if (Number.isFinite(start) && token) {
        anchors.push({
          kind: "clause",
          token,
          atSec: round3(start),
          endSec: round3(Number.isFinite(end) ? end : start),
          priority: 100,
        });
      }
    }
  }

  if (Array.isArray(beat.wordTimings) && beat.wordTimings.length > 0) {
    beat.wordTimings.forEach((w, idx) => {
      const start = Number(w.start ?? w.at);
      const end = Number(w.end ?? start);
      const raw = String(w.word || w.text || "").trim();
      if (!Number.isFinite(start) || !raw) return;
      const clean = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
      const hasClausePunct = /[,;:—–.?!]$/.test(raw);
      const isNumeric = /\d/.test(raw) || MAGNITUDE_WORDS.has(clean);
      const isPivot = PIVOT_WORDS.has(clean);
      const priority =
        (hasClausePunct ? 88 : 0) +
        (isPivot ? 82 : 0) +
        (isNumeric ? 78 : 0) +
        (idx > 0 ? 45 : 30);
      anchors.push({
        kind: hasClausePunct ? "clause" : "word",
        token: raw,
        atSec: round3(hasClausePunct ? end : start),
        endSec: round3(end),
        priority,
      });
    });
    return anchors;
  }

  const segments =
    Array.isArray(beat.sentences) && beat.sentences.length > 0
      ? beat.sentences.map((s) => ({
          text: String(s.text || "").trim(),
          start: Number(s.start),
          end: Number(s.end),
        }))
      : [
          {
            text: String(beat.spoken || "").trim(),
            start: Number(beat.speechStart ?? beat.audioStart ?? 0),
            end: Number(beat.speechEnd ?? beat.audioEnd ?? 0),
          },
        ];

  for (const seg of segments) {
    if (!seg.text || !(seg.end > seg.start)) continue;
    const rawWords = seg.text.split(/\s+/).filter(Boolean);
    if (!rawWords.length) continue;

    // Weight duration slightly by character length + clause punctuation pauses
    const weights = rawWords.map((w) => {
      const base = Math.max(2, w.replace(/[^a-zA-Z0-9]/g, "").length);
      const punctPause = /[,;:—–]$/.test(w) ? 3.5 : /[.?!]$/.test(w) ? 5 : 0;
      return base + punctPause;
    });
    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
    const span = seg.end - seg.start;

    let acc = 0;
    for (let i = 0; i < rawWords.length; i++) {
      const w = rawWords[i];
      const wStart = seg.start + (acc / totalWeight) * span;
      acc += weights[i];
      const wEnd = seg.start + (acc / totalWeight) * span;
      const clean = w.toLowerCase().replace(/[^a-z0-9]/g, "");
      const hasClausePunct = /[,;:—–.?!]$/.test(w);
      const isNumeric = /\d/.test(w) || MAGNITUDE_WORDS.has(clean);
      const isPivot = PIVOT_WORDS.has(clean);

      if (hasClausePunct) {
        anchors.push({
          kind: "clause",
          token: w,
          atSec: round3(wEnd),
          endSec: round3(wEnd),
          priority: 92,
        });
      }
      anchors.push({
        kind: isPivot || isNumeric ? "clause_pivot" : "word",
        token: w,
        atSec: round3(wStart),
        endSec: round3(wEnd),
        priority: isPivot ? 84 : isNumeric ? 78 : 42,
      });
    }
  }

  return anchors;
}

/**
 * Find the strongest word/clause cut anchor inside the legal J-cut or L-cut
 * window around boundary curr.audioStart.
 */
export function findCutAnchor(prev, curr, desiredType, { minAbs, maxAbs, fallbackAbs }) {
  const boundary = curr.audioStart;

  if (desiredType === "J_CUT") {
    const lo = boundary + minAbs;
    const hi = boundary + maxAbs;
    const target = boundary + clamp(fallbackAbs, minAbs, maxAbs);
    const candidates = extractWordAnchors(curr).filter(
      (a) => a.atSec >= lo && a.atSec <= hi,
    );
    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        const scoreA = a.priority - Math.abs(a.atSec - target) * 18;
        const scoreB = b.priority - Math.abs(b.atSec - target) * 18;
        return scoreB - scoreA;
      });
      const best = candidates[0];
      const offsetSec = round3(clamp(best.atSec - boundary, minAbs, maxAbs));
      return {
        offsetSec,
        anchor: {
          kind: best.kind,
          token: best.token,
          atSec: round3(boundary + offsetSec),
          offsetSec,
          sourceBeatId: curr.id,
        },
      };
    }
    const offsetSec = round3(clamp(fallbackAbs, minAbs, maxAbs));
    return {
      offsetSec,
      anchor: {
        kind: "fallback",
        token: curr.spoken.split(/\s+/).slice(0, 3).join(" "),
        atSec: round3(boundary + offsetSec),
        offsetSec,
        sourceBeatId: curr.id,
      },
    };
  }

  if (desiredType === "L_CUT") {
    const lo = boundary - maxAbs;
    const hi = boundary - minAbs;
    const target = boundary - clamp(fallbackAbs, minAbs, maxAbs);
    const candidates = extractWordAnchors(prev).filter(
      (a) => a.atSec >= lo && a.atSec <= hi,
    );
    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        const scoreA = a.priority - Math.abs(a.atSec - target) * 18;
        const scoreB = b.priority - Math.abs(b.atSec - target) * 18;
        return scoreB - scoreA;
      });
      const best = candidates[0];
      const offsetSec = round3(-clamp(boundary - best.atSec, minAbs, maxAbs));
      return {
        offsetSec,
        anchor: {
          kind: best.kind,
          token: best.token,
          atSec: round3(boundary + offsetSec),
          offsetSec,
          sourceBeatId: prev.id,
        },
      };
    }
    const offsetSec = round3(-clamp(fallbackAbs, minAbs, maxAbs));
    return {
      offsetSec,
      anchor: {
        kind: "fallback",
        token: prev.spoken.split(/\s+/).slice(-3).join(" "),
        atSec: round3(boundary + offsetSec),
        offsetSec,
        sourceBeatId: prev.id,
      },
    };
  }

  return { offsetSec: 0, anchor: null };
}

/**
 * Compile a deterministic Walter Murch J/L-cut visual + audio cinema timeline
 * from a beat plan / storyboard and optional voice timing.json.
 */
export function compileCinemaTimeline(storyboard, timing = null, opts = {}) {
  const mode = opts.mode === "baseline" ? "baseline" : "cinema";
  const pacing = opts.pacing === "johakyu" ? "johakyu" : null;

  let jhk = null;
  let effectiveStoryboard = storyboard;
  if (pacing === "johakyu" && mode !== "baseline") {
    jhk = compileJoHaKyuTimeline(storyboard, timing, {
      mode: "johakyu",
      fps: opts.fps,
      maBudget: opts.maBudget ?? DEFAULT_MA_BUDGET,
      maDurationSec: opts.maDurationSec ?? null,
      medium: opts.medium || "visual",
    });
    if (!timing) {
      effectiveStoryboard = {
        ...storyboard,
        beats: (storyboard.beats || []).map((rb, idx) => {
          const jb = jhk.beats[idx];
          if (!jb) return rb;
          return {
            ...rb,
            seconds: jb.audioDuration,
            pause: jb.pause,
            motionEnergy: rb.motionEnergy ?? jb.motionEnergy,
            visualDensity: rb.visualDensity ?? jb.visualDensity,
          };
        }),
      };
    }
  }

  const baseBeats = mergeTiming(effectiveStoryboard, timing);
  if (baseBeats.length < 2) {
    throw new Error("Cinema timeline compiler requires at least 2 beats.");
  }

  const totalDuration = round3(baseBeats[baseBeats.length - 1].audioEnd);
  const visualStarts = new Array(baseBeats.length).fill(0);
  const cutMeta = new Array(baseBeats.length).fill(null);

  cutMeta[0] = {
    cutType: "OPEN",
    avOffsetSec: 0,
    transition: "fade_in",
    transitionDurationSec: TRANSITION_SPECS.fade_in.durationSec,
    sonicBridge: null,
    anchor: null,
    rationale: "Film opens cleanly with establishing frame.",
  };

  for (let i = 1; i < baseBeats.length; i++) {
    const prev = baseBeats[i - 1];
    const curr = baseBeats[i];
    const rawBeat = storyboard.beats[i] || {};

    if (mode === "baseline") {
      visualStarts[i] = curr.audioStart;
      cutMeta[i] = {
        cutType: "HARD_LOCK",
        avOffsetSec: 0,
        transition: "crossfade",
        transitionDurationSec: TRANSITION_SPECS.crossfade.durationSec,
        sonicBridge: null,
        anchor: null,
        rationale: "Beat-locked 0ms audio/video boundary (standard slide-deck edit).",
      };
      continue;
    }

    const rec = recommendCutForBoundary(prev, curr);
    const desiredType = rawBeat.cinemaCut?.type || rec.cutType;
    const transition = rawBeat.cinemaCut?.transition || rec.transition;
    const tSpec = TRANSITION_SPECS[transition] || TRANSITION_SPECS.clean_cut;

    let chosenOffset = 0;
    let anchor = null;

    if (rawBeat.cinemaCut?.offsetSec !== undefined) {
      const explicit = Number(rawBeat.cinemaCut.offsetSec);
      if (desiredType === "J_CUT") {
        const maxLead = Math.min(1.1, Math.max(0.6, curr.audioDuration - 2.0));
        chosenOffset = round3(clamp(Math.abs(explicit), 0.6, maxLead));
      } else if (desiredType === "L_CUT") {
        const maxCarry = Math.min(1.0, Math.max(0.6, prev.audioDuration - 2.0));
        chosenOffset = round3(-clamp(Math.abs(explicit), 0.6, maxCarry));
      } else {
        chosenOffset = 0;
      }
      anchor = {
        kind: "explicit",
        token: rawBeat.cinemaCut?.anchorWord || "explicit-offset",
        atSec: round3(curr.audioStart + chosenOffset),
        offsetSec: chosenOffset,
        sourceBeatId: desiredType === "L_CUT" ? prev.id : curr.id,
      };
    } else if (desiredType === "J_CUT") {
      const maxLead = Math.min(1.1, Math.max(0.6, curr.audioDuration - 2.0));
      const found = findCutAnchor(prev, curr, "J_CUT", {
        minAbs: 0.6,
        maxAbs: maxLead,
        fallbackAbs: Math.abs(rec.recommendedOffsetSec),
      });
      chosenOffset = found.offsetSec;
      anchor = found.anchor;
    } else if (desiredType === "L_CUT") {
      const maxCarry = Math.min(1.0, Math.max(0.6, prev.audioDuration - 2.0));
      const found = findCutAnchor(prev, curr, "L_CUT", {
        minAbs: 0.6,
        maxAbs: maxCarry,
        fallbackAbs: Math.abs(rec.recommendedOffsetSec),
      });
      chosenOffset = found.offsetSec;
      anchor = found.anchor;
    }

    const vStart = round3(
      clamp(
        curr.audioStart + chosenOffset,
        visualStarts[i - 1] + 1.8,
        totalDuration - 1.8,
      ),
    );
    const actualOffset = round3(vStart - curr.audioStart);
    if (anchor) {
      anchor = { ...anchor, atSec: vStart, offsetSec: actualOffset };
    }

    let sonicBridge = null;
    if (actualOffset > 0.15) {
      sonicBridge = {
        kind: "j_cut_preswell",
        startSec: round3(Math.max(0, curr.audioStart - 0.15)),
        peakSec: vStart,
        durationSec: round3(Math.max(0.45, vStart - curr.audioStart + 0.18)),
        gain: 0.24,
        note: `Voice enters at ${curr.audioStart}s; sonic preswell pulls eye to visual cut at ${vStart}s (+${actualOffset}s, anchor: ${anchor?.token || "turn"}).`,
      };
    } else if (actualOffset < -0.15) {
      sonicBridge = {
        kind: "l_cut_resonance_tail",
        startSec: round3(Math.max(0, vStart - 0.12)),
        carryEndSec: round3(Math.min(totalDuration, curr.audioStart + 0.25)),
        durationSec: round3(Math.max(0.6, curr.audioStart - vStart + 0.35)),
        gain: 0.2,
        note: `Picture cuts early at ${vStart}s (${actualOffset}s, anchor: ${anchor?.token || "linger"}); outgoing vocal/sonic tail bridges to ${curr.audioStart}s.`,
      };
    }

    visualStarts[i] = vStart;
    cutMeta[i] = {
      cutType:
        actualOffset > 0.15
          ? "J_CUT"
          : actualOffset < -0.15
            ? "L_CUT"
            : "HARD_LOCK",
      avOffsetSec: actualOffset,
      transition,
      transitionDurationSec: tSpec.durationSec,
      sonicBridge,
      anchor,
      rationale: rawBeat.cinemaCut?.rationale || rec.rationale,
    };
  }

  const compiledBeats = baseBeats.map((b, i) => {
    const rawBeat = storyboard.beats[i] || {};
    const vStart = visualStarts[i];
    const vEnd = i < baseBeats.length - 1 ? visualStarts[i + 1] : totalDuration;
    const cm = cutMeta[i];

    const effectiveScale = mode === "baseline" ? "DATA_PROOF" : b.shotScale;
    const effectiveMotion =
      mode === "baseline" ? round3(0.46 + (i % 2) * 0.05) : b.motionEnergy;
    const effectiveSonic =
      mode === "baseline" ? round3(0.58 + (i % 3) * 0.03) : b.sonicDensity;
    const effectiveVisualDensity =
      mode === "baseline" ? 0.72 : b.visualDensity;

    const jb = jhk ? jhk.beats[i] : null;
    const johakyuFields = jb
      ? {
          movement: jb.movement,
          movementKanji: jb.movementKanji,
          isMaAnchor: jb.isMaAnchor,
          speed: jb.speed,
          targetWpm: jb.targetWpm,
          layoutTemplate: jb.layoutTemplate,
          densityTier: jb.densityTier,
          pacingPattern: jb.pacingPattern,
          ...(jb.maWindow ? { maWindow: jb.maWindow } : {}),
          ...(jb.visualDrift ? { visualDrift: jb.visualDrift } : {}),
        }
      : {};

    return {
      ...b,
      shotScale: effectiveScale,
      shotScaleMeta: SHOT_SCALES[effectiveScale],
      motionEnergy: effectiveMotion,
      sonicDensity: effectiveSonic,
      visualDensity: effectiveVisualDensity,
      visualStart: round3(vStart),
      visualEnd: round3(vEnd),
      visualDuration: round3(vEnd - vStart),
      avOffsetSec: cm.avOffsetSec,
      cutType: cm.cutType,
      transition: cm.transition,
      transitionDurationSec: cm.transitionDurationSec,
      sonicBridge: cm.sonicBridge,
      anchor: cm.anchor,
      cutRationale: cm.rationale,
      kicker: rawBeat.kicker || "",
      headline: rawBeat.headline || "",
      subline: rawBeat.subline || "",
      metric: rawBeat.metric || null,
      labels: rawBeat.labels || undefined,
      minLabelPx: rawBeat.minLabelPx || undefined,
      typography: rawBeat.typography || undefined,
      visualPayload: rawBeat.visualPayload || {},
      ...johakyuFields,
    };
  });

  const compiledStoryboard = {
    title: storyboard.title,
    look: storyboard.look || "obsidian",
    mode,
    typography: storyboard.typography || undefined,
    minLabelPx: storyboard.minLabelPx || undefined,
    beats: compiledBeats,
  };
  const heartbeat = analyzePacing(compiledStoryboard, timing);

  const sonicBridges = compiledBeats
    .filter((b) => b.sonicBridge)
    .map((b) => ({
      beatId: b.id,
      cutType: b.cutType,
      transition: b.transition,
      ...b.sonicBridge,
    }));

  const hushWindows = compiledBeats
    .filter((b) => b.shotScale === "QUIET_BREATH")
    .map((b) => ({
      beatId: b.id,
      startSec: b.visualStart,
      endSec: b.visualEnd,
      depth: 0.1,
    }));

  const maWindows = jhk ? jhk.scoreCues.maWindows : undefined;

  return {
    schemaVersion: "storysmith-cinema-timeline/v1",
    title: storyboard.title || "Untitled Story",
    subtitle: storyboard.subtitle || "",
    look: storyboard.look || "obsidian",
    mode,
    ...(jhk ? { pacing: "johakyu" } : {}),
    fps: Number(opts.fps || 30),
    width: Number(opts.width || 1920),
    height: Number(opts.height || 1080),
    durationSec: totalDuration,
    beats: compiledBeats,
    sonicBridges,
    soundSpec: {
      scorePresetsCompatible: true,
      theme: storyboard.look || "obsidian",
      duck: 0.58,
      hushWindows,
      ...(maWindows ? { maWindows } : {}),
      loudnorm: LOUDNORM_SPEC,
    },
    ...(jhk
      ? {
          johakyu: {
            medium: jhk.medium,
            movementShares: jhk.movementShares,
            pacingSummary: jhk.pacingSummary,
            maPolicy: jhk.maPolicy,
            antiRepetition: jhk.antiRepetition,
            maEvent: jhk.maEvent,
            maEvents: jhk.maEvents,
          },
        }
      : {}),
    heartbeat,
  };
}

/**
 * Format seconds as WebVTT timestamp HH:MM:SS.mmm.
 */
export function formatVttTime(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const totalMs = Math.round(safe * 1000);
  const hrs = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

function splitCaptionChunks(text, maxChars = 76) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  // Prefer splitting on sentence or clause punctuation first
  const clauses = cleaned
    .split(/(?<=[.?!;:,—–])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks = [];
  let buf = "";
  for (const clause of clauses) {
    if (!buf) {
      buf = clause;
    } else if ((buf + " " + clause).length <= maxChars) {
      buf += " " + clause;
    } else {
      chunks.push(buf);
      buf = clause;
    }
  }
  if (buf) chunks.push(buf);

  // Hard wrap any oversized clause cleanly at word boundaries
  const finalChunks = [];
  for (const chunk of chunks) {
    if (chunk.length <= maxChars) {
      finalChunks.push(chunk);
      continue;
    }
    const words = chunk.split(" ");
    let line = "";
    for (const w of words) {
      if (!line) line = w;
      else if ((line + " " + w).length <= maxChars) line += " " + w;
      else {
        finalChunks.push(line);
        line = w;
      }
    }
    if (line) finalChunks.push(line);
  }
  return finalChunks;
}

/**
 * Generate a WebVTT (.vtt) sidecar captions file from a compiled cinema
 * timeline for muted corporate / mobile viewing clarity.
 */
export function generateWebVtt(timeline) {
  const beats = Array.isArray(timeline?.beats) ? timeline.beats : [];
  const cues = [];
  let prevEnd = 0;

  for (const beat of beats) {
    const sentences =
      Array.isArray(beat.sentences) && beat.sentences.length > 0
        ? beat.sentences
        : [
            {
              text: beat.spoken || "",
              start: beat.speechStart ?? beat.audioStart,
              end: beat.speechEnd ?? beat.audioEnd,
            },
          ];

    for (const seg of sentences) {
      const text = String(seg.text || "").trim();
      if (!text) continue;
      const rawStart = Number(seg.start ?? beat.audioStart ?? prevEnd);
      const rawEnd = Number(seg.end ?? beat.audioEnd ?? rawStart + 2);
      const segStart = Math.max(prevEnd, rawStart);
      const segEnd = Math.max(segStart + 0.35, rawEnd);
      const chunks = splitCaptionChunks(text);
      const totalChars = chunks.reduce((acc, c) => acc + c.length, 0) || 1;

      let cursor = segStart;
      for (let i = 0; i < chunks.length; i++) {
        const piece = chunks[i];
        const share = (piece.length / totalChars) * (segEnd - segStart);
        const start = Math.max(prevEnd, cursor);
        const end =
          i === chunks.length - 1
            ? Math.max(start + 0.25, segEnd)
            : Math.max(start + 0.25, cursor + share);
        cues.push({
          beatId: beat.id,
          start: round3(start),
          end: round3(end),
          text: piece,
        });
        cursor = end;
        prevEnd = end;
      }
    }
  }

  const lines = ["WEBVTT", ""];
  cues.forEach((cue, idx) => {
    lines.push(String(idx + 1));
    lines.push(`${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}`);
    lines.push(cue.text);
    lines.push("");
  });
  return lines.join("\n");
}

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Render a 100% self-contained, zero-CDN offline interactive NLE timeline &
 * Pacing Heartbeat HTML visualizer (zero external URLs).
 */
export function renderHeartbeatHtml(timeline, opts = {}) {
  const baseline = opts.baselineTimeline || null;
  const payload = JSON.stringify({
    timeline,
    baseline,
    scales: SHOT_SCALES,
  }).replaceAll("<", "\\u003c");

  const title = escapeHtml(timeline.title || "Cinema Cut Pacing Heartbeat");
  const s = timeline.heartbeat?.summary || {};

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} · Cinema Cut &amp; Pacing Heartbeat</title>
<style>
  :root {
    --bg: #070A10;
    --surface: #0D131E;
    --surface2: #121A28;
    --border: #1E293B;
    --text: #E8EEF8;
    --muted: #94A3B8;
    --dim: #64748B;
    --cyan: #38BDF8;
    --emerald: #34D399;
    --amber: #FBBF24;
    --rose: #FB7185;
    --violet: #A78BFA;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    line-height: 1.45;
    padding: 28px 32px 56px;
    max-width: 1440px;
    margin: 0 auto;
  }
  .mono { font-variant-numeric: tabular-nums; font-family: ui-monospace, "SF Mono", Menlo, monospace; }
  header {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px;
    border-bottom: 1px solid var(--border); padding-bottom: 16px; margin-bottom: 20px;
  }
  .kicker { font-size: 11px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--cyan); margin-bottom: 6px; }
  h1 { font-size: 26px; font-weight: 750; letter-spacing: -0.02em; }
  .subtitle { font-size: 13.5px; color: var(--muted); margin-top: 4px; }
  .controls { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button {
    background: var(--surface2); color: var(--text); border: 1px solid var(--border);
    padding: 8px 14px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  button:hover { border-color: var(--cyan); }
  button.play-btn { background: rgba(52,211,153,0.16); border-color: rgba(52,211,153,0.45); color: #A7F3D0; }

  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 18px; }
  .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 15px 17px; }
  .kpi-label { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); font-weight: 700; }
  .kpi-val { font-size: 26px; font-weight: 800; margin-top: 8px; letter-spacing: -0.02em; }
  .kpi-sub { font-size: 12px; color: var(--muted); margin-top: 4px; }
  .good { color: var(--emerald); }
  .accent { color: var(--cyan); }
  .warn { color: var(--amber); }
  .bad { color: var(--rose); }

  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 18px 20px; margin-bottom: 18px; }
  .card-head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
  .card-title { font-size: 16px; font-weight: 700; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .badge { font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 6px; letter-spacing: 0.05em; text-transform: uppercase; }
  .badge-good { background: rgba(52,211,153,0.14); color: var(--emerald); border: 1px solid rgba(52,211,153,0.35); }
  .badge-warn { background: rgba(251,191,36,0.14); color: var(--amber); border: 1px solid rgba(251,191,36,0.35); }

  .scrubber-bar {
    display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
    background: var(--surface2); border: 1px solid var(--border);
    border-radius: 10px; padding: 10px 14px; margin-bottom: 16px;
  }
  input[type="range"] { flex: 1; min-width: 200px; accent-color: var(--cyan); cursor: pointer; }
  .time-readout { font-size: 14px; font-weight: 700; color: var(--cyan); min-width: 130px; }

  .inspector {
    display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 14px;
    background: #0A0F18; border: 1px solid #1E2D42; border-radius: 10px; padding: 14px 16px; margin-bottom: 18px;
  }
  .ins-col h4 { font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: var(--muted); margin-bottom: 6px; }
  .ins-body { font-size: 13px; color: #E2E8F0; }
  .ins-meta { font-size: 12px; color: var(--muted); margin-top: 6px; }

  .nle-wrap { position: relative; user-select: none; }
  .track-row { display: grid; grid-template-columns: 118px 1fr; align-items: center; gap: 10px; margin-bottom: 8px; }
  .track-label { font-size: 11px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; text-align: right; }
  .track-lane {
    position: relative; height: 38px; background: #090D15; border: 1px solid #182233; border-radius: 7px; overflow: hidden; cursor: crosshair;
  }
  .track-lane.thin { height: 24px; }
  .clip {
    position: absolute; top: 3px; bottom: 3px; border-radius: 5px; padding: 0 7px;
    display: flex; align-items: center; justify-content: space-between; overflow: hidden; white-space: nowrap;
    font-size: 11px; font-weight: 700; border: 1px solid rgba(255,255,255,0.16);
  }
  .clip.audio { background: rgba(148,163,184,0.14); border-color: rgba(148,163,184,0.32); color: #CBD5E1; font-weight: 600; }
  .clip.bridge-j { background: rgba(56,189,248,0.22); border-color: rgba(56,189,248,0.55); color: #7DD3FC; font-size: 10px; }
  .clip.bridge-l { background: rgba(251,191,36,0.22); border-color: rgba(251,191,36,0.55); color: #FDE68A; font-size: 10px; }
  .clip.hush { background: rgba(167,139,250,0.18); border-color: rgba(167,139,250,0.5); color: #DDD6FE; font-size: 10px; }
  .playhead {
    position: absolute; top: 0; bottom: 0; width: 2px; background: #F8FAFC;
    box-shadow: 0 0 10px rgba(56,189,248,0.9); pointer-events: none; z-index: 10;
  }
  .legend { display: flex; flex-wrap: wrap; gap: 12px; font-size: 12px; color: var(--muted); align-items: center; }
  .leg-item { display: inline-flex; align-items: center; gap: 6px; }
  .swatch { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }

  svg.chart { width: 100%; height: 240px; display: block; cursor: crosshair; }

  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th { text-align: left; padding: 9px 10px; color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; border-bottom: 1px solid var(--border); }
  td { padding: 9px 10px; border-bottom: 1px solid #151E2D; }
  tr:hover td { background: rgba(56,189,248,0.05); cursor: pointer; }

  .diag-list { list-style: none; display: flex; flex-direction: column; gap: 8px; }
  .diag-item { background: #0A0F18; border: 1px solid #1B2536; border-radius: 8px; padding: 10px 12px; font-size: 12.5px; }
  .clean-pass {
    background: rgba(52,211,153,0.08); border: 1px solid rgba(52,211,153,0.3); border-radius: 10px;
    padding: 14px 16px; color: #A7F3D0; font-size: 13px;
  }

  @media (max-width: 960px) {
    .kpis, .inspector { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
  <header>
    <div>
      <div class="kicker">StorySmith Studio · Cinema Cut &amp; Shot-Scale Grammar Engine</div>
      <h1>${title}</h1>
      <div class="subtitle">${timeline.durationSec}s · ${timeline.beats.length} beats · ${s.jCutCount || 0} J-cuts · ${s.lCutCount || 0} L-cuts · Two-Pass Linear Loudnorm (${LOUDNORM_SPEC.targetLufs} LUFS, LRA ${LOUDNORM_SPEC.lra})</div>
    </div>
    <div class="controls">
      <button id="btnPlay" class="play-btn">Play Timeline</button>
    </div>
  </header>

  <section class="kpis" id="kpiStrip"></section>

  <section class="scrubber-bar">
    <span class="time-readout mono" id="timeReadout">t = 0.00s / ${timeline.durationSec}s</span>
    <input id="scrubber" type="range" min="0" max="${timeline.durationSec}" step="0.05" value="0" aria-label="Timeline scrubber" />
  </section>

  <section class="inspector" id="inspector"></section>

  <section class="card">
    <div class="card-head">
      <div class="card-title">
        Dual-Track NLE Cut Architecture (Picture vs. Voice &amp; Sonic Bridges)
        <span class="badge ${timeline.heartbeat?.diagnostics?.length ? "badge-warn" : "badge-good"}">Health Score ${s.healthScore ?? 0}/100</span>
      </div>
      <div class="legend" id="scaleLegend"></div>
    </div>
    <div class="nle-wrap" id="nleTimeline"></div>
  </section>

  <section class="card">
    <div class="card-head">
      <div class="card-title">Tension–Release Pacing Heartbeat Curves (0.25s Resolution)</div>
      <div class="legend">
        <span class="leg-item"><span class="swatch" style="background:#38BDF8"></span>Motion Velocity</span>
        <span class="leg-item"><span class="swatch" style="background:#FBBF24"></span>Spoken WPM</span>
        <span class="leg-item"><span class="swatch" style="background:#34D399"></span>Sonic Density</span>
        <span class="leg-item"><span class="swatch" style="background:rgba(167,139,250,0.45)"></span>QUIET_BREATH Trough</span>
      </div>
    </div>
    <svg id="heartbeatSvg" class="chart" viewBox="0 0 1200 240" preserveAspectRatio="none"></svg>
  </section>

  <section class="card">
    <div class="card-head">
      <div class="card-title">Compiled Cut Sheet, Clause Anchors &amp; Micro-Transitions</div>
      <div class="legend">Click any row to scrub directly to that cut</div>
    </div>
    <div style="overflow-x:auto"><table id="cutTable"></table></div>
  </section>

  <section class="card">
    <div class="card-head">
      <div class="card-title">Shot-Scale Grammar &amp; Legibility Audit</div>
    </div>
    <div id="diagContainer"></div>
  </section>

<script>
(() => {
  const DATA = ${payload};
  const tl = DATA.timeline;
  const hb = tl.heartbeat;
  const scales = DATA.scales;
  const dur = Math.max(0.1, tl.durationSec || hb.totalDurationSec || 1);
  let curT = 0;
  let playing = false;
  let rafId = null;
  let lastTs = 0;

  const pct = (sec) => ((Math.max(0, Math.min(dur, sec)) / dur) * 100).toFixed(3) + "%";
  const esc = (str) => String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const s = hb.summary;
  document.getElementById("kpiStrip").innerHTML = [
    { label: "Cinema Health Score", val: s.healthScore + " / 100", cls: s.healthScore >= 80 ? "good" : "warn", sub: hb.diagnostics.length + " grammar diagnostics" },
    { label: "Shot-Scale Variety", val: s.uniqueScaleCount + " / 6", cls: "accent", sub: s.consecutiveScaleRepeats + " consecutive repeats" },
    { label: "J/L-Cut Decoupling", val: s.jCutCount + " J · " + s.lCutCount + " L", cls: s.lockedCutCount === 0 ? "good" : "bad", sub: "Mean |offset| " + s.meanAbsAvOffsetSec + "s · " + s.lockedCutCount + " locked" },
    { label: "Motion Dynamic Range", val: "σ = " + s.motionStdDev, cls: s.motionStdDev >= 0.14 ? "good" : "bad", sub: "Range " + s.motionRange + " · Quiet breath: " + (s.hasQuietBreath ? "Yes" : "No") },
  ].map((k) => '<div class="kpi"><div class="kpi-label">' + k.label + '</div><div class="kpi-val mono ' + k.cls + '">' + k.val + '</div><div class="kpi-sub">' + k.sub + '</div></div>').join("");

  document.getElementById("scaleLegend").innerHTML = Object.values(scales).map((sc) =>
    '<span class="leg-item"><span class="swatch" style="background:' + sc.color + '"></span>' + sc.label + '</span>'
  ).join("");

  function renderNle() {
    const visualClips = tl.beats.map((b) => {
      const col = (scales[b.shotScale] && scales[b.shotScale].color) || "#38BDF8";
      return '<div class="clip" style="left:' + pct(b.visualStart) + ';width:' + pct(b.visualDuration) + ';background:' + col + '26;border-color:' + col + '88;color:#F8FAFC" title="' + esc(b.id + " (" + b.shotScale + ")") + '"><span>' + esc(b.id) + '</span><span class="mono" style="opacity:0.75">' + esc(b.shotScale) + '</span></div>';
    }).join("");

    const audioClips = tl.beats.map((b) =>
      '<div class="clip audio" style="left:' + pct(b.audioStart) + ';width:' + pct(b.audioDuration) + '" title="' + esc(b.spoken) + '"><span>' + esc(b.id) + '</span><span class="mono">' + b.wpm + ' wpm</span></div>'
    ).join("");

    const bridgeClips = (tl.sonicBridges || []).map((br) => {
      const cls = br.cutType === "J_CUT" ? "bridge-j" : "bridge-l";
      return '<div class="clip ' + cls + '" style="left:' + pct(br.startSec) + ';width:' + pct(br.durationSec) + '" title="' + esc(br.note) + '">' + esc(br.cutType) + '</div>';
    }).join("") + (tl.soundSpec?.hushWindows || []).map((hw) =>
      '<div class="clip hush" style="left:' + pct(hw.startSec) + ';width:' + pct(hw.endSec - hw.startSec) + '">HUSH</div>'
    ).join("");

    document.getElementById("nleTimeline").innerHTML =
      '<div class="track-row"><div class="track-label">V1 Picture</div><div class="track-lane" data-lane="1">' + visualClips + '<div class="playhead" data-ph="1"></div></div></div>' +
      '<div class="track-row"><div class="track-label">A1 Voice</div><div class="track-lane" data-lane="1">' + audioClips + '<div class="playhead" data-ph="1"></div></div></div>' +
      '<div class="track-row"><div class="track-label">A2 Bridges</div><div class="track-lane thin" data-lane="1">' + bridgeClips + '<div class="playhead" data-ph="1"></div></div></div>';

    document.querySelectorAll('[data-lane="1"]').forEach((lane) => {
      lane.addEventListener("click", (ev) => {
        const rect = lane.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        setTime(ratio * dur);
      });
    });
  }

  function renderChart() {
    const svg = document.getElementById("heartbeatSvg");
    const W = 1200, H = 240, padT = 18, padB = 26;
    const yOf = (v) => padT + (1 - Math.max(0, Math.min(1, v))) * (H - padT - padB);
    const xOf = (t) => (t / dur) * W;

    const hushRects = (tl.soundSpec?.hushWindows || []).map((hw) =>
      '<rect x="' + xOf(hw.startSec).toFixed(1) + '" y="' + padT + '" width="' + Math.max(2, xOf(hw.endSec) - xOf(hw.startSec)).toFixed(1) + '" height="' + (H - padT - padB) + '" fill="rgba(167,139,250,0.16)" />'
    ).join("");

    const pathFor = (fn) => hb.series.map((p, i) => (i === 0 ? "M" : "L") + xOf(p.t).toFixed(1) + "," + yOf(fn(p)).toFixed(1)).join(" ");
    const grid = [0.25, 0.5, 0.75].map((g) => '<line x1="0" y1="' + yOf(g).toFixed(1) + '" x2="' + W + '" y2="' + yOf(g).toFixed(1) + '" stroke="#1E293B" stroke-dasharray="4 4" />').join("");

    svg.innerHTML =
      hushRects + grid +
      '<path d="' + pathFor((p) => p.motionVelocity) + '" fill="none" stroke="#38BDF8" stroke-width="2.5" />' +
      '<path d="' + pathFor((p) => Math.min(1, p.spokenWpm / 190)) + '" fill="none" stroke="#FBBF24" stroke-width="2" />' +
      '<path d="' + pathFor((p) => p.sonicDensity) + '" fill="none" stroke="#34D399" stroke-width="2" />' +
      '<line id="svgPlayhead" x1="0" y1="0" x2="0" y2="' + H + '" stroke="#F8FAFC" stroke-width="2" />';

    svg.addEventListener("click", (ev) => {
      const rect = svg.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      setTime(ratio * dur);
    });
  }

  function renderTable() {
    const rows = tl.beats.map((b) => {
      const anchorText = b.anchor ? (b.anchor.kind + ': "' + b.anchor.token + '"') : "—";
      const offsetLabel = b.avOffsetSec > 0 ? "+" + b.avOffsetSec + "s" : b.avOffsetSec + "s";
      return '<tr data-t="' + b.visualStart + '"><td class="mono">' + esc(b.id) + '</td><td>' + esc(b.shotScale) + '</td><td class="mono">' + b.audioStart + 's–' + b.audioEnd + 's</td><td class="mono">' + b.visualStart + 's–' + b.visualEnd + 's</td><td class="mono">' + esc(b.cutType) + ' (' + offsetLabel + ')</td><td>' + esc(anchorText) + '</td><td class="mono">' + esc(b.transition) + '</td></tr>';
    }).join("");
    document.getElementById("cutTable").innerHTML =
      '<thead><tr><th>Beat</th><th>Shot Scale</th><th>Audio Window</th><th>Visual Window</th><th>Cut &amp; Offset</th><th>Clause / Word Anchor</th><th>Transition</th></tr></thead><tbody>' + rows + '</tbody>';
    document.querySelectorAll("#cutTable tbody tr").forEach((tr) => {
      tr.addEventListener("click", () => setTime(Number(tr.dataset.t)));
    });
  }

  function renderDiagnostics() {
    const el = document.getElementById("diagContainer");
    if (!hb.diagnostics.length) {
      el.innerHTML = '<div class="clean-pass">All Shot-Scale Grammar, J/L-Cut Decoupling, Quiet Breath, and &gt;=18px Micro-Label Legibility checks passed (0 violations · ' + s.healthScore + '/100).</div>';
      return;
    }
    el.innerHTML = '<ul class="diag-list">' + hb.diagnostics.map((d) =>
      '<li class="diag-item"><strong class="mono">[' + esc(d.severity.toUpperCase()) + '] ' + esc(d.code) + '</strong> @ ' + d.atSec + 's (' + esc(d.beatId) + ') — ' + esc(d.message) + '</li>'
    ).join("") + '</ul>';
  }

  function setTime(t) {
    curT = Math.max(0, Math.min(dur, t));
    document.getElementById("scrubber").value = curT.toFixed(2);
    document.getElementById("timeReadout").textContent = "t = " + curT.toFixed(2) + "s / " + dur.toFixed(2) + "s";
    document.querySelectorAll('[data-ph="1"]').forEach((ph) => { ph.style.left = pct(curT); });
    const svgPh = document.getElementById("svgPlayhead");
    if (svgPh) {
      const x = ((curT / dur) * 1200).toFixed(1);
      svgPh.setAttribute("x1", x);
      svgPh.setAttribute("x2", x);
    }
    const vBeat = tl.beats.find((b) => curT >= b.visualStart && curT < b.visualEnd) || tl.beats[tl.beats.length - 1];
    const aBeat = tl.beats.find((b) => curT >= b.audioStart && curT < b.audioEnd) || tl.beats[tl.beats.length - 1];
    const overlap = vBeat.id !== aBeat.id ? (vBeat.audioStart < aBeat.audioStart ? "J-CUT ACTIVE (Audio leads picture)" : "L-CUT ACTIVE (Picture leads audio)") : "In-beat sync";
    document.getElementById("inspector").innerHTML =
      '<div class="ins-col"><h4>Active Voice Beat (' + esc(aBeat.id) + ')</h4><div class="ins-body">“' + esc(aBeat.spoken) + '”</div><div class="ins-meta mono">' + aBeat.audioStart + 's–' + aBeat.audioEnd + 's · ' + aBeat.wpm + ' WPM</div></div>' +
      '<div class="ins-col"><h4>Active Picture (' + esc(vBeat.id) + ')</h4><div class="ins-body">' + esc(vBeat.shotScale) + ' · ' + esc(vBeat.transition) + '</div><div class="ins-meta mono">Motion ' + vBeat.motionEnergy + ' · Density ' + vBeat.visualDensity + '</div></div>' +
      '<div class="ins-col"><h4>A/V Overlap State</h4><div class="ins-body">' + esc(overlap) + '</div><div class="ins-meta">' + esc(vBeat.cutRationale || "") + '</div></div>';
  }

  document.getElementById("scrubber").addEventListener("input", (ev) => setTime(Number(ev.target.value)));
  const playBtn = document.getElementById("btnPlay");
  playBtn.addEventListener("click", () => {
    playing = !playing;
    playBtn.textContent = playing ? "Pause Timeline" : "Play Timeline";
    if (playing) {
      lastTs = performance.now();
      const tick = (now) => {
        if (!playing) return;
        const dt = (now - lastTs) / 1000;
        lastTs = now;
        const next = curT + dt;
        setTime(next >= dur ? 0 : next);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
    }
  });

  renderNle();
  renderChart();
  renderTable();
  renderDiagnostics();
  setTime(tl.beats[1] ? tl.beats[1].audioStart + 0.35 : 0);
})();
</script>
</body>
</html>
`;
}

export function parseArgs(argv) {
  const opts = {
    help: false,
    selfTest: false,
    plan: null,
    timing: null,
    mode: "cinema",
    pacing: null,
    maBudget: DEFAULT_MA_BUDGET,
    maDurationSec: null,
    medium: "visual",
    fps: 30,
    out: null,
    vtt: null,
    noVtt: false,
    heartbeat: null,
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
    } else if (a === "--plan") {
      opts.plan = nextValue(a, i++);
    } else if (a === "--timing") {
      opts.timing = nextValue(a, i++);
    } else if (a === "--mode") {
      const m = nextValue(a, i++);
      if (m !== "cinema" && m !== "baseline") {
        throw new Error("--mode must be 'cinema' or 'baseline'");
      }
      opts.mode = m;
    } else if (a === "--pacing") {
      const p = nextValue(a, i++);
      if (p !== "default" && p !== "johakyu") {
        throw new Error("--pacing must be 'default' or 'johakyu'");
      }
      opts.pacing = p === "johakyu" ? "johakyu" : null;
    } else if (a === "--ma-budget") {
      const b = Number(nextValue(a, i++));
      if (!Number.isInteger(b) || b < 1 || b > MAX_MA_BUDGET) {
        throw new Error(`--ma-budget must be an integer between 1 and ${MAX_MA_BUDGET}`);
      }
      opts.maBudget = b;
    } else if (a === "--ma-duration") {
      const d = Number(nextValue(a, i++));
      if (!Number.isFinite(d) || d <= 0) {
        throw new Error("--ma-duration must be a positive number");
      }
      opts.maDurationSec = d;
    } else if (a === "--medium") {
      const med = nextValue(a, i++);
      normalizeMedium(med);
      opts.medium = med;
    } else if (a === "--fps") {
      const f = Number(nextValue(a, i++));
      if (!Number.isFinite(f) || f <= 0) {
        throw new Error("--fps must be a positive number");
      }
      opts.fps = f;
    } else if (a === "--out") {
      opts.out = nextValue(a, i++);
    } else if (a === "--vtt") {
      opts.vtt = nextValue(a, i++);
    } else if (a === "--no-vtt") {
      opts.noVtt = true;
    } else if (a === "--heartbeat") {
      opts.heartbeat = nextValue(a, i++);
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

export function buildSelfTestPlan() {
  return {
    title: "The 11-Minute Grid Blackout (Synthetic)",
    subtitle: "6-scale documentary cinema cut self-test",
    look: "obsidian",
    beats: [
      {
        id: "b1-grid",
        role: "hook",
        shotScale: "MACRO_WORLD",
        spoken: "At ten past four, four regional substations carried peak autumn load without a warning.",
        seconds: 7.4,
        pause: 0.4,
        motionEnergy: 0.46,
        sonicDensity: 0.52,
        visualDensity: 0.55,
        minLabelPx: 20,
      },
      {
        id: "b2-shock",
        role: "shock",
        shotScale: "HERO_STAT",
        spoken: "Ninety seconds later, four hundred twenty thousand homes went dark across the valley.",
        seconds: 7.0,
        pause: 0.45,
        motionEnergy: 0.8,
        sonicDensity: 0.45,
        visualDensity: 0.42,
        minLabelPx: 28,
      },
      {
        id: "b3-proof",
        role: "evidence",
        shotScale: "DATA_PROOF",
        spoken: "Frequency telemetry dipped below fifty-nine point four hertz before the main alarm fired.",
        seconds: 8.6,
        pause: 0.5,
        motionEnergy: 0.68,
        sonicDensity: 0.84,
        visualDensity: 0.85,
        minLabelPx: 20,
      },
      {
        id: "b4-log",
        role: "artifact",
        shotScale: "HUMAN_ARTIFACT",
        spoken: "On the dispatch clipboard, one penciled note circled Relay Seven B twice in red ink.",
        seconds: 9.0,
        pause: 0.5,
        motionEnergy: 0.46,
        sonicDensity: 0.64,
        visualDensity: 0.68,
        minLabelPx: 20,
      },
      {
        id: "b5-breath",
        role: "breath",
        shotScale: "QUIET_BREATH",
        spoken: "Nobody missed the overload. They missed the one tie wire linking both buses.",
        seconds: 7.2,
        pause: 0.9,
        motionEnergy: 0.14,
        sonicDensity: 0.16,
        visualDensity: 0.18,
        minLabelPx: 24,
      },
      {
        id: "b6-contrast",
        role: "turn",
        shotScale: "TENSION_CONTRAST",
        spoken: "Open that breaker first, and the outage lasts zero minutes instead of eleven.",
        seconds: 7.6,
        pause: 0.45,
        motionEnergy: 0.88,
        sonicDensity: 0.86,
        visualDensity: 0.78,
        minLabelPx: 22,
      },
      {
        id: "b7-resolve",
        role: "resolve",
        shotScale: "MACRO_WORLD",
        spoken: "One isolated relay turned a regional cascade into a quiet local trip.",
        seconds: 8.6,
        pause: 0.6,
        motionEnergy: 0.36,
        sonicDensity: 0.42,
        visualDensity: 0.5,
        minLabelPx: 20,
      },
    ],
  };
}

export function runSelfTest() {
  const plan = buildSelfTestPlan();
  const timeline = compileCinemaTimeline(plan, null, { mode: "cinema", fps: 30 });
  const s = timeline.heartbeat.summary;

  if (s.healthScore !== 100 || timeline.heartbeat.diagnostics.length !== 0) {
    throw new Error(
      `Self-test failed: expected 100/100 and 0 diagnostics, got ${s.healthScore}/100 with ${timeline.heartbeat.diagnostics.length} diagnostics`,
    );
  }
  if (s.jCutCount < 2 || s.lCutCount < 2 || s.lockedCutCount !== 0) {
    throw new Error(
      `Self-test failed: expected balanced J/L cuts with 0 locked, got J=${s.jCutCount} L=${s.lCutCount} locked=${s.lockedCutCount}`,
    );
  }
  for (let i = 1; i < timeline.beats.length; i++) {
    const b = timeline.beats[i];
    if (!b.anchor || !b.anchor.token) {
      throw new Error(`Self-test failed: beat '${b.id}' missing clause/word anchor`);
    }
    if (Math.abs(b.visualStart - timeline.beats[i - 1].visualEnd) > 0.002) {
      throw new Error(`Self-test failed: visual discontinuity at beat '${b.id}'`);
    }
  }
  if (!timeline.sonicBridges.length || timeline.soundSpec.loudnorm.mode !== "linear-two-pass") {
    throw new Error("Self-test failed: sonic bridges or linear-two-pass loudnorm spec missing");
  }

  const vtt = generateWebVtt(timeline);
  if (!vtt.startsWith("WEBVTT\n\n") || !vtt.includes("-->")) {
    throw new Error("Self-test failed: generated WebVTT is invalid");
  }

  const html = renderHeartbeatHtml(timeline);
  if (/https?:\/\//i.test(html)) {
    throw new Error("Self-test failed: heartbeat HTML must contain 0 external http(s) URLs");
  }
  if (!html.includes("heartbeatSvg") || !html.includes("nleTimeline")) {
    throw new Error("Self-test failed: heartbeat HTML missing NLE or SVG containers");
  }

  return {
    passed: true,
    healthScore: s.healthScore,
    jCutCount: s.jCutCount,
    lCutCount: s.lCutCount,
    sonicBridges: timeline.sonicBridges.length,
    vttCues: (vtt.match(/-->/g) || []).length,
    heartbeatBytes: Buffer.byteLength(html, "utf8"),
  };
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
        `cinema-cut.mjs --self-test PASSED (score: ${res.healthScore}/100, J-cuts: ${res.jCutCount}, L-cuts: ${res.lCutCount}, sonic bridges: ${res.sonicBridges}, VTT cues: ${res.vttCues}, heartbeat: ${res.heartbeatBytes} bytes, 0 external URLs)`,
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
    const compiled = compileCinemaTimeline(storyboard, timing, {
      mode: opts.mode,
      pacing: opts.pacing,
      maBudget: opts.maBudget,
      maDurationSec: opts.maDurationSec,
      medium: opts.medium,
      fps: opts.fps,
    });

    const outputs = [];
    if (opts.out) {
      const outPath = path.resolve(opts.out);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(compiled, null, 2) + "\n");
      outputs.push(`timeline -> ${opts.out}`);
    }

    const vttTarget =
      opts.vtt ||
      (opts.out && !opts.noVtt
        ? opts.out.replace(/\.json$/i, "") + ".vtt"
        : null);
    if (vttTarget) {
      const vttPath = path.resolve(vttTarget);
      fs.mkdirSync(path.dirname(vttPath), { recursive: true });
      const vttText = generateWebVtt(compiled);
      fs.writeFileSync(vttPath, vttText, "utf8");
      outputs.push(`captions -> ${vttTarget}`);
    }

    if (opts.heartbeat) {
      const hbPath = path.resolve(opts.heartbeat);
      fs.mkdirSync(path.dirname(hbPath), { recursive: true });
      const html = renderHeartbeatHtml(compiled);
      fs.writeFileSync(hbPath, html, "utf8");
      outputs.push(`heartbeat -> ${opts.heartbeat}`);
    }

    if (outputs.length > 0) {
      const s = compiled.heartbeat.summary;
      console.log(
        `Compiled [${opts.mode}] cinema cut (${compiled.durationSec}s, Health Score: ${s.healthScore}/100, J-cuts: ${s.jCutCount}, L-cuts: ${s.lCutCount}, Locked: ${s.lockedCutCount})`,
      );
      for (const line of outputs) {
        console.log(`  wrote ${line}`);
      }
    } else {
      console.log(JSON.stringify(compiled, null, 2));
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
