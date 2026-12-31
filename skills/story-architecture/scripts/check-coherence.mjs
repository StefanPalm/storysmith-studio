#!/usr/bin/env node
/**
 * StorySmith Pre-Render Coherence & Fact-Guard Linter
 *
 * Pure deterministic Node 18+ ESM analyzer (zero external dependencies).
 * Inspects story.json, optional visuals.js (via sandboxed headless Canvas2D
 * execution), and optional external source markdown files.
 *
 * Usage:
 *   node skills/story-architecture/scripts/check-coherence.mjs <story.json>
 *     [--visuals <visuals.js>] [--sources <file.md> ...] [--wpm 135] [--json] [--strict]
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import {
  getInteractiveModel,
  normalizeInteractiveModel,
  evaluateModel,
} from "../../../delivery/sensitivity-engine.mjs";

// ---------------------------------------------------------------------------
// 1. Number & Quantity Extraction (digits + English number words + fractions)
// ---------------------------------------------------------------------------

const SMALL_NUMS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS_NUMS = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

function parseIntegerWords(str) {
  if (!str) return null;
  if (/^\d+(?:\.\d+)?$/.test(str)) return Number(str);
  const tokens = str.split(/\s+/).filter(Boolean);
  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const tok of tokens) {
    if (tok in SMALL_NUMS) {
      current += SMALL_NUMS[tok];
      matchedAny = true;
    } else if (tok in TENS_NUMS) {
      current += TENS_NUMS[tok];
      matchedAny = true;
    } else if (tok === "hundred") {
      current = (current || 1) * 100;
      matchedAny = true;
    } else if (tok === "thousand") {
      total += (current || 1) * 1000;
      current = 0;
      matchedAny = true;
    } else {
      return null;
    }
  }
  return matchedAny ? total + current : null;
}

function parseSpokenNumberPhrase(phrase) {
  const cleaned = phrase
    .toLowerCase()
    .replace(/-/g, " ")
    .replace(/\band\b/g, " ")
    .trim();
  if (!cleaned) return null;

  const pointParts = cleaned.split(/\bpoint\b/);
  const intVal = parseIntegerWords(pointParts[0].trim());
  if (intVal === null) return null;
  if (pointParts.length === 1) return intVal;

  const fracTokens = pointParts[1].trim().split(/\s+/).filter(Boolean);
  if (!fracTokens.length) return intVal;
  let fracStr = "";
  for (const tok of fracTokens) {
    if (tok in SMALL_NUMS && SMALL_NUMS[tok] < 10) fracStr += String(SMALL_NUMS[tok]);
    else if (/^\d+$/.test(tok)) fracStr += tok;
    else return null;
  }
  return Number(`${intVal}.${fracStr}`);
}

const NUM_WORD =
  "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)";
const SPOKEN_NUM_SEQ = `${NUM_WORD}(?:[\\s-]+${NUM_WORD})*(?:\\s+point\\s+(?:${NUM_WORD}(?:\\s+${NUM_WORD})*|\\d+))?`;

function parseModifier(prefix) {
  const p = (prefix || "").toLowerCase().trim();
  if (/\b(?:nearly|almost|close to|just under|up to)\b/.test(p)) return "nearly";
  if (/\b(?:under|below|less than|fewer than)\b/.test(p) || /</.test(p)) return "under";
  if (/\b(?:over|above|more than|exceeding|at least)\b/.test(p) || />/.test(p)) return "over";
  if (/\b(?:roughly|about|around|approximately|circa)\b/.test(p) || /~/.test(p)) return "roughly";
  return "exact";
}

function buildRange(value, approx) {
  switch (approx) {
    case "nearly":
      return { min: value - Math.max(5, value * 0.12), max: value + 0.5 };
    case "under":
      return { min: 0, max: value + 0.25 };
    case "over":
      return { min: value - 0.25, max: 1000 };
    case "roughly":
      return { min: value - Math.max(2.0, value * 0.08), max: value + Math.max(2.0, value * 0.08) };
    case "fraction":
      return { min: value - 5, max: value + 5 };
    default:
      return { min: value - 0.6, max: value + 0.6 };
  }
}

export function extractQuantities(text) {
  if (!text) return [];
  const results = [];
  const seenSpans = [];
  const markSpan = (start, end) => {
    for (const [s, e] of seenSpans) {
      if (start < e && end > s) return false;
    }
    seenSpans.push([start, end]);
    return true;
  };

  // A. Digit percentages: "<10%", "~21.0%", "22.3%", "60%" (avoid treating arrow "->" as ">")
  const digPctRe =
    /((?:nearly|almost|under|below|over|above|roughly|about|around|less than|more than)?\s*(?:[~<]|(?<!-)>)?)?\s*(\d+(?:\.\d+)?)\s*%/gi;
  for (const m of text.matchAll(digPctRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (!markSpan(start, end)) continue;
    const value = Number(m[2]);
    const approx = parseModifier(m[1]);
    results.push({
      value,
      unit: "percent",
      approx,
      ...buildRange(value, approx),
      raw: m[0].trim(),
      index: start,
    });
  }

  // B. Spoken word percentages: "twenty-two point three percent", "nearly seventy percent"
  const wordPctRe = new RegExp(
    `((?:nearly|almost|under|below|over|above|roughly|about|around|just under|less than|more than)\\s+)?(${SPOKEN_NUM_SEQ})\\s*(?:percent|per\\s+cent)\\b`,
    "gi",
  );
  for (const m of text.matchAll(wordPctRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (!markSpan(start, end)) continue;
    const value = parseSpokenNumberPhrase(m[2]);
    if (value === null) continue;
    const approx = parseModifier(m[1]);
    results.push({
      value,
      unit: "percent",
      approx,
      ...buildRange(value, approx),
      raw: m[0].trim(),
      index: start,
    });
  }

  // C. Verbal proportion fractions: "half of", "a third of", "a quarter of", "three quarters of"
  const fracDefs = [
    { re: /\b(nearly\s+|almost\s+|roughly\s+|about\s+|over\s+|more than\s+)?half\s+(?:of\b|the\b)/gi, value: 50 },
    { re: /\b(nearly\s+|almost\s+|roughly\s+|about\s+|over\s+)?(?:a|one)[\s-]+third\s+(?:of\b|the\b)/gi, value: 33.3 },
    { re: /\b(nearly\s+|almost\s+|roughly\s+|about\s+|over\s+)?(?:a|one)[\s-]+quarter\s+(?:of\b|the\b)/gi, value: 25 },
    { re: /\b(nearly\s+|almost\s+|roughly\s+|about\s+|over\s+)?three[\s-]+quarters\s+(?:of\b|the\b)/gi, value: 75 },
  ];
  for (const fd of fracDefs) {
    for (const m of text.matchAll(fd.re)) {
      const start = m.index;
      const end = start + m[0].length;
      if (!markSpan(start, end)) continue;
      const mod = parseModifier(m[1]);
      const approx = mod === "exact" ? "fraction" : mod;
      results.push({
        value: fd.value,
        unit: "percent",
        approx,
        ...buildRange(fd.value, approx),
        raw: m[0].trim(),
        isFraction: true,
        index: start,
      });
    }
  }

  // D. Durations: "45 min", "forty-five-minute", "60 minutes", "0h", "400 hours"
  const digDurRe = /(\d+(?:\.\d+)?)\s*(min(?:ute)?s?|hr?s?|hours?)\b/gi;
  for (const m of text.matchAll(digDurRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (!markSpan(start, end)) continue;
    const u = m[2].toLowerCase().startsWith("h") ? "hours" : "minutes";
    const value = Number(m[1]);
    results.push({
      value,
      unit: u,
      approx: "exact",
      ...buildRange(value, "exact"),
      raw: m[0].trim(),
      index: start,
    });
  }
  const wordDurRe = new RegExp(`(${SPOKEN_NUM_SEQ})[\\s-]+(minutes?|hours?)\\b`, "gi");
  for (const m of text.matchAll(wordDurRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (!markSpan(start, end)) continue;
    const value = parseSpokenNumberPhrase(m[1]);
    if (value === null) continue;
    const u = m[2].toLowerCase().startsWith("h") ? "hours" : "minutes";
    results.push({
      value,
      unit: u,
      approx: "exact",
      ...buildRange(value, "exact"),
      raw: m[0].trim(),
      index: start,
    });
  }

  return results;
}

function quantityMatches(spokenQty, targetValue, targetApprox = "exact") {
  if (spokenQty.approx === "under" && targetApprox === "under") {
    return Math.abs(spokenQty.value - targetValue) <= 0.6;
  }
  if (spokenQty.approx === "over" && targetApprox === "over") {
    return Math.abs(spokenQty.value - targetValue) <= 0.6;
  }
  if (targetApprox === "under" && spokenQty.approx === "exact" && spokenQty.value < targetValue) {
    return true;
  }
  return targetValue >= spokenQty.min && targetValue <= spokenQty.max;
}

// ---------------------------------------------------------------------------
// 2. Headless Sandboxed Canvas2D Execution of visuals.js
// ---------------------------------------------------------------------------

function buildClockLines(spoken, speakDur) {
  const parts = spoken
    .split(/(?<=[.!?—])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const totalWords = Math.max(1, spoken.trim().split(/\s+/).length);
  let wordsSoFar = 0;
  return parts.map((text) => {
    const words = text.split(/\s+/).filter(Boolean).length;
    const at = (wordsSoFar / totalWords) * speakDur;
    const duration = (words / totalWords) * speakDur;
    wordsSoFar += words;
    return { text, at, duration };
  });
}

function createMockCanvasContext(captureLog) {
  const stateStack = [];
  let state = { globalAlpha: 1, font: "16px sans-serif" };

  const noop = () => {};
  const gradStub = { addColorStop: noop };

  const base = {
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { if (Number.isFinite(v)) state.globalAlpha = v; },
    get font() { return state.font; },
    set font(v) { state.font = String(v); },
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    textAlign: "left",
    textBaseline: "alphabetic",
    shadowColor: "transparent",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    letterSpacing: "0px",
    save() { stateStack.push({ ...state }); },
    restore() { if (stateStack.length) state = stateStack.pop(); },
    getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
    createRadialGradient() { return gradStub; },
    createLinearGradient() { return gradStub; },
    createPattern() { return {}; },
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) };
    },
    putImageData: noop,
    measureText(str) { return { width: String(str).length * 9 }; },
    fillText(text, x = 0, y = 0) {
      const s = String(text ?? "").trim();
      if (s && state.globalAlpha >= 0.05) {
        captureLog.push({ text: s, x, y, font: state.font, alpha: state.globalAlpha });
      }
    },
    strokeText(text, x = 0, y = 0) {
      const s = String(text ?? "").trim();
      if (s && state.globalAlpha >= 0.05) {
        captureLog.push({ text: s, x, y, font: state.font, alpha: state.globalAlpha });
      }
    },
  };

  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return noop;
    },
  });
}

class MockPath2D {
  constructor() {}
  addPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  arc() {}
  arcTo() {}
  ellipse() {}
  rect() {}
  roundRect() {}
}

function runVisualsSandbox(visualsCode, story, wpm = 135) {
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    Path2D: MockPath2D,
    document: {
      createElement(tag) {
        if (tag === "canvas") {
          return {
            width: 160,
            height: 160,
            getContext() {
              return createMockCanvasContext([]);
            },
          };
        }
        return {};
      },
    },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(visualsCode, ctx, { timeout: 600 });

  if (typeof sandbox.illustrate !== "function") {
    throw new Error("visuals.js did not define function illustrate(ctx, beat, clock, t)");
  }

  // Hook the VM realm's intrinsic RegExp.prototype so regex literals (/.../i) are traced.
  const SandboxRegExpProto = vm.runInContext("Object.getPrototypeOf(/a/)", ctx);

  function captureBeat(beat, spokenText, startSec) {
    const words = spokenText.trim().split(/\s+/).length;
    const speakDur = (60 * words) / wpm;
    const totalSec = speakDur + (Number(beat.pause) || 0);
    const rawLines = buildClockLines(spokenText, speakDur);
    const lineQueries = [];
    let activeFindPatterns = null;

    const origTest = SandboxRegExpProto.test;
    SandboxRegExpProto.test = function (str) {
      if (activeFindPatterns) activeFindPatterns.set(String(this), new RegExp(this.source, this.flags));
      return origTest.call(this, str);
    };

    const trackedLines = new Proxy(rawLines, {
      get(target, prop) {
        if (prop === "find") {
          return (fn) => {
            activeFindPatterns = new Map();
            let found;
            try {
              found = target.find(fn);
            } finally {
              const patterns = [...activeFindPatterns.keys()];
              const regexes = [...activeFindPatterns.values()];
              activeFindPatterns = null;
              const key = patterns.length ? patterns.join(" | ") : String(fn);
              lineQueries.push({ key, regexes, matched: Boolean(found) });
            }
            return found;
          };
        }
        return Reflect.get(target, prop);
      },
    });

    const clock = { start: startSec, seconds: totalSec, lines: trackedLines };
    const beatObj = { ...beat, spoken: spokenText };
    const captured = [];
    const seen = new Set();

    try {
      for (const frac of [0.25, 0.65, 0.96]) {
        const t = Math.max(0.5, speakDur * frac);
        const log = [];
        const mockCtx = createMockCanvasContext(log);
        sandbox.illustrate(mockCtx, beatObj, clock, t);
        for (const entry of log) {
          const key = entry.text.replace(/\s+/g, " ").trim();
          if (!seen.has(key)) {
            seen.add(key);
            captured.push(entry);
          }
        }
      }
    } finally {
      SandboxRegExpProto.test = origTest;
    }

    const queryMap = new Map();
    for (const q of lineQueries) {
      const prev = queryMap.get(q.key);
      queryMap.set(q.key, {
        key: q.key,
        regexes: prev?.regexes?.length ? prev.regexes : q.regexes,
        matched: Boolean(prev?.matched) || q.matched,
      });
    }

    return {
      entries: captured,
      lines: captured.map((e) => e.text),
      lineQueries: [...queryMap.values()],
      duration: totalSec,
    };
  }

  const perBeat = new Map();
  const perOption = new Map();
  let startSec = 0;

  for (const beat of story.beats) {
    const res = captureBeat(beat, beat.spoken, startSec);
    perBeat.set(beat.id, res);

    if (Array.isArray(beat.options)) {
      const optResults = beat.options.map((opt, idx) => ({
        index: idx,
        label: opt.label,
        spoken: opt.spoken,
        ...captureBeat(beat, opt.spoken, startSec),
      }));
      perOption.set(beat.id, optResults);
    }
    startSec += res.duration;
  }

  return { mode: "sandbox", perBeat, perOption };
}

function isChromeLine(line, beat) {
  if (/^\d{1,2}\s*\/\s*\d{1,2}\s*[·•|-]/.test(line)) return true;
  if (beat?.chapter && line.toUpperCase() === beat.chapter.toUpperCase()) return false;
  return false;
}

// ---------------------------------------------------------------------------
// 3. Text Normalization Helpers
// ---------------------------------------------------------------------------

function normalizeForOverlap(text) {
  let s = String(text || "");
  const wordPctRe = new RegExp(`(${SPOKEN_NUM_SEQ})\\s*(?:percent|per\\s+cent)\\b`, "gi");
  s = s.replace(wordPctRe, (full, numPart) => {
    const v = parseSpokenNumberPhrase(numPart);
    return v === null ? full : `${v} percent`;
  });
  s = s.replace(/(\d+(?:\.\d+)?)\s*%/g, "$1 percent");
  s = s.replace(/[’']/g, "'").replace(/can't/gi, "cannot").replace(/won't/gi, "will not");
  return s
    .toLowerCase()
    .replace(/[^a-z0-9.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeWords(text) {
  const n = normalizeForOverlap(text);
  return n ? n.split(" ") : [];
}

// ---------------------------------------------------------------------------
// 4. Deterministic Coherence & Fact-Guard Rules
// ---------------------------------------------------------------------------

const CARDINAL_WORDS = {
  one: 1, single: 1, "1": 1,
  two: 2, pair: 2, twin: 2, "2": 2,
  three: 3, trio: 3, "3": 3,
  four: 4, "4": 4,
  five: 5, "5": 5,
};

function extractQuestionCardinalityClaims(text) {
  const claims = [];
  const re =
    /\b(one|single|two|three|four|five|[1-5])\s+(?:more\s+|shared\s+|final\s+|simple\s+|open\s+)?(questions?)\b/gi;
  for (const m of text.matchAll(re)) {
    const n = CARDINAL_WORDS[m[1].toLowerCase()];
    if (n) claims.push({ count: n, raw: m[0] });
  }
  return claims;
}

function countActualSpokenQuestions(spoken) {
  const qSentences = spoken.match(/[^.!?]*\?/g) || [];
  let total = 0;
  for (const qs of qSentences) {
    total += 1;
    // Detect compound second interrogative clause within the same '?' sentence,
    // e.g. "what metric should we track — and who owns the follow-up?"
    // Ignore leading conjunctions on a separate question sentence ("And who owns...?").
    const body = qs.trim().replace(/^(?:and|or|but|so)\s+/i, "");
    const secondInterrogRe =
      /(?:—|--|,|;)\s*(?:and|or)\s+(?:what|which|who|whom|whose|how|where|when|why)\b|\band\s+(?:who|what|which|how|where|when|why)\s+(?:should|would|will|can|could|does|do|did|is|are|owns|holds|gets|makes)\b/gi;
    const extras = body.match(secondInterrogRe);
    if (extras) total += extras.length;
  }
  return total;
}

function countActualVisualQuestions(visualLines) {
  const qMarks = visualLines.filter((l) => l.includes("?")).length;
  const numbered = new Set();
  for (const l of visualLines) {
    const m = l.match(/^(?:0?([1-9])\s*[·•.):\-])/);
    if (m && !/^\d{1,2}\s*\/\s*\d{1,2}/.test(l)) {
      numbered.add(Number(m[1]));
    }
  }
  return { qMarks, numberedCards: numbered.size };
}

function checkCardinality(story, visuals, findings) {
  for (const beat of story.beats) {
    const vLines = (visuals?.perBeat.get(beat.id)?.lines || []).filter((l) => !isChromeLine(l, beat));
    const spokenClaims = extractQuestionCardinalityClaims(beat.spoken);
    const chapterClaims = extractQuestionCardinalityClaims(beat.chapter || "");
    const visualClaims = vLines.flatMap((l) => extractQuestionCardinalityClaims(l));

    const actualSpokenQ = countActualSpokenQuestions(beat.spoken);
    const { qMarks: visualQMarks, numberedCards } = countActualVisualQuestions(vLines);

    for (const claim of spokenClaims) {
      if (actualSpokenQ > 0 && actualSpokenQ !== claim.count) {
        findings.push({
          rule: "cardinality-contradiction",
          severity: "error",
          beatId: beat.id,
          message: `Spoken text promises "${claim.raw}" (${claim.count}) but actually asks ${actualSpokenQ} distinct questions.`,
        });
      }
    }

    for (const claim of chapterClaims) {
      if (actualSpokenQ > 0 && actualSpokenQ !== claim.count) {
        findings.push({
          rule: "cardinality-contradiction",
          severity: "error",
          beatId: beat.id,
          message: `Chapter heading "${beat.chapter}" promises ${claim.count} question(s), but spoken text asks ${actualSpokenQ}.`,
        });
      }
    }

    for (const vClaim of visualClaims) {
      const effectiveVisualCount = Math.max(visualQMarks, numberedCards >= 2 ? numberedCards : 0);
      if (effectiveVisualCount > 0 && effectiveVisualCount !== vClaim.count) {
        findings.push({
          rule: "cardinality-contradiction",
          severity: "error",
          beatId: beat.id,
          message: `Visual displays "${vClaim.raw}" (${vClaim.count}) while rendering ${effectiveVisualCount} question prompts/cards on screen.`,
        });
      }
      for (const sClaim of spokenClaims) {
        if (sClaim.count !== vClaim.count) {
          findings.push({
            rule: "cardinality-contradiction",
            severity: "error",
            beatId: beat.id,
            message: `Cross-modal cardinality conflict: spoken says "${sClaim.raw}" (${sClaim.count}) while visual says "${vClaim.raw}" (${vClaim.count}).`,
          });
        }
      }
    }
  }
}

function extractCodes(text) {
  // Distinctive uppercase alphanumeric codes/identifiers (e.g. RFC 42, KPI-7, ERR-503, S1.4.19).
  const codes = new Set();
  for (const m of text.matchAll(/\b([A-Z]{2,6}[-\s]?\d+[A-Za-z]?|[A-Z]\d+(?:\.\d+)+)\b/g)) {
    codes.add(m[1].replace(/\s+/g, " ").toUpperCase());
  }
  return codes;
}

function checkPrematureReveal(story, visuals, findings) {
  if (!visuals) return new Map();

  const firstSpokenPct = [];
  const firstSpokenCode = new Map();

  story.beats.forEach((beat, idx) => {
    for (const q of extractQuantities(beat.spoken)) {
      if (q.unit === "percent") {
        firstSpokenPct.push({ beatIdx: idx, beatId: beat.id, qty: q });
      }
    }
    for (const code of extractCodes(beat.spoken)) {
      if (!firstSpokenCode.has(code)) {
        firstSpokenCode.set(code, { beatIdx: idx, beatId: beat.id });
      }
    }
  });

  const prematureKeys = new Map();

  story.beats.forEach((beat, idx) => {
    const vLines = (visuals.perBeat.get(beat.id)?.lines || []).filter((l) => !isChromeLine(l, beat));
    const visualText = vLines.join(" · ");
    const vQtys = extractQuantities(visualText);
    const vCodes = extractCodes(visualText);
    const spokenUpToNowPcts = firstSpokenPct.filter((x) => x.beatIdx <= idx);
    const futureOnlyPcts = firstSpokenPct.filter((x) => x.beatIdx > idx);

    for (const vq of vQtys) {
      if (vq.unit !== "percent") continue;
      const alreadySpoken = spokenUpToNowPcts.some((sp) => quantityMatches(sp.qty, vq.value, vq.approx));
      if (alreadySpoken) continue;

      const futureMatch = futureOnlyPcts.find((sp) => quantityMatches(sp.qty, vq.value, vq.approx));
      if (futureMatch) {
        if (!prematureKeys.has(beat.id)) prematureKeys.set(beat.id, new Set());
        prematureKeys.get(beat.id).add(vq.value);
        findings.push({
          rule: "premature-reveal",
          severity: "error",
          beatId: beat.id,
          message: `Visual on beat "${beat.id}" prematurely reveals "${vq.raw}" before it is first spoken on later beat "${futureMatch.beatId}".`,
        });
      }
    }

    for (const code of vCodes) {
      const first = firstSpokenCode.get(code);
      if (first && first.beatIdx > idx) {
        findings.push({
          rule: "premature-reveal",
          severity: "error",
          beatId: beat.id,
          message: `Visual on beat "${beat.id}" prematurely reveals "${code}" before it is first introduced on later beat "${first.beatId}".`,
        });
      }
    }
  });

  return prematureKeys;
}

function checkSpokenVisualNumberDrift(story, visuals, prematureKeys, findings) {
  if (!visuals) return;

  for (const beat of story.beats) {
    const vLines = (visuals.perBeat.get(beat.id)?.lines || []).filter((l) => !isChromeLine(l, beat));
    const visualText = vLines.join(" · ");
    const spokenQtys = extractQuantities(beat.spoken);
    const visualQtys = extractQuantities(visualText);
    const prematureVals = prematureKeys.get(beat.id) || new Set();

    for (const unit of ["percent", "minutes", "hours"]) {
      const sList = spokenQtys.filter((q) => q.unit === unit);
      const vList = visualQtys.filter((q) => q.unit === unit && !(unit === "percent" && prematureVals.has(q.value)));

      if (!sList.length || !vList.length) continue;

      for (const vq of vList) {
        const matched = sList.some((sq) => quantityMatches(sq, vq.value, vq.approx));
        if (!matched) {
          const nearest = sList.reduce((best, cur) =>
            Math.abs(cur.value - vq.value) < Math.abs(best.value - vq.value) ? cur : best,
          );
          if (unit === "hours" && vq.value === 0 && /\bsingle hour\b/i.test(beat.spoken)) continue;
          findings.push({
            rule: "spoken-visual-number-drift",
            severity: "error",
            beatId: beat.id,
            message: `Visual displays "${vq.raw}" (${vq.value} ${unit}), which drifts from spoken "${nearest.raw}" (${nearest.value} ${unit}).`,
          });
        }
      }
    }
  }
}

function checkSourceFactGuard(story, externalSourceTexts, findings) {
  const sourceMap = new Map((story.sources || []).map((s) => [s.id, s]));
  const externalAllText = externalSourceTexts.map((x) => x.text).join("\n");

  for (const beat of story.beats) {
    if (!beat.sources || !beat.sources.length) continue;

    const citedEntries = beat.sources.map((id) => sourceMap.get(id)).filter(Boolean);
    const citedText = citedEntries.map((s) => `${s.evidence} ${s.limit}`).join("\n");
    const limitText = citedEntries.map((s) => s.limit || "").join("\n");
    const combinedEvidence = `${citedText}\n${externalAllText}`;

    const sourceQtys = extractQuantities(combinedEvidence);
    const sourcePcts = sourceQtys.filter((q) => q.unit === "percent");
    const spokenPcts = extractQuantities(beat.spoken).filter((q) => q.unit === "percent");

    if (sourcePcts.length && spokenPcts.length) {
      for (const sq of spokenPcts) {
        const matched = sourcePcts.some(
          (src) => quantityMatches(sq, src.value, src.approx) || quantityMatches(src, sq.value, sq.approx),
        );
        if (!matched) {
          const nearest = sourcePcts.reduce((best, cur) =>
            Math.abs(cur.value - sq.value) < Math.abs(best.value - sq.value) ? cur : best,
          );
          const delta = (sq.value - nearest.value).toFixed(1);
          const ratio = nearest.value > 0 ? (sq.value / nearest.value).toFixed(1) : "∞";
          findings.push({
            rule: "source-spoken-exaggeration",
            severity: "error",
            beatId: beat.id,
            message: `Spoken figure "${sq.raw}" (~${sq.value}%) is ungrounded in cited sources (nearest verified figure: ${nearest.raw} [${nearest.value}%], delta ${Number(delta) >= 0 ? "+" : ""}${delta}pp / ${ratio}x).`,
          });
        }
      }
    }

    // Warn when a cited source's limit explicitly restricts scope while spoken text generalizes universally.
    const hasRestrictedScope = /\b(?:only|subset|pilot|sample|limited to|single|excludes|not all|regional)\b/i.test(
      limitText,
    );
    if (hasRestrictedScope) {
      const broadened = beat.spoken.match(
        /\b(?:all\s+(?:customers|users|teams|orders|calls|cases|regions|projects|surveys|accounts|tickets)|every\s+(?:customer|user|team|order|call|case|region|project|survey|account|ticket))\b/i,
      );
      if (broadened) {
        findings.push({
          rule: "source-scope-broadening",
          severity: "warn",
          beatId: beat.id,
          message: `Spoken phrase "${broadened[0]}" may broaden the denominator beyond the cited source limit.`,
        });
      }
    }
  }
}

function longestContiguousRun(sentenceWords, slideWords) {
  let maxRun = 0;
  for (let i = 0; i < sentenceWords.length; i++) {
    for (let j = 0; j < slideWords.length; j++) {
      let k = 0;
      while (
        i + k < sentenceWords.length &&
        j + k < slideWords.length &&
        sentenceWords[i + k] === slideWords[j + k]
      ) {
        k++;
      }
      if (k > maxRun) maxRun = k;
    }
  }
  return maxRun;
}

function orderedCoverage(sentenceWords, slideWords) {
  let j = 0;
  let matched = 0;
  for (let i = 0; i < sentenceWords.length && j < slideWords.length; i++) {
    const idx = slideWords.indexOf(sentenceWords[i], j);
    if (idx !== -1) {
      matched++;
      j = idx + 1;
    }
  }
  let best = matched / sentenceWords.length;
  for (let start = 0; start < slideWords.length; start++) {
    if (slideWords[start] !== sentenceWords[0]) continue;
    let pos = start;
    let m = 0;
    for (let i = 0; i < sentenceWords.length; i++) {
      const idx = slideWords.indexOf(sentenceWords[i], pos);
      if (idx !== -1 && idx - pos <= 6) {
        m++;
        pos = idx + 1;
      }
    }
    best = Math.max(best, m / sentenceWords.length);
  }
  return best;
}

function checkVerbatimScriptOnSlide(story, visuals, findings) {
  if (!visuals) return;

  for (let bIdx = 0; bIdx < story.beats.length; bIdx++) {
    const beat = story.beats[bIdx];
    const vLines = (visuals.perBeat.get(beat.id)?.lines || []).filter((l) => !isChromeLine(l, beat));
    if (!vLines.length) continue;

    const slideWords = tokenizeWords(vLines.join(" "));
    if (slideWords.length < 6) continue;

    const sentences = beat.spoken
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      const sWords = tokenizeWords(sentence);
      if (sWords.length < 8) continue;

      const cov = orderedCoverage(sWords, slideWords);
      const run = longestContiguousRun(sWords, slideWords);

      if (cov >= 0.6 || run >= 7) {
        const isClosingQuestion = bIdx === story.beats.length - 1 && sentence.includes("?");
        findings.push({
          rule: "verbatim-script-on-slide",
          severity: isClosingQuestion && cov < 0.8 ? "warn" : "error",
          beatId: beat.id,
          message: `Slide copies ${Math.round(cov * 100)}% of spoken sentence verbatim (${run} consecutive shared words)${isClosingQuestion ? " [closing question]" : ""}: "${sentence.slice(0, 88)}${sentence.length > 88 ? "…" : ""}"`,
        });
      }
    }
  }
}

function checkOptionVsVisual(story, visuals, findings) {
  if (!visuals || visuals.mode !== "sandbox") return;

  const STOP = new Set([
    "the", "a", "an", "is", "are", "was", "were", "to", "of", "for", "in",
    "on", "at", "and", "or", "that", "this", "it", "be", "with", "as", "by",
  ]);

  for (const beat of story.beats) {
    if (!Array.isArray(beat.options) || !beat.options.length) continue;

    const baseRes = visuals.perBeat.get(beat.id);
    const optResults = visuals.perOption.get(beat.id) || [];
    const baseText = baseRes.lines.filter((l) => !isChromeLine(l, beat)).join(" · ");
    const baseSpokenQtys = extractQuantities(beat.spoken);
    const baseVisualQtys = extractQuantities(baseText);
    const baseMatchedQueries = baseRes.lineQueries.filter((q) => q.matched);

    for (const opt of optResults) {
      const optVisualText = opt.lines.filter((l) => !isChromeLine(l, beat)).join(" · ");
      const optSpokenQtys = extractQuantities(opt.spoken);
      const optVisualQtys = extractQuantities(optVisualText);

      // 1. Option introduces a percentage/duration that conflicts with hardcoded visual
      for (const unit of ["percent", "minutes", "hours"]) {
        const optUnitSpoken = optSpokenQtys.filter((q) => q.unit === unit);
        const optUnitVisual = optVisualQtys.filter((q) => q.unit === unit);
        const baseUnitSpoken = baseSpokenQtys.filter((q) => q.unit === unit);
        const baseUnitVisual = baseVisualQtys.filter((q) => q.unit === unit);

        if (!optUnitSpoken.length || !optUnitVisual.length) continue;

        for (const oq of optUnitSpoken) {
          const matchesOptVisual = optUnitVisual.some((vq) => quantityMatches(oq, vq.value, vq.approx));
          if (!matchesOptVisual) {
            const baseHadMatched = baseUnitVisual.some((vq) =>
              baseUnitSpoken.some((bq) => quantityMatches(bq, vq.value, vq.approx)),
            );
            if (baseHadMatched) {
              const nearest = optUnitVisual.reduce((best, cur) =>
                Math.abs(cur.value - oq.value) < Math.abs(best.value - oq.value) ? cur : best,
              );
              findings.push({
                rule: "option-vs-visual-breakage",
                severity: "error",
                beatId: beat.id,
                message: `Option "${opt.label}" speaks "${oq.raw}", breaking hardcoded visual "${nearest.raw}".`,
              });
            }
          }
        }
      }

      // 2. lineAt / clock.lines animation cue breakage
      const optQueryMap = new Map(opt.lineQueries.map((q) => [q.key, q.matched]));
      const omittedLines = baseRes.lines.filter((l) => !opt.lines.includes(l));
      for (const bq of baseMatchedQueries) {
        if (optQueryMap.has(bq.key) && optQueryMap.get(bq.key) === false) {
          // If the failed find() is an intentional conditional text guard whose
          // suppressed label(s) directly match the guard regex, allow it cleanly.
          const isIntentionalTextGuard =
            omittedLines.length > 0 &&
            bq.regexes?.length > 0 &&
            omittedLines.every((line) => bq.regexes.some((re) => re.test(line)));
          if (isIntentionalTextGuard) continue;
          findings.push({
            rule: "option-vs-visual-breakage",
            severity: "error",
            beatId: beat.id,
            message: `Option "${opt.label}" breaks visual animation timing cue (${bq.key.slice(0, 72)}) — matched default spoken line but fails on option.`,
          });
        }
      }

      // 3. Hardcoded hero phrase in visual altered by option
      const baseSlideLines = baseRes.lines.filter((l) => !isChromeLine(l, beat));
      const baseNorm = normalizeForOverlap(beat.spoken);
      const optNorm = normalizeForOverlap(opt.spoken);
      const optWordSet = new Set(optNorm.split(" "));
      for (const vLine of baseSlideLines) {
        const vNorm = normalizeForOverlap(vLine);
        const vWords = vNorm ? vNorm.split(" ") : [];
        if (vWords.length < 5 || vWords.length > 12) continue;
        if (baseNorm.includes(vNorm) && !optNorm.includes(vNorm) && opt.lines.includes(vLine)) {
          const contentWords = vWords.filter((w) => !STOP.has(w) && w.length > 2);
          const kept = contentWords.filter((w) => optWordSet.has(w)).length;
          const keptRatio = contentWords.length ? kept / contentWords.length : 1;
          if (keptRatio < 0.75) {
            findings.push({
              rule: "option-vs-visual-breakage",
              severity: "warn",
              beatId: beat.id,
              message: `Option "${opt.label}" alters hero visual line "${vLine}" (only ${Math.round(keptRatio * 100)}% key words retained) while visuals.js hardcodes it.`,
            });
          }
        }
      }
    }
  }
}

const COMMON_SENTENCE_STARTERS = new Set([
  "The", "This", "That", "These", "Those", "When", "Where", "What", "Which", "Who", "Why", "How",
  "If", "In", "On", "At", "By", "For", "From", "With", "Without", "Once", "Until", "Before", "After",
  "And", "But", "Yet", "So", "Or", "Nor", "Not", "No", "Yes", "All", "Some", "Most", "Many", "Few",
  "First", "Second", "Third", "Next", "Then", "Now", "Here", "There", "Still", "Only", "Even",
  "Ahead", "Again", "Remember", "Think", "Look", "Ask", "Leave", "Tell", "Start", "Starting",
  "Instead", "Meanwhile", "Otherwise", "However", "Because", "Since", "While", "Although",
  "Filtering", "Automating", "Saying", "Busy", "Local", "Informational", "Unfiltered",
  "Compounded", "Zero", "One", "Two", "Three", "Eighteen", "Roughly", "Nearly", "About", "Our",
  "Your", "Their", "Its", "Every", "Each", "Both", "Either", "Neither", "Across", "Built", "Nobody",
  "Push", "Pull", "Regional", "Global", "A", "An", "As", "It", "We", "You", "They", "He", "She", "I",
]);

function extractDistinctEntities(spoken) {
  const entities = new Set();
  for (const m of spoken.matchAll(/\b(?:[A-Z]{2,6}[-\s]?\d+[A-Za-z]?|[A-Z]{2,}[0-9]*)\b/g)) {
    entities.add(m[0].replace(/\s+/g, " "));
  }
  const sentences = spoken.split(/(?<=[.!?—])\s+/);
  for (const sent of sentences) {
    const tokens = sent.match(/\b[A-Z][a-zA-Z0-9]+(?:\s+[A-Z][a-zA-Z0-9]+)*/g) || [];
    tokens.forEach((phrase, idx) => {
      const firstWord = phrase.split(/\s+/)[0];
      if (idx === 0 && COMMON_SENTENCE_STARTERS.has(firstWord)) {
        const rest = phrase.split(/\s+/).slice(1).join(" ");
        if (rest) entities.add(rest);
        return;
      }
      if (phrase.length >= 2 && !COMMON_SENTENCE_STARTERS.has(phrase)) {
        entities.add(phrase);
      }
    });
  }
  return entities;
}

function checkConceptDensity(story, visuals, findings) {
  for (const beat of story.beats) {
    const words = beat.spoken.trim().split(/\s+/).length;
    const qtys = extractQuantities(beat.spoken);
    const distinctNums = new Set(qtys.map((q) => `${q.value}:${q.unit}`)).size;
    const entities = extractDistinctEntities(beat.spoken);
    const distinctEntities = entities.size;

    const vLines = (visuals?.perBeat.get(beat.id)?.lines || []).filter((l) => !isChromeLine(l, beat));
    const visualWords = vLines.join(" ").trim().split(/\s+/).filter(Boolean).length;

    const reasons = [];
    let sev = null;

    if (words > 120) { reasons.push(`${words} spoken words (>120)`); sev = "error"; }
    else if (words > 95) { reasons.push(`${words} spoken words (>95)`); sev = sev || "warn"; }

    if (distinctNums >= 7) { reasons.push(`${distinctNums} distinct metrics (>=7)`); sev = "error"; }
    else if (distinctNums >= 5) { reasons.push(`${distinctNums} distinct metrics (>=5)`); sev = sev || "warn"; }

    if (distinctEntities >= 13) { reasons.push(`${distinctEntities} distinct entities/acronyms (>=13)`); sev = "error"; }
    else if (distinctEntities >= 9) { reasons.push(`${distinctEntities} distinct entities/acronyms (>=9)`); sev = sev || "warn"; }

    if (reasons.length >= 2 && sev === "warn") sev = "error";

    if (reasons.length) {
      findings.push({
        rule: "concept-density-overload",
        severity: sev,
        beatId: beat.id,
        message: `High spoken cognitive load on beat "${beat.id}": ${reasons.join(", ")}.`,
      });
    }

    if (visualWords > 65) {
      findings.push({
        rule: "visual-text-density",
        severity: "warn",
        beatId: beat.id,
        message: `Slide renders ${visualWords} words on beat "${beat.id}" (>65); consider trimming on-screen text.`,
      });
    }
  }
}

function checkTimingAndPauses(story, wpm, findings) {
  let speechSec = 0;
  let pauseSec = 0;

  for (const beat of story.beats) {
    const words = beat.spoken.trim().split(/\s+/).length;
    speechSec += (60 * words) / wpm;
    pauseSec += Number(beat.pause) || 0;

    if (beat.pause > 8) {
      findings.push({
        rule: "timing-pause-mismatch",
        severity: "warn",
        beatId: beat.id,
        message: `Unusually long pause (${beat.pause}s) on beat "${beat.id}".`,
      });
    }
  }

  const estimatedSeconds = Math.round(speechSec + pauseSec);
  const target = story.targetSeconds;
  const driftRatio = (estimatedSeconds - target) / target;
  const driftPct = Math.round(driftRatio * 100);

  if (Math.abs(driftRatio) > 0.25) {
    findings.push({
      rule: "timing-pause-mismatch",
      severity: "error",
      beatId: null,
      message: `Estimated duration (${estimatedSeconds}s at ${wpm} wpm) ${driftPct > 0 ? "exceeds" : "undershoots"} targetSeconds (${target}s) by ${Math.abs(driftPct)}% (>25% limit).`,
    });
  } else if (Math.abs(driftRatio) > 0.15) {
    findings.push({
      rule: "timing-pause-mismatch",
      severity: "warn",
      beatId: null,
      message: `Estimated duration (${estimatedSeconds}s at ${wpm} wpm) drifts from targetSeconds (${target}s) by ${driftPct > 0 ? "+" : ""}${driftPct}%.`,
    });
  }

  if (Number.isFinite(story.previewSpeed) && story.previewSpeed > 0 && story.previewSpeed < 1) {
    const effectiveSec = Math.round(speechSec / story.previewSpeed + pauseSec);
    const effDrift = (effectiveSec - target) / target;
    if (effDrift > 0.15 && Math.abs(driftRatio) <= 0.15) {
      findings.push({
        rule: "timing-pause-mismatch",
        severity: "warn",
        beatId: null,
        message: `previewSpeed=${story.previewSpeed} stretches effective playback to ${effectiveSec}s (+${Math.round(effDrift * 100)}% over ${target}s target).`,
      });
    }
  }

  return { estimatedSeconds, targetSeconds: target, driftPct };
}

// ---------------------------------------------------------------------------
// 4b. Interactive Model Epistemic-Honesty Checks (Active only when story
//     defines interactiveModel / sensitivityModel)
// ---------------------------------------------------------------------------

function extractUsdFigures(text) {
  const results = [];
  const re = /([+-]?)\$\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(m|million|k|thousand)?\b/gi;
  let m;
  while ((m = re.exec(String(text || "")))) {
    const sign = m[1] === "-" ? -1 : 1;
    const raw = Number(m[2].replace(/,/g, ""));
    if (!Number.isFinite(raw)) continue;
    const suffix = (m[3] || "").toLowerCase();
    const mult = suffix === "m" || suffix === "million" ? 1_000_000 : suffix === "k" || suffix === "thousand" ? 1_000 : 1;
    results.push({ raw: m[0], value: sign * raw * mult, suffix, index: m.index });
  }
  return results;
}

function extractPercentFigures(text) {
  const results = [];
  const re = /([+-]?\d+(?:\.\d+)?)\s*%/g;
  let m;
  while ((m = re.exec(String(text || "")))) {
    const v = Number(m[1]);
    if (Number.isFinite(v)) results.push({ raw: m[0], value: v, index: m.index });
  }
  return results;
}

function extractMonthFigures(text) {
  const results = [];
  const re = /(\d+(?:\.\d+)?)\s*(?:-|\s)?(?:months?|mo\.?)\b/gi;
  let m;
  while ((m = re.exec(String(text || "")))) {
    const v = Number(m[1]);
    if (Number.isFinite(v)) results.push({ raw: m[0], value: v, index: m.index });
  }
  return results;
}

function extractSourceLimitRanges(limitText, unit) {
  const text = String(limitText || "");
  const ranges = [];
  const u = String(unit || "").toLowerCase();
  if (u === "$") {
    const re = /\$\s*(\d+(?:\.\d+)?)\s*(?:to|–|-|and)\s*\$\s*(\d+(?:\.\d+)?)/gi;
    let m;
    while ((m = re.exec(text))) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (Number.isFinite(a) && Number.isFinite(b)) ranges.push([Math.min(a, b), Math.max(a, b)]);
    }
  } else if (u === "%" || u === "pp") {
    const unitToken = u === "%" ? "%" : "pp";
    const re = new RegExp(
      `([+-]?\\d+(?:\\.\\d+)?)\\s*(?:${unitToken})?\\s*(?:to|–|-|and)\\s*([+-]?\\d+(?:\\.\\d+)?)\\s*${unitToken}`,
      "gi"
    );
    let m;
    while ((m = re.exec(text))) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (Number.isFinite(a) && Number.isFinite(b)) ranges.push([Math.min(a, b), Math.max(a, b)]);
    }
  }
  return ranges;
}

function getQaCardsForAudit(story) {
  if (Array.isArray(story?.qaBattleCard) && story.qaBattleCard.length) return story.qaBattleCard;
  if (Array.isArray(story?.redteam?.hardest_questions) && story.redteam.hardest_questions.length) {
    return story.redteam.hardest_questions;
  }
  return [];
}

function numberMatchesAny(val, candidates, absTol, relTol = 0.035) {
  return candidates.some((c) => {
    if (!Number.isFinite(c)) return false;
    const tol = Math.max(absTol, Math.abs(c) * relTol);
    return Math.abs(val - c) <= tol;
  });
}

function usdTolerance(fig) {
  if (fig.suffix === "m" || fig.suffix === "million") return 50_000;
  if (fig.suffix === "k" || fig.suffix === "thousand") return 5_000;
  return 5;
}

export function checkInteractiveHonesty(story, findings) {
  const rawModel = getInteractiveModel(story);
  if (!rawModel) return;

  const model = normalizeInteractiveModel(rawModel);
  const sources = Array.isArray(story?.sources) ? story.sources : [];
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const rawLevers = Array.isArray(rawModel.levers)
    ? rawModel.levers
    : Array.isArray(rawModel.parameters)
      ? rawModel.parameters
      : [];

  // 1. model-bounds-vs-sources: every lever must declare explicit verifiedMin/verifiedMax tied to sources[].limit
  for (const rawLev of rawLevers) {
    const id = rawLev?.id || "unknown";
    const hasMin = rawLev?.verifiedMin !== undefined || rawLev?.observedMin !== undefined;
    const hasMax = rawLev?.verifiedMax !== undefined || rawLev?.observedMax !== undefined;
    const vMin = Number(rawLev?.verifiedMin ?? rawLev?.observedMin);
    const vMax = Number(rawLev?.verifiedMax ?? rawLev?.observedMax);
    const base = Number(rawLev?.baseline);

    if (!hasMin || !hasMax || !Number.isFinite(vMin) || !Number.isFinite(vMax)) {
      findings.push({
        rule: "model-bounds-vs-sources",
        severity: "error",
        beatId: null,
        message: `Interactive lever "${id}" must declare explicit finite verifiedMin and verifiedMax bounds.`,
      });
    } else if (vMin > vMax) {
      findings.push({
        rule: "model-bounds-vs-sources",
        severity: "error",
        beatId: null,
        message: `Interactive lever "${id}" has inverted verified bounds (${vMin} > ${vMax}).`,
      });
    } else if (Number.isFinite(base) && (base < vMin || base > vMax)) {
      findings.push({
        rule: "model-bounds-vs-sources",
        severity: "error",
        beatId: null,
        message: `Interactive lever "${id}" baseline (${base}) lies outside its verified bounds [${vMin}, ${vMax}].`,
      });
    }

    if (!rawLev?.sourceId) {
      findings.push({
        rule: "model-bounds-vs-sources",
        severity: "error",
        beatId: null,
        message: `Interactive lever "${id}" must declare sourceId tying verified bounds to sources[].limit.`,
      });
      continue;
    }

    const src = sourceById.get(rawLev.sourceId);
    if (!src) {
      findings.push({
        rule: "model-bounds-vs-sources",
        severity: "error",
        beatId: null,
        message: `Interactive lever "${id}" references unknown sourceId "${rawLev.sourceId}".`,
      });
      continue;
    }

    if (!String(src.limit || "").trim()) {
      findings.push({
        rule: "model-bounds-vs-sources",
        severity: "error",
        beatId: null,
        message: `Interactive lever "${id}" links to source "${rawLev.sourceId}" which has no sources[].limit guardrail.`,
      });
      continue;
    }

    if (Number.isFinite(vMin) && Number.isFinite(vMax) && vMin <= vMax) {
      const limitRanges = extractSourceLimitRanges(src.limit, rawLev.unit);
      if (limitRanges.length > 0) {
        const covered = limitRanges.some(([lo, hi]) => vMin >= lo - 0.05 && vMax <= hi + 0.05);
        if (!covered) {
          findings.push({
            rule: "model-bounds-vs-sources",
            severity: "error",
            beatId: null,
            message: `Interactive lever "${id}" verified bounds [${vMin}, ${vMax}] exceed range declared in source "${rawLev.sourceId}" limit ("${src.limit}").`,
          });
        }
      }
    }
  }

  // Evaluate baseline once for reference
  const baselineEval = evaluateModel(model, {}, sources);
  const validMetricIds = new Set([
    ...model.outputs.map((o) => o.id),
    ...model.levers.map((l) => l.id),
    "netAnnual",
    "paybackMonths",
    "csatPct",
    "grossAnnual",
    "reworkAnnual",
    "churnLossAnnual",
    "deflectedPerMonth",
  ]);

  // 2. kill-switch-parity: validate kill-switch definitions + threshold parity in presets & Q&A
  const definedThresholds = [];
  for (const ks of model.killSwitches) {
    if (!validMetricIds.has(ks.metric)) {
      findings.push({
        rule: "kill-switch-parity",
        severity: "error",
        beatId: null,
        message: `Kill-switch "${ks.id}" references unknown metric "${ks.metric}".`,
      });
    }
    if (!Number.isFinite(ks.threshold)) {
      findings.push({
        rule: "kill-switch-parity",
        severity: "error",
        beatId: null,
        message: `Kill-switch "${ks.id}" has a non-numeric threshold.`,
      });
    } else {
      definedThresholds.push(ks.threshold);
    }
  }

  const checkKillSwitchMentions = (text, contextLabel) => {
    const str = String(text || "");
    if (!str) return;
    const patterns = [
      /(\d+(?:\.\d+)?)\s*(%|pp|months?|mo)?\s*(?:automated\s+|hard\s+|csat\s+)?(?:kill[\s-]?switch|rollback\s+floor|abort\s+floor|csat\s+floor)/gi,
      /(?:kill[\s-]?switch|rollback|abort|floor)\s*(?:at|below|under|above|over|of|<|>|<=|>=)\s*(\d+(?:\.\d+)?)\s*(%|pp|months?|mo)?/gi,
    ];
    for (const re of patterns) {
      let m;
      while ((m = re.exec(str))) {
        const cited = Number(m[1]);
        if (!Number.isFinite(cited)) continue;
        if (definedThresholds.length === 0) {
          findings.push({
            rule: "kill-switch-parity",
            severity: "error",
            beatId: null,
            message: `${contextLabel} cites kill-switch threshold "${m[0].trim()}" but interactiveModel defines no killSwitches.`,
          });
        } else if (!definedThresholds.some((t) => Math.abs(t - cited) <= 0.05)) {
          findings.push({
            rule: "kill-switch-parity",
            severity: "error",
            beatId: null,
            message: `${contextLabel} cites kill-switch threshold ${cited} ("${m[0].trim()}"), which does not match model killSwitches [${definedThresholds.join(", ")}].`,
          });
        }
      }
    }
  };

  // Pre-evaluate every preset and verify preset kill-switch parity
  const presetEvalMap = new Map();
  for (const preset of model.presets) {
    const ev = evaluateModel(model, preset.values || {}, sources);
    presetEvalMap.set(preset.id, { preset, ev });

    const presetText = `${preset.label || ""} ${preset.tag || ""}`;
    checkKillSwitchMentions(presetText, `Interactive preset "${preset.id}"`);

    const claimsTrip =
      preset.expectedKillSwitch === true ||
      preset.killSwitchTripped === true ||
      /\bkill[\s-]?switch\b/i.test(String(preset.tag || ""));
    const claimsSafe = preset.expectedKillSwitch === false || preset.killSwitchTripped === false;

    if (claimsTrip && !ev.killSwitchTripped) {
      findings.push({
        rule: "kill-switch-parity",
        severity: "error",
        beatId: null,
        message: `Interactive preset "${preset.id}" claims a kill-switch trip, but evaluated model did not trip any kill-switch.`,
      });
    } else if (claimsSafe && ev.killSwitchTripped) {
      findings.push({
        rule: "kill-switch-parity",
        severity: "error",
        beatId: null,
        message: `Interactive preset "${preset.id}" declares no kill-switch trip, but evaluated model tripped ${ev.triggeredKillSwitches.map((k) => k.id).join(", ")}.`,
      });
    }
  }

  // Collect shared source & constant numeric context (to avoid false positives on valid cited constants/sources)
  const sourceTextAll = sources.map((s) => `${s.evidence || ""} ${s.limit || ""}`).join(" ");
  const constantNums = Object.values(model.constants || {}).filter((v) => Number.isFinite(v));
  const sourceUsd = extractUsdFigures(sourceTextAll).map((f) => f.value);
  const sourcePct = extractPercentFigures(sourceTextAll).map((f) => f.value);
  const sourceMonths = extractMonthFigures(sourceTextAll).map((f) => f.value);

  // 3. preset-qa-drift: compare linked Q&A Battle Card claims against evaluated preset outcomes
  const qaCards = getQaCardsForAudit(story);
  const killSwitchWordRe = /\b(?:kill[\s-]?switch|rollback|roll[\s-]?back|abort|trip(?:s|ped|ping)?|breach(?:es|ed)?|fallback|auto[\s-]?route)\b/i;

  for (const card of qaCards) {
    const cardId = card?.id || "qa";
    const spoken = String(card?.spokenCounter || card?.answer || "");
    const proof = String(card?.ifPressedProof || "");
    const question = String(card?.question || "");

    checkKillSwitchMentions(spoken, `Q&A card "${cardId}" spokenCounter`);
    checkKillSwitchMentions(proof, `Q&A card "${cardId}" ifPressedProof`);

    const presetId = card?.presetId || card?.preset_id;
    if (!presetId) continue;

    const entry = presetEvalMap.get(presetId);
    if (!entry) {
      findings.push({
        rule: "preset-qa-drift",
        severity: "error",
        beatId: null,
        message: `Q&A card "${cardId}" references unknown interactive preset "${presetId}".`,
      });
      continue;
    }

    const { ev } = entry;

    // 3a. Triggered kill-switch must not be omitted from spokenCounter
    if (ev.killSwitchTripped && !killSwitchWordRe.test(spoken)) {
      const ks = ev.triggeredKillSwitches[0];
      findings.push({
        rule: "preset-qa-drift",
        severity: "error",
        beatId: null,
        message: `Q&A card "${cardId}" links preset "${presetId}" which trips kill-switch "${ks.label}" (${ks.metric}=${ks.actual}), but spokenCounter omits the kill-switch breach.`,
      });
    }

    // Build expected numeric sets for this preset
    const presetUsdOutputs = Object.values(ev.metrics)
      .filter((m) => m.format === "usd_compact" || m.format === "usd_signed" || m.format === "usd")
      .map((m) => m.value);
    const baselineUsdOutputs = Object.values(baselineEval.metrics)
      .filter((m) => m.format === "usd_compact" || m.format === "usd_signed" || m.format === "usd")
      .map((m) => m.value);
    const questionUsd = extractUsdFigures(question).map((f) => f.value);
    const allowedUsd = [
      ...presetUsdOutputs,
      ...baselineUsdOutputs,
      ...constantNums,
      ...constantNums.map((n) => n * 12),
      ...sourceUsd,
      ...questionUsd,
      ...Object.values(ev.params || {}),
      ...Object.values(ev.values || {}),
    ];

    // Also include signed/unsigned versions of gross/rework/churn intermediates if legacy economics exist
    if (Number.isFinite(ev.grossAnnual)) allowedUsd.push(ev.grossAnnual);
    if (Number.isFinite(ev.reworkAnnual)) allowedUsd.push(ev.reworkAnnual, -ev.reworkAnnual);
    if (Number.isFinite(ev.churnLossAnnual)) allowedUsd.push(ev.churnLossAnnual, -ev.churnLossAnnual);

    const spokenUsd = extractUsdFigures(spoken);
    let matchedAnyPresetUsd = false;
    for (const fig of spokenUsd) {
      const tol = usdTolerance(fig);
      const matchesPreset = numberMatchesAny(fig.value, presetUsdOutputs, tol, 0.035);
      if (matchesPreset) matchedAnyPresetUsd = true;
      const matchesAllowed = numberMatchesAny(fig.value, allowedUsd, tol, 0.035);
      if (!matchesPreset && !matchesAllowed) {
        findings.push({
          rule: "preset-qa-drift",
          severity: "error",
          beatId: null,
          message: `Q&A card "${cardId}" cites ${fig.raw} for preset "${presetId}", which drifts from evaluated model outputs (${presetUsdOutputs.map((v) => Math.round(v)).join(", ")}).`,
        });
      }
    }
    if (
      ev.epistemicState !== "verified" &&
      spokenUsd.length > 0 &&
      !matchedAnyPresetUsd &&
      presetUsdOutputs.length > 0
    ) {
      const citedBaselineOnly = spokenUsd.find(
        (fig) =>
          numberMatchesAny(fig.value, baselineUsdOutputs, usdTolerance(fig), 0.035) &&
          !numberMatchesAny(fig.value, [...constantNums, ...questionUsd], usdTolerance(fig), 0.035)
      );
      if (citedBaselineOnly) {
        findings.push({
          rule: "preset-qa-drift",
          severity: "error",
          beatId: null,
          message: `Q&A card "${cardId}" cites baseline figure ${citedBaselineOnly.raw} instead of preset "${presetId}" evaluated outcome (${presetUsdOutputs.map((v) => Math.round(v)).join(", ")}).`,
        });
      }
    }

    // Percentage drift check
    const presetPctOutputs = Object.values(ev.metrics)
      .filter((m) => m.format === "pct")
      .map((m) => m.value);
    const baselinePctOutputs = Object.values(baselineEval.metrics)
      .filter((m) => m.format === "pct")
      .map((m) => m.value);
    const leverPctValues = [];
    for (const lev of model.levers) {
      if (lev.unit === "%" || lev.unit === "pp") {
        leverPctValues.push(ev.params?.[lev.id], lev.baseline, lev.verifiedMin, lev.verifiedMax, lev.min, lev.max);
      }
    }
    const questionPct = extractPercentFigures(question).map((f) => f.value);
    const allowedPct = [
      ...presetPctOutputs,
      ...baselinePctOutputs,
      ...leverPctValues,
      ...definedThresholds,
      ...sourcePct,
      ...questionPct,
      ...constantNums,
    ];

    const spokenPct = extractPercentFigures(spoken);
    for (const fig of spokenPct) {
      if (!numberMatchesAny(fig.value, allowedPct, 0.35, 0.005)) {
        findings.push({
          rule: "preset-qa-drift",
          severity: "error",
          beatId: null,
          message: `Q&A card "${cardId}" cites ${fig.raw} for preset "${presetId}", which drifts from evaluated model percentages (${presetPctOutputs.map((v) => v.toFixed(1) + "%").join(", ")}).`,
        });
      }
    }

    // Payback / months drift check
    const presetMonthOutputs = Object.values(ev.metrics)
      .filter((m) => m.format === "months")
      .map((m) => m.value);
    const baselineMonthOutputs = Object.values(baselineEval.metrics)
      .filter((m) => m.format === "months")
      .map((m) => m.value);
    const questionMonths = extractMonthFigures(question).map((f) => f.value);
    const allowedMonths = [
      ...presetMonthOutputs,
      ...baselineMonthOutputs,
      ...definedThresholds,
      ...sourceMonths,
      ...questionMonths,
      ...constantNums,
    ];

    const spokenMonths = extractMonthFigures(spoken);
    for (const fig of spokenMonths) {
      if (!numberMatchesAny(fig.value, allowedMonths, 0.25, 0.03)) {
        findings.push({
          rule: "preset-qa-drift",
          severity: "error",
          beatId: null,
          message: `Q&A card "${cardId}" cites ${fig.raw} for preset "${presetId}", which drifts from evaluated model duration (${presetMonthOutputs.map((v) => v.toFixed(1) + " mo").join(", ")}).`,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Main Audit Entrypoint & Formatter
// ---------------------------------------------------------------------------

export function auditCoherence(story, opts = {}) {
  const t0 = performance.now();
  const wpm = Number(opts.wpm ?? 135);
  const findings = [];

  let visuals = null;
  if (opts.visualsCode) {
    try {
      visuals = runVisualsSandbox(opts.visualsCode, story, wpm);
    } catch (err) {
      findings.push({
        rule: "visuals-runtime-error",
        severity: "error",
        beatId: null,
        message: `Failed to execute visuals.js in headless sandbox: ${err.message}`,
      });
    }
  }

  const externalSourceTexts = opts.externalSourceTexts || [];

  checkCardinality(story, visuals, findings);
  const prematureKeys = checkPrematureReveal(story, visuals, findings);
  checkSpokenVisualNumberDrift(story, visuals, prematureKeys, findings);
  checkSourceFactGuard(story, externalSourceTexts, findings);
  checkVerbatimScriptOnSlide(story, visuals, findings);
  checkOptionVsVisual(story, visuals, findings);
  checkConceptDensity(story, visuals, findings);
  const timing = checkTimingAndPauses(story, wpm, findings);
  checkInteractiveHonesty(story, findings);

  const elapsedMs = Number((performance.now() - t0).toFixed(2));
  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warn");

  return {
    title: story.title,
    ok: errors.length === 0,
    elapsedMs,
    timing,
    visualsMode: visuals ? visuals.mode : "none",
    errorCount: errors.length,
    warningCount: warnings.length,
    findings,
  };
}

export function formatCoherenceReport(result) {
  const status = result.ok ? "PASS" : "FAIL";
  const lines = [
    `[${status}] ${result.title} — ${result.errorCount} error(s), ${result.warningCount} warning(s) (${result.timing.estimatedSeconds}s / ${result.timing.targetSeconds}s target, ${result.elapsedMs} ms, visuals=${result.visualsMode})`,
  ];
  for (const f of result.findings) {
    const tag = f.severity.toUpperCase().padEnd(5);
    const loc = f.beatId ? `[${f.beatId}]` : "[story]";
    lines.push(`  ${tag} ${loc} (${f.rule}) ${f.message}`);
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 5b. Canonical Core Contract & Caveat-Lock Helpers
// ---------------------------------------------------------------------------

const CONTRACT_STOPWORDS = new Set([
  "the", "and", "for", "that", "this", "these", "those", "with", "from", "into",
  "over", "under", "more", "less", "than", "have", "has", "had", "been", "were",
  "was", "are", "their", "there", "which", "where", "when", "while", "such",
  "also", "very", "just", "most", "some", "each", "both", "does", "will", "would",
  "could", "should", "can", "may", "not", "all", "any", "but", "yet", "per",
  "its", "our", "your", "out", "off", "across", "within", "during", "about",
]);

const CAVEAT_FRAMING_WORDS = new Set([
  "only", "covers", "cover", "covering", "includes", "include", "including",
  "based", "assumes", "assume", "assuming", "measured", "representative",
  "sample", "data", "limit", "limited", "scenario", "study", "report",
  "story", "results", "figure", "figures", "created", "illustrative",
]);

const ONES_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen",
];
const TENS_WORDS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function intToWords(n) {
  if (!Number.isInteger(n) || n < 0 || n >= 1000) return null;
  if (n < 20) return ONES_WORDS[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const r = n % 10;
    return r ? `${TENS_WORDS[t]} ${ONES_WORDS[r]}` : TENS_WORDS[t];
  }
  const h = Math.floor(n / 100);
  const rem = n % 100;
  return rem ? `${ONES_WORDS[h]} hundred ${intToWords(rem)}` : `${ONES_WORDS[h]} hundred`;
}

function numberToEnglishVariants(num) {
  if (!Number.isFinite(num) || num < 0 || num >= 1000) return [];
  const out = new Set();
  const s = String(num);
  if (s.includes(".")) {
    const [intPart, fracPart] = s.split(".");
    const iw = intToWords(Number(intPart));
    if (iw) {
      const fw = [...fracPart].map((d) => ONES_WORDS[Number(d)]).join(" ");
      out.add(`${iw} point ${fw}`);
    }
  } else {
    const w = intToWords(num);
    if (w) {
      out.add(w);
      if (w.includes(" ")) out.add(w.replace(/\s+/g, "-"));
    }
  }
  return [...out];
}

function stripHtmlForContract(text) {
  return String(text || "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*?)?>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&middot;/gi, "·")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function extractCaveatKeywords(text) {
  const tokens = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);
  const base = tokens.filter(
    (w) => (w.length >= 3 || /^\d+$/.test(w)) && !CONTRACT_STOPWORDS.has(w),
  );
  const distinctive = base.filter((w) => !CAVEAT_FRAMING_WORDS.has(w));
  return [...new Set(distinctive.length >= 2 ? distinctive : base)];
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeUnit(unit) {
  const u = String(unit || "").trim();
  if (!u) return "text";
  const lower = u.toLowerCase();
  if (lower === "%" || lower === "pct" || lower === "percent") return "percent";
  if (lower === "min" || lower === "mins" || lower === "minute" || lower === "minutes") return "minutes";
  if (lower === "h" || lower === "hr" || lower === "hrs" || lower === "hour" || lower === "hours") return "hours";
  if (lower === "yr" || lower === "yrs" || lower === "year" || lower === "years") return "years";
  if (lower === "usd_m" || lower === "$m") return "USD_M";
  if (lower === "mw" || lower === "megawatt" || lower === "megawatts") return "MW";
  return u;
}

function extractSpokenFactsFromBeats(beats) {
  const facts = [];
  const seen = new Set();
  const pushFact = (fact) => {
    const key = `${fact.unit}:${String(fact.value).toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    facts.push(fact);
  };

  for (const beat of beats || []) {
    const text = String(beat?.spoken || "");
    if (!text) continue;

    for (const q of extractQuantities(text)) {
      if (q.isFraction) continue;
      const unit = normalizeUnit(q.unit);
      const display =
        unit === "percent"
          ? `${q.value}%`
          : unit === "minutes"
            ? `${q.value} min`
            : `${q.value} ${unit}`;
      pushFact({
        id: `${beat.id}_${unit}_${String(q.value).replace(".", "_")}`,
        value: q.value,
        unit,
        display,
        aliases: [q.raw],
        beatId: beat.id,
        sourceId: beat.sources?.[0] || null,
        origin: "inferred",
      });
    }

    for (const m of text.matchAll(/\$\s*(\d+(?:\.\d+)?)\s*(M|million)\b/gi)) {
      const value = Number(m[1]);
      pushFact({
        id: `${beat.id}_usd_m_${String(value).replace(".", "_")}`,
        value,
        unit: "USD_M",
        display: `$${value}M`,
        aliases: [m[0].trim()],
        beatId: beat.id,
        sourceId: beat.sources?.[0] || null,
        origin: "inferred",
      });
    }

    for (const m of text.matchAll(/\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(MW|megawatts?|ms|GW|kW)\b/gi)) {
      const value = Number(m[1].replace(/,/g, ""));
      const unit = normalizeUnit(m[2]);
      pushFact({
        id: `${beat.id}_${unit.toLowerCase()}_${String(value).replace(".", "_")}`,
        value,
        unit,
        display: `${value} ${unit}`,
        aliases: [m[0].trim()],
        beatId: beat.id,
        sourceId: beat.sources?.[0] || null,
        origin: "inferred",
      });
    }

    for (const code of extractCodes(text)) {
      pushFact({
        id: `${beat.id}_code_${code.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        value: code,
        unit: "code",
        display: code,
        aliases: [],
        beatId: beat.id,
        sourceId: beat.sources?.[0] || null,
        origin: "inferred",
      });
    }
  }

  return facts;
}

export function extractCoreContract(story) {
  const s = story || {};
  const cc = s.coreContract && typeof s.coreContract === "object" ? s.coreContract : {};

  let lockedFacts;
  if (Array.isArray(cc.lockedFacts) && cc.lockedFacts.length > 0) {
    lockedFacts = cc.lockedFacts.map((f, idx) => ({
      id: f.id || f.key || `fact_${idx + 1}`,
      value: f.value,
      unit: normalizeUnit(f.unit),
      display: String(f.display ?? f.value),
      aliases: Array.isArray(f.aliases) ? f.aliases.map(String) : [],
      beatId: f.beatId || null,
      sourceId: f.sourceId || null,
      origin: "explicit",
    }));
  } else {
    lockedFacts = extractSpokenFactsFromBeats(s.beats);
  }

  const caveats = [];
  const seenCaveats = new Set();
  const addCaveat = (entry) => {
    const text = String(entry.text || "").trim();
    if (!text) return;
    const norm = text.toLowerCase().replace(/\s+/g, " ");
    if (seenCaveats.has(norm)) return;
    seenCaveats.add(norm);
    caveats.push({
      id: entry.id || `caveat_${caveats.length + 1}`,
      sourceId: entry.sourceId || null,
      locator: entry.locator || null,
      text,
      keywords:
        Array.isArray(entry.keywords) && entry.keywords.length
          ? entry.keywords.map((k) => String(k).toLowerCase())
          : extractCaveatKeywords(text),
      origin: entry.origin,
    });
  };

  if (Array.isArray(cc.caveats)) {
    cc.caveats.forEach((c, idx) => {
      if (typeof c === "string") {
        addCaveat({ id: `contract_caveat_${idx + 1}`, text: c, origin: "coreContract" });
      } else if (c && typeof c === "object") {
        addCaveat({
          id: c.id || `contract_caveat_${idx + 1}`,
          sourceId: c.sourceId || null,
          locator: c.locator || null,
          text: c.text || c.limit || "",
          keywords: c.keywords,
          origin: "coreContract",
        });
      }
    });
  }

  if (Array.isArray(s.sources)) {
    for (const src of s.sources) {
      if (typeof src?.limit === "string" && src.limit.trim()) {
        addCaveat({
          id: `source_${src.id || caveats.length + 1}`,
          sourceId: src.id || null,
          locator: src.locator || null,
          text: src.limit,
          origin: "source",
        });
      }
    }
  }

  const semanticColors = {};
  if (cc.semanticColors && typeof cc.semanticColors === "object") {
    for (const [role, spec] of Object.entries(cc.semanticColors)) {
      if (typeof spec === "string") {
        semanticColors[role] = { meaning: "", hex: spec, dark: null, light: null, rgb: null };
      } else if (spec && typeof spec === "object") {
        semanticColors[role] = {
          meaning: spec.meaning || "",
          hex: spec.hex || null,
          dark: spec.dark || null,
          light: spec.light || null,
          rgb: Array.isArray(spec.rgb) ? spec.rgb : null,
        };
      }
    }
  }

  return {
    title: s.title || cc.title || "",
    version: cc.version ?? 1,
    storyId: cc.storyId ?? null,
    turningPointBeatId: cc.turningPointBeatId ?? null,
    decision: cc.decision ?? null,
    lockedFacts,
    caveats,
    semanticColors,
  };
}

function buildFactTextVariants(fact) {
  const variants = new Set();
  const display = String(fact.display ?? fact.value).trim();
  if (display) variants.add(display);
  for (const alias of fact.aliases || []) {
    if (String(alias).trim()) variants.add(String(alias).trim());
  }

  const val = fact.value;
  const unit = normalizeUnit(fact.unit);
  const num = typeof val === "number" ? val : Number(val);
  const isNum = typeof val === "number" && Number.isFinite(val);
  const wordForms = isNum ? numberToEnglishVariants(num) : [];

  if (unit === "percent" && isNum) {
    variants.add(`${num}%`);
    variants.add(`-${num}%`);
    variants.add(`−${num}%`);
    variants.add(`${num} percent`);
    for (const w of wordForms) variants.add(`${w} percent`);
  } else if (unit === "minutes" && isNum) {
    variants.add(`${num} min`);
    variants.add(`${num} mins`);
    variants.add(`${num} minute`);
    variants.add(`${num} minutes`);
    variants.add(`${num}-minute`);
    variants.add(`${num}m`);
    for (const w of wordForms) {
      variants.add(`${w} minutes`);
      variants.add(`${w}-minute`);
    }
  } else if (unit === "hours" && isNum) {
    variants.add(`${num} h`);
    variants.add(`${num} hr`);
    variants.add(`${num} hrs`);
    variants.add(`${num} hour`);
    variants.add(`${num} hours`);
    variants.add(`${num}-hour`);
    for (const w of wordForms) {
      variants.add(`${w} hours`);
      variants.add(`${w}-hour`);
    }
  } else if (unit === "years" && isNum) {
    variants.add(`${num} yr`);
    variants.add(`${num} yrs`);
    variants.add(`${num} year`);
    variants.add(`${num} years`);
    variants.add(`${num}-year`);
    for (const w of wordForms) {
      variants.add(`${w} years`);
      variants.add(`${w}-year`);
    }
  } else if (unit === "USD_M" && isNum) {
    variants.add(`$${num}M`);
    variants.add(`$${num} million`);
    variants.add(`${num} million dollars`);
    for (const w of wordForms) {
      variants.add(`${w} million`);
      variants.add(`${w} million dollars`);
    }
  } else if (unit === "MW" && isNum) {
    variants.add(`${num} MW`);
    variants.add(`${num}MW`);
    variants.add(`${num} megawatts`);
    variants.add(`${num} megawatt`);
    for (const w of wordForms) {
      variants.add(`${w} megawatts`);
      variants.add(`${w} megawatt`);
    }
  } else if (unit === "time") {
    const tStr = String(val).trim();
    variants.add(tStr);
    const bare = tStr.replace(/\s*(?:AM|PM|A\.M\.|P\.M\.)\b/i, "").trim();
    if (bare) variants.add(bare);
  } else if (unit === "count" && isNum) {
    const tokens = display.split(/\s+/).filter(Boolean);
    const noun = tokens.length > 1 ? tokens[tokens.length - 1] : "";
    const phraseRest = tokens.slice(1).join(" ");
    if (phraseRest) {
      variants.add(`${num} ${phraseRest}`);
      for (const w of wordForms) variants.add(`${w} ${phraseRest}`);
    }
    if (noun) {
      variants.add(`${num} ${noun}`);
      for (const w of wordForms) variants.add(`${w} ${noun}`);
    }
  } else if (isNum && unit && unit !== "text") {
    variants.add(`${num} ${unit}`);
    variants.add(`${num}${unit}`);
  } else if (val !== undefined && val !== null) {
    variants.add(String(val));
  }

  return [...variants].filter(Boolean);
}

function variantPresent(haystack, variant) {
  const v = String(variant).trim();
  if (!v) return false;
  const startsWord = /^[A-Za-z0-9]/.test(v);
  const endsWord = /[A-Za-z0-9]$/.test(v);
  const pattern = `${startsWord ? "\\b" : ""}${escapeRegExp(v).replace(/\\ /g, "\\s+")}${endsWord ? "\\b" : ""}`;
  return new RegExp(pattern, "i").test(haystack);
}

function extractUnitMeasurements(text, unit) {
  const normUnit = normalizeUnit(unit);
  const out = [];
  if (normUnit === "percent" || normUnit === "minutes" || normUnit === "hours") {
    for (const q of extractQuantities(text)) {
      if (q.unit === normUnit && !q.isFraction) {
        out.push({ value: q.value, raw: q.raw });
      }
    }
    return out;
  }
  if (normUnit === "USD_M") {
    for (const m of text.matchAll(/\$\s*(\d+(?:\.\d+)?)\s*(?:M|million)\b/gi)) {
      out.push({ value: Number(m[1]), raw: m[0].trim() });
    }
    return out;
  }
  if (normUnit === "MW") {
    for (const m of text.matchAll(/\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:MW|megawatts?)\b/gi)) {
      out.push({ value: Number(m[1].replace(/,/g, "")), raw: m[0].trim() });
    }
    return out;
  }
  if (normUnit === "years") {
    for (const m of text.matchAll(/\b(\d+(?:\.\d+)?)(?:\s+|-)(?:yr|yrs|year|years)\b/gi)) {
      out.push({ value: Number(m[1]), raw: m[0].trim() });
    }
    return out;
  }
  if (normUnit && normUnit !== "text" && normUnit !== "count" && normUnit !== "time" && normUnit !== "code") {
    const re = new RegExp(`\\b(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*${escapeRegExp(normUnit)}\\b`, "gi");
    for (const m of text.matchAll(re)) {
      out.push({ value: Number(m[1].replace(/,/g, "")), raw: m[0].trim() });
    }
  }
  return out;
}

export function checkArtifactContract(storyOrContract, artifactText, options = {}) {
  const contract =
    storyOrContract &&
    Array.isArray(storyOrContract.lockedFacts) &&
    Array.isArray(storyOrContract.caveats) &&
    !Array.isArray(storyOrContract.beats)
      ? storyOrContract
      : extractCoreContract(storyOrContract);

  const strict = Boolean(options.strict);
  const artifactName = options.artifactName || "artifact";
  const requireCaveats = options.requireCaveats !== false;
  const minCaveatKeywordRatio = Number(options.minCaveatKeywordRatio ?? 0.35);
  const rawText = String(artifactText || "");
  const visible = stripHtmlForContract(rawText);
  const visibleLower = visible.toLowerCase();
  const visibleTokens = new Set(
    visibleLower
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/[\s-]+/)
      .filter(Boolean),
  );

  const findings = [];
  const unitCache = new Map();
  const getUnitValues = (unit) => {
    const u = normalizeUnit(unit);
    if (!unitCache.has(u)) unitCache.set(u, extractUnitMeasurements(visible, u));
    return unitCache.get(u);
  };

  const lockedValuesByUnit = new Map();
  for (const fact of contract.lockedFacts) {
    if (typeof fact.value === "number" && Number.isFinite(fact.value)) {
      const u = normalizeUnit(fact.unit);
      if (!lockedValuesByUnit.has(u)) lockedValuesByUnit.set(u, []);
      lockedValuesByUnit.get(u).push(fact.value);
    }
  }

  let matchedFacts = 0;
  for (const fact of contract.lockedFacts) {
    const variants = buildFactTextVariants(fact);
    let present = variants.some((v) => variantPresent(visible, v));
    const unit = normalizeUnit(fact.unit);

    if (!present && typeof fact.value === "number" && Number.isFinite(fact.value)) {
      const measured = getUnitValues(unit);
      present = measured.some((m) => Math.abs(m.value - fact.value) <= 0.15);
    }

    if (present) {
      matchedFacts++;
      continue;
    }

    let drifted = null;
    if (typeof fact.value === "number" && Number.isFinite(fact.value)) {
      const measured = getUnitValues(unit);
      const lockedNums = lockedValuesByUnit.get(unit) || [];
      const unmatched = measured.filter(
        (m) => !lockedNums.some((lv) => Math.abs(lv - m.value) <= 0.15),
      );
      if (unmatched.length > 0) {
        drifted = unmatched.reduce((best, cur) =>
          Math.abs(cur.value - fact.value) < Math.abs(best.value - fact.value) ? cur : best,
        );
      }
    }

    if (drifted) {
      findings.push({
        rule: "contract-fact-drift",
        severity: "error",
        factId: fact.id,
        beatId: fact.beatId || null,
        message: `Artifact "${artifactName}" drifts on locked fact "${fact.display}" (${fact.id}): found "${drifted.raw}" instead.`,
      });
    } else {
      findings.push({
        rule: "contract-fact-missing",
        severity: "error",
        factId: fact.id,
        beatId: fact.beatId || null,
        message: `Artifact "${artifactName}" omits locked fact "${fact.display}" (${fact.id}).`,
      });
    }
  }

  let checkedCaveats = 0;
  let matchedCaveats = 0;
  if (requireCaveats) {
    for (const caveat of contract.caveats) {
      checkedCaveats++;
      const normCaveat = caveat.text.toLowerCase().replace(/\s+/g, " ").trim();
      const exactHit = visibleLower.includes(normCaveat);
      const kws = caveat.keywords || [];
      const hits = kws.filter((kw) => visibleTokens.has(kw)).length;
      const ratio = kws.length ? hits / kws.length : 0;
      const minHits = Math.min(2, kws.length);
      const preserved = exactHit || (kws.length > 0 && hits >= minHits && ratio >= minCaveatKeywordRatio);

      if (preserved) {
        matchedCaveats++;
      } else {
        findings.push({
          rule: "contract-caveat-dropped",
          severity: strict ? "error" : "warn",
          caveatId: caveat.id,
          sourceId: caveat.sourceId || null,
          beatId: null,
          message: `Artifact "${artifactName}" drops source caveat${caveat.sourceId ? ` (${caveat.sourceId})` : ""}: "${caveat.text}"`,
        });
      }
    }
  }

  const colorEntries = Object.entries(contract.semanticColors || {});
  const shouldCheckColors =
    colorEntries.length > 0 &&
    (options.checkColors === true ||
      Boolean(options.paletteMode) ||
      (options.checkColors !== false && /#[0-9a-f]{3,6}\b/i.test(rawText)));

  let checkedColors = 0;
  let matchedColors = 0;
  if (shouldCheckColors) {
    const mode = options.paletteMode || "any";
    const rawLower = rawText.toLowerCase();
    for (const [role, spec] of colorEntries) {
      const expected = [];
      if (mode === "light") {
        if (spec.light) expected.push(spec.light);
        else if (spec.hex) expected.push(spec.hex);
      } else if (mode === "dark") {
        if (spec.dark) expected.push(spec.dark);
        else if (spec.hex) expected.push(spec.hex);
      } else {
        for (const h of [spec.dark, spec.light, spec.hex]) {
          if (h) expected.push(h);
        }
      }
      if (!expected.length) continue;
      checkedColors++;

      let found = expected.some((hex) => rawLower.includes(String(hex).toLowerCase()));
      if (!found && Array.isArray(spec.rgb) && spec.rgb.length === 3 && mode !== "light") {
        const rgbRe = new RegExp(`rgb\\(\\s*${spec.rgb[0]}\\s*,\\s*${spec.rgb[1]}\\s*,\\s*${spec.rgb[2]}\\s*\\)`, "i");
        found = rgbRe.test(rawText);
      }

      if (found) {
        matchedColors++;
      } else {
        findings.push({
          rule: "contract-color-drift",
          severity: strict ? "error" : "warn",
          role,
          beatId: null,
          message: `Artifact "${artifactName}" is missing semantic color role "${role}" (expected ${expected.join(" or ")}).`,
        });
      }
    }
  }

  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warn");

  return {
    artifact: artifactName,
    title: contract.title,
    ok: errors.length === 0,
    strict,
    errorCount: errors.length,
    warningCount: warnings.length,
    checkedFacts: contract.lockedFacts.length,
    matchedFacts,
    checkedCaveats,
    matchedCaveats,
    checkedColors,
    matchedColors,
    findings,
  };
}

// ---------------------------------------------------------------------------
// 6. CLI Runner
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { storyPath: null, visualsPath: null, sourcePaths: [], wpm: 135, json: false, strict: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--visuals") args.visualsPath = argv[++i];
    else if (a === "--sources") {
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        args.sourcePaths.push(argv[++i]);
      }
    } else if (a === "--wpm") args.wpm = Number(argv[++i]);
    else if (a === "--json") args.json = true;
    else if (a === "--strict") args.strict = true;
    else if (!a.startsWith("--") && !args.storyPath) args.storyPath = a;
  }
  return args;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.storyPath) {
    console.error(
      "Usage: node skills/story-architecture/scripts/check-coherence.mjs <story.json> [--visuals <visuals.js>] [--sources <file.md> ...] [--wpm 135] [--json] [--strict]",
    );
    process.exit(2);
  }

  const storyDir = path.dirname(path.resolve(args.storyPath));
  const story = JSON.parse(fs.readFileSync(args.storyPath, "utf8"));

  const visualsPath =
    args.visualsPath || (fs.existsSync(path.join(storyDir, "visuals.js")) ? path.join(storyDir, "visuals.js") : null);
  const visualsCode = visualsPath ? fs.readFileSync(visualsPath, "utf8") : null;

  const sourcePaths = args.sourcePaths.length
    ? args.sourcePaths
    : fs.existsSync(path.join(storyDir, "sources.md"))
      ? [path.join(storyDir, "sources.md")]
      : [];
  const externalSourceTexts = sourcePaths.map((p) => ({
    path: p,
    text: fs.readFileSync(p, "utf8"),
  }));

  const result = auditCoherence(story, { visualsCode, externalSourceTexts, wpm: args.wpm });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatCoherenceReport(result));
  }

  if (!result.ok || (args.strict && result.warningCount > 0)) {
    process.exitCode = 1;
  }
}
