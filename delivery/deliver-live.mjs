#!/usr/bin/env node
// StorySmith Room 6: Offline Zero-Dependency Live Presenter Stage Deck Compiler
// Compiles any canonical story.json (with or without interactiveModel / qaBattleCard)
// into a theater-grade offline Live Stage HTML deck supporting:
//   - All 4 built-in Look-Kits (obsidian, editorial, swiss, studio) + --theme <forged-theme.json>
//   - Keyboard & clickable stage controls:
//       ← / → & 1–9 : beat navigation
//       B           : Blackout / Room-Focus screen
//       W           : Bounded What-If Sensitivity Drawer (with Epistemic Precision Degradation)
//       Q           : Instant Q&A Battle Card Overlay (<=45-word spoken counters + persona filter)
//       P           : Presenter Teleprompter & Pace HUD (inline split-pane + dual-window popout)
//       E           : Sources & Canonical Core Contract drawer
//       R           : Reset interactive levers to Verified Baseline
//   - Full coreContract & sources[].limit compliance (--verify / --strict)

import fs from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "../skills/story-architecture/scripts/check.mjs";
import {
  extractCoreContract,
  checkArtifactContract,
} from "../skills/story-architecture/scripts/check-coherence.mjs";
import {
  getInteractiveModel,
  normalizeInteractiveModel,
  evaluateModel,
  buildBrowserEngineSource,
} from "./sensitivity-engine.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(p, "utf8");

// production/kit/look-kit.js uses ESM syntax for browser modules under a "type": "commonjs" package.
const { LOOKS } = await import(
  `data:text/javascript;base64,${Buffer.from(
    read(join(REPO_ROOT, "production/kit/look-kit.js")),
    "utf8",
  ).toString("base64")}`
);

export const VALID_LOOKS = ["obsidian", "editorial", "swiss", "studio"];

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonEmbed(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function tidy(text) {
  return String(text ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

function slugify(name) {
  return (
    String(name || "story")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "story"
  );
}

function resolveSemanticColorHex(spec, mode) {
  if (!spec) return null;
  if (typeof spec === "string") return spec;
  if (mode === "light") return spec.light || spec.hex || spec.dark || null;
  return spec.dark || spec.hex || spec.light || null;
}

/**
 * Resolve Look-Kit tokens from either a Layer 1 forged theme JSON (theme-forge.mjs)
 * or one of the 4 built-in Look-Kits.
 */
export function resolveLook({ look, theme, story } = {}) {
  if (theme) {
    const raw =
      typeof theme === "string"
        ? JSON.parse(read(resolve(theme)))
        : theme;
    const tokenObj = raw && typeof raw === "object" && raw.lookKit ? raw.lookKit : raw;
    if (!tokenObj || typeof tokenObj !== "object" || !tokenObj.bg || !tokenObj.ink) {
      throw new Error("Invalid --theme JSON: expected a forged theme bundle with lookKit or a Look-Kit token object.");
    }
    const mode = tokenObj.mode === "light" ? "light" : "dark";
    const base = LOOKS[mode === "light" ? "swiss" : "obsidian"];
    const merged = {
      ...base,
      ...tokenObj,
      mode,
      id: slugify(tokenObj.id || raw?.dna?.id || raw?.dna?.name || "forged-theme"),
      name: tokenObj.name || raw?.dna?.name || "Forged Theme",
      ok: tokenObj.ok || tokenObj.good || base.ok,
      good: tokenObj.good || tokenObj.ok || base.good,
      warn: tokenObj.warn || base.warn,
      danger: tokenObj.danger || base.danger,
      inkFaint: tokenObj.inkFaint || tokenObj.inkSubtle || base.inkFaint,
      line: tokenObj.line || tokenObj.border || base.line,
      lineStrong: tokenObj.lineStrong || tokenObj.border || base.lineStrong,
      bgTop: tokenObj.bgTop || tokenObj.bg,
      bgBottom: tokenObj.bgBottom || tokenObj.bg,
      surfaceStrong: tokenObj.surfaceStrong || tokenObj.surfaceElevated || tokenObj.surface || base.surfaceStrong,
    };
    return { lookId: merged.id, look: merged, isForgedTheme: true };
  }

  const chosen = VALID_LOOKS.includes(look)
    ? look
    : VALID_LOOKS.includes(story?.look)
      ? story.look
      : "obsidian";
  return { lookId: chosen, look: LOOKS[chosen] || LOOKS.obsidian, isForgedTheme: false };
}

function estimateBeatTiming(story, wpm = 135) {
  let cursor = 0;
  return (story.beats || []).map((beat) => {
    const words = tidy(beat.spoken).split(" ").filter(Boolean).length;
    const speakSec = Math.max(2, (words / wpm) * 60);
    const pause = Math.max(0, Number(beat.pause || 0));
    const seconds = Number((speakSec + pause).toFixed(1));
    const entry = {
      id: beat.id,
      chapter: beat.chapter || beat.id,
      start: Number(cursor.toFixed(1)),
      seconds,
      end: Number((cursor + seconds).toFixed(1)),
      words,
      pause,
    };
    cursor += seconds;
    return entry;
  });
}

function extractQaCards(story, opts = {}) {
  if (Array.isArray(story?.qaBattleCard) && story.qaBattleCard.length > 0) {
    return story.qaBattleCard.map((q, idx) => ({
      id: q.id || `qa_${idx + 1}`,
      personaId: q.personaId || "general",
      personaName: q.personaName || q.persona || "Audience",
      severity: q.severity || "high",
      targetBeat: q.targetBeat || q.target_beat || "",
      question: tidy(q.question),
      spokenCounter: tidy(q.spokenCounter || q.spoken_counter || q.answer || ""),
      ifPressedProof: tidy(q.ifPressedProof || q.if_pressed_proof || q.proof || ""),
      presetId: q.presetId || q.preset_id || "",
    }));
  }

  const redteam = opts.redteam || story?.redteam || null;
  if (redteam && Array.isArray(redteam.hardest_questions) && redteam.hardest_questions.length > 0) {
    const personaMap = new Map(
      (redteam.personas || []).map((p) => [p.id, p.name || p.id]),
    );
    return redteam.hardest_questions.map((q, idx) => ({
      id: q.id || `rt_qa_${idx + 1}`,
      personaId: q.personaId || "general",
      personaName: q.personaName || personaMap.get(q.personaId) || q.personaId || "Stakeholder",
      severity: q.severity || "high",
      targetBeat: q.target_beat || q.targetBeat || "",
      question: tidy(q.question),
      spokenCounter: tidy(q.spoken_counter || q.spokenCounter || ""),
      ifPressedProof: tidy(q.if_pressed_proof || q.ifPressedProof || q.evidence || ""),
      presetId: q.preset_id || q.presetId || "",
    }));
  }

  return [];
}

function formatBreathMarkedHtml(spoken, pauseSec) {
  const escaped = escapeHtml(tidy(spoken));
  const marked = escaped
    .replace(/([.!?])(\s+)/g, '$1 <span class="breath-mark" title="Breath beat">·</span>$2')
    .replace(/\s*—\s*/g, ' <span class="breath-mark" title="Pause">—</span> ');
  const tail =
    Number(pauseSec) > 0
      ? ` <span class="pause-pill">⏸ ${Number(pauseSec).toFixed(1)}s hold</span>`
      : "";
  return marked + tail;
}

export function parseArgs(argv) {
  const opts = {
    source: null,
    out: null,
    look: null,
    theme: null,
    verify: false,
    strict: false,
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" || arg === "-o") {
      opts.out = argv[++i];
    } else if (arg === "--look") {
      opts.look = argv[++i];
    } else if (arg === "--theme") {
      opts.theme = argv[++i];
    } else if (arg === "--verify") {
      opts.verify = true;
    } else if (arg === "--strict") {
      opts.strict = true;
      opts.verify = true;
    } else if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (!arg.startsWith("-")) {
      positional.push(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  opts.source = positional[0] || "launch/calls/story.json";
  if (opts.look && !VALID_LOOKS.includes(opts.look)) {
    throw new Error(
      `Invalid --look "${opts.look}". Expected one of: ${VALID_LOOKS.join(", ")}`,
    );
  }
  return opts;
}

export function printUsage() {
  console.log(`Usage: node delivery/deliver-live.mjs <story.json> [options]

Compile any canonical story.json into a zero-CDN, offline Live Presenter Stage
HTML Deck (Room 6) with theater controls (←/→, 1–9, B, W, Q, P, E, R),
bounded What-If sensitivity with Epistemic Precision Degradation, Q&A Battle
Cards, Presenter Teleprompter + Pace HUD, and preserved coreContract caveats.

Options:
  --out, -o <file.html>   Output HTML path (default: build/<name>/live-stage.html)
  --look <name>           Built-in Look-Kit (${VALID_LOOKS.join("|")}; default: story.look or obsidian)
  --theme <theme.json>    Optional forged theme JSON from production/kit/theme-forge.mjs
  --verify                Verify output with checkArtifactContract
  --strict                Escalate dropped-caveat/color warnings to errors (implies --verify)
  -h, --help              Show this help message`);
}

/**
 * Pure HTML compiler for Room 6 (Live Presenter Stage Deck).
 * Zero external network/CDN dependencies; preserves all locked facts & source caveats.
 */
export function renderLiveStageHtml(story, opts = {}) {
  const { lookId, look, isForgedTheme } = resolveLook({
    look: opts.look,
    theme: opts.theme,
    story,
  });

  const contract = extractCoreContract(story);
  const beats = Array.isArray(story?.beats) ? story.beats : [];
  const sources = Array.isArray(story?.sources) ? story.sources : [];
  const timing = estimateBeatTiming(story);
  const totalSec = timing.length ? timing[timing.length - 1].end : story.targetSeconds || 120;

  const rawModel = getInteractiveModel(story);
  const model = rawModel ? normalizeInteractiveModel(rawModel, sources) : null;
  const baselineEval = model ? evaluateModel(model, {}, sources) : null;
  const qaCards = extractQaCards(story, opts);

  const semanticEntries = Object.entries(contract.semanticColors || {});
  const sem = {};
  for (const [role, spec] of semanticEntries) {
    sem[role] = resolveSemanticColorHex(spec, look.mode) || look.accent;
  }
  const semanticCssVars = semanticEntries
    .map(([role, spec]) => {
      const hex = resolveSemanticColorHex(spec, look.mode);
      return hex ? `    --sem-${slugify(role)}: ${hex};` : "";
    })
    .filter(Boolean)
    .join("\n");

  const verifiedColor = sem.verified || look.ok || look.good;
  const simulatedColor = sem.simulated || look.accent;
  const boundaryColor = sem.boundary || look.warn;
  const riskColor = sem.risk || look.danger;

  const semanticLegendHtml = semanticEntries.length
    ? `<div class="sem-legend">${semanticEntries
        .map(([role, spec]) => {
          const hex = resolveSemanticColorHex(spec, look.mode) || look.accent;
          return `<span class="sem-chip"><span class="sem-dot" style="background:${escapeHtml(hex)}"></span><strong>${escapeHtml(role)}</strong>${spec.meaning ? `: ${escapeHtml(spec.meaning)}` : ""}</span>`;
        })
        .join("")}</div>`
    : "";

  const lockedFactsHtml = contract.lockedFacts.length
    ? contract.lockedFacts
        .map(
          (f) =>
            `<span class="locked-pill" data-fact-id="${escapeHtml(f.id)}"><strong>${escapeHtml(f.display)}</strong><span>${escapeHtml(f.id.replace(/[_-]+/g, " "))}</span></span>`,
        )
        .join("")
    : `<span class="muted-note">No explicit numeric facts locked.</span>`;

  const sourcesDrawerHtml = sources.length
    ? sources
        .map(
          (s) => `<div class="src-item">
        <div class="src-head"><strong>[${escapeHtml(s.id)}]</strong> ${escapeHtml(s.locator || "")}</div>
        <div class="src-ev">${escapeHtml(s.evidence || "")}</div>
        ${s.limit ? `<div class="src-lim"><strong>Scope Limit:</strong> ${escapeHtml(s.limit)}</div>` : ""}
      </div>`,
        )
        .join("")
    : `<p class="muted-note">No external sources attached to this story.</p>`;

  // Extra contract caveats not already covered by sources[].limit
  const sourceLimitSet = new Set(sources.map((s) => tidy(s.limit).toLowerCase()).filter(Boolean));
  const extraCaveats = contract.caveats.filter(
    (c) => !sourceLimitSet.has(tidy(c.text).toLowerCase()),
  );
  const extraCaveatsHtml = extraCaveats.length
    ? `<div class="extra-caveats">${extraCaveats
        .map((c) => `<div class="src-lim"><strong>Contract Caveat:</strong> ${escapeHtml(c.text)}</div>`)
        .join("")}</div>`
    : "";

  // Build What-If drawer HTML (populated or graceful empty state)
  let whatifBodyHtml = "";
  if (model && baselineEval) {
    const primaryMetrics = model.outputs.filter((o) => o.primary);
    const kpiOutputs = (primaryMetrics.length ? primaryMetrics : model.outputs).slice(0, 3);

    const kpiCardsHtml = kpiOutputs
      .map((out) => {
        const m = baselineEval.metrics[out.id];
        return `<div class="kpi-box" data-kpi-id="${escapeHtml(out.id)}">
          <div class="k-lbl">${escapeHtml(out.label)}</div>
          <div class="k-val" id="kpi-val-${escapeHtml(out.id)}">${escapeHtml(m?.display || "—")}</div>
          <div class="k-base" id="kpi-base-${escapeHtml(out.id)}">Verified: ${escapeHtml(m?.exactDisplay || "—")}</div>
        </div>`;
      })
      .join("");

    const presetsHtml = model.presets.length
      ? `<div>
          <div class="hud-label" style="margin-bottom:6px">Scenario Presets</div>
          <div class="preset-grid" id="presetGrid">
            ${model.presets
              .map(
                (pr, i) =>
                  `<button type="button" class="preset-btn${i === 0 ? " is-active" : ""}" data-preset="${escapeHtml(pr.id)}">
                    <span>${escapeHtml(pr.label)}</span>
                    ${pr.tag ? `<small>${escapeHtml(pr.tag)}</small>` : ""}
                  </button>`,
              )
              .join("")}
          </div>
        </div>`
      : "";

    const slidersHtml = model.levers
      .map((p) => {
        const span = Math.max(1e-9, p.max - p.min);
        const obsLeft = (((Math.max(p.min, p.verifiedMin) - p.min) / span) * 100).toFixed(2);
        const obsWidth = (
          ((Math.min(p.max, p.verifiedMax) - Math.max(p.min, p.verifiedMin)) / span) *
          100
        ).toFixed(2);
        const baseLeft = (((p.baseline - p.min) / span) * 100).toFixed(2);
        return `<div class="lever-card" data-param-card="${escapeHtml(p.id)}">
          <div class="lever-top">
            <label for="slider-${escapeHtml(p.id)}">${escapeHtml(p.label)}</label>
            <span class="lever-val" id="val-${escapeHtml(p.id)}">${escapeHtml(p.baseline)}${escapeHtml(p.unit)}</span>
          </div>
          <div class="lever-track-wrap">
            <div class="obs-band" style="left:${obsLeft}%;width:${obsWidth}%" title="Verified pilot bounds"></div>
            <div class="base-tick" style="left:${baseLeft}%" title="Verified baseline (${escapeHtml(p.baseline)}${escapeHtml(p.unit)})"></div>
            <input type="range" id="slider-${escapeHtml(p.id)}" data-param="${escapeHtml(p.id)}"
              min="${p.min}" max="${p.max}" step="${p.step}" value="${p.baseline}"
              aria-label="${escapeHtml(p.label)}" />
          </div>
          <div class="lever-meta">
            <span>Verified: <strong>${escapeHtml(p.baseline)}${escapeHtml(p.unit)}</strong></span>
            <span>Pilot${p.sourceId ? ` [${escapeHtml(p.sourceId)}]` : ""}: ${escapeHtml(p.verifiedMin)}–${escapeHtml(p.verifiedMax)}${escapeHtml(p.unit)}</span>
          </div>
          <div class="lever-warn" id="warn-${escapeHtml(p.id)}" hidden></div>
        </div>`;
      })
      .join("\n");

    whatifBodyHtml = `
      <div class="kpi-compare">${kpiCardsHtml}</div>
      <div class="verdict-banner" id="verdictBanner" data-verdict="${escapeHtml(baselineEval.verdictStatus)}">
        ${escapeHtml(baselineEval.verdictText)}
      </div>
      <div class="boundary-box" id="boundaryBox" hidden>
        <strong>⚠ Extrapolated — Outside Pilot Bounds</strong>
        <div id="boundaryBoxText"></div>
      </div>
      <div class="killswitch-box" id="killswitchBox" hidden>
        <strong>⛔ Kill-Switch Triggered</strong>
        <div id="killswitchBoxText"></div>
      </div>
      ${presetsHtml}
      <div class="sliders-stack" id="slidersContainer">${slidersHtml}</div>`;
  } else {
    whatifBodyHtml = `
      <div class="empty-drawer-state" id="noModelState">
        <h3>No interactive levers configured</h3>
        <p>This story compiles cleanly in static Live Stage mode with all locked facts and source scope limits preserved.</p>
        <p class="muted-note">To unlock bounded What-If sliders, add an optional <code>interactiveModel</code> block (levers, verified bounds tied to <code>sources[].limit</code>, derived formulas, and optional kill-switches) to <code>story.json</code>.</p>
      </div>`;
  }

  // Build Q&A Battle Card overlay HTML
  const uniquePersonas = [];
  const seenPersonas = new Set();
  for (const q of qaCards) {
    if (!seenPersonas.has(q.personaId)) {
      seenPersonas.add(q.personaId);
      uniquePersonas.push({ id: q.personaId, label: q.personaName });
    }
  }
  const personaList = [{ id: "all", label: "All Personas" }, ...uniquePersonas];

  const qaCardsHtml = qaCards.length
    ? qaCards
        .map((q) => {
          const wc = tidy(q.spokenCounter).split(" ").filter(Boolean).length;
          const overLimit = wc > 45;
          return `<article class="qa-card" data-qa-id="${escapeHtml(q.id)}" data-persona="${escapeHtml(q.personaId)}" data-search="${escapeHtml((q.question + " " + q.spokenCounter + " " + q.personaName).toLowerCase())}">
            <div class="qa-card-head">
              <span class="qa-persona">${escapeHtml(q.personaName)}</span>
              <span class="qa-sev sev-${escapeHtml(q.severity)}">${escapeHtml(q.severity)}</span>
              <span class="qa-wc${overLimit ? " is-long" : ""}">${wc} words · ~${Math.max(6, Math.round((wc / 145) * 60))}s</span>
            </div>
            <h3 class="qa-q">${escapeHtml(q.question)}</h3>
            <p class="qa-answer">${escapeHtml(q.spokenCounter)}</p>
            ${
              q.ifPressedProof
                ? `<details class="qa-proof">
                    <summary>If pressed harder — verifiable proof</summary>
                    <p>${escapeHtml(q.ifPressedProof)}</p>
                  </details>`
                : ""
            }
            <div class="qa-actions">
              ${q.targetBeat ? `<button type="button" class="mini-btn" data-qa-jump-beat="${escapeHtml(q.targetBeat)}">Jump to Beat</button>` : ""}
              ${
                q.presetId && model
                  ? `<button type="button" class="mini-btn accent" data-qa-load-preset="${escapeHtml(q.presetId)}">Test Live in What-If →</button>`
                  : ""
              }
            </div>
          </article>`;
        })
        .join("")
    : `<div class="empty-drawer-state">
        <h3>No Q&amp;A Battle Cards configured</h3>
        <p>Add a <code>qaBattleCard</code> array (or attach <code>story-redteam</code> output) to <code>story.json</code> to surface &le;45-word spoken objection counters here.</p>
      </div>`;

  const isLight = look.mode === "light";

  return `<!doctype html>
<html lang="en" data-look="${escapeHtml(lookId)}" data-mode="${escapeHtml(look.mode)}"${isForgedTheme ? ' data-forged-theme="true"' : ""}>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(story.title)} — Live Stage Deck</title>
<style>
  :root {
    --bg: ${look.bg};
    --bg-top: ${look.bgTop};
    --bg-bottom: ${look.bgBottom};
    --bg-grad: ${look.bgGradient};
    --surface: ${look.surface};
    --surface-strong: ${look.surfaceStrong};
    --ink: ${look.ink};
    --ink-muted: ${look.inkMuted};
    --ink-faint: ${look.inkFaint};
    --line: ${look.line};
    --line-strong: ${look.lineStrong};
    --accent: ${look.accent};
    --accent-2: ${look.accent2 || look.secondary || look.accent};
    --accent-soft: ${look.accentSoft};
    --accent-ink: ${look.accentInk};
    --sem-verified: ${verifiedColor};
    --sem-simulated: ${simulatedColor};
    --sem-boundary: ${boundaryColor};
    --sem-risk: ${riskColor};
${semanticCssVars}
    --font-display: ${look.fontDisplay};
    --font-body: ${look.fontBody};
    --font-mono: ${look.fontMono};
    --radius: ${look.radius};
    --radius-sm: ${look.radiusSm};
    --shadow: ${look.shadow || "none"};
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    height: 100%;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--font-body);
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  .app-shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
    width: 100vw;
    background: var(--bg-grad);
  }

  /* Top Bar */
  .top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 18px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
    flex-shrink: 0;
  }
  .brand { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
  .brand-kicker {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--accent);
    white-space: nowrap;
  }
  .brand-title {
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .top-right { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
  .epistemic-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 12px;
    border-radius: 999px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 700;
    border: 1.5px solid var(--sem-verified);
    color: var(--sem-verified);
    background: var(--surface-strong);
    white-space: nowrap;
  }
  .epistemic-pill[data-state="in-bounds"] {
    border-color: var(--sem-simulated);
    color: var(--sem-simulated);
  }
  .epistemic-pill[data-state="extrapolated"] {
    border-color: var(--sem-boundary);
    color: var(--sem-boundary);
  }
  .epistemic-pill[data-state="abort"] {
    border-color: var(--sem-risk);
    color: var(--sem-risk);
  }
  .pulse-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: currentColor;
    display: inline-block;
  }
  .reset-chip {
    background: transparent;
    border: 1px solid var(--line-strong);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .reset-chip:hover { border-color: var(--accent); color: var(--accent); }

  /* Main Stage + Slide-out What-If Drawer */
  .main-area {
    display: flex;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .stage-viewport {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 16px 20px 10px;
    gap: 10px;
  }
  .stage-frame {
    width: 100%;
    max-width: 1280px;
    aspect-ratio: 16 / 9;
    max-height: 100%;
    border-radius: var(--radius);
    border: 1.5px solid var(--line-strong);
    overflow: hidden;
    box-shadow: var(--shadow);
    background: var(--bg);
    position: relative;
  }
  .stage-frame[data-epistemic="in-bounds"] { border-color: var(--sem-simulated); }
  .stage-frame[data-epistemic="extrapolated"] { border-color: var(--sem-boundary); }
  .stage-frame[data-epistemic="abort"] { border-color: var(--sem-risk); }
  .stage-frame canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .stage-caption-strip {
    width: 100%;
    max-width: 1280px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    font-size: 13px;
    color: var(--ink-muted);
  }
  .stage-caption-cue {
    font-weight: 600;
    color: var(--ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .stage-caption-src {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-faint);
    white-space: nowrap;
  }

  /* What-If Drawer (W) */
  .whatif-drawer {
    width: 400px;
    max-width: 44vw;
    border-left: 1px solid var(--line);
    background: var(--surface-strong);
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex-shrink: 0;
  }
  .whatif-drawer.is-closed { display: none; }
  .drawer-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    border-bottom: 1px solid var(--line);
  }
  .drawer-head h2 { margin: 0; font-family: var(--font-display); font-size: 15px; }
  .drawer-head .sub { font-family: var(--font-mono); font-size: 10.5px; color: var(--ink-faint); margin-top: 2px; }
  .drawer-body {
    flex: 1;
    overflow-y: auto;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .drawer-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 16px;
    border-top: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-faint);
  }
  .kpi-compare {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 8px;
  }
  .kpi-box {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 9px 10px;
  }
  .kpi-box.is-degraded {
    border-style: dashed;
    border-color: var(--sem-boundary);
  }
  .k-lbl {
    font-family: var(--font-mono);
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-faint);
  }
  .k-val {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    margin-top: 3px;
  }
  .k-base {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--ink-muted);
    margin-top: 3px;
  }
  .verdict-banner {
    padding: 9px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--sem-verified);
    background: var(--surface);
    font-size: 12px;
    line-height: 1.4;
    font-weight: 500;
  }
  .verdict-banner[data-verdict="caution"] { border-color: var(--sem-boundary); }
  .verdict-banner[data-verdict="abort"] { border-color: var(--sem-risk); color: var(--sem-risk); font-weight: 600; }
  .boundary-box, .killswitch-box {
    padding: 9px 11px;
    border-radius: var(--radius-sm);
    font-size: 11.5px;
    line-height: 1.45;
  }
  .boundary-box {
    border: 1.5px dashed var(--sem-boundary);
    background: var(--surface);
  }
  .boundary-box strong { color: var(--sem-boundary); display: block; margin-bottom: 4px; font-family: var(--font-mono); font-size: 11px; }
  .killswitch-box {
    border: 1.5px solid var(--sem-risk);
    background: var(--surface);
  }
  .killswitch-box strong { color: var(--sem-risk); display: block; margin-bottom: 4px; font-family: var(--font-mono); font-size: 11px; }
  .preset-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .preset-btn {
    text-align: left;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 7px 9px;
    color: var(--ink);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 11.5px;
    font-weight: 600;
  }
  .preset-btn small { font-family: var(--font-mono); font-size: 10px; font-weight: 500; color: var(--ink-faint); }
  .preset-btn.is-active { border-color: var(--accent); background: var(--accent-soft); }
  .sliders-stack { display: flex; flex-direction: column; gap: 8px; }
  .lever-card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 9px 11px;
  }
  .lever-card.is-out-of-bounds { border-color: var(--sem-boundary); border-style: dashed; }
  .lever-top { display: flex; justify-content: space-between; align-items: baseline; font-size: 12px; font-weight: 600; }
  .lever-val { font-family: var(--font-mono); color: var(--accent); font-weight: 700; }
  .lever-track-wrap { position: relative; height: 24px; display: flex; align-items: center; margin: 4px 0; }
  .obs-band {
    position: absolute;
    height: 8px;
    top: 8px;
    background: var(--sem-verified);
    opacity: 0.28;
    border-radius: 4px;
    pointer-events: none;
  }
  .base-tick {
    position: absolute;
    width: 2px;
    height: 14px;
    top: 5px;
    background: var(--sem-verified);
    pointer-events: none;
  }
  .lever-track-wrap input[type="range"] {
    position: relative;
    width: 100%;
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
    z-index: 2;
  }
  .lever-meta {
    display: flex;
    justify-content: space-between;
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--ink-faint);
  }
  .lever-warn {
    margin-top: 6px;
    padding: 5px 7px;
    border-left: 2.5px solid var(--sem-boundary);
    font-size: 11px;
    line-height: 1.35;
    color: var(--ink);
  }
  .empty-drawer-state {
    background: var(--surface);
    border: 1px dashed var(--line-strong);
    border-radius: var(--radius-sm);
    padding: 16px;
    font-size: 13px;
    line-height: 1.5;
  }
  .empty-drawer-state h3 { margin: 0 0 6px; font-family: var(--font-display); font-size: 15px; }
  .muted-note { color: var(--ink-muted); font-size: 12px; }

  /* Presenter Teleprompter & Pace HUD (P) */
  .presenter-hud {
    display: grid;
    grid-template-columns: 2fr 1fr 1.2fr;
    gap: 14px;
    padding: 12px 18px;
    border-top: 1px solid var(--line-strong);
    background: var(--surface-strong);
    flex-shrink: 0;
    max-height: 29vh;
    overflow-y: auto;
  }
  .presenter-hud[hidden] { display: none; }
  .hud-col { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .hud-label {
    display: flex;
    justify-content: space-between;
    font-family: var(--font-mono);
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--ink-faint);
  }
  .hud-spoken { margin: 0; font-size: 15px; line-height: 1.5; color: var(--ink); }
  .breath-mark {
    display: inline-block;
    color: var(--accent);
    font-weight: 700;
    padding: 0 2px;
  }
  .pause-pill {
    display: inline-block;
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid var(--line-strong);
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--sem-verified);
  }
  .hud-cue { margin: 0; font-size: 12px; font-style: italic; color: var(--sem-verified); }
  .pace-clock { font-family: var(--font-mono); font-size: 28px; font-weight: 700; color: var(--ink); }
  .pace-sub { font-family: var(--font-mono); font-size: 11px; color: var(--ink-muted); }
  .pace-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
  .hud-next { margin: 0; font-size: 13px; line-height: 1.45; color: var(--ink-muted); }

  /* Bottom Control Bar */
  .control-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 16px;
    border-top: 1px solid var(--line);
    background: var(--surface);
    flex-shrink: 0;
  }
  .beat-pills {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    min-width: 0;
  }
  .beat-pill {
    background: transparent;
    border: 1px solid var(--line);
    color: var(--ink-muted);
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 5px 9px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    white-space: nowrap;
  }
  .beat-pill.is-active {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
    font-weight: 700;
  }
  .action-group { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .ctrl-btn, .mini-btn {
    background: var(--surface-strong);
    border: 1px solid var(--line-strong);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: 11.5px;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    cursor: pointer;
    white-space: nowrap;
  }
  .ctrl-btn.is-on, .mini-btn.accent {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
    font-weight: 700;
  }
  .ctrl-btn kbd {
    font-family: var(--font-mono);
    font-size: 10px;
    padding: 1px 4px;
    border: 1px solid currentColor;
    border-radius: 3px;
    margin-right: 4px;
    opacity: 0.85;
  }

  /* Overlays (Q&A + Sources/Contract) */
  .overlay-backdrop {
    position: fixed;
    inset: 0;
    background: ${isLight ? "rgba(15, 20, 30, 0.56)" : "rgba(3, 5, 10, 0.78)"};
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }
  .overlay-backdrop[hidden] { display: none; }
  .qa-modal, .evidence-modal {
    width: 100%;
    max-width: 980px;
    max-height: 86vh;
    background: var(--bg);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    padding: 18px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow: hidden;
    box-shadow: var(--shadow);
  }
  .qa-modal-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .qa-modal-head h2 { margin: 0; font-family: var(--font-display); font-size: 19px; }
  .qa-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .qa-search {
    flex: 1;
    min-width: 200px;
    padding: 7px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--line-strong);
    background: var(--surface);
    color: var(--ink);
    font-family: var(--font-body);
    font-size: 13px;
  }
  .persona-chip {
    background: var(--surface);
    border: 1px solid var(--line);
    color: var(--ink-muted);
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 6px 10px;
    border-radius: 999px;
    cursor: pointer;
  }
  .persona-chip.is-active { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); font-weight: 700; }
  .qa-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 10px;
    overflow-y: auto;
    padding-right: 4px;
  }
  .qa-card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .qa-card[hidden] { display: none; }
  .qa-card-head { display: flex; align-items: center; gap: 8px; font-family: var(--font-mono); font-size: 10.5px; }
  .qa-persona { color: var(--accent); font-weight: 700; }
  .qa-sev { padding: 1px 6px; border-radius: 999px; border: 1px solid var(--line-strong); text-transform: uppercase; font-size: 9.5px; }
  .sev-critical { border-color: var(--sem-risk); color: var(--sem-risk); }
  .sev-high { border-color: var(--sem-boundary); color: var(--sem-boundary); }
  .qa-wc { margin-left: auto; color: var(--ink-faint); }
  .qa-wc.is-long { color: var(--sem-risk); font-weight: 700; }
  .qa-q { margin: 0; font-family: var(--font-display); font-size: 14.5px; line-height: 1.35; }
  .qa-answer { margin: 0; font-size: 13px; line-height: 1.48; color: var(--ink); }
  .qa-proof { font-size: 12px; color: var(--ink-muted); }
  .qa-proof summary { cursor: pointer; font-family: var(--font-mono); font-size: 11px; color: var(--accent); }
  .qa-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; padding-top: 4px; }

  .evidence-scroll { overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
  .locked-row { display: flex; flex-wrap: wrap; gap: 8px; }
  .locked-pill {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    padding: 5px 9px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-muted);
  }
  .locked-pill strong { color: var(--sem-verified); }
  .sem-legend { display: flex; flex-wrap: wrap; gap: 12px; font-family: var(--font-mono); font-size: 11px; color: var(--ink-muted); }
  .sem-dot { width: 9px; height: 9px; border-radius: 999px; display: inline-block; margin-right: 6px; }
  .src-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 10px; }
  .src-item { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 11px 13px; font-size: 12.5px; line-height: 1.45; }
  .src-head { font-family: var(--font-mono); font-size: 11px; color: var(--accent); margin-bottom: 5px; }
  .src-ev { color: var(--ink-muted); }
  .src-lim {
    margin-top: 7px;
    padding: 6px 8px;
    border-left: 2.5px solid var(--sem-boundary);
    background: var(--surface-strong);
    color: var(--ink);
    font-size: 11.5px;
  }

  /* Blackout Screen (B) */
  .blackout-curtain {
    position: fixed;
    inset: 0;
    background: #030407;
    z-index: 90;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    color: rgba(255, 255, 255, 0.34);
    font-family: var(--font-mono);
    font-size: 12px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    cursor: pointer;
  }
  .blackout-curtain[hidden] { display: none; }
</style>
</head>
<body>
<div class="app-shell">
  <header class="top-bar">
    <div class="brand">
      <span class="brand-kicker">LIVE STAGE · ROOM 6${isForgedTheme ? " · FORGED THEME" : ""}</span>
      <span class="brand-title">${escapeHtml(story.title)}</span>
    </div>
    <div class="top-right">
      <span class="epistemic-pill" id="epistemicPill" data-state="verified">
        <span class="pulse-dot"></span>
        <span id="epistemicLabel">${model ? "Verified Baseline" : "Verified Story"}</span>
      </span>
      <button type="button" class="reset-chip" id="topResetBtn" hidden>↺ Reset to Verified (R)</button>
    </div>
  </header>

  <div class="main-area">
    <main class="stage-viewport">
      <div class="stage-frame" id="stageFrame" data-epistemic="verified">
        <canvas id="liveCanvas" width="1920" height="1080"></canvas>
      </div>
      <div class="stage-caption-strip">
        <span class="stage-caption-cue" id="stageCue">${escapeHtml(beats[0]?.cue || story.title)}</span>
        <span class="stage-caption-src" id="stageSourceTag">Beat 1 / ${beats.length} · ${escapeHtml(beats[0]?.chapter || "")}</span>
      </div>
    </main>

    <aside class="whatif-drawer is-closed" id="whatifDrawer" aria-label="Bounded What-If Sensitivity Drawer">
      <div class="drawer-head">
        <div>
          <h2>What-If Sensitivity</h2>
          <div class="sub">${model ? "Bounded to sources[].limit · precision degrades out-of-bounds" : "Optional interactiveModel not configured"}</div>
        </div>
        <button type="button" class="mini-btn" id="closeWhatifBtn">Close (W)</button>
      </div>
      <div class="drawer-body">${whatifBodyHtml}</div>
      <div class="drawer-foot">
        <span id="calcLatency">${model ? "Recalc: <1 ms" : "Static mode"}</span>
        ${model ? '<button type="button" class="mini-btn accent" id="drawerResetBtn">↺ Reset to Verified (R)</button>' : ""}
      </div>
    </aside>
  </div>

  <section class="presenter-hud" id="presenterHud" aria-label="Presenter Teleprompter and Pace HUD" hidden>
    <div class="hud-col">
      <div class="hud-label">
        <span>Spoken Script · <span id="hudBeatTitle">${escapeHtml(beats[0]?.chapter || "")}</span></span>
        <span id="hudBeatWords">${timing[0]?.words || 0} words · ${timing[0]?.seconds || 0}s target</span>
      </div>
      <p class="hud-spoken" id="hudSpoken">${formatBreathMarkedHtml(beats[0]?.spoken || "", beats[0]?.pause || 0)}</p>
      <p class="hud-cue" id="hudDelivery">Delivery cue: ${escapeHtml(beats[0]?.delivery || "Steady, grounded cadence.")}</p>
    </div>
    <div class="hud-col">
      <div class="hud-label">
        <span>Pace Timer</span>
        <span id="hudPaceDelta">Ready</span>
      </div>
      <div class="pace-clock" id="hudClock">00:00</div>
      <div class="pace-sub" id="hudTargetInfo">Beat target end: ${timing[0]?.end || 0}s / ${totalSec.toFixed(0)}s total</div>
      <div class="pace-actions">
        <button type="button" class="mini-btn accent" id="timerToggleBtn">▶ Start</button>
        <button type="button" class="mini-btn" id="timerResetBtn">Reset</button>
        <button type="button" class="mini-btn" id="popoutHudBtn">Pop Out Dual-Window ↗</button>
      </div>
    </div>
    <div class="hud-col">
      <div class="hud-label"><span>Up Next &amp; Active Guardrail</span></div>
      <p class="hud-next" id="hudNextBeat"></p>
    </div>
  </section>

  <footer class="control-bar">
    <div class="beat-pills" id="beatPills" role="tablist" aria-label="Story Beats">
      ${beats
        .map(
          (b, i) =>
            `<button type="button" class="beat-pill${i === 0 ? " is-active" : ""}" data-beat-idx="${i}">${i + 1} · ${escapeHtml(b.chapter || b.id)}</button>`,
        )
        .join("")}
    </div>
    <div class="action-group">
      <button type="button" class="ctrl-btn" id="prevBtn" title="Previous beat (Left Arrow)">←</button>
      <button type="button" class="ctrl-btn" id="nextBtn" title="Next beat (Right Arrow)">→</button>
      <button type="button" class="ctrl-btn" id="whatifBtn" aria-expanded="false"><kbd>W</kbd> What-If</button>
      <button type="button" class="ctrl-btn" id="qaBtn" aria-expanded="false"><kbd>Q</kbd> Q&amp;A</button>
      <button type="button" class="ctrl-btn" id="presenterBtn" aria-expanded="false"><kbd>P</kbd> Teleprompter</button>
      <button type="button" class="ctrl-btn" id="blackoutBtn" aria-pressed="false"><kbd>B</kbd> Blackout</button>
      <button type="button" class="ctrl-btn" id="evidenceBtn" aria-expanded="false"><kbd>E</kbd> Sources</button>
    </div>
  </footer>
</div>

<!-- Q&A Battle Card Overlay (Q) -->
<div class="overlay-backdrop" id="qaOverlay" hidden role="dialog" aria-modal="true" aria-label="Q and A Battle Card">
  <div class="qa-modal">
    <div class="qa-modal-head">
      <div>
        <h2>Q&amp;A Battle Card — Live Objections</h2>
        <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-faint)">
          Spoken counters (&le;45 words / ~15s aloud) · Filter by persona or keyword
        </div>
      </div>
      <button type="button" class="mini-btn" id="closeQaBtn">Close (Q / Esc)</button>
    </div>
    <div class="qa-toolbar">
      <input type="search" class="qa-search" id="qaSearchInput" placeholder="Filter objections by keyword..." />
      ${personaList
        .map(
          (p, i) =>
            `<button type="button" class="persona-chip${i === 0 ? " is-active" : ""}" data-persona-filter="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`,
        )
        .join("")}
    </div>
    <div class="qa-grid" id="qaGrid">${qaCardsHtml}</div>
  </div>
</div>

<!-- Evidence & Core Contract Overlay (E) -->
<div class="overlay-backdrop" id="evidenceOverlay" hidden role="dialog" aria-modal="true" aria-label="Sources and Scope Limits">
  <div class="evidence-modal">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px">
      <h2 style="margin:0;font-family:var(--font-display)">Canonical Core Contract &amp; Preserved Source Limits</h2>
      <button type="button" class="mini-btn" id="closeEvidenceBtn">Close (E / Esc)</button>
    </div>
    <div class="evidence-scroll">
      <div class="locked-row">${lockedFactsHtml}</div>
      ${semanticLegendHtml}
      <div class="src-list">${sourcesDrawerHtml}</div>
      ${extraCaveatsHtml}
    </div>
  </div>
</div>

<!-- Instant Blackout Curtain (B) -->
<div class="blackout-curtain" id="blackoutCurtain" hidden>
  <div>ROOM FOCUS · EYES ON SPEAKER</div>
  <div style="margin-top:10px;opacity:0.6;font-size:10.5px">Press B or click anywhere to return to stage</div>
</div>

<script type="application/json" id="canonical-core-contract">${safeJsonEmbed(contract)}</script>
<script>
${buildBrowserEngineSource()}

(function () {
  const STORY = ${safeJsonEmbed({
    title: story.title,
    audience: story.audience,
    after: story.after,
    success: story.success,
    targetSeconds: story.targetSeconds,
    beats: beats,
    sources: sources,
    coreContract: contract,
  })};
  const MODEL = ${safeJsonEmbed(model)};
  const TIMING = ${safeJsonEmbed(timing)};
  const LOOK = ${safeJsonEmbed(look)};
  const SEM = {
    verified: ${safeJsonEmbed(verifiedColor)},
    simulated: ${safeJsonEmbed(simulatedColor)},
    boundary: ${safeJsonEmbed(boundaryColor)},
    risk: ${safeJsonEmbed(riskColor)}
  };

  const baselineResult = MODEL ? evaluateModel(MODEL, {}, STORY.sources) : null;
  const state = {
    beatIdx: 0,
    whatifOpen: false,
    qaOpen: false,
    presenterOpen: false,
    blackout: false,
    evidenceOpen: false,
    personaFilter: "all",
    qaSearch: "",
    params: MODEL ? Object.fromEntries(MODEL.levers.map((p) => [p.id, p.baseline])) : {},
    evalResult: baselineResult,
    timerRunning: false,
    elapsedSec: 0,
    timerHandle: null,
    popoutWin: null
  };

  const canvas = document.getElementById("liveCanvas");
  const ctx = canvas.getContext("2d");

  const el = {
    epistemicPill: document.getElementById("epistemicPill"),
    epistemicLabel: document.getElementById("epistemicLabel"),
    topResetBtn: document.getElementById("topResetBtn"),
    stageFrame: document.getElementById("stageFrame"),
    stageCue: document.getElementById("stageCue"),
    stageSourceTag: document.getElementById("stageSourceTag"),
    whatifDrawer: document.getElementById("whatifDrawer"),
    whatifBtn: document.getElementById("whatifBtn"),
    qaBtn: document.getElementById("qaBtn"),
    presenterBtn: document.getElementById("presenterBtn"),
    blackoutBtn: document.getElementById("blackoutBtn"),
    evidenceBtn: document.getElementById("evidenceBtn"),
    qaOverlay: document.getElementById("qaOverlay"),
    evidenceOverlay: document.getElementById("evidenceOverlay"),
    blackoutCurtain: document.getElementById("blackoutCurtain"),
    presenterHud: document.getElementById("presenterHud"),
    verdictBanner: document.getElementById("verdictBanner"),
    boundaryBox: document.getElementById("boundaryBox"),
    boundaryBoxText: document.getElementById("boundaryBoxText"),
    killswitchBox: document.getElementById("killswitchBox"),
    killswitchBoxText: document.getElementById("killswitchBoxText"),
    calcLatency: document.getElementById("calcLatency"),
    hudBeatTitle: document.getElementById("hudBeatTitle"),
    hudBeatWords: document.getElementById("hudBeatWords"),
    hudSpoken: document.getElementById("hudSpoken"),
    hudDelivery: document.getElementById("hudDelivery"),
    hudClock: document.getElementById("hudClock"),
    hudPaceDelta: document.getElementById("hudPaceDelta"),
    hudTargetInfo: document.getElementById("hudTargetInfo"),
    hudNextBeat: document.getElementById("hudNextBeat"),
    timerToggleBtn: document.getElementById("timerToggleBtn")
  };

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatBreathHtml(spoken, pauseSec) {
    const clean = String(spoken || "").trim().replace(/\\s+/g, " ");
    const marked = escHtml(clean)
      .replace(/([.!?])(\\s+)/g, '$1 <span class="breath-mark" title="Breath beat">·</span>$2')
      .replace(/\\s*—\\s*/g, ' <span class="breath-mark" title="Pause">—</span> ');
    const tail = Number(pauseSec) > 0
      ? ' <span class="pause-pill">⏸ ' + Number(pauseSec).toFixed(1) + 's hold</span>'
      : "";
    return marked + tail;
  }

  function wrapLines(text, maxWidth, maxLines) {
    const words = String(text || "").trim().split(/\\s+/).filter(Boolean);
    const lines = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? cur + " " + w : w;
      if (ctx.measureText(next).width <= maxWidth) {
        cur = next;
      } else {
        if (cur) lines.push(cur);
        cur = w;
        if (lines.length >= maxLines) break;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    return lines;
  }

  function roundRect(c, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  function drawStageBackground(ev) {
    const W = 1920, H = 1080;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, LOOK.bgTop || LOOK.bg);
    g.addColorStop(1, LOOK.bgBottom || LOOK.bg);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Subtle atmospheric radial accent
    const rg = ctx.createRadialGradient(340, 180, 40, 340, 180, 960);
    rg.addColorStop(0, LOOK.bgAccent || "rgba(56, 189, 248, 0.10)");
    rg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);

    // Hairline architectural grid when theme enables it
    if (LOOK.showGrid !== false) {
      ctx.strokeStyle = LOOK.gridColor || (LOOK.mode === "light" ? "rgba(0,0,0,0.045)" : "rgba(255,255,255,0.035)");
      ctx.lineWidth = 1;
      for (let x = 96; x < W; x += 160) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      for (let y = 96; y < H; y += 160) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
    }
  }

  function drawStageHeader(beat, idx, ev) {
    const W = 1920;
    const isTurn = STORY.coreContract.turningPointBeatId === beat.id;
    ctx.fillStyle = isTurn ? SEM.verified : LOOK.accent;
    ctx.font = "700 24px " + LOOK.fontMono;
    const chap = String(beat.chapter || beat.id || "").toUpperCase();
    ctx.fillText(
      (isTurn ? "TURNING POINT · " : "") + "BEAT 0" + (idx + 1) + " / 0" + STORY.beats.length + " · " + chap,
      96,
      104
    );

    const badgeText = !ev
      ? "VERIFIED STORY"
      : ev.killSwitchTripped
        ? "KILL-SWITCH TRIPPED"
        : ev.epistemicBadge.toUpperCase();
    const badgeColor = !ev
      ? SEM.verified
      : ev.killSwitchTripped
        ? SEM.risk
        : ev.epistemicState === "extrapolated"
          ? SEM.boundary
          : ev.epistemicState === "in-bounds"
            ? SEM.simulated
            : SEM.verified;

    ctx.font = "700 21px " + LOOK.fontMono;
    const bw = ctx.measureText(badgeText).width + 44;
    const bx = W - 96 - bw;
    roundRect(ctx, bx, 72, bw, 46, 23);
    ctx.fillStyle = LOOK.surfaceStrong || LOOK.surface;
    ctx.fill();
    ctx.strokeStyle = badgeColor;
    ctx.lineWidth = 2.5;
    if (ev && ev.degraded) ctx.setLineDash([8, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = badgeColor;
    ctx.fillText(badgeText, bx + 22, 103);

    // Beat Headline Cue
    ctx.fillStyle = LOOK.ink;
    ctx.font = "700 54px " + LOOK.fontDisplay;
    const cueLines = wrapLines(beat.cue || beat.chapter || STORY.title, W - 192, 2);
    cueLines.forEach((ln, i) => ctx.fillText(ln, 96, 178 + i * 64));

    const ruleY = cueLines.length > 1 ? 268 : 216;
    ctx.strokeStyle = LOOK.lineStrong || LOOK.line;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(96, ruleY); ctx.lineTo(W - 96, ruleY); ctx.stroke();
    return ruleY;
  }

  function drawStageBody(beat, idx, ev, topY) {
    const W = 1920;
    const cardBg = LOOK.surface || (LOOK.mode === "light" ? "rgba(255,255,255,0.88)" : "rgba(18,23,35,0.88)");
    const borderCol = LOOK.lineStrong || LOOK.line;

    // Left narrative visual panel
    const hasInteractive = Boolean(MODEL && ev && MODEL.outputs.length > 0);
    const leftW = hasInteractive ? 820 : 1140;
    const panelY = topY + 34;
    const panelH = 955 - panelY;

    roundRect(ctx, 96, panelY, leftW, panelH, 14);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Accent bar
    ctx.fillStyle = LOOK.accent;
    ctx.fillRect(96, panelY, leftW, 6);

    ctx.fillStyle = LOOK.accent;
    ctx.font = "700 22px " + LOOK.fontMono;
    ctx.fillText("STAGE VISUAL FOCUS", 132, panelY + 56);

    ctx.fillStyle = LOOK.ink;
    ctx.font = "600 34px " + LOOK.fontDisplay;
    const visText = beat.visual || beat.effect || beat.cue || "";
    const visLines = wrapLines(visText, leftW - 72, 4);
    visLines.forEach((ln, i) => ctx.fillText(ln, 132, panelY + 114 + i * 48));

    // Locked facts for this beat (or story headline facts)
    const beatFacts = (STORY.coreContract.lockedFacts || []).filter((f) => f.beatId === beat.id);
    const displayFacts = (beatFacts.length ? beatFacts : (STORY.coreContract.lockedFacts || [])).slice(0, 3);
    if (displayFacts.length) {
      const fy = panelY + panelH - 180;
      ctx.fillStyle = LOOK.inkFaint || LOOK.inkMuted;
      ctx.font = "700 20px " + LOOK.fontMono;
      ctx.fillText(beatFacts.length ? "LOCKED BEAT FACTS" : "LOCKED STORY FACTS", 132, fy - 18);

      const pillW = Math.floor((leftW - 72 - (displayFacts.length - 1) * 16) / displayFacts.length);
      displayFacts.forEach((f, i) => {
        const px = 132 + i * (pillW + 16);
        roundRect(ctx, px, fy, pillW, 132, 10);
        ctx.fillStyle = LOOK.surfaceStrong || cardBg;
        ctx.fill();
        ctx.strokeStyle = SEM.verified;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = SEM.verified;
        ctx.font = "700 42px " + LOOK.fontDisplay;
        ctx.fillText(String(f.display).slice(0, 14), px + 22, fy + 64);

        ctx.fillStyle = LOOK.inkMuted;
        ctx.font = "600 18px " + LOOK.fontMono;
        ctx.fillText(String(f.id || "").replace(/[_-]+/g, " ").toUpperCase().slice(0, 22), px + 22, fy + 106);
      });
    }

    // Right panel: either Live Bounded Sensitivity Chart OR Beat Effect/Arc Context
    const rightX = 96 + leftW + 32;
    const rightW = W - 96 - rightX;

    roundRect(ctx, rightX, panelY, rightW, panelH, 14);
    ctx.fillStyle = cardBg;
    ctx.fill();
    const rightAccent = !ev
      ? LOOK.accent
      : ev.killSwitchTripped
        ? SEM.risk
        : ev.degraded
          ? SEM.boundary
          : ev.isBaseline
            ? SEM.verified
            : SEM.simulated;
    ctx.strokeStyle = rightAccent;
    ctx.lineWidth = 2;
    if (ev && ev.degraded) ctx.setLineDash([10, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (hasInteractive) {
      ctx.fillStyle = rightAccent;
      ctx.font = "700 22px " + LOOK.fontMono;
      ctx.fillText(
        ev.degraded
          ? "EXTRAPOLATED MODEL · PRECISION DEGRADED"
          : ev.isBaseline
            ? "VERIFIED MODEL BASELINE"
            : "IN-BOUNDS MODELED SCENARIO",
        rightX + 32,
        panelY + 56
      );

      // Render up to 4 live outputs with Verified vs Live comparison bars
      const outs = MODEL.outputs.slice(0, 4);
      const rowH = Math.min(132, Math.floor((panelH - 160) / Math.max(1, outs.length)));
      outs.forEach((out, i) => {
        const m = ev.metrics[out.id];
        const bm = baselineResult.metrics[out.id];
        const ry = panelY + 96 + i * rowH;

        ctx.fillStyle = LOOK.inkMuted;
        ctx.font = "700 20px " + LOOK.fontMono;
        ctx.fillText(out.label.toUpperCase(), rightX + 32, ry + 26);

        ctx.fillStyle = ev.killSwitchTripped && ev.triggeredKillSwitches.some((k) => k.metric === out.id)
          ? SEM.risk
          : rightAccent;
        ctx.font = "700 38px " + LOOK.fontDisplay;
        ctx.fillText(m.display, rightX + 32, ry + 72);

        ctx.fillStyle = LOOK.inkFaint || LOOK.inkMuted;
        ctx.font = "600 18px " + LOOK.fontMono;
        ctx.fillText("Baseline: " + bm.exactDisplay, rightX + rightW - 280, ry + 26);

        // Bar comparison (solid in-bounds, dashed outline when extrapolated)
        const barX = rightX + 32;
        const barY = ry + 86;
        const barW = rightW - 64;
        const maxRef = Math.max(1, Math.abs(bm.value || 0), Math.abs(m.value || 0)) * 1.15;
        const liveFrac = Math.max(0.04, Math.min(1, Math.abs(m.value || 0) / maxRef));
        const baseFrac = Math.max(0.04, Math.min(1, Math.abs(bm.value || 0) / maxRef));

        roundRect(ctx, barX, barY, barW, 20, 6);
        ctx.fillStyle = LOOK.mode === "light" ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.08)";
        ctx.fill();

        roundRect(ctx, barX, barY, barW * liveFrac, 20, 6);
        ctx.fillStyle = rightAccent;
        ctx.globalAlpha = ev.degraded ? 0.35 : 0.85;
        ctx.fill();
        ctx.globalAlpha = 1;
        if (ev.degraded) {
          ctx.strokeStyle = rightAccent;
          ctx.lineWidth = 2;
          ctx.setLineDash([7, 5]);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Verified baseline vertical marker
        const bmx = barX + barW * baseFrac;
        ctx.strokeStyle = SEM.verified;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(bmx, barY - 4); ctx.lineTo(bmx, barY + 24); ctx.stroke();
      });

      // Kill-switch or verdict footer inside right card
      const vy = panelY + panelH - 54;
      ctx.fillStyle = ev.killSwitchTripped ? SEM.risk : ev.degraded ? SEM.boundary : LOOK.inkMuted;
      ctx.font = "700 20px " + LOOK.fontMono;
      ctx.fillText(ev.verdictText.slice(0, 74), rightX + 32, vy);
    } else {
      ctx.fillStyle = LOOK.accent;
      ctx.font = "700 22px " + LOOK.fontMono;
      ctx.fillText("AUDIENCE EFFECT & ARC", rightX + 32, panelY + 56);

      ctx.fillStyle = LOOK.ink;
      ctx.font = "600 28px " + LOOK.fontBody;
      const effLines = wrapLines(beat.effect || STORY.after || "", rightW - 64, 5);
      effLines.forEach((ln, i) => ctx.fillText(ln, rightX + 32, panelY + 114 + i * 42));

      ctx.fillStyle = LOOK.inkFaint || LOOK.inkMuted;
      ctx.font = "700 20px " + LOOK.fontMono;
      ctx.fillText("PRESS W FOR WHAT-IF · Q FOR Q&A · P FOR TELEPROMPTER", rightX + 32, panelY + panelH - 42);
    }
  }

  function drawStageFooter(beat, ev) {
    const H = 1080;
    const srcIds = (beat.sources || []).map((id) => "[" + id + "]").join(" ");
    const firstSrc = (beat.sources || []).length
      ? STORY.sources.find((s) => s.id === beat.sources[0])
      : STORY.sources[0];

    ctx.font = "600 21px " + LOOK.fontMono;
    if (ev && ev.boundaryWarnings.length > 0) {
      const w = ev.boundaryWarnings[0];
      ctx.fillStyle = SEM.boundary;
      ctx.fillText(
        "⚠ EXTRAPOLATED [" + (w.sourceId || "limit") + "]: " + w.label + " = " + w.value + w.unit + " outside pilot " + w.verifiedMin + "–" + w.verifiedMax + w.unit,
        96,
        H - 42
      );
    } else {
      ctx.fillStyle = LOOK.inkMuted;
      const lim = firstSrc && firstSrc.limit ? " · " + firstSrc.limit.slice(0, 95) : "";
      ctx.fillText("Sources: " + (srcIds || "[story]") + lim, 96, H - 42);
    }
  }

  function renderStage() {
    const beat = STORY.beats[state.beatIdx];
    if (!beat) return;
    const ev = state.evalResult;
    drawStageBackground(ev);
    const ruleY = drawStageHeader(beat, state.beatIdx, ev);
    drawStageBody(beat, state.beatIdx, ev, ruleY);
    drawStageFooter(beat, ev);
  }

  function syncUi() {
    let dt = 0;
    if (MODEL) {
      const t0 = performance.now();
      state.evalResult = evaluateModel(MODEL, state.params, STORY.sources);
      dt = Math.max(0.1, performance.now() - t0);
    }
    const ev = state.evalResult;
    const beat = STORY.beats[state.beatIdx] || STORY.beats[0];
    const tm = TIMING[state.beatIdx] || { words: 0, seconds: 0, start: 0, end: 0 };
    const nextBeat = STORY.beats[state.beatIdx + 1];

    // Header epistemic state
    const frameState = !ev
      ? "verified"
      : ev.killSwitchTripped
        ? "abort"
        : ev.epistemicState;
    el.epistemicPill.dataset.state = frameState;
    el.epistemicLabel.textContent = !ev
      ? "Verified Story"
      : ev.killSwitchTripped
        ? "Kill-Switch Tripped"
        : ev.epistemicBadge;
    el.stageFrame.dataset.epistemic = frameState;
    el.topResetBtn.hidden = !ev || ev.isBaseline;

    if (beat) {
      el.stageCue.textContent = beat.cue || beat.chapter || STORY.title;
      el.stageSourceTag.textContent =
        "Beat " + (state.beatIdx + 1) + " / " + STORY.beats.length + " · " + (beat.chapter || beat.id) +
        (beat.sources && beat.sources.length ? " · " + beat.sources.map((s) => "[" + s + "]").join(" ") : "");
    }

    document.querySelectorAll(".beat-pill").forEach((btn, idx) => {
      btn.classList.toggle("is-active", idx === state.beatIdx);
    });

    // Update What-If Drawer KPIs, warnings, kill-switches, sliders
    if (MODEL && ev) {
      for (const out of MODEL.outputs) {
        const valEl = document.getElementById("kpi-val-" + out.id);
        const baseEl = document.getElementById("kpi-base-" + out.id);
        const boxEl = document.querySelector('[data-kpi-id="' + out.id + '"]');
        const m = ev.metrics[out.id];
        const bm = baselineResult.metrics[out.id];
        if (valEl && m) valEl.textContent = m.display;
        if (baseEl && bm) {
          baseEl.textContent = ev.degraded
            ? "Degraded range · Verified: " + bm.exactDisplay
            : "Verified: " + bm.exactDisplay;
        }
        if (boxEl) boxEl.classList.toggle("is-degraded", Boolean(ev.degraded));
      }

      if (el.verdictBanner) {
        el.verdictBanner.dataset.verdict = ev.verdictStatus;
        el.verdictBanner.textContent = ev.verdictText;
      }
      if (el.calcLatency) {
        el.calcLatency.textContent = "Recalc: " + dt.toFixed(1) + " ms (<16ms target)";
      }

      const warnedIds = new Map(ev.boundaryWarnings.map((w) => [w.leverId, w]));
      for (const p of MODEL.levers) {
        const val = state.params[p.id];
        const valEl = document.getElementById("val-" + p.id);
        const sliderEl = document.getElementById("slider-" + p.id);
        const cardEl = document.querySelector('[data-param-card="' + p.id + '"]');
        const warnEl = document.getElementById("warn-" + p.id);
        if (valEl) valEl.textContent = (p.step < 1 ? Number(val).toFixed(1) : val) + p.unit;
        if (sliderEl && Number(sliderEl.value) !== Number(val)) sliderEl.value = val;
        const w = warnedIds.get(p.id);
        if (cardEl) cardEl.classList.toggle("is-out-of-bounds", Boolean(w));
        if (warnEl) {
          if (w) {
            warnEl.hidden = false;
            warnEl.textContent = "⚠ Extrapolated [" + (w.sourceId || "limit") + "]: " + w.limitNote;
          } else {
            warnEl.hidden = true;
            warnEl.textContent = "";
          }
        }
      }

      if (el.boundaryBox && el.boundaryBoxText) {
        if (ev.boundaryWarnings.length > 0) {
          el.boundaryBox.hidden = false;
          el.boundaryBoxText.innerHTML = ev.boundaryWarnings
            .map((w) => "<div>• <b>" + escHtml(w.label) + " (" + w.value + escHtml(w.unit) + ")</b> outside pilot " + w.verifiedMin + "–" + w.verifiedMax + escHtml(w.unit) + (w.sourceId ? " [" + escHtml(w.sourceId) + "]" : "") + ".</div>")
            .join("");
        } else {
          el.boundaryBox.hidden = true;
          el.boundaryBoxText.innerHTML = "";
        }
      }

      if (el.killswitchBox && el.killswitchBoxText) {
        if (ev.triggeredKillSwitches.length > 0) {
          el.killswitchBox.hidden = false;
          el.killswitchBoxText.innerHTML = ev.triggeredKillSwitches
            .map((k) => "<div>• <b>" + escHtml(k.label) + "</b>: " + escHtml(k.message) + "</div>")
            .join("");
        } else {
          el.killswitchBox.hidden = true;
          el.killswitchBoxText.innerHTML = "";
        }
      }

      document.querySelectorAll(".preset-btn").forEach((btn) => {
        const pr = MODEL.presets.find((x) => x.id === btn.dataset.preset);
        const match = pr && MODEL.levers.every((p) => {
          const target = pr.values[p.id] !== undefined ? pr.values[p.id] : p.baseline;
          return Math.abs(target - state.params[p.id]) < 1e-6;
        });
        btn.classList.toggle("is-active", Boolean(match));
      });
    }

    // Presenter Teleprompter & Pace HUD
    if (beat) {
      el.hudBeatTitle.textContent = "Beat " + (state.beatIdx + 1) + " · " + (beat.chapter || beat.id);
      el.hudBeatWords.textContent = tm.words + " words · " + tm.seconds + "s target (pause " + (beat.pause || 0) + "s)";
      el.hudSpoken.innerHTML = formatBreathHtml(beat.spoken || "", beat.pause || 0);
      el.hudDelivery.textContent = "Delivery cue: " + (beat.delivery || "Steady, grounded cadence.");
      const totalEnd = TIMING.length ? TIMING[TIMING.length - 1].end : STORY.targetSeconds || 120;
      el.hudTargetInfo.textContent = "Beat target end: " + tm.end + "s / " + totalEnd + "s total";
      el.hudNextBeat.textContent = nextBeat
        ? "Next (" + (state.beatIdx + 2) + "): " + (nextBeat.chapter || nextBeat.id) + " — " + (nextBeat.cue || "")
        : "Final beat — hold silence and invite the decision.";
    }
    updateClockUi();

    // Panel visibility
    el.whatifDrawer.classList.toggle("is-closed", !state.whatifOpen);
    el.whatifBtn.classList.toggle("is-on", state.whatifOpen);
    el.whatifBtn.setAttribute("aria-expanded", String(state.whatifOpen));

    el.qaOverlay.hidden = !state.qaOpen;
    el.qaBtn.classList.toggle("is-on", state.qaOpen);
    el.qaBtn.setAttribute("aria-expanded", String(state.qaOpen));

    el.presenterHud.hidden = !state.presenterOpen;
    el.presenterBtn.classList.toggle("is-on", state.presenterOpen);
    el.presenterBtn.setAttribute("aria-expanded", String(state.presenterOpen));

    el.blackoutCurtain.hidden = !state.blackout;
    el.blackoutBtn.classList.toggle("is-on", state.blackout);
    el.blackoutBtn.setAttribute("aria-pressed", String(state.blackout));

    el.evidenceOverlay.hidden = !state.evidenceOpen;
    el.evidenceBtn.classList.toggle("is-on", state.evidenceOpen);
    el.evidenceBtn.setAttribute("aria-expanded", String(state.evidenceOpen));

    renderStage();
    syncPopoutWindow();
  }

  function updateClockUi() {
    const mins = Math.floor(state.elapsedSec / 60);
    const secs = Math.floor(state.elapsedSec % 60);
    el.hudClock.textContent = String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
    const tm = TIMING[state.beatIdx] || { start: 0 };
    const diff = Math.round(state.elapsedSec - tm.start);
    if (state.elapsedSec === 0) {
      el.hudPaceDelta.textContent = "Ready";
      el.hudPaceDelta.style.color = LOOK.inkMuted;
    } else if (diff > 12) {
      el.hudPaceDelta.textContent = "+" + diff + "s behind pace";
      el.hudPaceDelta.style.color = SEM.risk;
    } else if (diff < -12) {
      el.hudPaceDelta.textContent = Math.abs(diff) + "s ahead";
      el.hudPaceDelta.style.color = SEM.simulated;
    } else {
      el.hudPaceDelta.textContent = "On pace (" + (diff >= 0 ? "+" : "") + diff + "s)";
      el.hudPaceDelta.style.color = SEM.verified;
    }
  }

  function syncPopoutWindow() {
    if (!state.popoutWin || state.popoutWin.closed) return;
    const beat = STORY.beats[state.beatIdx];
    const nextBeat = STORY.beats[state.beatIdx + 1];
    if (!beat) return;
    try {
      state.popoutWin.postMessage({
        type: "STORYSMITH_STAGE_SYNC",
        beatNum: state.beatIdx + 1,
        totalBeats: STORY.beats.length,
        chapter: beat.chapter || beat.id,
        spoken: beat.spoken || "",
        delivery: beat.delivery || "",
        nextCue: nextBeat ? (nextBeat.chapter || nextBeat.id) + " — " + (nextBeat.cue || "") : "Final beat — hold for decision",
        epistemicLabel: state.evalResult ? state.evalResult.epistemicBadge : "Verified Story",
        elapsed: el.hudClock.textContent
      }, "*");
    } catch (_) {}
  }

  function openDualWindowHud() {
    const win = window.open("", "storysmith_teleprompter", "width=760,height=520");
    if (!win) return;
    state.popoutWin = win;
    win.document.write(
      "<!doctype html><html><head><title>Presenter Teleprompter</title><style>" +
      "body{margin:0;padding:24px;background:#090B10;color:#F5F7FA;font-family:-apple-system,sans-serif}" +
      ".k{font-family:monospace;color:#38BDF8;font-size:13px;text-transform:uppercase;letter-spacing:.1em}" +
      ".s{font-size:28px;line-height:1.45;margin:16px 0}.c{color:#34D399;font-size:18px;font-style:italic}" +
      ".n{margin-top:20px;padding-top:14px;border-top:1px solid rgba(255,255,255,.15);color:#94A3B8;font-size:16px}" +
      "</style></head><body><div class='k' id='k'>Synced</div><div class='s' id='s'></div><div class='c' id='c'></div><div class='n' id='n'></div>" +
      "<script>window.addEventListener('message',function(e){var d=e.data;if(!d||d.type!=='STORYSMITH_STAGE_SYNC')return;" +
      "k.textContent='Beat '+d.beatNum+'/'+d.totalBeats+' · '+d.chapter+' · '+d.elapsed+' · '+d.epistemicLabel;" +
      "s.textContent=d.spoken;c.textContent='Cue: '+d.delivery;n.textContent='Up Next: '+d.nextCue;});<\\/script></body></html>"
    );
    win.document.close();
    syncPopoutWindow();
  }

  function filterQaCards() {
    const term = state.qaSearch.trim().toLowerCase();
    document.querySelectorAll(".qa-card").forEach((card) => {
      const personaMatch = state.personaFilter === "all" || card.dataset.persona === state.personaFilter;
      const textMatch = !term || (card.dataset.search || "").includes(term);
      card.hidden = !(personaMatch && textMatch);
    });
  }

  function setBeat(idx) {
    state.beatIdx = Math.max(0, Math.min(STORY.beats.length - 1, idx));
    syncUi();
  }

  function resetToVerified() {
    if (!MODEL) return;
    for (const p of MODEL.levers) state.params[p.id] = p.baseline;
    syncUi();
  }

  function loadPreset(presetId) {
    if (!MODEL) return;
    const pr = MODEL.presets.find((x) => x.id === presetId);
    if (!pr) return;
    for (const p of MODEL.levers) {
      state.params[p.id] = pr.values[p.id] !== undefined ? pr.values[p.id] : p.baseline;
    }
    syncUi();
  }

  // Event wiring
  document.getElementById("prevBtn").addEventListener("click", () => setBeat(state.beatIdx - 1));
  document.getElementById("nextBtn").addEventListener("click", () => setBeat(state.beatIdx + 1));
  document.querySelectorAll(".beat-pill").forEach((btn) => {
    btn.addEventListener("click", () => setBeat(Number(btn.dataset.beatIdx)));
  });

  el.whatifBtn.addEventListener("click", () => { state.whatifOpen = !state.whatifOpen; syncUi(); });
  document.getElementById("closeWhatifBtn").addEventListener("click", () => { state.whatifOpen = false; syncUi(); });
  el.qaBtn.addEventListener("click", () => { state.qaOpen = !state.qaOpen; state.evidenceOpen = false; syncUi(); });
  document.getElementById("closeQaBtn").addEventListener("click", () => { state.qaOpen = false; syncUi(); });
  el.presenterBtn.addEventListener("click", () => { state.presenterOpen = !state.presenterOpen; syncUi(); });
  el.blackoutBtn.addEventListener("click", () => { state.blackout = !state.blackout; syncUi(); });
  el.blackoutCurtain.addEventListener("click", () => { state.blackout = false; syncUi(); });
  el.evidenceBtn.addEventListener("click", () => { state.evidenceOpen = !state.evidenceOpen; state.qaOpen = false; syncUi(); });
  document.getElementById("closeEvidenceBtn").addEventListener("click", () => { state.evidenceOpen = false; syncUi(); });
  el.topResetBtn.addEventListener("click", resetToVerified);
  const drawerResetBtn = document.getElementById("drawerResetBtn");
  if (drawerResetBtn) drawerResetBtn.addEventListener("click", resetToVerified);

  document.querySelectorAll("input[data-param]").forEach((inp) => {
    inp.addEventListener("input", () => {
      state.params[inp.dataset.param] = Number(inp.value);
      syncUi();
    });
  });

  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => loadPreset(btn.dataset.preset));
  });

  const qaSearchInput = document.getElementById("qaSearchInput");
  if (qaSearchInput) {
    qaSearchInput.addEventListener("input", (e) => {
      state.qaSearch = e.target.value;
      filterQaCards();
    });
  }

  document.querySelectorAll(".persona-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.personaFilter = chip.dataset.personaFilter;
      document.querySelectorAll(".persona-chip").forEach((c) => c.classList.toggle("is-active", c === chip));
      filterQaCards();
    });
  });

  document.querySelectorAll("[data-qa-jump-beat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = STORY.beats.findIndex((b) => b.id === btn.dataset.qaJumpBeat);
      state.qaOpen = false;
      if (idx >= 0) setBeat(idx); else syncUi();
    });
  });

  document.querySelectorAll("[data-qa-load-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.qaOpen = false;
      state.whatifOpen = true;
      loadPreset(btn.dataset.qaLoadPreset);
    });
  });

  el.timerToggleBtn.addEventListener("click", () => {
    state.timerRunning = !state.timerRunning;
    el.timerToggleBtn.textContent = state.timerRunning ? "⏸ Pause" : "▶ Start";
    if (state.timerRunning) {
      state.timerHandle = setInterval(() => { state.elapsedSec += 1; updateClockUi(); syncPopoutWindow(); }, 1000);
    } else if (state.timerHandle) {
      clearInterval(state.timerHandle);
      state.timerHandle = null;
    }
  });
  document.getElementById("timerResetBtn").addEventListener("click", () => {
    state.elapsedSec = 0;
    updateClockUi();
  });
  document.getElementById("popoutHudBtn").addEventListener("click", openDualWindowHud);

  // Theater Keyboard Shortcuts
  window.addEventListener("keydown", (e) => {
    const tag = ((e.target && e.target.tagName) || "").toLowerCase();
    if (tag === "input" || tag === "textarea") {
      if (e.key === "Escape") { e.target.blur(); state.qaOpen = false; syncUi(); }
      return;
    }
    const k = e.key.toLowerCase();
    if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
      e.preventDefault(); setBeat(state.beatIdx + 1);
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault(); setBeat(state.beatIdx - 1);
    } else if (/^[1-9]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      if (idx < STORY.beats.length) setBeat(idx);
    } else if (k === "b") {
      state.blackout = !state.blackout; syncUi();
    } else if (k === "w") {
      state.whatifOpen = !state.whatifOpen; syncUi();
    } else if (k === "q") {
      state.qaOpen = !state.qaOpen; state.evidenceOpen = false; syncUi();
    } else if (k === "p") {
      state.presenterOpen = !state.presenterOpen; syncUi();
    } else if (k === "e") {
      state.evidenceOpen = !state.evidenceOpen; state.qaOpen = false; syncUi();
    } else if (k === "r") {
      resetToVerified();
    } else if (e.key === "Escape") {
      state.qaOpen = false; state.evidenceOpen = false; state.blackout = false; syncUi();
    }
  });

  window.__LIVE_STAGE__ = {
    getState: () => ({
      beatIdx: state.beatIdx,
      whatifOpen: state.whatifOpen,
      qaOpen: state.qaOpen,
      presenterOpen: state.presenterOpen,
      blackout: state.blackout,
      evidenceOpen: state.evidenceOpen,
      hasModel: Boolean(MODEL),
      params: { ...state.params },
      epistemicState: state.evalResult ? state.evalResult.epistemicState : "verified",
      epistemicBadge: state.evalResult ? state.evalResult.epistemicBadge : "Verified Story",
      degraded: state.evalResult ? state.evalResult.degraded : false,
      verdictStatus: state.evalResult ? state.evalResult.verdictStatus : "go",
      killSwitchTripped: state.evalResult ? state.evalResult.killSwitchTripped : false,
      boundaryCount: state.evalResult ? state.evalResult.boundaryWarnings.length : 0,
      values: state.evalResult ? { ...state.evalResult.values } : {}
    }),
    setBeat,
    loadPreset,
    resetToVerified
  };

  syncUi();
})();
</script>
</body>
</html>`;
}

export function deliverLive(storyPath, opts = {}) {
  const absStory = resolve(storyPath);
  const story = JSON.parse(read(absStory));
  check(story);

  const { lookId, look } = resolveLook({
    look: opts.look,
    theme: opts.theme,
    story,
  });

  const html = renderLiveStageHtml(story, {
    look: opts.look,
    theme: opts.theme,
    redteam: opts.redteam,
  });

  const storySlug = slugify(
    basename(dirname(absStory)) === "launch" ? story.title : basename(dirname(absStory)),
  );
  const outPath = resolve(opts.out || join(REPO_ROOT, "build", storySlug, "live-stage.html"));
  fs.mkdirSync(dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, "utf8");

  let verification = null;
  if (opts.verify) {
    verification = checkArtifactContract(story, html, {
      artifactName: basename(outPath),
      strict: Boolean(opts.strict),
      paletteMode: look.mode,
    });
  }

  return { outPath, look: lookId, mode: look.mode, html, verification };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }
  const result = deliverLive(opts.source, opts);
  console.log(
    `Compiled Live Stage Deck (${result.look}) → ${result.outPath} (${(result.html.length / 1024).toFixed(1)} KB)`,
  );
  if (result.verification) {
    const v = result.verification;
    console.log(
      `Contract verification (${opts.strict ? "strict" : "standard"}): ${v.ok ? "PASS" : "FAIL"} (${v.matchedFacts}/${v.checkedFacts} facts, ${v.matchedCaveats}/${v.checkedCaveats} caveats, ${v.matchedColors}/${v.checkedColors} colors)`,
    );
    if (!v.ok) {
      for (const f of v.findings) {
        console.error(`  [${f.severity}] ${f.rule}: ${f.message}`);
      }
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
