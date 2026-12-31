#!/usr/bin/env node
// StorySmith Studio — Offline Interactive Discovery Dossier Renderer (intake/render-dossier.mjs)
// Zero-dependency HTML generator consuming forensic-ledger.json + optional discovery-angles.json
// and emitting a self-contained, zero-external-URL StorySmith Look-Kit HTML Discovery Dossier.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..");

// Load StorySmith Look-Kit tokens cleanly under a "type": "commonjs" package.
const { LOOKS } = await import(
  `data:text/javascript;base64,${Buffer.from(
    fs.readFileSync(path.join(REPO_ROOT, "production/kit/look-kit.js"), "utf8"),
    "utf8",
  ).toString("base64")}`
);

export const VALID_LOOKS = ["editorial", "swiss", "obsidian", "studio"];

export function usageText() {
  return `Usage: node intake/render-dossier.mjs [options]

Compile a forensic-ledger.json (from intake/mine-corpus.mjs) and optional
discovery-angles.json into a self-contained, zero-external-URL offline
StorySmith Discovery Dossier HTML file featuring:
  01. Contradiction Radar (file:line provenance badges & status toggles)
  02. Orphan Claim Quarantine & Caveat Catcher (sources[].limit ready)
  03. Three Rival Story Spines with explicit Cut Lists & concept budgets
  04. Three Surgical Socratic Questions for the author

Options:
  --ledger <file.json>   Path to forensic-ledger.json (required unless --self-test)
  --angles <file.json>   Optional path to discovery-angles.json (3 rival spines + Socratic prompts)
  --out <file.html>      Output HTML path (default: <ledgerDir>/discovery-dossier.html)
  --look <theme>         Look-Kit theme: editorial | swiss | obsidian | studio (default: editorial)
  --self-test            Run deterministic offline self-test (valid HTML, 0 external URLs)
  -h, --help             Show this help message`;
}

export function parseArgs(argv) {
  const opts = {
    ledger: null,
    angles: null,
    out: null,
    look: "editorial",
    selfTest: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if (a === "--self-test") {
      opts.selfTest = true;
    } else if (a === "--ledger") {
      const val = argv[++i];
      if (!val || val.startsWith("--")) throw new Error("Missing value for --ledger");
      opts.ledger = val;
    } else if (a === "--angles") {
      const val = argv[++i];
      if (!val || val.startsWith("--")) throw new Error("Missing value for --angles");
      opts.angles = val;
    } else if (a === "--out" || a === "-o") {
      const val = argv[++i];
      if (!val || val.startsWith("--")) throw new Error(`Missing value for ${a}`);
      opts.out = val;
    } else if (a === "--look") {
      const val = argv[++i];
      if (!val || !VALID_LOOKS.includes(val)) {
        throw new Error(`Invalid --look "${val}". Expected one of: ${VALID_LOOKS.join(", ")}`);
      }
      opts.look = val;
    } else if (a.startsWith("-")) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!opts.ledger) {
      opts.ledger = a;
    } else {
      throw new Error(`Unexpected positional argument: ${a}`);
    }
  }
  return opts;
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function synthesizeDefaultAngles(ledger) {
  const folderName = path.basename(ledger.corpusDir || "Corpus");
  const priorityCaveats = (ledger.caveats || []).slice(0, 6).map((c, idx) => ({
    id: c.id || `cav_${idx + 1}`,
    locator: c.locator,
    label: String(c.kind || "caveat").replace(/_/g, " "),
    kind: c.kind || "explicit_caveat",
    text: c.excerpt,
    storySourceLimit: c.suggestedSourceLimit || c.excerpt,
  }));
  return {
    version: 1,
    corpusTitle: `${folderName} — Discovery Dossier`,
    subtitle: `Pre-Beat-1 forensic ledger across ${ledger.summary?.fileCount ?? 0} source files. Add --angles <discovery-angles.json> to populate 3 rival story spines and Socratic author prompts.`,
    contradictionResolutions: {},
    priorityCaveats,
    angles: [],
    socraticQuestions: [],
  };
}

export function renderDossierHtml(ledger, anglesData = null, opts = {}) {
  const lookName = VALID_LOOKS.includes(opts.look) ? opts.look : "editorial";
  const L = LOOKS[lookName] || LOOKS.editorial;
  const effectiveAngles = anglesData || synthesizeDefaultAngles(ledger);
  const s = ledger.summary || {
    fileCount: (ledger.files || []).length,
    assertionCount: (ledger.assertions || []).length,
    contradictionCount: (ledger.contradictions || []).length,
    csvMismatchCount: (ledger.csvMismatches || []).length,
    orphanClaimCount: (ledger.orphanClaims || []).length,
    caveatCount: (ledger.caveats || []).length,
  };
  const resolutions = effectiveAngles.contradictionResolutions || {};
  const priorityCaveats =
    effectiveAngles.priorityCaveats && effectiveAngles.priorityCaveats.length
      ? effectiveAngles.priorityCaveats
      : (ledger.caveats || []).slice(0, 6).map((c, idx) => ({
          id: c.id || `cav_${idx + 1}`,
          locator: c.locator,
          label: String(c.kind || "caveat").replace(/_/g, " "),
          kind: c.kind || "explicit_caveat",
          text: c.excerpt,
          storySourceLimit: c.suggestedSourceLimit || c.excerpt,
        }));
  const angles = effectiveAngles.angles || [];
  const questions = effectiveAngles.socraticQuestions || [];
  const defaultAngle = angles.find((a) => a.recommended) || angles[0] || null;

  const payload = {
    summary: s,
    files: ledger.files || [],
    contradictions: (ledger.contradictions || []).map((c) => ({
      ...c,
      resolution: resolutions[c.id] || {
        defaultStatus: "unresolved",
        groundTruth: c.mechanism,
        editorialAction: "Verify denominator and source authority before drafting Beat 1.",
      },
    })),
    csvMismatches: ledger.csvMismatches || [],
    orphanClaims: ledger.orphanClaims || [],
    priorityCaveats,
    rawCaveats: ledger.caveats || [],
    definitionDrifts: ledger.definitionDrifts || [],
    angles,
    socraticQuestions: questions,
    defaultAngleId: defaultAngle?.id || null,
  };

  return `<!doctype html>
<html lang="en" data-look="${esc(lookName)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(effectiveAngles.corpusTitle || "StorySmith Discovery Dossier")}</title>
<style>
  :root {
    --bg: ${L.bg};
    --surface: ${L.surface};
    --surface-strong: ${L.surfaceStrong};
    --surface-tint: ${L.surfaceTint};
    --ink: ${L.ink};
    --ink-muted: ${L.inkMuted};
    --ink-faint: ${L.inkFaint};
    --line: ${L.line};
    --line-strong: ${L.lineStrong};
    --accent: ${L.accent};
    --accent-soft: ${L.accentSoft};
    --accent-ink: ${L.accentInk};
    --ok: ${L.ok};
    --ok-soft: ${L.okSoft};
    --warn: ${L.warn};
    --warn-soft: ${L.warnSoft};
    --danger: ${L.danger};
    --danger-soft: ${L.dangerSoft};
    --font-display: ${L.fontDisplay};
    --font-body: ${L.fontBody};
    --font-mono: ${L.fontMono};
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: ${L.bgGradient};
    background-color: var(--bg);
    color: var(--ink);
    font-family: var(--font-body);
    font-size: 15px;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  .page {
    max-width: 1220px;
    margin: 0 auto;
    padding: 36px 28px 72px;
  }
  .masthead {
    border-top: 3px solid var(--ink);
    border-bottom: 1px solid var(--line-strong);
    padding: 18px 0 22px;
    margin-bottom: 26px;
  }
  .kicker-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-muted);
    margin-bottom: 10px;
  }
  .kicker-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: 600;
  }
  h1 {
    font-family: var(--font-display);
    font-weight: 600;
    font-size: clamp(28px, 3.6vw, 42px);
    letter-spacing: -0.022em;
    line-height: 1.12;
    margin: 0 0 8px;
  }
  .subtitle {
    margin: 0;
    color: var(--ink-muted);
    font-size: 16px;
    max-width: 820px;
  }
  .telemetry {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 10px;
    margin-bottom: 30px;
  }
  .stat {
    background: var(--surface);
    border: 1px solid var(--line);
    border-top: 2.5px solid var(--ink);
    padding: 12px 14px;
  }
  .stat.danger { border-top-color: var(--danger); }
  .stat.warn { border-top-color: var(--warn); }
  .stat.ok { border-top-color: var(--ok); }
  .stat-num {
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: 600;
    line-height: 1.05;
    margin-bottom: 3px;
  }
  .stat.danger .stat-num { color: var(--danger); }
  .stat.warn .stat-num { color: var(--warn); }
  .stat.ok .stat-num { color: var(--ok); }
  .stat-label {
    font-family: var(--font-mono);
    font-size: 10.5px;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }
  .section { margin-bottom: 38px; }
  .section-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    border-bottom: 1.5px solid var(--ink);
    padding-bottom: 8px;
    margin-bottom: 16px;
  }
  .section-title {
    font-family: var(--font-display);
    font-size: 23px;
    font-weight: 600;
    letter-spacing: -0.015em;
    margin: 0;
  }
  .section-num {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--accent);
    margin-right: 8px;
    letter-spacing: 0.06em;
  }
  .section-meta {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--ink-muted);
  }
  .badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.03em;
    border: 1px solid var(--line);
    background: var(--surface-strong);
    color: var(--ink);
    white-space: nowrap;
  }
  .badge.danger { background: var(--danger-soft); border-color: var(--danger); color: var(--danger); }
  .badge.ok { background: var(--ok-soft); border-color: var(--ok); color: var(--ok); }
  .badge.warn { background: var(--warn-soft); border-color: var(--warn); color: var(--warn); }
  .badge.secondary { background: var(--surface-tint); border-color: var(--line-strong); color: var(--ok); }
  .loc-badge {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 2px 6px;
    background: var(--surface-strong);
    border: 1px solid var(--line-strong);
    color: var(--ink);
  }
  .radar-list { display: grid; gap: 16px; }
  .conflict-card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-left: 4px solid var(--danger);
    padding: 16px 18px;
  }
  .conflict-card[data-status="verified"] { border-left-color: var(--ok); }
  .conflict-card[data-status="cut"] { border-left-color: var(--ink-faint); opacity: 0.86; }
  .conflict-top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
  }
  .conflict-title {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    margin: 0;
  }
  .status-pills { display: inline-flex; gap: 5px; }
  .status-btn {
    font-family: var(--font-mono);
    font-size: 10.5px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    padding: 4px 9px;
    border: 1px solid var(--line-strong);
    background: transparent;
    color: var(--ink-muted);
    cursor: pointer;
  }
  .status-btn.active[data-val="unresolved"] { background: var(--danger); border-color: var(--danger); color: #fff; }
  .status-btn.active[data-val="verified"] { background: var(--ok); border-color: var(--ok); color: #fff; }
  .status-btn.active[data-val="cut"] { background: var(--ink); border-color: var(--ink); color: var(--bg); }
  .vs-grid {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: 12px;
    align-items: stretch;
    margin-bottom: 12px;
  }
  .claim-box {
    background: var(--surface-tint);
    border: 1px solid var(--line);
    padding: 12px 14px;
  }
  .claim-box.side-a { border-top: 2px solid var(--danger); }
  .claim-box.side-b { border-top: 2px solid var(--ok); }
  .claim-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 7px;
  }
  .claim-val {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
    margin-right: 4px;
  }
  .side-a .claim-val { color: var(--danger); }
  .side-b .claim-val { color: var(--ok); }
  .claim-quote { margin: 0; font-size: 13.5px; color: var(--ink); }
  .vs-divider {
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
    padding: 0 2px;
  }
  .resolution-bar {
    background: var(--surface-strong);
    border-top: 1px solid var(--line);
    padding: 9px 12px;
    font-size: 13px;
    display: grid;
    gap: 4px;
  }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
  .panel {
    background: var(--surface);
    border: 1px solid var(--line);
    padding: 16px 18px;
  }
  .panel-title {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    margin: 0 0 12px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .item-stack { display: grid; gap: 12px; }
  .orphan-item {
    background: var(--danger-soft);
    border: 1px solid var(--line);
    border-left: 3px solid var(--danger);
    padding: 11px 13px;
  }
  .caveat-item {
    background: var(--warn-soft);
    border: 1px solid var(--line);
    border-left: 3px solid var(--warn);
    padding: 11px 13px;
  }
  .item-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
  }
  .item-quote { margin: 0 0 6px; font-size: 13.5px; font-weight: 500; }
  .item-sub { margin: 0; font-size: 12.5px; color: var(--ink-muted); }
  .code-chip {
    display: block;
    margin-top: 7px;
    padding: 6px 8px;
    background: var(--surface);
    border: 1px dashed var(--line-strong);
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--ink);
  }
  .spines-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
    margin-bottom: 18px;
  }
  .spine-card {
    background: var(--surface);
    border: 1.5px solid var(--line);
    padding: 16px 16px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .spine-card.selected {
    border-color: var(--accent);
    box-shadow: inset 0 3px 0 var(--accent);
  }
  .spine-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .spine-code {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: var(--accent);
  }
  .spine-title { font-family: var(--font-display); font-size: 21px; font-weight: 600; line-height: 1.18; margin: 0; }
  .spine-room { font-family: var(--font-mono); font-size: 11px; color: var(--ink-muted); }
  .spine-thesis { margin: 0; font-size: 13.5px; color: var(--ink); }
  .budget-row { display: flex; flex-direction: column; gap: 4px; }
  .budget-meta {
    display: flex;
    justify-content: space-between;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ok);
    font-weight: 600;
  }
  .budget-track { height: 6px; background: var(--surface-strong); border: 1px solid var(--line); overflow: hidden; }
  .budget-fill { height: 100%; background: var(--ok); }
  .beat-strip { display: grid; gap: 5px; border-top: 1px solid var(--line); padding-top: 9px; }
  .beat-strip-label {
    font-family: var(--font-mono);
    font-size: 10.5px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }
  .mini-beat {
    text-align: left;
    background: var(--surface-tint);
    border: 1px solid var(--line);
    padding: 6px 8px;
    cursor: pointer;
    font-family: var(--font-body);
    font-size: 12.5px;
    color: var(--ink);
  }
  .mini-beat:hover, .mini-beat.active { border-color: var(--ink); background: var(--surface-strong); }
  .mini-beat .b-head {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--accent);
    font-weight: 600;
    display: block;
  }
  .cuts-box {
    background: var(--surface-strong);
    border-left: 3px solid var(--ink-muted);
    padding: 9px 11px;
    font-size: 12.5px;
  }
  .cuts-box h4 {
    margin: 0 0 5px;
    font-family: var(--font-mono);
    font-size: 10.5px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink);
  }
  .cuts-box ul { margin: 0; padding-left: 16px; color: var(--ink-muted); }
  .cuts-box li { margin-bottom: 3px; }
  .lock-btn {
    margin-top: auto;
    width: 100%;
    padding: 9px 12px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    border: 1.5px solid var(--ink);
    background: transparent;
    color: var(--ink);
    cursor: pointer;
  }
  .spine-card.selected .lock-btn {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }
  .inspector {
    background: var(--surface);
    border: 1.5px solid var(--ink);
    padding: 16px 18px;
  }
  .inspector-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    border-bottom: 1px solid var(--line);
    padding-bottom: 10px;
    margin-bottom: 12px;
  }
  .inspector-grid { display: grid; grid-template-columns: 1.25fr 1fr; gap: 18px; }
  .beat-detail-list { display: grid; gap: 8px; }
  .beat-detail { border: 1px solid var(--line); background: var(--surface-tint); padding: 9px 12px; }
  .beat-detail.highlighted { border-color: var(--accent); }
  .beat-detail .bd-top {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--accent);
    margin-bottom: 4px;
  }
  .beat-detail .bd-spoken { margin: 0 0 4px; font-size: 13.5px; font-weight: 500; }
  .beat-detail .bd-visual { margin: 0; font-size: 12px; color: var(--ink-muted); }
  .contract-box {
    background: #1B1A17;
    color: #F4EFE6;
    padding: 14px;
    font-family: var(--font-mono);
    font-size: 11.5px;
    line-height: 1.5;
    overflow-x: auto;
  }
  .contract-box h4 {
    margin: 0 0 8px;
    font-size: 11px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #E79B88;
  }
  .contract-box ul { margin: 0 0 10px; padding-left: 16px; }
  .contract-box li { margin-bottom: 4px; }
  .socratic-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  .q-card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-top: 3px solid var(--ink);
    padding: 15px 16px;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
  .q-num { font-family: var(--font-mono); font-size: 11px; color: var(--accent); font-weight: 700; letter-spacing: 0.08em; }
  .q-title { font-family: var(--font-display); font-size: 18px; font-weight: 600; line-height: 1.24; margin: 0; }
  .q-why { margin: 0; font-size: 13px; color: var(--ink-muted); }
  .q-choices { display: grid; gap: 6px; margin-top: auto; }
  .q-choice {
    text-align: left;
    padding: 7px 9px;
    border: 1px solid var(--line-strong);
    background: var(--surface-tint);
    color: var(--ink);
    font-family: var(--font-body);
    font-size: 12.5px;
    cursor: pointer;
  }
  .q-choice.picked { background: var(--ok-soft); border-color: var(--ok); color: var(--ink); font-weight: 600; }
  .empty-state {
    background: var(--surface);
    border: 1px dashed var(--line-strong);
    padding: 16px 18px;
    color: var(--ink-muted);
    font-size: 13.5px;
  }
  details.raw-toggle { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 8px; font-size: 12.5px; }
  details.raw-toggle summary {
    cursor: pointer;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-muted);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .footer {
    margin-top: 40px;
    padding-top: 14px;
    border-top: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-muted);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
  }
  @media (max-width: 980px) {
    .telemetry { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .vs-grid, .two-col, .spines-grid, .inspector-grid, .socratic-grid { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<main class="page">
  <header class="masthead">
    <div class="kicker-row">
      <span class="kicker-pill">STORYSMITH DISCOVERY ENGINE</span>
      <span>PRE-BEAT-1 FORENSIC TRIAGE · 100% OFFLINE · ZERO EXTERNAL DEPENDENCIES</span>
    </div>
    <h1>${esc(effectiveAngles.corpusTitle || "StorySmith Discovery Dossier")}</h1>
    <p class="subtitle">${esc(effectiveAngles.subtitle || "")}</p>
  </header>

  <section class="telemetry" aria-label="Corpus forensic summary">
    <div class="stat">
      <div class="stat-num">${s.fileCount}</div>
      <div class="stat-label">Files Scanned</div>
    </div>
    <div class="stat">
      <div class="stat-num">${s.assertionCount}</div>
      <div class="stat-label">Numeric Claims Indexed</div>
    </div>
    <div class="stat danger">
      <div class="stat-num">${s.contradictionCount}</div>
      <div class="stat-label">Cross-Doc Contradictions</div>
    </div>
    <div class="stat danger">
      <div class="stat-num">${s.csvMismatchCount}</div>
      <div class="stat-label">CSV Ground-Truth Clashes</div>
    </div>
    <div class="stat warn">
      <div class="stat-num">${s.orphanClaimCount}</div>
      <div class="stat-label">Quarantined Orphans</div>
    </div>
    <div class="stat ok">
      <div class="stat-num">${priorityCaveats.length} / ${s.caveatCount}</div>
      <div class="stat-label">Core / Raw Caveats</div>
    </div>
  </section>

  <section class="section" id="contradiction-radar">
    <div class="section-head">
      <h2 class="section-title"><span class="section-num">01</span>Contradiction Radar</h2>
      <div class="section-meta" id="resolution-counter">Loading conflict status...</div>
    </div>
    <div class="radar-list" id="radar-list"></div>
  </section>

  <section class="section" id="orphan-and-caveats">
    <div class="section-head">
      <h2 class="section-title"><span class="section-num">02</span>Orphan Claim &amp; Caveat Catcher</h2>
      <div class="section-meta">Deterministic quarantine before Beat 1 · Ready for story.json sources[].limit</div>
    </div>
    <div class="two-col">
      <div class="panel">
        <h3 class="panel-title">
          <span>Unsupported Orphan Claims</span>
          <span class="badge danger">${(ledger.orphanClaims || []).length} QUARANTINED</span>
        </h3>
        <div class="item-stack" id="orphan-list"></div>
      </div>
      <div class="panel">
        <h3 class="panel-title">
          <span>Buried Caveats → sources[].limit</span>
          <span class="badge warn">${priorityCaveats.length} PRIORITY CAVEATS</span>
        </h3>
        <div class="item-stack" id="caveat-list"></div>
        <details class="raw-toggle">
          <summary>Inspect all ${(ledger.caveats || []).length} deterministic scanner caveat hits</summary>
          <ul id="raw-caveat-list" style="margin:8px 0 0;padding-left:18px;color:var(--ink-muted)"></ul>
        </details>
      </div>
    </div>
  </section>

  <section class="section" id="rival-spines">
    <div class="section-head">
      <h2 class="section-title"><span class="section-num">03</span>Three Rival Story Spines (No Kitchen-Sink Bloat)</h2>
      <div class="section-meta">Same corpus · One audience shift per spine · Explicit Cut List prevents FOMO</div>
    </div>
    <div class="spines-grid" id="spines-grid"></div>
    <div class="inspector" id="spine-inspector"></div>
  </section>

  <section class="section" id="socratic-questions">
    <div class="section-head">
      <h2 class="section-title"><span class="section-num">04</span>Three Surgical Socratic Questions for the Author</h2>
      <div class="section-meta">Minimum editorial decisions to lock Beat 1 — zero intake-form bloat</div>
    </div>
    <div class="socratic-grid" id="socratic-grid"></div>
  </section>

  <footer class="footer">
    <span>Generated by StorySmith Discovery Engine (intake/mine-corpus.mjs + intake/render-dossier.mjs)</span>
    <span>Look-Kit: ${esc(lookName)} · Zero network requests · Deterministic file:line provenance</span>
  </footer>
</main>

<script id="dossier-data" type="application/json">${safeJson(payload)}</script>
<script>
(function () {
  const DATA = JSON.parse(document.getElementById("dossier-data").textContent);

  const authLabel = (auth) => ({
    telemetry_data: "CSV TELEMETRY",
    reconciled_record: "FP&A / POSTMORTEM",
    field_record: "STANDUP / FIELD",
    draft_or_chat: "DRAFT / SLACK",
    stale_plan: "STALE ROADMAP",
    general_doc: "DOCUMENT",
  }[auth] || String(auth || "").toUpperCase());

  const authTone = (auth) =>
    auth === "telemetry_data" || auth === "reconciled_record"
      ? "ok"
      : auth === "field_record"
      ? "secondary"
      : "danger";

  const cleanQuote = (s) => String(s ?? "").replace(/\\*\\*/g, "").replace(/^[-*]\\s+/, "").trim();
  const escHtml = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const conflictStatus = {};
  for (const c of DATA.contradictions) {
    conflictStatus[c.id] = c.resolution?.defaultStatus || "unresolved";
  }
  let selectedAngleId = DATA.defaultAngleId || (DATA.angles[0] && DATA.angles[0].id) || null;
  let selectedBeatId = null;
  const pickedAnswers = {};
  for (const q of DATA.socraticQuestions) {
    pickedAnswers[q.id] = 0;
  }

  function scopedCaveatsForAngle(angle) {
    if (!angle || !Array.isArray(angle.beats) || !angle.beats.length) return DATA.priorityCaveats;
    const activeFiles = new Set();
    for (const b of angle.beats) {
      for (const src of b.sources || []) {
        activeFiles.add(String(src).split(":")[0]);
      }
    }
    const scoped = DATA.priorityCaveats.filter((c) => activeFiles.has(String(c.locator || "").split(":")[0]));
    return scoped.length ? scoped : DATA.priorityCaveats;
  }

  function renderContradictions() {
    const host = document.getElementById("radar-list");
    if (!DATA.contradictions.length) {
      host.innerHTML = '<div class="empty-state">No cross-document numeric contradictions detected in this corpus.</div>';
      document.getElementById("resolution-counter").textContent = "Resolution Status: 0 Conflicts";
      return;
    }
    host.innerHTML = DATA.contradictions
      .map((c) => {
        const st = conflictStatus[c.id];
        return \`
        <article class="conflict-card" data-id="\${escHtml(c.id)}" data-status="\${escHtml(st)}">
          <div class="conflict-top">
            <h3 class="conflict-title">\${escHtml(c.title)}</h3>
            <div class="status-pills" role="group" aria-label="Resolution status">
              \${["unresolved", "verified", "cut"]
                .map(
                  (v) =>
                    \`<button type="button" class="status-btn \${st === v ? "active" : ""}" data-cid="\${escHtml(c.id)}" data-val="\${v}">\${
                      v === "verified" ? "Verified Truth" : v === "cut" ? "Cut From Talk" : "Unresolved"
                    }</button>\`,
                )
                .join("")}
            </div>
          </div>
          <div class="vs-grid">
            <div class="claim-box side-a">
              <div class="claim-meta">
                <span class="claim-val">\${escHtml(c.claimA.raw)}</span>
                <span class="loc-badge">\${escHtml(c.claimA.locator)}</span>
                <span class="badge \${authTone(c.claimA.authority)}">\${escHtml(authLabel(c.claimA.authority))}</span>
              </div>
              <p class="claim-quote">"\${escHtml(cleanQuote(c.claimA.excerpt))}"</p>
            </div>
            <div class="vs-divider">VS</div>
            <div class="claim-box side-b">
              <div class="claim-meta">
                <span class="claim-val">\${escHtml(c.claimB.raw)}</span>
                <span class="loc-badge">\${escHtml(c.claimB.locator)}</span>
                <span class="badge \${authTone(c.claimB.authority)}">\${escHtml(authLabel(c.claimB.authority))}</span>
              </div>
              <p class="claim-quote">"\${escHtml(cleanQuote(c.claimB.excerpt))}"</p>
            </div>
          </div>
          <div class="resolution-bar">
            <div><strong>Verified Ground Truth:</strong> \${escHtml(c.resolution.groundTruth)}</div>
            <div><strong>Editorial Guardrail:</strong> \${escHtml(c.resolution.editorialAction)}</div>
          </div>
        </article>\`;
      })
      .join("");

    const verifiedCount = Object.values(conflictStatus).filter((v) => v === "verified").length;
    const cutCount = Object.values(conflictStatus).filter((v) => v === "cut").length;
    const total = DATA.contradictions.length;
    document.getElementById("resolution-counter").textContent =
      \`Resolution Status: \${verifiedCount} Verified · \${cutCount} Cut · \${total - verifiedCount - cutCount} Open (of \${total})\`;

    host.querySelectorAll(".status-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        conflictStatus[btn.dataset.cid] = btn.dataset.val;
        renderContradictions();
      });
    });
  }

  function renderOrphansAndCaveats() {
    document.getElementById("orphan-list").innerHTML = DATA.orphanClaims.length
      ? DATA.orphanClaims
          .map(
            (o) => \`
        <div class="orphan-item">
          <div class="item-head">
            <span class="loc-badge">\${escHtml(o.locator)}</span>
            <span class="badge danger">\${escHtml(o.claimRaw)}</span>
            <span class="badge">0 CORROBORATING SOURCES</span>
          </div>
          <p class="item-quote">"\${escHtml(o.excerpt)}"</p>
          <p class="item-sub"><strong>Forensic Check:</strong> \${escHtml(o.reason)}</p>
        </div>\`,
          )
          .join("")
      : '<div class="empty-state">No uncorroborated orphan claims flagged.</div>';

    document.getElementById("caveat-list").innerHTML = DATA.priorityCaveats.length
      ? DATA.priorityCaveats
          .map(
            (cav) => \`
        <div class="caveat-item">
          <div class="item-head">
            <span class="loc-badge">\${escHtml(cav.locator)}</span>
            <span class="badge warn">\${escHtml(cav.label)}</span>
          </div>
          <p class="item-quote">\${escHtml(cav.text)}</p>
          <code class="code-chip">sources[].limit → "\${escHtml(cav.storySourceLimit)}"</code>
        </div>\`,
          )
          .join("")
      : '<div class="empty-state">No buried methodological caveats detected.</div>';

    document.getElementById("raw-caveat-list").innerHTML = DATA.rawCaveats
      .map((c) => \`<li><code>\${escHtml(c.locator)}</code> [\${escHtml(c.kind)}]: \${escHtml(c.excerpt)}</li>\`)
      .join("");
  }

  function renderSpines() {
    const grid = document.getElementById("spines-grid");
    if (!DATA.angles.length) {
      grid.innerHTML =
        '<div class="empty-state" style="grid-column:1/-1">No rival spines supplied yet. Pass <code>--angles discovery-angles.json</code> (built with the <code>story-discovery</code> skill) to compare 3 distinct story spines, Cut Lists, and concept budgets here.</div>';
      document.getElementById("spine-inspector").style.display = "none";
      return;
    }
    document.getElementById("spine-inspector").style.display = "block";
    grid.innerHTML = DATA.angles
      .map((a) => {
        const isSel = a.id === selectedAngleId;
        const used = a.conceptBudget?.used ?? 0;
        const max = a.conceptBudget?.max || 6;
        const pct = Math.min(100, Math.round((used / max) * 100));
        return \`
        <article class="spine-card \${isSel ? "selected" : ""}" data-angle="\${escHtml(a.id)}">
          <div class="spine-top">
            <span class="spine-code">\${escHtml(a.code)}</span>
            \${a.recommended ? '<span class="badge ok">RECOMMENDED SPINE</span>' : '<span class="badge">RIVAL OPTION</span>'}
          </div>
          <h3 class="spine-title">\${escHtml(a.title)}</h3>
          <div class="spine-room">Room: \${escHtml(a.targetRoom)}</div>
          <p class="spine-thesis">\${escHtml(a.thesis)}</p>
          <div class="budget-row">
            <div class="budget-meta">
              <span>Concept Budget</span>
              <span>\${escHtml(a.conceptBudget?.label || (used + " / " + max + " concepts"))}</span>
            </div>
            <div class="budget-track"><div class="budget-fill" style="width:\${pct}%"></div></div>
          </div>
          <div class="beat-strip">
            <span class="beat-strip-label">Storyboard Preview</span>
            \${(a.beats || [])
              .map(
                (b, idx) => \`
              <button type="button" class="mini-beat \${isSel && selectedBeatId === b.id ? "active" : ""}" data-angle="\${escHtml(a.id)}" data-beat="\${escHtml(b.id)}">
                <span class="b-head">BEAT 0\${idx + 1} · \${escHtml(b.chapter)}</span>
                \${escHtml(b.spokenHook)}
              </button>\`,
              )
              .join("")}
          </div>
          <div class="cuts-box">
            <h4>What This Angle Cuts (Zero Kitchen-Sink Bloat)</h4>
            <ul>\${(a.cuts || []).map((c) => \`<li>\${escHtml(c)}</li>\`).join("")}</ul>
          </div>
          <button type="button" class="lock-btn" data-lock="\${escHtml(a.id)}">
            \${isSel ? "Selected Spine · Inspect Core Contract Below" : "Select & Preview This Spine"}
          </button>
        </article>\`;
      })
      .join("");

    grid.querySelectorAll("[data-lock]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedAngleId = btn.dataset.lock;
        selectedBeatId = null;
        renderSpines();
        renderInspector();
      });
    });

    grid.querySelectorAll(".mini-beat").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedAngleId = btn.dataset.angle;
        selectedBeatId = btn.dataset.beat;
        renderSpines();
        renderInspector();
      });
    });
  }

  function renderInspector() {
    const angle = DATA.angles.find((a) => a.id === selectedAngleId) || DATA.angles[0];
    if (!angle) return;
    const activeCaveats = scopedCaveatsForAngle(angle);
    const host = document.getElementById("spine-inspector");
    host.innerHTML = \`
      <div class="inspector-head">
        <div>
          <span class="badge ok">ACTIVE SPINE · \${escHtml(angle.code)}</span>
          <strong style="font-family:var(--font-display);font-size:20px;margin-left:8px">\${escHtml(angle.title)}</strong>
        </div>
        <span class="section-meta">Shift: \${escHtml(angle.audienceShift?.before || "")} → \${escHtml(angle.audienceShift?.after || "")}</span>
      </div>
      <div class="inspector-grid">
        <div class="beat-detail-list">
          \${(angle.beats || [])
            .map(
              (b, idx) => \`
            <div class="beat-detail \${selectedBeatId === b.id ? "highlighted" : ""}">
              <div class="bd-top">
                <span>BEAT 0\${idx + 1} — \${escHtml(b.chapter)}</span>
                <span>Sources: \${escHtml((b.sources || []).join(", "))}</span>
              </div>
              <p class="bd-spoken">"\${escHtml(b.spokenHook)}"</p>
              <p class="bd-visual"><strong>On screen:</strong> \${escHtml(b.visual)}</p>
            </div>\`,
            )
            .join("")}
        </div>
        <div class="contract-box">
          <h4>Compiled StorySmith coreContract Preview (Scoped to Active Sources)</h4>
          <div><strong>decision:</strong> \${escHtml(angle.closingDecision)}</div>
          <div style="margin-top:8px"><strong>lockedFacts (verified):</strong></div>
          <ul>\${(angle.lockedFactsPreview || []).map((f) => \`<li>\${escHtml(f)}</li>\`).join("")}</ul>
          <div><strong>caveats (active sources[].limit only):</strong></div>
          <ul>\${activeCaveats.map((c) => \`<li>[\${escHtml(c.locator)}] \${escHtml(c.storySourceLimit)}</li>\`).join("")}</ul>
          <div><strong>quarantinedOrphans (blocked):</strong></div>
          <ul>\${DATA.orphanClaims.map((o) => \`<li>BLOCKED \${escHtml(o.claimRaw)} (\${escHtml(o.locator)})</li>\`).join("")}</ul>
        </div>
      </div>
    \`;
  }

  function renderSocratic() {
    const grid = document.getElementById("socratic-grid");
    if (!DATA.socraticQuestions.length) {
      grid.innerHTML =
        '<div class="empty-state" style="grid-column:1/-1">Add up to 3 surgical Socratic author questions in <code>discovery-angles.json</code> to lock the room, trade-off, and caveat disclosure before Beat 1.</div>';
      return;
    }
    grid.innerHTML = DATA.socraticQuestions
      .map(
        (q) => \`
        <article class="q-card">
          <span class="q-num">QUESTION \${escHtml(q.number)}</span>
          <h3 class="q-title">\${escHtml(q.title)}</h3>
          <p class="q-why">\${escHtml(q.whyItMatters)}</p>
          <div class="q-choices">
            \${(q.choices || [])
              .map(
                (ch, idx) => \`
              <button type="button" class="q-choice \${pickedAnswers[q.id] === idx ? "picked" : ""}" data-qid="\${escHtml(q.id)}" data-idx="\${idx}">
                \${idx === 0 ? "★ " : ""}\${escHtml(typeof ch === "string" ? ch : ch.label)}
              </button>\`,
              )
              .join("")}
          </div>
        </article>\`,
      )
      .join("");

    grid.querySelectorAll(".q-choice").forEach((btn) => {
      btn.addEventListener("click", () => {
        pickedAnswers[btn.dataset.qid] = Number(btn.dataset.idx);
        const q = DATA.socraticQuestions.find((item) => item.id === btn.dataset.qid);
        const pickedChoice = q?.choices?.[Number(btn.dataset.idx)];
        const linkedAngle =
          (pickedChoice && typeof pickedChoice === "object" && pickedChoice.angleId) ||
          (q?.angleMap && q.angleMap[Number(btn.dataset.idx)]);
        if (linkedAngle && DATA.angles.some((a) => a.id === linkedAngle)) {
          selectedAngleId = linkedAngle;
          selectedBeatId = null;
          renderSpines();
          renderInspector();
        }
        renderSocratic();
      });
    });
  }

  renderContradictions();
  renderOrphansAndCaveats();
  renderSpines();
  renderInspector();
  renderSocratic();
})();
</script>
</body>
</html>
`;
}

export function buildSelfTestDossierData() {
  const ledger = {
    version: 1,
    kind: "storysmith-forensic-ledger",
    corpusDir: "/tmp/synthetic-review",
    summary: {
      fileCount: 4,
      csvTableCount: 1,
      assertionCount: 18,
      contradictionCount: 1,
      csvMismatchCount: 1,
      orphanClaimCount: 1,
      caveatCount: 2,
      definitionDriftCount: 1,
    },
    files: [
      { file: "01-draft.md", authority: "draft_or_chat" },
      { file: "02-metrics.csv", authority: "telemetry_data" },
      { file: "03-ops.txt", authority: "field_record" },
      { file: "04-interviews.md", authority: "field_record" },
    ],
    contradictions: [
      {
        id: "contradiction_speed_latency",
        topic: "speed_latency",
        title: "Headline Speed (50%) vs. Blended Reality (15.2%)",
        severity: "high",
        claimA: {
          locator: "01-draft.md:3",
          file: "01-draft.md",
          authority: "draft_or_chat",
          raw: "50%",
          value: 50,
          excerpt: "Scheduling redesign delivered 50% faster wait time across all clinic visits.",
        },
        claimB: {
          locator: "03-ops.txt:2",
          file: "03-ops.txt",
          authority: "field_record",
          raw: "15.2%",
          value: 15.2,
          excerpt: "50% was only on express refills; overall median wait improved 15.2%.",
        },
        corroboratingLocators: ["02-metrics.csv:5 (CSV overall)"],
        mechanism: "Segment-as-overall cherry-picking.",
      },
    ],
    csvMismatches: [
      {
        id: "csv_mis_1",
        kind: "segment_cherry_pick",
        severity: "high",
        claimLocator: "01-draft.md:3",
        csvLocator: "02-metrics.csv:5",
        summary: "01-draft.md:3 cites 50% which matches express_refill only; overall is -15.2%.",
      },
    ],
    orphanClaims: [
      {
        id: "orphan_1",
        locator: "01-draft.md:4",
        claimRaw: "$3.5M",
        topic: "Competitive Lead & Pipeline Upsell",
        excerpt: "Unlocks $3.5M in guaranteed referrals.",
        reason: "Zero corroboration in CSV telemetry or ops transcripts.",
      },
    ],
    caveats: [
      {
        id: "cav_1",
        locator: "02-metrics.csv:1",
        kind: "traffic_skew",
        excerpt: "Small sample n = 12 urgent visits during flu week caused seasonal skew.",
        suggestedSourceLimit: "Includes flu-week seasonal skew across n = 12 urgent visits.",
      },
      {
        id: "cav_2",
        locator: "04-interviews.md:3",
        kind: "sample_size",
        excerpt: "Qualitative feedback covers n = 7 outpatient nurses only.",
        suggestedSourceLimit: "Qualitative feedback limited to n = 7 outpatient nurses.",
      },
    ],
    definitionDrifts: [],
  };

  const angles = {
    version: 1,
    corpusTitle: "Clinic Scheduling Review — Discovery Dossier",
    subtitle: "Offline pre-Beat-1 forensic dossier with 3 rival spines and 3 surgical Socratic questions",
    contradictionResolutions: {
      contradiction_speed_latency: {
        defaultStatus: "verified",
        groundTruth: "15.2% overall median improvement (02-metrics.csv:5); 50% applies to express refills only (20% share).",
        editorialAction: "Retire the 50% all-visits claim; retain a 4-word spoken qualifier ('express refills only').",
      },
    },
    priorityCaveats: [
      {
        id: "cav_1",
        locator: "02-metrics.csv:1",
        label: "Seasonal Flu Skew",
        text: "Small sample n = 12 urgent visits during flu week caused seasonal skew.",
        storySourceLimit: "Includes flu-week seasonal skew across n = 12 urgent visits.",
      },
      {
        id: "cav_2",
        locator: "04-interviews.md:3",
        label: "Small Nurse Sample",
        text: "Qualitative feedback covers n = 7 outpatient nurses only.",
        storySourceLimit: "Qualitative feedback limited to n = 7 outpatient nurses.",
      },
    ],
    angles: [
      {
        id: "angle-a",
        code: "ANGLE A",
        title: "The Intake Queue Bottleneck",
        recommended: true,
        targetRoom: "Clinic Operations Leadership",
        conceptBudget: { used: 4, max: 6, label: "4 / 6 concepts (within budget)" },
        audienceShift: { before: "Thinks wait time dropped 50%.", after: "Focuses on the 80% primary-care queue." },
        thesis: "Fix primary-care triage (80% of visits) instead of tuning express refills further.",
        closingDecision: "Approve a 2-week primary-care triage pilot.",
        cuts: ["Guaranteed $3.5M referral orphan claim", "Nurse morale qualitative deep dive"],
        beats: [
          {
            id: "b1",
            chapter: "The Split",
            spokenHook: "The draft headline says 50% faster — express refills only; overall wait dropped 15.2%.",
            visual: "Split bar: 50% express vs 15.2% overall.",
            sources: ["01-draft.md:3", "02-metrics.csv:5"],
          },
        ],
        lockedFactsPreview: ["15.2% overall median wait reduction", "50% express refills only (20% of visits)"],
      },
      {
        id: "angle-b",
        code: "ANGLE B",
        title: "Front-Desk Handoff Friction",
        recommended: false,
        targetRoom: "Nursing & Patient Experience",
        conceptBudget: { used: 4, max: 6, label: "4 / 6 concepts (within budget)" },
        audienceShift: { before: "Sees scheduling as an IT win.", after: "Sees silent handoff delays at check-in." },
        thesis: "Eliminate manual re-entry at check-in before expanding self-service kiosks.",
        closingDecision: "Fund the 1-week intake form sync.",
        cuts: ["Express-refill telemetry breakdown", "Referral revenue projections"],
        beats: [
          {
            id: "b1",
            chapter: "At the Desk",
            spokenHook: "Seven outpatient nurses flagged the same manual re-entry loop.",
            visual: "Handoff friction timeline.",
            sources: ["04-interviews.md:3"],
          },
        ],
        lockedFactsPreview: ["n = 7 outpatient nurses interviewed"],
      },
      {
        id: "angle-c",
        code: "ANGLE C",
        title: "Seasonal Capacity Guardrail",
        recommended: false,
        targetRoom: "Executive Budget Committee",
        conceptBudget: { used: 3, max: 6, label: "3 / 6 concepts (within budget)" },
        audienceShift: { before: "Expects immediate referral upside.", after: "Funds capacity buffer before peak flu week." },
        thesis: "Retire unverified referral projections and reserve surge capacity for flu week.",
        closingDecision: "Approve the Q1 surge-staffing reserve.",
        cuts: ["Express-refill micro-optimizations", "Outpatient nurse script details"],
        beats: [
          {
            id: "b1",
            chapter: "The Honest Baseline",
            spokenHook: "Retire the unbacked $3.5M referral line and plan around our 15.2% verified baseline.",
            visual: "Verified baseline vs quarantined projection.",
            sources: ["02-metrics.csv:1", "02-metrics.csv:5"],
          },
        ],
        lockedFactsPreview: ["15.2% verified baseline", "Quarantined $3.5M orphan projection"],
      },
    ],
    socraticQuestions: [
      {
        id: "q1",
        number: "01",
        title: "Which decision owns Monday's 3-minute slot?",
        whyItMatters: "Locks one room and moves the other two spines into follow-up talks.",
        angleMap: ["angle-a", "angle-b", "angle-c"],
        choices: ["Ops triage pilot (Angle A)", "Nursing handoff fix (Angle B)", "Flu-week capacity reserve (Angle C)"],
      },
      {
        id: "q2",
        number: "02",
        title: "Can Ops confirm the 2-week pilot avoids agency overtime?",
        whyItMatters: "Prevents an open finance objection during Q&A.",
        choices: ["Yes — staffed within existing clinic hours", "No — add a capped overtime ceiling"],
      },
      {
        id: "q3",
        number: "03",
        title: "Keep the flu-week caveat in Beat 2 or in the written pre-read?",
        whyItMatters: "Matches caveat disclosure to the selected spine's active sources.",
        choices: ["Name flu-week skew in one 5-word clause aloud", "Hold for written pre-read if non-urgent"],
      },
    ],
  };

  return { ledger, angles };
}

export function runSelfTest() {
  const { ledger, angles } = buildSelfTestDossierData();
  const html = renderDossierHtml(ledger, angles, { look: "editorial" });
  assert.ok(html.startsWith("<!doctype html>"), "Output must be valid HTML5 document");
  assert.ok(!/https?:\/\//i.test(html), "Discovery Dossier HTML must contain ZERO external URLs");
  assert.ok(html.includes("Contradiction Radar"), "Must render Contradiction Radar section");
  assert.ok(html.includes("01-draft.md:3"), "Must preserve exact file:line provenance badges");
  assert.ok(html.includes("sources[].limit"), "Must render Caveat Catcher sources[].limit section");
  assert.ok(html.includes("Three Rival Story Spines"), "Must render 3 Rival Story Spines section");
  assert.ok(html.includes("Three Surgical Socratic Questions"), "Must render 3 Socratic Questions section");

  // Verify ledger-only fallback (no --angles file supplied) also emits valid zero-URL HTML
  const fallbackHtml = renderDossierHtml(ledger, null, { look: "swiss" });
  assert.ok(!/https?:\/\//i.test(fallbackHtml), "Fallback dossier HTML must contain ZERO external URLs");
  assert.ok(fallbackHtml.includes('data-look="swiss"'), "Must apply requested Look-Kit theme");

  // Verify file write round-trip in temp directory
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "storysmith-dossier-test-"));
  try {
    const outFile = path.join(tmpDir, "discovery-dossier.html");
    fs.writeFileSync(outFile, html, "utf8");
    assert.ok(fs.statSync(outFile).size > 4000, "Written dossier HTML should be non-trivial");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return [
    "PASS Test 1: Discovery Dossier HTML renders Contradiction Radar, Orphans/Caveats, 3 Rival Spines, and 3 Socratic Questions with 0 external URLs",
    "PASS Test 2: Ledger-only fallback (without --angles) renders cleanly in alternate Look-Kit theme with 0 external URLs",
  ];
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(usageText());
      process.exit(0);
    }
    if (opts.selfTest) {
      const res = runSelfTest();
      for (const line of res) console.log(line);
      process.exit(0);
    }
    if (!opts.ledger) {
      console.error("Error: missing --ledger <forensic-ledger.json>. Run --help for usage.");
      process.exit(1);
    }

    const ledgerPath = path.resolve(opts.ledger);
    const ledger = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
    const angles = opts.angles ? JSON.parse(fs.readFileSync(path.resolve(opts.angles), "utf8")) : null;
    const outPath = opts.out
      ? path.resolve(opts.out)
      : path.join(path.dirname(ledgerPath), "discovery-dossier.html");

    const html = renderDossierHtml(ledger, angles, { look: opts.look });
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, "utf8");
    console.log(`Wrote Discovery Dossier HTML: ${outPath} (${Buffer.byteLength(html, "utf8")} bytes)`);
  } catch (err) {
    console.error(`render-dossier error: ${err.message}`);
    process.exit(1);
  }
}
