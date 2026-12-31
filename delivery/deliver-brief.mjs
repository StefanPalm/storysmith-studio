#!/usr/bin/env node
// StorySmith Room 1: Executive Decision Brief HTML Compiler (zero-CDN, Look-Kit styled).
// Compiles any canonical story.json into a 90-second scannable decision brief that preserves
// coreContract locked facts, semantic color roles, and every sources[].limit caveat.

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

export const VALID_LOOKS = ["swiss", "editorial", "obsidian", "studio"];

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

function countWords(text) {
  const s = tidy(text);
  return s ? s.split(" ").length : 0;
}

export function parseArgs(argv) {
  const opts = {
    source: null,
    out: null,
    look: "swiss",
    verify: false,
    strict: false,
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" || arg === "-o") {
      opts.out = argv[++i];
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
  if (!VALID_LOOKS.includes(opts.look)) {
    throw new Error(
      `Invalid --look "${opts.look}". Expected one of: ${VALID_LOOKS.join(", ")}`,
    );
  }
  return opts;
}

export function printUsage() {
  console.log(`Usage: node delivery/deliver-brief.mjs <story.json> [options]

Compile a canonical story.json into a zero-CDN, Look-Kit-styled 90-second
Executive Decision Brief HTML (Room 1) preserving coreContract locked facts,
semantic color roles, and every sources[].limit caveat.

Options:
  --out <file.html>     Output HTML path (default: build/<name>/exec-brief.html)
  --look <theme>        Look-Kit theme (${VALID_LOOKS.join("|")}; default: swiss)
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

function pickTurningPointId(story, contract) {
  if (contract.turningPointBeatId) return contract.turningPointBeatId;
  const beats = Array.isArray(story?.beats) ? story.beats : [];
  if (beats.length <= 2) return beats[beats.length - 1]?.id || null;
  // Heuristic: interior beat with the largest deliberate pause, else midpoint
  let best = beats[Math.floor(beats.length / 2)];
  let bestPause = -1;
  for (let i = 1; i < beats.length - 1; i++) {
    const p = Number(beats[i].pause || 0);
    if (p > bestPause) {
      bestPause = p;
      best = beats[i];
    }
  }
  return best?.id || null;
}

/**
 * Pure HTML compiler for Room 1 (Executive Decision Brief).
 * Zero external network/CDN dependencies; preserves all locked facts & source caveats.
 */
export function renderExecutiveBriefHtml(story, opts = {}) {
  const lookId = VALID_LOOKS.includes(opts.look) ? opts.look : "swiss";
  const look = LOOKS[lookId] || LOOKS.swiss;
  const contract = extractCoreContract(story);
  const beats = Array.isArray(story?.beats) ? story.beats : [];
  const sources = Array.isArray(story?.sources) ? story.sources : [];
  const openItems = Array.isArray(story?.open) ? story.open : [];
  const turningPointId = pickTurningPointId(story, contract);

  const totalWords = beats.reduce((sum, b) => sum + countWords(b.spoken), 0);
  const readSec = Math.max(30, Math.round((totalWords / 210) * 60 + 25));

  const semanticEntries = Object.entries(contract.semanticColors || {});
  const semanticCssVars = semanticEntries
    .map(([role, spec]) => {
      const hex = resolveSemanticColorHex(spec, look.mode);
      return hex ? `    --sem-${slugify(role)}: ${hex};` : "";
    })
    .filter(Boolean)
    .join("\n");

  const decision = contract.decision || {};
  const decisionHeadline =
    decision.headline || tidy(story.after) || tidy(beats[beats.length - 1]?.cue) || story.title;
  const decisionAction =
    decision.action || tidy(beats[beats.length - 1]?.spoken) || tidy(story.success) || "";
  const decisionOutcome = decision.outcome || tidy(story.success) || "";
  const decisionOwner = decision.owner || tidy(story.audience) || "Decision Room";

  // Build locked-fact KPI cards (preserving exact display strings so checkArtifactContract passes 100%)
  const facts = contract.lockedFacts || [];
  const sourcesById = new Map(sources.map((s) => [s.id, s]));
  const beatsById = new Map(beats.map((b) => [b.id, b]));

  const kpiHtml = facts.length
    ? `  <section class="section" aria-label="Locked Core Facts">
    <div class="section-head">
      <h2>Locked Core Facts</h2>
      <span class="meta-tag">${facts.length} verified ${facts.length === 1 ? "figure" : "figures"} · zero numeric drift</span>
    </div>
    <div class="kpi-grid">
      ${facts
        .map((fact, idx) => {
          const beat = fact.beatId ? beatsById.get(fact.beatId) : null;
          const src = fact.sourceId ? sourcesById.get(fact.sourceId) : null;
          const roleColor =
            semanticEntries.length > 0
              ? resolveSemanticColorHex(
                  semanticEntries[idx % semanticEntries.length][1],
                  look.mode,
                ) || look.accent
              : look.accent;
          const label = fact.id.replace(/[_-]+/g, " ");
          const context = beat?.chapter || src?.locator || fact.unit || "canonical fact";
          return `<div class="kpi-card">
        <div class="kpi-bar" style="background:${escapeHtml(roleColor)}"></div>
        <div class="kpi-label">${escapeHtml(label)}${fact.sourceId ? ` [${escapeHtml(fact.sourceId)}]` : ""}</div>
        <div class="kpi-value" style="color:${escapeHtml(roleColor)}">${escapeHtml(fact.display)}</div>
        <div class="kpi-detail">${escapeHtml(context)}</div>
      </div>`;
        })
        .join("\n      ")}
    </div>
  </section>`
    : "";

  const semanticLegendHtml = semanticEntries.length
    ? `  <div class="semantic-bar" aria-label="Semantic Color Contract">
    <span class="semantic-title">Semantic Palette (${escapeHtml(look.mode)}):</span>
    ${semanticEntries
      .map(([role, spec]) => {
        const hex = resolveSemanticColorHex(spec, look.mode) || look.accent;
        const meaning = spec.meaning ? ` — ${spec.meaning}` : "";
        return `<span class="semantic-chip"><span class="swatch" style="background:${escapeHtml(hex)}"></span><strong>${escapeHtml(role)}</strong>${escapeHtml(meaning)} <span class="mono-dim">${escapeHtml(hex)}</span></span>`;
      })
      .join("\n    ")}
  </div>`
    : "";

  // Narrative spine cards (each beat: chapter, cue, spoken line, visual note, source refs)
  const spineHtml = beats
    .map((beat, idx) => {
      const isTurn = beat.id === turningPointId;
      const beatSources = (beat.sources || []).map((id) => `[${id}]`).join(" ");
      return `<article class="beat-row${isTurn ? " is-turn" : ""}" data-beat-id="${escapeHtml(beat.id)}">
      <div class="beat-index">
        <span class="beat-num">${String(idx + 1).padStart(2, "0")}</span>
        ${isTurn ? '<span class="turn-badge">Turning Point</span>' : ""}
      </div>
      <div class="beat-body">
        <div class="beat-head">
          <h3>${escapeHtml(beat.chapter || beat.id)}</h3>
          ${beatSources ? `<span class="beat-src">${escapeHtml(beatSources)}</span>` : ""}
        </div>
        ${beat.cue ? `<div class="beat-cue">${escapeHtml(beat.cue)}</div>` : ""}
        <p class="beat-spoken">${escapeHtml(beat.spoken)}</p>
        ${beat.visual ? `<div class="beat-visual"><strong>Visual frame:</strong> ${escapeHtml(beat.visual)}</div>` : ""}
      </div>
    </article>`;
    })
    .join("\n    ");

  // Sources & explicit limits/caveats — fixes the Lab 6 gap by always rendering every sources[].limit
  const renderedSourceCaveatNorms = new Set();
  const sourceItemsHtml = sources
    .map((src) => {
      const limitText = tidy(src.limit);
      if (limitText) renderedSourceCaveatNorms.add(limitText.toLowerCase());
      return `<div class="source-card" data-source-id="${escapeHtml(src.id)}">
      <div class="source-head">
        <strong>[${escapeHtml(src.id)}] ${escapeHtml(src.locator || "Source")}</strong>
      </div>
      <p class="source-evidence">${escapeHtml(src.evidence || "")}</p>
      ${
        limitText
          ? `<p class="source-limit"><strong>Scope &amp; Limit:</strong> ${escapeHtml(limitText)}</p>`
          : ""
      }
    </div>`;
    })
    .join("\n      ");

  const extraCaveats = (contract.caveats || []).filter(
    (c) => !renderedSourceCaveatNorms.has(tidy(c.text).toLowerCase()),
  );
  const extraCaveatsHtml = extraCaveats.length
    ? `<div class="caveat-banner">
      <h4>Additional Contract Caveats &amp; Scope Limits</h4>
      <ul>
        ${extraCaveats.map((c) => `<li>${escapeHtml(c.text)}</li>`).join("\n        ")}
      </ul>
    </div>`
    : "";

  const sourcesSectionHtml =
    sources.length || extraCaveats.length
      ? `  <section class="section" aria-label="Sources and Scope Limits">
    <div class="section-head">
      <h2>Sources, Evidence &amp; Scope Limits</h2>
      <span class="meta-tag">${sources.length} ${sources.length === 1 ? "source" : "sources"} · ${(contract.caveats || []).length} preserved ${(contract.caveats || []).length === 1 ? "caveat" : "caveats"}</span>
    </div>
    ${sources.length ? `<div class="sources-grid">\n      ${sourceItemsHtml}\n    </div>` : ""}
    ${extraCaveatsHtml}
  </section>`
      : "";

  const openSectionHtml = openItems.length
    ? `<div class="brief-box">
      <h3>Open Questions &amp; Pre-Commitment Gates</h3>
      <ul>
        ${openItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("\n        ")}
      </ul>
    </div>`
    : `<div class="brief-box">
      <h3>Why This Matters Now</h3>
      <p>${escapeHtml(story.reason || story.resistance || "Grounded in the canonical story spine.")}</p>
    </div>`;

  return `<!doctype html>
<html lang="en" data-look="${escapeHtml(lookId)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(story.title)} — Executive Decision Brief</title>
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
    --ok-soft: ${look.okSoft};
    --warn: ${look.warn};
    --warn-soft: ${look.warnSoft};
    --danger: ${look.danger};
    --danger-soft: ${look.dangerSoft};
    --font-display: ${look.fontDisplay};
    --font-body: ${look.fontBody};
    --font-mono: ${look.fontMono};
    --display-weight: ${look.displayWeight};
    --display-tracking: ${look.displayTracking};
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
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  .page {
    max-width: 1120px;
    margin: 0 auto;
    padding: 36px 40px 56px;
  }
  .topbar {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    border-bottom: 3px solid var(--line-strong);
    padding-bottom: 12px;
    margin-bottom: 24px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }
  .masthead {
    display: grid;
    grid-template-columns: 1.35fr 1fr;
    gap: 28px;
    align-items: end;
    border-bottom: 1.5px solid var(--line-strong);
    padding-bottom: 24px;
    margin-bottom: 24px;
  }
  .eyebrow {
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--accent);
    margin: 0 0 8px;
  }
  h1 {
    margin: 0 0 10px;
    font-family: var(--font-display);
    font-weight: var(--display-weight);
    letter-spacing: var(--display-tracking);
    font-size: clamp(32px, 4.4vw, 52px);
    line-height: 1.02;
  }
  .audience-line {
    margin: 0;
    font-size: 16px;
    color: var(--ink-muted);
    max-width: 60ch;
  }
  .decision-card {
    background: var(--surface-strong);
    border: 1.5px solid var(--line-strong);
    border-left: 5px solid var(--accent);
    border-radius: var(--radius-sm);
    padding: 18px 20px;
  }
  .decision-tag {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--accent);
    margin-bottom: 6px;
  }
  .decision-card h2 {
    margin: 0 0 8px;
    font-family: var(--font-display);
    font-size: 20px;
    line-height: 1.22;
    letter-spacing: -0.02em;
  }
  .decision-card p {
    margin: 0 0 6px;
    font-size: 13.5px;
    color: var(--ink-muted);
  }
  .decision-owner {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-faint);
    margin-top: 8px;
  }
  .semantic-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin-bottom: 22px;
    padding: 10px 14px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    font-size: 12px;
  }
  .semantic-title {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--ink-muted);
  }
  .semantic-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--ink);
  }
  .swatch {
    width: 11px;
    height: 11px;
    border-radius: 2px;
    display: inline-block;
  }
  .mono-dim {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-faint);
  }
  .section {
    margin-bottom: 28px;
  }
  .section-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
    border-bottom: 1.5px solid var(--line-strong);
    padding-bottom: 8px;
    margin-bottom: 16px;
  }
  .section-head h2 {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 12.5px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .meta-tag {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-faint);
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
    gap: 12px;
  }
  .kpi-card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 14px 14px 16px;
  }
  .kpi-bar {
    height: 4px;
    width: 28px;
    margin-bottom: 10px;
  }
  .kpi-label {
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--ink-muted);
    margin-bottom: 6px;
  }
  .kpi-value {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.025em;
    line-height: 1.15;
    margin-bottom: 4px;
    font-variant-numeric: tabular-nums;
  }
  .kpi-detail {
    font-size: 12px;
    color: var(--ink-muted);
  }
  .spine-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .beat-row {
    display: grid;
    grid-template-columns: 96px 1fr;
    gap: 16px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 14px 18px;
  }
  .beat-row.is-turn {
    border-left: 4px solid var(--accent);
    background: var(--surface-tint);
  }
  .beat-index {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-family: var(--font-mono);
  }
  .beat-num {
    font-size: 22px;
    font-weight: 700;
    color: var(--ink-faint);
    line-height: 1;
  }
  .turn-badge {
    display: inline-block;
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--accent);
  }
  .beat-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
  }
  .beat-head h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    letter-spacing: -0.015em;
  }
  .beat-src {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-faint);
  }
  .beat-cue {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--accent);
    margin: 3px 0 6px;
  }
  .beat-spoken {
    margin: 0 0 6px;
    font-size: 14.5px;
    color: var(--ink);
  }
  .beat-visual {
    font-size: 12.5px;
    color: var(--ink-muted);
  }
  .shift-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    margin-bottom: 28px;
  }
  .brief-box {
    background: var(--surface);
    border: 1px solid var(--line);
    border-top: 3px solid var(--line-strong);
    border-radius: var(--radius-sm);
    padding: 16px 18px;
  }
  .brief-box h3 {
    margin: 0 0 10px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }
  .brief-box p, .brief-box li {
    margin: 0 0 6px;
    font-size: 13.5px;
    color: var(--ink);
  }
  .brief-box ul {
    margin: 0;
    padding-left: 18px;
  }
  .sources-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 12px;
  }
  .source-card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 12px 14px;
    font-size: 12.5px;
  }
  .source-head {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--ink);
    margin-bottom: 6px;
  }
  .source-evidence {
    margin: 0 0 8px;
    color: var(--ink-muted);
  }
  .source-limit {
    margin: 0;
    padding: 8px 10px;
    background: var(--warn-soft);
    border-left: 3px solid var(--warn);
    color: var(--ink);
    font-size: 12px;
  }
  .caveat-banner {
    margin-top: 12px;
    padding: 12px 16px;
    background: var(--warn-soft);
    border: 1px solid var(--warn);
    border-radius: var(--radius-sm);
    font-size: 13px;
  }
  .caveat-banner h4 {
    margin: 0 0 6px;
    font-family: var(--font-mono);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--warn);
  }
  .caveat-banner ul {
    margin: 0;
    padding-left: 18px;
  }
  @media (max-width: 820px) {
    .page { padding: 24px 18px 40px; }
    .masthead, .shift-grid { grid-template-columns: 1fr; }
    .beat-row { grid-template-columns: 1fr; gap: 6px; }
  }
  @media print {
    body { background: #FFFFFF; color: #111111; }
    .page { padding: 10px 14px; max-width: none; }
  }
</style>
</head>
<body>
<main class="page">
  <header class="topbar">
    <span>STORYSMITH · EXECUTIVE DECISION BRIEF</span>
    <span>~${readSec}S READ · ROOM 1 OF 5 · LOOK: ${escapeHtml(look.name.toUpperCase())} · CONTRACT v${escapeHtml(contract.version)}</span>
  </header>

  <section class="masthead">
    <div>
      <p class="eyebrow">Decision Spine · ${beats.length} Beats · ${totalWords} Spoken Words</p>
      <h1>${escapeHtml(story.title)}</h1>
      <p class="audience-line"><strong>Room:</strong> ${escapeHtml(story.audience || "Executive decision room")}</p>
    </div>
    <aside class="decision-card" aria-label="Recommended Decision">
      <div class="decision-tag">Recommended Decision</div>
      <h2>${escapeHtml(decisionHeadline)}</h2>
      ${decisionAction ? `<p>${escapeHtml(decisionAction)}</p>` : ""}
      ${decisionOutcome && decisionOutcome !== decisionAction ? `<p><strong>Target outcome:</strong> ${escapeHtml(decisionOutcome)}</p>` : ""}
      <div class="decision-owner">Owner / Room: ${escapeHtml(decisionOwner)}</div>
    </aside>
  </section>

${semanticLegendHtml}
${kpiHtml}

  <section class="section" aria-label="Argument Spine">
    <div class="section-head">
      <h2>Argument Spine</h2>
      <span class="meta-tag">One spine · ${beats.length} beats</span>
    </div>
    <div class="spine-list">
    ${spineHtml}
    </div>
  </section>

  <section class="shift-grid" aria-label="Belief Shift and Gates">
    <div class="brief-box">
      <h3>Before → After Belief Shift</h3>
      <p><strong>Starting belief:</strong> ${escapeHtml(story.before || "")}</p>
      <p><strong>Intended shift:</strong> ${escapeHtml(story.after || "")}</p>
      ${story.resistance ? `<p><strong>Expected resistance:</strong> ${escapeHtml(story.resistance)}</p>` : ""}
      ${story.success ? `<p><strong>Sign of success:</strong> ${escapeHtml(story.success)}</p>` : ""}
    </div>
    ${openSectionHtml}
  </section>

${sourcesSectionHtml}
</main>
<script type="application/json" id="canonical-core-contract">${safeJsonEmbed(contract)}</script>
</body>
</html>
`;
}

export function deliverBrief(storyPath, opts = {}) {
  const absStory = resolve(storyPath);
  const story = JSON.parse(read(absStory));
  check(story);

  const look = opts.look || "swiss";
  const html = renderExecutiveBriefHtml(story, { look });
  const storyName = slugify(basename(dirname(absStory)) === "launch" ? story.title : basename(dirname(absStory)));
  const outPath = resolve(opts.out || join(REPO_ROOT, "build", storyName, "exec-brief.html"));

  fs.mkdirSync(dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, "utf8");

  let verification = null;
  if (opts.verify) {
    const lookObj = LOOKS[look] || LOOKS.swiss;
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
  const result = deliverBrief(opts.source, opts);
  console.log(`Executive Decision Brief written to ${result.outPath} (look: ${result.look})`);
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
