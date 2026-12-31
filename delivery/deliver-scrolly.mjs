#!/usr/bin/env node
// StorySmith Room 4: Interactive Offline Scrollytelling Web Essay Compiler (zero-CDN).
// Compiles story.json + optional visuals.js / scene script into an interactive essay that
// scrubs window.renderFrame(t) with a live 16:9 / 9:16 stage toggle and preserved sources[].limit caveats.

import fs from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "../skills/story-architecture/scripts/check.mjs";
import {
  extractCoreContract,
  checkArtifactContract,
} from "../skills/story-architecture/scripts/check-coherence.mjs";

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

function safeScriptEmbed(code) {
  return String(code ?? "").replace(/<\/script/gi, "<\\/script");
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

export function estimateTiming(story, wpm = 140) {
  const beats = Array.isArray(story?.beats) ? story.beats : [];
  let cursor = 0;
  return beats.map((beat) => {
    const words = tidy(beat.spoken).split(" ").filter(Boolean).length;
    const speakSec = Math.max(1.5, (words / wpm) * 60);
    const pause = Math.max(0, Number(beat.pause || 0));
    const seconds = Number((speakSec + pause).toFixed(3));
    const entry = {
      id: beat.id,
      chapter: beat.chapter || beat.id,
      start: Number(cursor.toFixed(3)),
      seconds,
      pause,
      lines: [{ text: tidy(beat.spoken), at: 0, duration: Number(speakSec.toFixed(3)) }],
    };
    cursor += seconds;
    return entry;
  });
}

export function parseArgs(argv) {
  const opts = {
    source: null,
    out: null,
    visuals: null,
    timing: null,
    look: null,
    verify: false,
    strict: false,
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" || arg === "-o") {
      opts.out = argv[++i];
    } else if (arg === "--visuals" || arg === "--art" || arg === "--scene") {
      opts.visuals = argv[++i];
    } else if (arg === "--timing") {
      opts.timing = argv[++i];
    } else if (arg === "--look" || arg === "--theme") {
      opts.look = argv[++i];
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
  console.log(`Usage: node delivery/deliver-scrolly.mjs <story.json> [options]

Compile story.json + optional visuals.js / scene script into a zero-CDN offline
Interactive Scrollytelling Web Essay HTML (Room 4) scrubbing window.renderFrame(t)
with a live 16:9 / 9:16 stage toggle and preserved sources[].limit caveats.

Options:
  --out <file.html>     Output HTML path (default: build/<name>/scrollytelling.html)
  --visuals <file.js>   Optional visuals.js (illustrate) or scene engine script
  --timing <file.json>  Optional narration timing.json (estimated if omitted)
  --look <theme>        Look-Kit theme (${VALID_LOOKS.join("|")}; default: story.look or obsidian)
  --verify              Verify output with checkArtifactContract
  --strict              Escalate dropped-caveat/color warnings to errors (implies --verify)
  -h, --help            Show this help message`);
}

function resolveSemanticColorHex(spec, mode) {
  if (!spec) return null;
  if (typeof spec === "string") return spec;
  if (mode === "light") return spec.light || spec.hex || spec.dark || null;
  return spec.dark || spec.hex || spec.light || null;
}

/**
 * Pure HTML compiler for Room 4 (Interactive Offline Scrollytelling Essay).
 * Zero external CDN dependencies; scrubs window.renderFrame(t), toggles 16:9 / 9:16,
 * and preserves locked facts + sources[].limit caveats.
 */
export function renderScrollyHtml(story, opts = {}) {
  const lookId = VALID_LOOKS.includes(opts.look)
    ? opts.look
    : VALID_LOOKS.includes(story?.look)
      ? story.look
      : "obsidian";
  const look = LOOKS[lookId] || LOOKS.obsidian;
  const contract = extractCoreContract(story);
  const beats = Array.isArray(story?.beats) ? story.beats : [];
  const sources = Array.isArray(story?.sources) ? story.sources : [];
  const openItems = Array.isArray(story?.open) ? story.open : [];
  const timing =
    Array.isArray(opts.timing) && opts.timing.length === beats.length
      ? opts.timing
      : estimateTiming(story);
  const duration = Number(
    timing.reduce(
      (maxEnd, entry) => Math.max(maxEnd, Number(entry.start || 0) + Number(entry.seconds || 0)),
      0,
    ).toFixed(3),
  ) || 1;

  const sourcesById = new Map(sources.map((s) => [s.id, s]));
  const semanticEntries = Object.entries(contract.semanticColors || {});
  const semanticPalette = {};
  for (const [role, spec] of semanticEntries) {
    const hex = resolveSemanticColorHex(spec, look.mode);
    if (hex) semanticPalette[role] = hex;
  }

  const semanticCssVars = Object.entries(semanticPalette)
    .map(([role, hex]) => `    --sem-${slugify(role)}: ${hex};`)
    .join("\n");

  const stepsHtml = beats
    .map((beat, idx) => {
      const clk = timing[idx] || { start: 0, seconds: 4 };
      const end = Number(clk.start || 0) + Number(clk.seconds || 0);
      const isTurn = contract.turningPointBeatId === beat.id;
      const beatSources = (beat.sources || [])
        .map((id) => sourcesById.get(id))
        .filter(Boolean);

      return `<article class="step${idx === 0 ? " is-active" : ""}" data-beat-index="${idx}" data-beat-id="${escapeHtml(beat.id)}" data-start="${Number(clk.start || 0).toFixed(3)}" data-end="${end.toFixed(3)}">
        <div class="step-meta">
          <span class="step-tag">${isTurn ? "TURNING POINT · " : ""}${escapeHtml(beat.chapter || beat.id)}</span>
          <span class="step-time">${Number(clk.start || 0).toFixed(1)}s – ${end.toFixed(1)}s</span>
        </div>
        <h2 class="step-cue">${escapeHtml(beat.cue || beat.chapter || beat.id)}</h2>
        <p class="step-spoken">${escapeHtml(beat.spoken)}</p>
        ${beat.effect ? `<p class="step-note">${escapeHtml(beat.effect)}</p>` : ""}
        ${beatSources
          .map(
            (s) =>
              `<div class="step-source">
            <div><strong>Source [${escapeHtml(s.id)}]:</strong> ${escapeHtml(s.locator || "")} — ${escapeHtml(s.evidence || "")}</div>
            ${s.limit ? `<div class="step-limit"><strong>Limit:</strong> ${escapeHtml(s.limit)}</div>` : ""}
          </div>`,
          )
          .join("\n        ")}
      </article>`;
    })
    .join("\n      ");

  const factsRibbonHtml = contract.lockedFacts.length
    ? `<section class="facts-ribbon" aria-label="Locked Core Facts">
    ${contract.lockedFacts
      .map(
        (f) =>
          `<span class="fact-chip"><strong>${escapeHtml(f.display)}</strong><span>${escapeHtml(f.id.replace(/[_-]+/g, " "))}</span></span>`,
      )
      .join("\n    ")}
  </section>`
    : "";

  const legendHtml = semanticEntries.length
    ? `<div class="legend-bar" aria-label="Semantic Color Roles">
      ${semanticEntries
        .map(([role, spec]) => {
          const hex = resolveSemanticColorHex(spec, look.mode) || look.accent;
          const label = spec.meaning ? `${role}: ${spec.meaning}` : role;
          return `<span><span class="dot" style="background:${escapeHtml(hex)}"></span>${escapeHtml(label)}</span>`;
        })
        .join("\n      ")}
    </div>`
    : "";

  // Ensure every source and caveat (including unreferenced sources[].limit and coreContract.caveats) is visibly rendered.
  const renderedSourceLimits = new Set();
  const sourcesFooterHtml =
    sources.length || (contract.caveats && contract.caveats.length)
      ? `<section class="sources-footer" aria-label="Sources and Caveats">
  <h3>Sources &amp; Preserved Scope Limits</h3>
  <div class="sources-list">
    ${sources
      .map((s) => {
        if (s.limit) renderedSourceLimits.add(tidy(s.limit).toLowerCase());
        return `<div class="source-row">
      <strong>[${escapeHtml(s.id)}] ${escapeHtml(s.locator || "Source")}</strong>
      <p>${escapeHtml(s.evidence || "")}</p>
      ${s.limit ? `<p class="limit-callout"><strong>Caveat / Limit:</strong> ${escapeHtml(s.limit)}</p>` : ""}
    </div>`;
      })
      .join("\n    ")}
    ${(contract.caveats || [])
      .filter((c) => !renderedSourceLimits.has(tidy(c.text).toLowerCase()))
      .map(
        (c) => `<div class="source-row">
      <strong>Contract Caveat</strong>
      <p class="limit-callout">${escapeHtml(c.text)}</p>
    </div>`,
      )
      .join("\n    ")}
  </div>
</section>`
      : "";

  const decision = contract.decision || {};
  const customVisualsBlock = opts.visualsSource
    ? `// Inlined custom visuals / scene script\n${safeScriptEmbed(opts.visualsSource)}`
    : "// Built-in deterministic Look-Kit Canvas 2D fallback stage";

  return `<!doctype html>
<html lang="en" data-look="${escapeHtml(lookId)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(story.title)} — Interactive Scrollytelling Essay</title>
<style>
  :root {
    --bg: ${look.bg};
    --surface: ${look.surface};
    --surface-strong: ${look.surfaceStrong};
    --surface-tint: ${look.surfaceTint};
    --ink: ${look.ink};
    --ink-muted: ${look.inkMuted};
    --ink-faint: ${look.inkFaint};
    --line: ${look.line};
    --line-strong: ${look.lineStrong};
    --accent: ${look.accent};
    --accent-soft: ${look.accentSoft};
    --accent-ink: ${look.accentInk};
    --ok: ${look.ok};
    --warn: ${look.warn};
    --warn-soft: ${look.warnSoft};
    --font-display: ${look.fontDisplay};
    --font-body: ${look.fontBody};
    --font-mono: ${look.fontMono};
    --radius: ${look.radius};
    --radius-sm: ${look.radiusSm};
${semanticCssVars}
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--font-body);
    -webkit-font-smoothing: antialiased;
  }
  .progress-bar {
    position: fixed;
    top: 0; left: 0; right: 0;
    height: 3px;
    background: var(--line);
    z-index: 100;
  }
  .progress-fill {
    height: 100%;
    width: 0%;
    background: var(--accent);
    transition: width 60ms linear;
  }
  .hero-header {
    max-width: 1380px;
    margin: 0 auto;
    padding: 44px 32px 24px;
    border-bottom: 1px solid var(--line);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 20px;
  }
  .hero-kicker {
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--accent);
    margin-bottom: 8px;
  }
  .hero-header h1 {
    margin: 0 0 8px;
    font-family: var(--font-display);
    font-size: clamp(32px, 4.5vw, 54px);
    letter-spacing: -0.03em;
    line-height: 1.02;
  }
  .hero-sub {
    margin: 0;
    max-width: 64ch;
    color: var(--ink-muted);
    font-size: 15.5px;
    line-height: 1.5;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .btn {
    background: var(--surface-strong);
    color: var(--ink);
    border: 1px solid var(--line-strong);
    padding: 8px 14px;
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: 600;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .btn.active {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
  }
  .facts-ribbon {
    max-width: 1380px;
    margin: 0 auto;
    padding: 14px 32px 0;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .fact-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 5px 10px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--ink-muted);
  }
  .fact-chip strong { color: var(--accent); }
  .scrolly-layout {
    max-width: 1380px;
    margin: 0 auto;
    padding: 24px 32px 64px;
    display: grid;
    grid-template-columns: minmax(320px, 460px) 1fr;
    gap: 32px;
    align-items: start;
  }
  .narrative-col {
    display: flex;
    flex-direction: column;
    gap: 28vh;
    padding-top: 4vh;
    padding-bottom: 18vh;
  }
  .step {
    background: var(--surface);
    border: 1px solid var(--line);
    border-left: 3px solid transparent;
    border-radius: var(--radius);
    padding: 20px 22px;
    opacity: 0.62;
    transition: opacity 200ms ease, border-color 200ms ease;
  }
  .step.is-active {
    opacity: 1;
    background: var(--surface-strong);
    border-left-color: var(--accent);
  }
  .step-meta {
    display: flex;
    justify-content: space-between;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    margin-bottom: 8px;
    color: var(--accent);
  }
  .step-time { color: var(--ink-faint); }
  .step-cue {
    margin: 0 0 8px;
    font-family: var(--font-display);
    font-size: 22px;
    line-height: 1.2;
  }
  .step-spoken {
    margin: 0 0 10px;
    font-size: 15.5px;
    line-height: 1.5;
    color: var(--ink);
  }
  .step-note {
    margin: 0 0 10px;
    font-size: 13.5px;
    color: var(--ink-muted);
  }
  .step-source {
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink-muted);
    border-top: 1px solid var(--line);
    padding-top: 8px;
    margin-top: 8px;
  }
  .step-limit {
    margin-top: 4px;
    color: var(--warn);
  }
  .stage-col {
    position: sticky;
    top: 24px;
  }
  .stage-shell {
    background: var(--surface-strong);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    overflow: hidden;
  }
  .canvas-frame {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: ${look.bg};
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .canvas-frame.portrait-mode {
    aspect-ratio: 9 / 16;
    max-height: 74vh;
    width: auto;
    margin: 0 auto;
  }
  canvas#stage {
    width: 100%;
    height: 100%;
    display: block;
  }
  .stage-hud {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    background: var(--surface);
    border-top: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .scrubber {
    flex: 1;
    min-width: 160px;
    accent-color: var(--accent);
  }
  .chapter-nav {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 10px 16px 14px;
    background: var(--surface);
    border-top: 1px solid var(--line);
  }
  .chap-btn {
    background: transparent;
    border: 1px solid var(--line);
    color: var(--ink-muted);
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 5px 10px;
    border-radius: 999px;
    cursor: pointer;
  }
  .chap-btn.active {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--ink);
  }
  .legend-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    margin-top: 12px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--ink-muted);
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 999px;
    display: inline-block;
    margin-right: 6px;
  }
  .decision-footer, .sources-footer {
    max-width: 1380px;
    margin: 0 auto 36px;
    padding: 24px 32px;
    border-top: 1px solid var(--line);
  }
  .decision-footer {
    display: grid;
    grid-template-columns: 1.3fr 1fr;
    gap: 24px;
  }
  .decision-card, .gates-card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: 18px 20px;
  }
  .decision-card { border-left: 4px solid var(--accent); }
  .decision-card h3, .sources-footer h3 {
    margin: 0 0 8px;
    font-family: var(--font-display);
    font-size: 20px;
  }
  .decision-card p, .gates-card li {
    color: var(--ink-muted);
    font-size: 14px;
    line-height: 1.5;
  }
  .gates-card h4 {
    margin: 0 0 8px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--ink-muted);
  }
  .sources-list {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 12px;
  }
  .source-row {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 12px 14px;
    font-size: 13px;
  }
  .source-row strong { font-family: var(--font-mono); font-size: 12px; }
  .source-row p { margin: 6px 0 0; color: var(--ink-muted); }
  .limit-callout {
    padding: 7px 10px;
    background: var(--warn-soft);
    border-left: 3px solid var(--warn);
    color: var(--ink) !important;
    font-size: 12px;
  }
  @media (max-width: 960px) {
    .scrolly-layout, .decision-footer { grid-template-columns: 1fr; }
    .stage-col { order: -1; top: 8px; z-index: 20; }
    .narrative-col { gap: 16vh; }
  }
</style>
</head>
<body>
<div class="progress-bar"><div class="progress-fill" id="progressFill"></div></div>

<header class="hero-header">
  <div>
    <div class="hero-kicker">INTERACTIVE SCROLLYTELLING ESSAY · ROOM 4 OF 5 · OFFLINE ENGINE</div>
    <h1>${escapeHtml(story.title)}</h1>
    <p class="hero-sub">Scroll or scrub to drive <code>window.renderFrame(t)</code> across all ${beats.length} beats in 16:9 or 9:16 with locked facts and preserved source limits.</p>
  </div>
  <div class="controls">
    <button class="btn" id="playBtn" type="button">▶ Auto-Play</button>
    <button class="btn active" id="aspectWideBtn" type="button" data-aspect="16:9">16:9 Stage</button>
    <button class="btn" id="aspectTallBtn" type="button" data-aspect="9:16">9:16 Mobile</button>
  </div>
</header>

${factsRibbonHtml}

<main class="scrolly-layout">
  <section class="narrative-col" id="narrativeCol">
    ${stepsHtml}
  </section>

  <aside class="stage-col">
    <div class="stage-shell">
      <div class="canvas-frame" id="canvasFrame">
        <canvas id="stage" width="1920" height="1080"></canvas>
      </div>
      <div class="stage-hud">
        <span id="timeLabel">0.0s / ${duration.toFixed(1)}s</span>
        <input class="scrubber" id="scrubber" type="range" min="0" max="${duration}" step="0.05" value="0" aria-label="Scrub timeline" />
        <span id="beatLabel">${escapeHtml(beats[0]?.id || "b1")} · ${escapeHtml(beats[0]?.chapter || "")}</span>
      </div>
      <nav class="chapter-nav" id="chapterNav" aria-label="Jump to beat">
        ${beats
          .map(
            (b, i) =>
              `<button class="chap-btn${i === 0 ? " active" : ""}" data-jump="${i}" type="button">${String(i + 1).padStart(2, "0")} ${escapeHtml(b.chapter || b.id)}</button>`,
          )
          .join("\n        ")}
      </nav>
    </div>
    ${legendHtml}
  </aside>
</main>

<section class="decision-footer">
  <div class="decision-card">
    <h3>${escapeHtml(decision.headline || story.after || story.title)}</h3>
    <p><strong>Starting view:</strong> ${escapeHtml(story.before || "")}</p>
    <p><strong>Intended shift:</strong> ${escapeHtml(decision.action || story.after || "")}</p>
    ${decision.outcome || story.success ? `<p><strong>Target outcome:</strong> ${escapeHtml(decision.outcome || story.success)}</p>` : ""}
  </div>
  <div class="gates-card">
    <h4>Open Gates &amp; Scope</h4>
    <ul>
      ${(openItems.length ? openItems : ["Review sources and audience fit before wider distribution."]).map((item) => `<li>${escapeHtml(item)}</li>`).join("\n      ")}
    </ul>
  </div>
</section>

${sourcesFooterHtml}

<script type="application/json" id="canonical-core-contract">${safeJsonEmbed(contract)}</script>
<script>
${customVisualsBlock}

(function () {
  const STORY = ${safeJsonEmbed(story)};
  const TIMING = ${safeJsonEmbed(timing)};
  const CONTRACT = ${safeJsonEmbed(contract)};
  const LOOK = ${safeJsonEmbed({
    id: look.id,
    name: look.name,
    mode: look.mode,
    bg: look.bg,
    surface: look.surface,
    surfaceStrong: look.surfaceStrong,
    ink: look.ink,
    inkMuted: look.inkMuted,
    inkFaint: look.inkFaint,
    line: look.line,
    accent: look.accent,
    accentSoft: look.accentSoft,
    ok: look.ok,
    warn: look.warn,
    fontDisplay: look.fontDisplay,
    fontBody: look.fontBody,
    fontMono: look.fontMono,
  })};
  const SEMANTIC = ${safeJsonEmbed(semanticPalette)};
  const FILM_DURATION = ${duration};

  const canvas = document.getElementById("stage");
  const ctx = canvas.getContext("2d");
  const canvasFrame = document.getElementById("canvasFrame");
  const scrubber = document.getElementById("scrubber");
  const timeLabel = document.getElementById("timeLabel");
  const beatLabel = document.getElementById("beatLabel");
  const progressFill = document.getElementById("progressFill");
  const playBtn = document.getElementById("playBtn");
  const aspectWideBtn = document.getElementById("aspectWideBtn");
  const aspectTallBtn = document.getElementById("aspectTallBtn");
  const steps = Array.from(document.querySelectorAll(".step"));
  const chapBtns = Array.from(document.querySelectorAll(".chap-btn"));

  let stageW = 1920;
  let stageH = 1080;
  let currentT = 0;
  let playing = false;
  let lastRaf = 0;

  window.FILM_DURATION = FILM_DURATION;
  window.STORY_ASPECT = "16:9";
  window.CANONICAL_CONTRACT = CONTRACT;

  function locateBeat(t) {
    let beatIndex = 0;
    for (let i = 0; i < TIMING.length; i++) {
      if (t >= TIMING[i].start) beatIndex = i;
    }
    const clk = TIMING[beatIndex] || { start: 0, seconds: 1 };
    const localT = Math.max(0, Math.min(clk.seconds, t - clk.start));
    const progress = clk.seconds > 0 ? Math.max(0, Math.min(1, localT / clk.seconds)) : 1;
    return { beatIndex, clk, localT, progress };
  }

  function wrapLines(context, text, maxWidth) {
    const words = String(text || "").split(/\\s+/).filter(Boolean);
    const lines = [];
    let current = "";
    for (const w of words) {
      const candidate = current ? current + " " + w : w;
      if (context.measureText(candidate).width <= maxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function drawFallbackStage(context, width, height, beatIndex, localT, progress) {
    const beat = STORY.beats[beatIndex] || {};
    const portrait = height > width;
    const padX = portrait ? 86 : 112;
    const padY = portrait ? 130 : 96;
    const semKeys = Object.keys(SEMANTIC);
    const beatAccent =
      semKeys.length > 0 ? SEMANTIC[semKeys[beatIndex % semKeys.length]] : LOOK.accent;

    context.save();
    context.fillStyle = LOOK.bg;
    context.fillRect(0, 0, width, height);

    // Subtle geometric stage grid & progress arc
    context.strokeStyle = LOOK.line;
    context.lineWidth = 2;
    context.strokeRect(padX * 0.5, padY * 0.5, width - padX, height - padY);

    // Beat kicker
    context.fillStyle = beatAccent;
    context.font = "700 " + (portrait ? 28 : 24) + "px " + LOOK.fontMono;
    const kicker =
      "BEAT " +
      String(beatIndex + 1).padStart(2, "0") +
      " / " +
      String(STORY.beats.length).padStart(2, "0") +
      "  ·  " +
      String(beat.chapter || beat.id || "").toUpperCase();
    context.fillText(kicker, padX, padY + 44);

    // Headline cue
    context.fillStyle = LOOK.ink;
    const titleSize = portrait ? 68 : 74;
    context.font = "700 " + titleSize + "px " + LOOK.fontDisplay;
    const cueLines = wrapLines(context, beat.cue || beat.chapter || STORY.title, width - padX * 2);
    let y = padY + 132;
    for (const line of cueLines.slice(0, 3)) {
      context.fillText(line, padX, y);
      y += titleSize * 1.14;
    }

    // Animated accent bar driven by local beat progress
    const barW = (width - padX * 2) * (0.18 + 0.82 * progress);
    context.fillStyle = beatAccent;
    context.fillRect(padX, y + 14, barW, 8);
    y += 66;

    // Visual thesis note
    if (beat.visual) {
      context.fillStyle = LOOK.inkMuted;
      const bodySize = portrait ? 36 : 32;
      context.font = "500 " + bodySize + "px " + LOOK.fontBody;
      const vLines = wrapLines(context, beat.visual, width - padX * 2);
      for (const line of vLines.slice(0, 4)) {
        context.fillText(line, padX, y);
        y += bodySize * 1.38;
      }
    }

    // Matching locked facts pill strip near bottom
    const beatFacts = (CONTRACT.lockedFacts || []).filter(
      (f) => !f.beatId || f.beatId === beat.id,
    ).slice(0, portrait ? 3 : 4);
    if (beatFacts.length) {
      const cardY = height - padY - (portrait ? 210 : 148);
      const gap = 22;
      const cardW = (width - padX * 2 - gap * (beatFacts.length - 1)) / beatFacts.length;
      beatFacts.forEach((f, idx) => {
        const cx = padX + idx * (cardW + gap);
        context.fillStyle = LOOK.surfaceStrong;
        context.fillRect(cx, cardY, cardW, 112);
        context.fillStyle = beatAccent;
        context.fillRect(cx, cardY, cardW, 5);
        context.font = "700 36px " + LOOK.fontDisplay;
        context.fillText(String(f.display), cx + 18, cardY + 56);
        context.fillStyle = LOOK.inkMuted;
        context.font = "600 20px " + LOOK.fontMono;
        context.fillText(String(f.id).replace(/[_-]+/g, " ").toUpperCase().slice(0, 18), cx + 18, cardY + 90);
      });
    }

    // Timeline footer bar
    const trackY = height - padY * 0.65;
    context.fillStyle = LOOK.line;
    context.fillRect(padX, trackY, width - padX * 2, 6);
    context.fillStyle = beatAccent;
    const totalProg = FILM_DURATION > 0 ? Math.min(1, (TIMING[beatIndex].start + localT) / FILM_DURATION) : 0;
    context.fillRect(padX, trackY, (width - padX * 2) * totalProg, 6);
    context.restore();
  }

  window.renderFrame = function renderFrame(t) {
    currentT = Math.max(0, Math.min(FILM_DURATION, Number(t) || 0));
    const loc = locateBeat(currentT);
    const beat = STORY.beats[loc.beatIndex] || {};

    if (typeof window.StorySceneEngine === "object" && typeof window.StorySceneEngine.renderTimelineFrame === "function") {
      window.StorySceneEngine.renderTimelineFrame(ctx, {
        width: stageW,
        height: stageH,
        t: currentT,
        story: STORY,
        timing: TIMING,
      });
    } else if (typeof window.illustrate === "function") {
      ctx.save();
      ctx.clearRect(0, 0, stageW, stageH);
      if (stageW !== 1920 || stageH !== 1080) {
        ctx.fillStyle = LOOK.bg;
        ctx.fillRect(0, 0, stageW, stageH);
        const scale = Math.min(stageW / 1920, stageH / 1080);
        ctx.translate((stageW - 1920 * scale) / 2, (stageH - 1080 * scale) / 2);
        ctx.scale(scale, scale);
      }
      window.illustrate(ctx, beat, loc.clk, loc.localT);
      ctx.restore();
    } else {
      drawFallbackStage(ctx, stageW, stageH, loc.beatIndex, loc.localT, loc.progress);
    }

    scrubber.value = currentT.toFixed(2);
    timeLabel.textContent = currentT.toFixed(1) + "s / " + FILM_DURATION.toFixed(1) + "s";
    beatLabel.textContent = (beat.id || "beat") + " · " + (beat.chapter || "");
    progressFill.style.width = ((currentT / FILM_DURATION) * 100).toFixed(2) + "%";
    steps.forEach((el, idx) => el.classList.toggle("is-active", idx === loc.beatIndex));
    chapBtns.forEach((el, idx) => el.classList.toggle("active", idx === loc.beatIndex));
    return { beatIndex: loc.beatIndex, beatId: beat.id, t: currentT, aspect: window.STORY_ASPECT };
  };

  function computeScrollTime() {
    const vh = window.innerHeight || 900;
    const anchor = vh * 0.42;
    let chosenIdx = 0;
    let chosenFrac = 0;
    for (let i = 0; i < steps.length; i++) {
      const rect = steps[i].getBoundingClientRect();
      const top = rect.top;
      const nextTop =
        i + 1 < steps.length ? steps[i + 1].getBoundingClientRect().top : rect.bottom + vh * 0.35;
      if (anchor >= top) {
        chosenIdx = i;
        const span = Math.max(120, nextTop - top);
        chosenFrac = Math.max(0, Math.min(0.98, (anchor - top) / span));
      }
    }
    const clk = TIMING[chosenIdx] || { start: 0, seconds: 1 };
    return clk.start + (0.14 + chosenFrac * 0.84) * clk.seconds;
  }

  let scrollTicking = false;
  window.addEventListener(
    "scroll",
    () => {
      if (playing) return;
      if (!scrollTicking) {
        scrollTicking = true;
        requestAnimationFrame(() => {
          scrollTicking = false;
          window.renderFrame(computeScrollTime());
        });
      }
    },
    { passive: true },
  );

  scrubber.addEventListener("input", () => {
    playing = false;
    playBtn.textContent = "▶ Auto-Play";
    window.renderFrame(Number(scrubber.value));
  });

  chapBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      playing = false;
      playBtn.textContent = "▶ Auto-Play";
      const idx = Number(btn.dataset.jump);
      steps[idx]?.scrollIntoView({ behavior: "smooth", block: "center" });
      const clk = TIMING[idx] || { start: 0, seconds: 1 };
      window.renderFrame(clk.start + clk.seconds * 0.55);
    });
  });

  playBtn.addEventListener("click", () => {
    playing = !playing;
    playBtn.textContent = playing ? "❚❚ Pause" : "▶ Auto-Play";
    if (playing) {
      if (currentT >= FILM_DURATION - 0.1) currentT = 0;
      lastRaf = performance.now();
      const tick = (now) => {
        if (!playing) return;
        const dt = Math.min(0.1, (now - lastRaf) / 1000);
        lastRaf = now;
        const next = currentT + dt;
        window.renderFrame(next);
        if (next >= FILM_DURATION) {
          playing = false;
          playBtn.textContent = "▶ Auto-Play";
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  });

  function setAspect(mode) {
    const portrait = mode === "9:16";
    stageW = portrait ? 1080 : 1920;
    stageH = portrait ? 1920 : 1080;
    window.STORY_ASPECT = portrait ? "9:16" : "16:9";
    canvas.width = stageW;
    canvas.height = stageH;
    canvasFrame.classList.toggle("portrait-mode", portrait);
    aspectWideBtn.classList.toggle("active", !portrait);
    aspectTallBtn.classList.toggle("active", portrait);
    window.renderFrame(currentT);
  }

  aspectWideBtn.addEventListener("click", () => setAspect("16:9"));
  aspectTallBtn.addEventListener("click", () => setAspect("9:16"));

  const params = new URLSearchParams(window.location.search);
  if (params.get("aspect") === "9:16") {
    setAspect("9:16");
  } else {
    window.renderFrame((TIMING[0]?.seconds || 2) * 0.45);
  }
  window.ready = true;
})();
</script>
</body>
</html>
`;
}

export function deliverScrolly(storyPath, opts = {}) {
  const absStory = resolve(storyPath);
  const story = JSON.parse(read(absStory));
  check(story);

  const storyDir = dirname(absStory);
  let visualsSource = opts.visualsSource || null;
  if (!visualsSource) {
    const candidate = opts.visuals
      ? resolve(opts.visuals)
      : join(storyDir, "visuals.js");
    if (opts.visuals && !fs.existsSync(candidate)) {
      throw new Error(`Visuals script not found: ${candidate}`);
    }
    if (fs.existsSync(candidate)) {
      visualsSource = read(candidate);
    }
  }

  let timing = opts.timingData || null;
  if (!timing && opts.timing) {
    const raw = JSON.parse(read(resolve(opts.timing)));
    timing = Array.isArray(raw) ? raw : raw.beats || null;
  }

  const look = opts.look || (VALID_LOOKS.includes(story.look) ? story.look : "obsidian");
  const html = renderScrollyHtml(story, { look, visualsSource, timing });
  const storyName = slugify(basename(storyDir) === "launch" ? story.title : basename(storyDir));
  const outPath = resolve(opts.out || join(REPO_ROOT, "build", storyName, "scrollytelling.html"));

  fs.mkdirSync(dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, "utf8");

  let verification = null;
  if (opts.verify) {
    const lookObj = LOOKS[look] || LOOKS.obsidian;
    verification = checkArtifactContract(story, html, {
      artifactName: basename(outPath),
      strict: Boolean(opts.strict),
      paletteMode: lookObj.mode,
    });
  }

  return { outPath, html, look, verification };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }
  const result = deliverScrolly(opts.source, opts);
  console.log(`Interactive Scrollytelling Essay written to ${result.outPath} (look: ${result.look})`);
  if (result.verification) {
    const v = result.verification;
    console.log(
      `Contract check: ${v.ok ? "PASS" : "FAIL"} (${v.matchedFacts}/${v.checkedFacts} facts, ${v.matchedCaveats}/${v.checkedCaveats} caveats, ${v.errorCount} errors, ${v.warningCount} warnings)`,
    );
    if (!v.ok) {
      for (const f of v.findings) console.error(`  [${f.severity}] ${f.rule}: ${f.message}`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
