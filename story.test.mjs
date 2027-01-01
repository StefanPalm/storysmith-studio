import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  check,
  rehearse,
  checkShortFilm,
} from "./skills/story-architecture/scripts/check.mjs";
import {
  auditCoherence,
  extractCoreContract,
  checkArtifactContract,
  checkInteractiveHonesty,
} from "./skills/story-architecture/scripts/check-coherence.mjs";
import {
  auditDataBinding,
  auditDatasetIntegrity,
  runSelfTest as runDataBindingSelfTest,
} from "./skills/story-architecture/scripts/check-data-binding.mjs";
import {
  auditCausality,
  formatCausalityReport,
  inferSpineMode,
  recommendSpine,
  runSelfTest as runCausalitySelfTest,
} from "./skills/story-architecture/scripts/check-causality.mjs";
import {
  parseArgs as parseRenderCanvasArgs,
  buildPageUrl,
  selectSheetTimestamps,
  buildFfmpegArgs,
  renderContactSheetHtml,
  resolveCinemaTimeline,
  resolveColorScript,
  DEFAULT_MOTION_PRESET,
  VALID_MOTION_PRESETS,
} from "./production/kit/render-canvas.mjs";
import {
  SHOT_SCALES,
  VALID_SCALES,
  MIN_MICRO_LABEL_PX,
  analyzePacing,
  classifyShotScale,
  parseArgs as parseShotGrammarArgs,
  buildSelfTestFixtures as buildShotGrammarFixtures,
  runSelfTest as runShotGrammarSelfTest,
} from "./production/kit/shot-grammar.mjs";
import {
  TRANSITION_SPECS,
  LOUDNORM_SPEC,
  compileCinemaTimeline,
  generateWebVtt,
  renderHeartbeatHtml,
  parseArgs as parseCinemaCutArgs,
  buildSelfTestPlan as buildCinemaCutSelfTestPlan,
  runSelfTest as runCinemaCutSelfTest,
} from "./production/kit/cinema-cut.mjs";
import {
  CALM_NARRATION_LIMITS,
  MOVEMENTS,
  MA_SILENCE_LIMITS,
  ROOM_TONE_FLOOR_DBFS,
  DEFAULT_MA_BUDGET,
  compileJoHaKyuTimeline,
  auditMaSilence,
  auditMaBudget,
  auditVariety,
  auditNarrationPacing,
  parseArgs as parseJoHaKyuArgs,
  buildSelfTestStory as buildJoHaKyuSelfTestStory,
  runSelfTest as runJoHaKyuSelfTest,
} from "./production/kit/johakyu-pacing.mjs";
import {
  scanCorpus,
  formatLedgerMarkdown,
  parseArgs as parseMineCorpusArgs,
  runSelfTest as runMineCorpusSelfTest,
} from "./intake/mine-corpus.mjs";
import {
  renderDossierHtml,
  buildSelfTestDossierData,
  parseArgs as parseRenderDossierArgs,
  runSelfTest as runRenderDossierSelfTest,
} from "./intake/render-dossier.mjs";
import {
  parseArgs as parseDeliverAudioArgs,
  buildChapterMetadata,
  buildShowNotes,
  inferDefaultCues,
} from "./delivery/deliver-audio.mjs";
import {
  parseArgs as parseDeliverBriefArgs,
  renderExecutiveBriefHtml,
} from "./delivery/deliver-brief.mjs";
import {
  parseArgs as parseDeliverScrollyArgs,
  renderScrollyHtml,
} from "./delivery/deliver-scrolly.mjs";
import {
  evaluateModel,
  normalizeInteractiveModel,
  evaluateFormula,
} from "./delivery/sensitivity-engine.mjs";
import {
  parseArgs as parseDeliverLiveArgs,
  renderLiveStageHtml,
  deliverLive,
} from "./delivery/deliver-live.mjs";
import {
  parseArgs as parseTransmuteArgs,
  resolveRooms,
  transmute,
} from "./delivery/transmute.mjs";
import {
  forgeTheme,
  auditTheme,
  applyBeatColorScript as applyThemeBeatColorScript,
  buildHostileStressSuite,
  runStressTests,
  parseArgs as parseThemeForgeArgs,
} from "./production/kit/theme-forge.mjs";
import {
  INTENSITY_PRESETS,
  MIN_CRISIS_RESOLUTION_HUE_DEG,
  resolveIntensity,
  compileColorScript,
  checkCrisisResolutionSeparation,
  parseArgs as parseColorScriptArgs,
  runSelfTest as runColorScriptSelfTest,
} from "./production/kit/color-script.mjs";
import {
  parseArgs as parseRedteamArgs,
  validateSimulation,
  checkSplitChannelDefense,
  computeRoomMetrics,
  compareSimulations,
  checkZeroBloat,
  renderRedteamReportHtml,
} from "./field/redteam-report.mjs";
import { execFileSync, spawnSync } from "node:child_process";
const read = (path) => fs.readFileSync(path, "utf8");
const sample = () => JSON.parse(read("launch/calls/story.json"));
test("Three calls is a valid rehearsal draft", () => {
  const s = sample();
  assert(check(s) <= s.targetSeconds);
  assert(!s.approved);
  assert(rehearse(s).includes("Nora"));
});
test("reject broken references and invalid timing", () => {
  for (const mutate of [
    (s) => s.beats.reverse(),
    (s) => (s.beats[0].sources = ["unknown"]),
    (s) => (s.choice = "missing"),
    (s) => (s.beats[1].id = s.beats[0].id),
    (s) => (s.beats[0].pause = -1),
  ]) {
    const s = sample();
    mutate(s);
    assert.throws(() => check(s));
  }
});
test("independent evidence may move, shared directions appear once", () => {
  const s = sample();
  s.beats[1].dependsOn = [];
  s.beats[1].visual = s.beats[0].visual;
  s.beats[1].chapter = s.beats[0].chapter;
  [s.beats[0], s.beats[1]] = [s.beats[1], s.beats[0]];
  const md = rehearse(s);
  assert.equal(md.split(s.beats[0].visual).length, 2);
  assert.equal(md.split("### " + s.beats[0].chapter).length, 2);
});

import { coach } from "./skills/story-architecture/scripts/coach.mjs";
test("coach ties the challenge to actual words and preserves the chosen route", () => {
  const s = sample(),
    b = s.beats[1];
  const r = {
    pivot: b.id,
    quote: b.spoken,
    objection: "Who pays?",
    response: "Name the cost.",
    craft: "Wait.",
    switch: "Use a demo if available.",
    question: "Who decides?",
  };
  const md = coach(s, r);
  assert(md.includes("Recommended · " + s.choice));
  for (const x of s.routes) assert(md.includes(x.tradeoff));
  assert(md.includes(r.objection));
  assert.throws(
    () => coach(s, { ...r, quote: "invented passage" }),
    /changed or moved/,
  );
  assert.throws(() => coach(s, { ...r, objection: "  " }), /objection/);
  b.spoken = "Rewritten.";
  assert.throws(() => coach(s, r), /changed or moved/);
});

import { recall } from "./skills/storysmith/memory/recall.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("recall isolates corrections, supports retirement and forgets deleted records", (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "storysmith-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "projects", "one");
  fs.mkdirSync(dir, { recursive: true });
  const item = {
    id: "local",
    kind: "decision",
    origin: "Speaker correction",
    use: "Private example",
    principle: "Keep local",
    avoid: "Sharing",
  };
  const file = join(dir, "memory.json");
  const save = (rows) => fs.writeFileSync(file, JSON.stringify(rows));
  save([item]);
  const personal = join(root, "projects", "speaker.json");
  fs.writeFileSync(
    personal,
    JSON.stringify([{ ...item, kind: "preference", id: "style" }]),
  );
  assert(recall(root, "one").some((x) => x.scope === "project"));
  for (const id of [undefined, "two"]) {
    const rows = recall(root, id);
    assert(rows.some((x) => x.id === "style"));
    assert(!rows.some((x) => x.scope === "project"));
  }
  assert.throws(() => recall(root, "../one"));
  save([{ ...item, status: "retired" }]);
  assert(!recall(root, "one").some((x) => x.id === "local"));
  assert(recall(root, "one", true).some((x) => x.id === "local"));
  save([]);
  assert(!recall(root, "one", true).some((x) => x.id === "local"));
  save([item, item]);
  assert.throws(() => recall(root, "one"), /duplicate/);
  save([{ ...item, avoid: "" }]);
  assert.throws(() => recall(root, "one"), /Invalid/);
});
import { checkPlan, report } from "./field/evaluate.mjs";
const trial = {
  intent: "Intent",
  question: "What changed?",
  observation: "Prior reaction",
  hypothesis: "Hypothesis",
  change: "Change",
  risk: "Risk",
  decision: "Retest",
  setup: { id: "call0", quote: "three calls" },
  payoff: { id: "call3", quote: "call again" },
};
test("setup and payoff are tied to the words", () => {
  checkPlan(trial, sample());
  assert.throws(
    () => checkPlan({ ...trial, setup: trial.payoff }, sample()),
    /precede/,
  );
});
test("evaluation separates prompted feedback and refuses mixed evidence", () => {
  const plan = trial;
  const films = ["c", "d"].map((key) => ({ key, title: key }));
  const first = {
    version: 1,
    probe: plan.question,
    session: "example",
    entries: [
      { cut: "d", step: 1, answers: ["A detail", "A guess", ""], playOrder: 1 },
    ],
  };
  const md = report(plan, films, [first]);
  assert(md.includes("No responses collected for this cut."));
  assert(md.indexOf("A detail") < md.indexOf("A guess"));
  assert.throws(() => report(plan, films, [first, first]), /Repeated/);
  assert.throws(
    () => report(plan, films, [{ ...first, probe: "Other prompt" }]),
    /Wrong trial/,
  );
  first.entries[0].answers[2] = "Impossible";
  assert.throws(() => report(plan, films, [first]), /Invalid response/);
  first.entries[0].cut = "other";
  assert.throws(() => report(plan, films, [first]), /Unknown/);
});

test("explanation is optional and requires a complete, grounded comparison", () => {
  const older = sample();
  delete older.why;
  check(older);
  for (const mutate of [
    (s) => (s.why = null),
    (s) => (s.why.original.beat = "missing"),
    (s) => (s.why.alternative.beat = "missing"),
    (s) => (s.why.alternative.line = " "),
    (s) => delete s.why.limit,
  ]) {
    const s = sample();
    mutate(s);
    assert.throws(() => check(s), /why/);
  }
});

test("offered lines need a label and must differ from the original and each other", () => {
  const plain = sample();
  for (const b of plain.beats) delete b.options;
  check(plain);
  for (const mutate of [
    (b) => (b.options = []),
    (b) => delete b.options[0].label,
    (b) => (b.options[0].spoken = " "),
    (b) => (b.options[0].spoken = b.spoken + " "),
    (b) => (b.options[1].spoken = b.options[0].spoken),
    (b) =>
      (b.options = [1, 2, 3, 4].map((n) => ({
        label: "Way " + n,
        spoken: "Line " + n,
      }))),
  ]) {
    const s = sample();
    mutate(s.beats[0]);
    assert.throws(() => check(s), /option/i);
  }
});

test("look-kit exports all four looks with offline tokens and markup", async () => {
  const src = read("production/kit/look-kit.js");
  const {
    LOOKS,
    getLook,
    lookCSS,
    applyLook,
    stageShell,
    grainSVG,
    gridSVG,
    drawCanvasAtmosphere,
  } = await import(
    `data:text/javascript;base64,${Buffer.from(src, "utf8").toString("base64")}`
  );

  const expectedIds = ["editorial", "obsidian", "studio", "swiss"];
  assert.deepEqual(Object.keys(LOOKS).sort(), expectedIds);
  assert.equal(typeof applyLook, "function");
  assert.equal(typeof drawCanvasAtmosphere, "function");
  assert.throws(() => getLook("missing"), /Unknown look/);

  const requiredTokens = [
    "name",
    "mode",
    "bg",
    "bgGradient",
    "surface",
    "ink",
    "inkMuted",
    "line",
    "accent",
    "secondary",
    "danger",
    "warn",
    "ok",
    "fontDisplay",
    "fontBody",
    "fontMono",
  ];
  const assertOffline = (markup) => {
    const withoutXmlns = markup.replaceAll('xmlns="http://www.w3.org/2000/svg"', "");
    assert(
      !/https?:\/\/|@import|<link\b/i.test(withoutXmlns),
      "Unexpected external URL or CDN reference",
    );
  };

  const grain = grainSVG("test-grain");
  assert(
    grain.includes("<svg") &&
      grain.includes('id="test-grain"') &&
      grain.includes("feTurbulence"),
  );
  assertOffline(grain);

  for (const id of expectedIds) {
    const look = getLook(id);
    for (const token of requiredTokens) {
      assert.equal(typeof look[token], "string");
      assert(look[token].trim().length > 0, `${id}.${token} must be non-empty`);
    }
    const css = lookCSS(look);
    assert(
      css.includes("--lk-bg:") &&
        css.includes("--lk-accent:") &&
        css.includes("--lk-font-display:"),
    );
    assertOffline(css);

    const grid = gridSVG(look);
    if (look.showGrid) {
      assert(grid.includes("<svg") && grid.includes("<line"));
      assertOffline(grid);
    } else {
      assert.equal(grid, "");
    }

    const shell = stageShell(look, {
      kicker: "01 / OPENING",
      content: '<h1 class="lk-display">Clear signal</h1>',
    });
    assert(shell.includes('class="lk-stage"'));
    assert(shell.includes('class="lk-kicker"') && shell.includes("01 / OPENING"));
    assert(shell.includes("Clear signal"));
    assert(shell.includes(`lk-grain-${id}`));
    assertOffline(shell);
  }
});

test("coherence linter catches cross-modal defects and passes clean stories", () => {
  // 1. Clean control: repository sample story + visuals.js passes cleanly
  const callsStory = sample();
  const callsVisuals = read("launch/calls/visuals.js");
  const cleanCalls = auditCoherence(callsStory, { visualsCode: callsVisuals });
  assert.equal(cleanCalls.ok, true);
  assert.equal(cleanCalls.errorCount, 0);
  assert.equal(cleanCalls.warningCount, 0);

  // Helper for compact synthetic stories
  const syntheticStory = (beats, extra = {}) => ({
    version: 1,
    approved: false,
    title: "Support queue review",
    audience: "Operations leads",
    before: "Queue speed alone measures quality.",
    after: "Track repeat tickets alongside speed.",
    resistance: "Fast triage still matters.",
    success: "Team pilots repeat-ticket checks.",
    targetSeconds: 20,
    choice: "main",
    reason: "Start with concrete queue numbers.",
    routes: [
      {
        id: "main",
        opening: "Start with queue numbers.",
        turn: "Show repeat rate.",
        close: "Propose a weekly check.",
        tradeoff: "Single-week sample only.",
      },
    ],
    sources: [
      {
        id: "q1",
        locator: "Weekly queue log, week 12",
        evidence: "22.3% of tickets reopened within 48 hours; 68.4% came from code KPI-7.",
        limit: "Covers only Tier 1 support tickets.",
      },
    ],
    open: ["Confirm whether Tier 2 shows the same pattern."],
    beats,
    ...extra,
  });

  // 2. Clean empirical control (valid spoken approximations + matching visuals)
  const cleanEmpirical = syntheticStory([
    {
      id: "b1",
      chapter: "Baseline",
      cue: "Nearly seventy percent",
      spoken: "Last week, roughly twenty-two percent of tickets reopened, and nearly seventy percent came from KPI-7.",
      visual: "22.3% reopened · 68.4% KPI-7",
      delivery: "Steady.",
      effect: "Establish baseline.",
      pause: 1,
      sources: ["q1"],
      dependsOn: [],
    },
    {
      id: "b2",
      chapter: "Two questions",
      cue: "Ask two questions",
      spoken: "That leaves us with two questions. Which queue do we audit first? And who owns the Friday check?",
      visual: "Two questions: 01 Queue, 02 Owner",
      delivery: "Open.",
      effect: "Invite ownership.",
      pause: 1,
      sources: [],
      dependsOn: ["b1"],
    },
  ]);
  const cleanEmpiricalVisuals = `function illustrate(ctx, beat) {
    if (beat.id === "b1") {
      ctx.fillText("22.3% reopened", 100, 100);
      ctx.fillText("68.4% KPI-7", 100, 160);
    } else {
      ctx.fillText("Two questions", 100, 100);
      ctx.fillText("01 · First queue?", 100, 160);
      ctx.fillText("02 · Friday owner?", 100, 220);
    }
  }`;
  const cleanEmpRes = auditCoherence(cleanEmpirical, { visualsCode: cleanEmpiricalVisuals });
  assert.equal(cleanEmpRes.ok, true);
  assert.equal(cleanEmpRes.errorCount, 0);

  // 3. Cardinality contradiction ("One question" asking two)
  const cardStory = syntheticStory([
    {
      id: "b1",
      chapter: "One question for the team",
      cue: "One question",
      spoken: "I will leave you with one question. Which queue should we audit first—and who should lead the weekly review?",
      visual: "One question with two cards",
      delivery: "Pause.",
      effect: "Prompt discussion.",
      pause: 1,
      sources: [],
      dependsOn: [],
    },
  ], { targetSeconds: 10 });
  const cardVisuals = `function illustrate(ctx) {
    ctx.fillText("One question", 100, 80);
    ctx.fillText("01 · Which queue?", 100, 140);
    ctx.fillText("02 · Who leads?", 100, 200);
  }`;
  const cardRes = auditCoherence(cardStory, { visualsCode: cardVisuals });
  assert.equal(cardRes.ok, false);
  assert(cardRes.findings.some((f) => f.rule === "cardinality-contradiction" && f.severity === "error"));

  // 4. Spoken vs. visual numeric drift (70% spoken vs 60% visual)
  const driftStory = syntheticStory([
    {
      id: "b1",
      chapter: "Share of repeats",
      cue: "Seventy percent",
      spoken: "Roughly seventy percent of reopened tickets came from one routing rule.",
      visual: "60% routing rule",
      delivery: "Clear.",
      effect: "Show concentration.",
      pause: 1,
      sources: [],
      dependsOn: [],
    },
  ], { targetSeconds: 8 });
  const driftVisuals = `function illustrate(ctx) { ctx.fillText("60% from one routing rule", 100, 100); }`;
  const driftRes = auditCoherence(driftStory, { visualsCode: driftVisuals });
  assert.equal(driftRes.ok, false);
  assert(driftRes.findings.some((f) => f.rule === "spoken-visual-number-drift" && f.severity === "error"));

  // 5. Verbatim script-on-slide violation
  const verbStory = syntheticStory([
    {
      id: "b1",
      chapter: "Core takeaway",
      cue: "Do not dump prose",
      spoken: "Every time an alert fires twice without context our on-call engineer loses ten focused minutes.",
      visual: "Verbatim sentence on slide",
      delivery: "Even.",
      effect: "Highlight cost.",
      pause: 1,
      sources: [],
      dependsOn: [],
    },
  ], { targetSeconds: 9 });
  const verbVisuals = `function illustrate(ctx) {
    ctx.fillText("Every time an alert fires twice without context our on-call engineer loses ten focused minutes.", 60, 120);
  }`;
  const verbRes = auditCoherence(verbStory, { visualsCode: verbVisuals });
  assert.equal(verbRes.ok, false);
  assert(verbRes.findings.some((f) => f.rule === "verbatim-script-on-slide" && f.severity === "error"));

  // 6. Premature reveal (b1 visual leaks b2's 68.4% and KPI-7)
  const premStory = syntheticStory([
    {
      id: "b1",
      chapter: "Setup",
      cue: "Reopens look scattered",
      spoken: "At first glance, our reopened tickets looked randomly scattered across every queue.",
      visual: "Scattered tickets",
      delivery: "Calm.",
      effect: "Build tension.",
      pause: 1,
      sources: [],
      dependsOn: [],
    },
    {
      id: "b2",
      chapter: "Reveal",
      cue: "Concentration in KPI-7",
      spoken: "In reality, nearly seventy percent of them clustered inside KPI-7.",
      visual: "68.4% in KPI-7",
      delivery: "Land the turn.",
      effect: "Reveal concentration.",
      pause: 1,
      sources: ["q1"],
      dependsOn: ["b1"],
    },
  ], { targetSeconds: 14 });
  const premVisuals = `function illustrate(ctx, beat) {
    if (beat.id === "b1") {
      ctx.fillText("68.4% in KPI-7", 100, 100);
    } else {
      ctx.fillText("68.4% in KPI-7", 100, 100);
    }
  }`;
  const premRes = auditCoherence(premStory, { visualsCode: premVisuals });
  assert.equal(premRes.ok, false);
  assert(premRes.findings.filter((f) => f.rule === "premature-reveal" && f.beatId === "b1").length >= 2);

  // 7. Broken lineAt() animation cue on an option
  const cueStory = syntheticStory([
    {
      id: "b1",
      chapter: "Guardrail",
      cue: "Read-only assistant",
      spoken: "What if our first assistant never touched a live ticket? It only drafts a morning digest.",
      visual: "Read-only badge",
      delivery: "Curious.",
      effect: "Lower resistance.",
      pause: 1,
      sources: [],
      dependsOn: [],
      options: [
        {
          label: "Shorter",
          spoken: "What if our first assistant never edited a customer record? It only writes a brief.",
        },
      ],
    },
  ], { targetSeconds: 10 });
  const cueVisuals = `function illustrate(ctx, beat, clock, t) {
    const lineAt = (re, fb) => {
      const m = clock.lines.find((l) => re.test(l.text));
      return m ? m.at : fb;
    };
    const trigger = lineAt(/live ticket/i, 0.2);
    if (t >= trigger) ctx.fillText("READ-ONLY DIGEST", 120, 120);
  }`;
  const cueRes = auditCoherence(cueStory, { visualsCode: cueVisuals });
  assert.equal(cueRes.ok, false);
  assert(cueRes.findings.some((f) => f.rule === "option-vs-visual-breakage" && f.severity === "error"));

  // 8. check.mjs --coherence CLI flag works end-to-end without breaking default CLI
  const out = execFileSync(
    process.execPath,
    ["skills/story-architecture/scripts/check.mjs", "launch/calls/story.json", "--coherence"],
    { encoding: "utf8" },
  );
  assert(out.includes("Structure valid."));
  assert(out.includes("[PASS] Three calls"));
});

test("preflight doctor emits valid JSON capability tier report with zero dependencies", () => {
  const raw = execFileSync(
    process.execPath,
    ["scripts/storysmith-doctor.mjs", "--json"],
    { encoding: "utf8" },
  );
  const report = JSON.parse(raw);
  assert.equal(typeof report.platform, "string");
  assert.equal(typeof report.repoRoot, "string");
  assert.equal(typeof report.elapsedMs, "number");
  assert(Number.isInteger(report.currentTier) && report.currentTier >= 0 && report.currentTier <= 3);
  assert.equal(typeof report.canPptx, "boolean");
  assert.equal(typeof report.canFastMp4, "boolean");
  assert(Array.isArray(report.checks) && report.checks.length >= 7);
  for (const id of ["node", "node_modules", "chrome", "ffmpeg", "uv", "kokoro", "os_tts"]) {
    const chk = report.checks.find((c) => c.id === id);
    assert(chk, `Missing doctor check: ${id}`);
    assert.equal(typeof chk.ok, "boolean");
  }
  assert(Array.isArray(report.tiers) && report.tiers.length === 3);
  assert(Array.isArray(report.fixes));

  // Verify --require-tier gating with simulated Tier 0 environment
  assert.throws(() => {
    execFileSync(
      process.execPath,
      ["scripts/storysmith-doctor.mjs", "--json", "--require-tier", "1"],
      {
        encoding: "utf8",
        env: { ...process.env, STORYSMITH_DOCTOR_CHROME: "none" },
      },
    );
  });
});

test("short-film check preset validates word budget, deliberate pauses, and zero slide chrome", (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "storysmith-shortfilm-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const makeShortFilm = (beats, targetSeconds = 75) => ({
    version: 1,
    approved: false,
    title: "The quiet threshold",
    audience: "Product and engineering leads",
    before: "Faster shipping always means more alerts.",
    after: "One deliberate handoff check cuts repeat incidents.",
    resistance: "We cannot add another review gate.",
    success: "Teams adopt the sixty-second pre-deploy check.",
    targetSeconds,
    choice: "film",
    reason: "Open inside the single visual world and pause before the turn.",
    routes: [
      {
        id: "film",
        opening: "Start with the silent signal board.",
        turn: "Pause, then reveal the single root trigger.",
        close: "Return to the quiet board at rest.",
        tradeoff: "Leaves architecture details for live follow-up.",
      },
    ],
    sources: [
      {
        id: "log1",
        locator: "Quarterly incident summary",
        evidence: "Sixty-two percent of repeat pages traced to one missing handoff check.",
        limit: "Covers primary service tier only.",
      },
    ],
    open: ["Confirm closing callback timing with narration."],
    beats,
  });

  // 1. Clean Short Film Mode fixture (~115 words, deliberate pause at turn and close, zero slide chrome)
  const cleanFilm = makeShortFilm([
    {
      id: "open",
      chapter: "Opening",
      cue: "Quiet board starts pulsing",
      spoken:
        "Every Tuesday morning at nine, the operations board looks calm until a single amber ring begins to pulse across the dark glass. Within three minutes, four engineers drop deep work to trace a page that nobody remembers shipping.",
      visual: "Single dark obsidian field with one slowly breathing amber ring.",
      delivery: "Calm and measured.",
      effect: "Draw the viewer into the continuous visual world.",
      pause: 0.4,
      sources: [],
      dependsOn: [],
    },
    {
      id: "turn",
      chapter: "The turn",
      cue: "Hold before revealing the handoff gap",
      spoken:
        "For months we blamed deployment speed and added thicker dashboards to watch the noise. Then we traced sixty-two percent of repeat pages back to one sixty-second handoff step that was silently skipped during shift changes.",
      visual: "Amber rings dissolve into one crisp horizontal seam splitting open at the handoff line.",
      delivery: "Drop pace before naming the handoff step.",
      effect: "Land the central reveal after silence.",
      pause: 1.1,
      sources: ["log1"],
      dependsOn: ["open"],
    },
    {
      id: "close",
      chapter: "Callback",
      cue: "Board settles back to calm",
      spoken:
        "One shared check before handoff closed the seam without slowing a single release. Now Tuesday mornings stay quiet.",
      visual: "The seam closes cleanly and the single obsidian ring returns to steady stillness.",
      delivery: "Warm and unhurried.",
      effect: "Resolve with an opening-frame visual callback.",
      pause: 1.2,
      sources: ["log1"],
      dependsOn: ["turn"],
    },
  ]);

  const cleanResult = checkShortFilm(cleanFilm);
  assert.equal(cleanResult.ok, true);
  assert.equal(cleanResult.errorCount, 0);
  assert.equal(cleanResult.warningCount, 0);
  assert(cleanResult.wordCount >= 90 && cleanResult.wordCount <= 170);

  const cleanPath = join(root, "clean.json");
  fs.writeFileSync(cleanPath, JSON.stringify(cleanFilm));
  const cliOut = execFileSync(
    process.execPath,
    ["skills/story-architecture/scripts/check.mjs", cleanPath, "--mode", "short-film"],
    { encoding: "utf8" },
  );
  assert(cliOut.includes("Structure valid."));
  assert(cliOut.includes("[PASS] The quiet threshold"));

  // 2. Overloaded (>185 words), missing deliberate pause (<0.8s), and slide chrome tokens fail
  const longBeatText = Array(195).fill("signal").join(" ") + ".";
  const badFilm = makeShortFilm([
    {
      id: "b1",
      chapter: "Setup",
      cue: "Overloaded beat",
      spoken: longBeatText,
      visual: "01 / 06 Slide 1: • First metric - second item",
      delivery: "Rushed.",
      effect: "Demonstrate violations.",
      pause: 0.3,
      sources: [],
      dependsOn: [],
    },
  ]);
  const badResult = checkShortFilm(badFilm);
  assert.equal(badResult.ok, false);
  assert(badResult.findings.some((f) => f.rule === "short-film-word-budget" && f.severity === "error"));
  assert(badResult.findings.some((f) => f.rule === "short-film-deliberate-pause" && f.severity === "error"));
  assert(
    badResult.findings.filter((f) => f.rule === "short-film-slide-chrome" && f.severity === "error").length >= 3,
  );

  const badPath = join(root, "bad.json");
  fs.writeFileSync(badPath, JSON.stringify(badFilm));
  assert.throws(() => {
    execFileSync(
      process.execPath,
      ["skills/story-architecture/scripts/check.mjs", badPath, "--mode", "short-film"],
      { encoding: "utf8", stdio: "pipe" },
    );
  });

  // 3. Warning range (<90 words) passes without --strict, fails with --strict
  const shortWarnFilm = makeShortFilm([
    {
      id: "only",
      chapter: "Brief",
      cue: "Very short cut",
      spoken: "A short calm breath opens the scene and closes it cleanly.",
      visual: "Single quiet horizon line fading into stillness.",
      delivery: "Quiet.",
      effect: "Test low word-count warning.",
      pause: 1.0,
      sources: [],
      dependsOn: [],
    },
  ]);
  const warnRes = checkShortFilm(shortWarnFilm);
  assert.equal(warnRes.ok, true);
  assert.equal(warnRes.warningCount, 1);
  const warnPath = join(root, "warn.json");
  fs.writeFileSync(warnPath, JSON.stringify(shortWarnFilm));
  assert.throws(() => {
    execFileSync(
      process.execPath,
      ["skills/story-architecture/scripts/check.mjs", warnPath, "--mode", "short-film", "--strict"],
      { encoding: "utf8", stdio: "pipe" },
    );
  });
});

test("render-canvas CLI help and encoding/sheet helpers enforce Short Film Mode contracts", () => {
  const helpOut = execFileSync(
    process.execPath,
    ["production/kit/render-canvas.mjs", "--help"],
    { encoding: "utf8" },
  );
  assert(helpOut.includes("window.renderFrame(t)"));
  assert(helpOut.includes("yuv420p"));
  assert(helpOut.includes("--sheet"));

  const parsed = parseRenderCanvasArgs([
    "film.html",
    "--duration",
    "77",
    "--fps",
    "30",
    "--audio",
    "mix.wav",
    "--out",
    "build/film.mp4",
    "--sheet",
    "build/sheet.jpg",
  ]);
  assert.equal(parsed.html, "film.html");
  assert.equal(parsed.duration, 77);
  assert.equal(parsed.fps, 30);
  assert.equal(parsed.width, 1920);
  assert.equal(parsed.height, 1080);
  assert.equal(parsed.crf, 20);
  assert.equal(parsed.sheetCount, 12);

  const times = selectSheetTimestamps(77, 12);
  assert.equal(times.length, 12);
  assert(times[0] > 0 && times.at(-1) < 77);

  const ff = buildFfmpegArgs({
    width: 1920,
    height: 1080,
    fps: 30,
    crf: 20,
    captureMode: "raw",
    audio: "mix.wav",
    duration: 77,
    out: "build/film.mp4",
  });
  const joined = ff.join(" ");
  assert(joined.includes("-vf format=yuv420p"));
  assert(joined.includes("-color_range tv"));
  assert(joined.includes("-crf 20"));
  assert(joined.includes("-c:a aac -ac 2"));
  assert(!joined.includes("drawtext"));

  const html = renderContactSheetHtml({
    title: "Quiet Threshold",
    duration: 77,
    fps: 30,
    tiles: [{ label: "0:03.2", frame: 96, dataUrl: "data:image/png;base64,AA==" }],
  });
  assert(html.includes("<canvas id=\"sheet\"></canvas>"));
  assert(html.includes("window.sheetDataUrl"));
  assert(!html.includes("drawtext"));
});

test("render-canvas parseArgs supports --capture fast, --sheets-only, --aspect presets, and --size override", () => {
  const helpOut = execFileSync(
    process.execPath,
    ["production/kit/render-canvas.mjs", "--help"],
    { encoding: "utf8" },
  );
  assert(helpOut.includes("fast"));
  assert(helpOut.includes("--sheets-only"));
  assert(helpOut.includes("--aspect"));

  const fastVertical = parseRenderCanvasArgs([
    "film.html",
    "--capture",
    "fast",
    "--sheets-only",
    "--aspect",
    "9:16",
    "--sheet",
    "build/sheet-9x16.jpg",
  ]);
  assert.equal(fastVertical.capture, "fast");
  assert.equal(fastVertical.sheetsOnly, true);
  assert.equal(fastVertical.aspect, "9:16");
  assert.equal(fastVertical.width, 1080);
  assert.equal(fastVertical.height, 1920);

  const square = parseRenderCanvasArgs([
    "film.html",
    "--aspect",
    "1:1",
    "--out",
    "build/square.mp4",
  ]);
  assert.equal(square.aspect, "1:1");
  assert.equal(square.width, 1080);
  assert.equal(square.height, 1080);
  assert.equal(square.sheetsOnly, false);

  const sizeAfterAspect = parseRenderCanvasArgs([
    "film.html",
    "--aspect",
    "9:16",
    "--size",
    "720x1280",
  ]);
  assert.equal(sizeAfterAspect.aspect, "9:16");
  assert.equal(sizeAfterAspect.width, 720);
  assert.equal(sizeAfterAspect.height, 1280);

  const sizeBeforeAspect = parseRenderCanvasArgs([
    "film.html",
    "--size",
    "720x1280",
    "--aspect",
    "9:16",
  ]);
  assert.equal(sizeBeforeAspect.aspect, "9:16");
  assert.equal(sizeBeforeAspect.width, 720);
  assert.equal(sizeBeforeAspect.height, 1280);

  assert.throws(
    () => parseRenderCanvasArgs(["film.html", "--aspect", "4:3"]),
    /--aspect/,
  );

  const fastFf = buildFfmpegArgs({
    width: 1080,
    height: 1920,
    fps: 30,
    crf: 20,
    captureMode: "fast",
    out: "build/fast.mp4",
  });
  const fastJoined = fastFf.join(" ");
  assert(fastJoined.includes("-f image2pipe -vcodec mjpeg"));
  assert(fastJoined.includes("-vf format=yuv420p"));

  assert.equal(
    buildPageUrl("http://127.0.0.1:4123", "dir/film.html", "9:16"),
    "http://127.0.0.1:4123/film.html?aspect=9%3A16",
  );
  assert.equal(
    buildPageUrl("http://127.0.0.1:4123", "dir/film.html?aspect=1:1&look=swiss", "9:16"),
    "http://127.0.0.1:4123/film.html?aspect=1%3A1&look=swiss",
  );
});

test("coreContract helpers verify locked facts, catch numeric drift, and lock sources[].limit caveats", () => {
  const contractStory = {
    title: "The 6:14 Cliff",
    coreContract: {
      version: 1,
      storyId: "cliff-demo",
      semanticColors: {
        solar: { meaning: "Midday solar", dark: "#F59E0B", light: "#C86D05" },
        cliff: { meaning: "Evening ramp deficit", dark: "#FB5642", light: "#C83226" },
      },
      lockedFacts: [
        { id: "solar_proposal", value: 380, unit: "USD_M", display: "$380M", beatId: "b1" },
        { id: "solar_drop", value: 78, unit: "percent", display: "78%", beatId: "b2" },
        { id: "ramp_window", value: 48, unit: "minutes", display: "48 min", beatId: "b2" },
      ],
    },
    sources: [
      {
        id: "s1",
        locator: "Spring SCADA Audit",
        evidence: "Solar falls 78% in 48 minutes.",
        limit: "Measured across top 15 spring shoulder intervals; excludes winter cloudy peaks.",
      },
    ],
    beats: [
      {
        id: "b1",
        spoken: "The capital plan proposes $380M for more midday panels.",
        sources: ["s1"],
      },
      {
        id: "b2",
        spoken: "At dusk solar drops 78% in 48 minutes.",
        sources: ["s1"],
      },
    ],
  };

  const contract = extractCoreContract(contractStory);
  assert.equal(contract.lockedFacts.length, 3);
  assert.equal(contract.caveats.length, 1);
  assert.equal(contract.caveats[0].sourceId, "s1");
  assert.equal(contract.semanticColors.solar.light, "#C86D05");

  // 1. Passing executive brief with all locked facts, caveat preserved, and matching light colors
  const cleanBrief = `
    <style>:root { --solar: #C86D05; --cliff: #C83226; }</style>
    <article>
      <h1>Reallocate the $380M solar expansion</h1>
      <p>At dusk, solar output drops 78% over 48 minutes.</p>
      <footer>Scope caveat: measured across the top 15 spring shoulder intervals and excludes winter cloudy peaks.</footer>
    </article>
  `;
  const cleanRes = checkArtifactContract(contractStory, cleanBrief, {
    artifactName: "exec-brief.html",
    paletteMode: "light",
    strict: true,
  });
  assert.equal(cleanRes.ok, true);
  assert.equal(cleanRes.errorCount, 0);
  assert.equal(cleanRes.warningCount, 0);
  assert.equal(cleanRes.matchedFacts, 3);
  assert.equal(cleanRes.matchedCaveats, 1);
  assert.equal(cleanRes.matchedColors, 2);

  // 2. Drifted locked fact ($380M -> $340M, 78% -> 62%) caught as contract-fact-drift errors
  const driftedBrief = `
    <p>Reallocate the $340M solar expansion. At dusk solar drops 62% in 48 minutes.</p>
    <p>Caveat: top 15 spring shoulder intervals; excludes winter cloudy peaks.</p>
  `;
  const driftRes = checkArtifactContract(contractStory, driftedBrief, {
    artifactName: "drifted-brief.md",
  });
  assert.equal(driftRes.ok, false);
  const driftFindings = driftRes.findings.filter((f) => f.rule === "contract-fact-drift");
  assert.equal(driftFindings.length, 2);

  // 3. Dropped sources[].limit caveat flagged as warn in non-strict and error in strict mode
  const noCaveatBrief = `
    <p>Reallocate the $380M solar expansion. At dusk solar falls 78% in 48 minutes.</p>
  `;
  const warnRes = checkArtifactContract(contractStory, noCaveatBrief, {
    artifactName: "no-caveat.md",
    strict: false,
  });
  assert.equal(warnRes.ok, true);
  assert.equal(warnRes.warningCount, 1);
  assert(warnRes.findings.some((f) => f.rule === "contract-caveat-dropped" && f.severity === "warn"));

  const strictRes = checkArtifactContract(contractStory, noCaveatBrief, {
    artifactName: "no-caveat.md",
    strict: true,
  });
  assert.equal(strictRes.ok, false);
  assert.equal(strictRes.errorCount, 1);
  assert(strictRes.findings.some((f) => f.rule === "contract-caveat-dropped" && f.severity === "error"));

  // 4. Auto-extraction fallback when story.coreContract is omitted
  const plainStory = {
    title: "Queue audit",
    sources: [
      {
        id: "q1",
        locator: "Weekly queue log",
        evidence: "22.3% reopened from KPI-7.",
        limit: "Covers Tier 1 support tickets only.",
      },
    ],
    beats: [
      {
        id: "b1",
        spoken: "Last week 22.3% of tickets reopened under KPI-7.",
        sources: ["q1"],
      },
    ],
  };
  const inferred = extractCoreContract(plainStory);
  assert(inferred.lockedFacts.some((f) => f.unit === "percent" && f.value === 22.3));
  assert(inferred.lockedFacts.some((f) => f.unit === "code" && f.value === "KPI-7"));
  assert.equal(inferred.caveats.length, 1);
  const inferredCheck = checkArtifactContract(
    plainStory,
    "Summary: 22.3% of tickets reopened under KPI-7. Scope: Tier 1 support tickets only.",
    { strict: true },
  );
  assert.equal(inferredCheck.ok, true);
});

// ---------------------------------------------------------------------------
// Layer 2: Cinematic Data Choreography (story-charts.js) & Data-Binding Guard
// ---------------------------------------------------------------------------

function makeMockCanvas2D() {
  const ops = [];
  const fonts = [];
  const texts = [];
  const gradient = { addColorStop() {} };
  let currentFont = "";
  const ctx = {
    get font() {
      return currentFont;
    },
    set font(v) {
      currentFont = String(v);
      fonts.push(currentFont);
    },
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    globalAlpha: 1,
    textAlign: "left",
    textBaseline: "alphabetic",
    save() {
      ops.push("save");
    },
    restore() {
      ops.push("restore");
    },
    beginPath() {
      ops.push("beginPath");
    },
    closePath() {
      ops.push("closePath");
    },
    moveTo(x, y) {
      ops.push(`M:${Math.round(x)},${Math.round(y)}`);
    },
    lineTo(x, y) {
      ops.push(`L:${Math.round(x)},${Math.round(y)}`);
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      ops.push(`Q:${Math.round(cpx)},${Math.round(cpy)},${Math.round(x)},${Math.round(y)}`);
    },
    arc(x, y, r) {
      ops.push(`A:${Math.round(x)},${Math.round(y)},${Math.round(r)}`);
    },
    arcTo(x1, y1, x2, y2, r) {
      ops.push(`AT:${Math.round(x1)},${Math.round(y1)},${Math.round(x2)},${Math.round(y2)},${Math.round(r)}`);
    },
    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
      ops.push(`B:${Math.round(cp1x)},${Math.round(cp1y)},${Math.round(cp2x)},${Math.round(cp2y)},${Math.round(x)},${Math.round(y)}`);
    },
    translate(x, y) {
      ops.push(`TR:${Math.round(x)},${Math.round(y)}`);
    },
    scale(x, y) {
      ops.push(`SC:${Math.round(x * 100)},${Math.round(y * 100)}`);
    },
    rotate(a) {
      ops.push(`RO:${Math.round(a * 100)}`);
    },
    clearRect(x, y, w, h) {
      ops.push(`CR:${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`);
    },
    rect(x, y, w, h) {
      ops.push(`R:${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`);
    },
    clip() {
      ops.push("clip");
    },
    fill() {
      ops.push("fill");
    },
    stroke() {
      ops.push("stroke");
    },
    fillRect(x, y, w, h) {
      ops.push(`FR:${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`);
    },
    strokeRect(x, y, w, h) {
      ops.push(`SR:${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`);
    },
    fillText(t, x, y) {
      const s = String(t);
      texts.push(s);
      ops.push(`T:${s}@${Math.round(x)},${Math.round(y)}`);
    },
    measureText(t) {
      const m = /(\d+(?:\.\d+)?)px/.exec(currentFont);
      const px = m ? Number(m[1]) : 24;
      return { width: String(t).length * px * 0.58 };
    },
    setLineDash(arr) {
      ops.push(`D:${arr.join(",")}`);
    },
    createLinearGradient() {
      return gradient;
    },
    createRadialGradient() {
      return gradient;
    },
    drawImage() {
      ops.push("drawImage");
    },
  };
  return { ctx, ops, fonts, texts };
}

function makeSampleChartData() {
  return {
    units: { latency: "ms" },
    services: [
      { id: "edge", name: "edge-api", junP50: 42, sepP50: 40, junP99: 155, sepP99: 1860, spotlight: true },
      { id: "billing", name: "billing", junP50: 56, sepP50: 53, junP99: 192, sepP99: 181 },
      { id: "search", name: "search", junP50: 48, sepP50: 46, junP99: 168, sepP99: 161 },
      { id: "media", name: "media", junP50: 64, sepP50: 62, junP99: 215, sepP99: 205 },
    ],
    traces: {
      outlier: {
        traceId: "TR-9042",
        totalMs: 1860,
        lockWaitMs: 1412,
        dbQueryMs: 448,
        queuedWorkers: 18,
      },
      cloudCount: 120,
    },
    timeline: [
      { week: 1, label: "W1", p99: 155 },
      { week: 4, label: "W4", p99: 420 },
      { week: 8, label: "W8", p99: 1860 },
      { week: 10, label: "W10", p99: 148 },
      { week: 12, label: "W12", p99: 148 },
    ],
    counterfactual: {
      splitIndex: 2,
      timeoutThresholdMs: 2000,
      reclaimedHoursPerQuarter: 312,
      months: [
        { label: "JUL", actual: 420, unpatched: 420, bandLow: 420, bandHigh: 420 },
        { label: "AUG", actual: 1120, unpatched: 1120, bandLow: 1120, bandHigh: 1120 },
        { label: "SEP", actual: 1860, unpatched: 1860, bandLow: 1860, bandHigh: 1860 },
        { label: "OCT", actual: 148, unpatched: 2240, bandLow: 2050, bandHigh: 2490 },
        { label: "DEC", actual: 146, unpatched: 3020, bandLow: 2740, bandHigh: 3420 },
      ],
    },
    summary: {
      fleetMeanP50DeltaPct: 4.0,
      spotlightSepP99Ms: 1860,
      postFixP99Ms: 148,
      peakDropPct: 92.04,
      reclaimedHoursPerQuarter: 312,
    },
  };
}

test("story-charts.js exports 5 offline primitives, integrates all 4 looks, enforces legibility floor, and draws deterministically", async () => {
  const lookSrc = read("production/kit/look-kit.js");
  const chartSrc = read("production/kit/story-charts.js");
  assert(!/https?:\/\//i.test(chartSrc), "story-charts.js must be 100% offline with zero remote URLs");

  const lookKit = await import(
    "data:text/javascript;base64," + Buffer.from(lookSrc, "utf8").toString("base64")
  );
  const charts = await import(
    "data:text/javascript;base64," + Buffer.from(chartSrc, "utf8").toString("base64")
  );

  const primitiveNames = [
    "morphBars",
    "slopeShift",
    "zoomOutlier",
    "annotatedTimeline",
    "counterfactualSplit",
  ];
  for (const name of primitiveNames) {
    assert.equal(typeof charts[name], "function", `missing primitive export: ${name}`);
    assert.equal(charts.PRIMITIVES[name], charts[name]);
    assert(charts.PRIMITIVE_META.some((m) => m.id === name && m.label));
  }
  assert(charts.LEGIBILITY.MIN_META_PX >= 24);
  assert(charts.LEGIBILITY.MIN_LABEL_PX >= 28);

  // parseCSV helper
  const rows = charts.parseCSV("service,p99\nedge-api,1860\nbilling,181\n");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].service, "edge-api");
  assert.equal(rows[0].p99, 1860);

  const sampleData = makeSampleChartData();
  const lookNames = ["obsidian", "editorial", "swiss", "studio"];

  for (const lookId of lookNames) {
    const look = lookKit.LOOKS[lookId];
    assert(look, `missing look ${lookId}`);
    const resolved = charts.resolveLook(look);
    assert(resolved.accent);
    assert(resolved.ink);
    assert(resolved.sem.warn);

    for (const name of primitiveNames) {
      const a = makeMockCanvas2D();
      const b = makeMockCanvas2D();
      charts[name](a.ctx, look, sampleData, { progress: 0.85, timeSec: 4.5 });
      charts[name](b.ctx, look, sampleData, { progress: 0.85, timeSec: 4.5 });

      assert(a.ops.length > 20, `${name} (${lookId}) should draw meaningful primitives`);
      assert.deepEqual(a.ops, b.ops, `${name} (${lookId}) must draw deterministically`);

      // Every ctx.font call must respect the >= 24px 1/3-scale legibility floor
      for (const f of a.fonts) {
        const m = /(\d+(?:\.\d+)?)px/.exec(f);
        assert(m, `font spec missing px size: ${f}`);
        assert(
          Number(m[1]) >= charts.LEGIBILITY.MIN_META_PX,
          `${name} (${lookId}) violated legibility floor with font "${f}"`,
        );
      }
    }
  }

  // Targeted visual lesson assertions
  const slopeRec = makeMockCanvas2D();
  charts.slopeShift(slopeRec.ctx, lookKit.LOOKS.editorial, sampleData, { progress: 0.9 });
  assert(slopeRec.texts.some((t) => t.includes("SCALE BREAK")), "slopeShift should draw dual-band SCALE BREAK");

  const zoomRec = makeMockCanvas2D();
  charts.zoomOutlier(zoomRec.ctx, lookKit.LOOKS.obsidian, sampleData, { progress: 0.92 });
  assert(zoomRec.texts.some((t) => t.includes("LOCK")), "zoomOutlier should draw LOCK barrier");
  assert(zoomRec.texts.some((t) => t.includes("TR-9042")), "zoomOutlier should label outlier trace ID");

  const timelineRec = makeMockCanvas2D();
  charts.annotatedTimeline(timelineRec.ctx, lookKit.LOOKS.swiss, sampleData, { progress: 1.0 });
  assert(timelineRec.texts.some((t) => t.includes("W12")), "annotatedTimeline must render final W12 milestone at progress=1");

  const cfRec = makeMockCanvas2D();
  charts.counterfactualSplit(cfRec.ctx, lookKit.LOOKS.studio, sampleData, { progress: 0.95 });
  assert(cfRec.texts.some((t) => t.includes("312")), "counterfactualSplit should display reclaimed hours");
  assert(cfRec.texts.some((t) => t.includes("TIMEOUT")), "counterfactualSplit should mark timeout cliff");
});

test("check-data-binding.mjs passes 6-case adversarial self-test and validates generic rollups", () => {
  const res = runDataBindingSelfTest();
  assert.equal(res.ok, true);
  assert.equal(res.cases.length, 6);
  for (const c of res.cases) {
    assert.equal(c.actualOk, c.expectedOk, `self-test case failed: ${c.name} (${c.detail})`);
  }
  const unitCase = res.cases.find((c) => c.name.includes("unit mismatch"));
  assert(unitCase && unitCase.detail.includes("Unit mismatch"), `expected explicit Unit mismatch diagnostic, got: ${unitCase?.detail}`);

  // Generic rollups audit catches tampered aggregate
  const cleanGeneric = {
    metrics: [{ v: 10 }, { v: 20 }, { v: 30 }],
    summary: { total: 60, avg: 20 },
    rollups: [
      { source: "metrics", field: "v", op: "sum", path: "summary.total" },
      { source: "metrics", field: "v", op: "mean", path: "summary.avg" },
    ],
    bindings: [{ id: "total", path: "summary.total", unit: "count", tolerance: 0 }],
  };
  assert.equal(auditDatasetIntegrity(cleanGeneric).failures.length, 0);

  const tamperedGeneric = structuredClone(cleanGeneric);
  tamperedGeneric.summary.total = 75;
  const badIntegrity = auditDatasetIntegrity(tamperedGeneric);
  assert(badIntegrity.failures.some((e) => e.name === "summary.total"));
});

test("check.mjs --data binds claims & rollups, supports --help and combined flags, and stays backwards-compatible", () => {
  const helpOut = execFileSync(
    process.execPath,
    ["skills/story-architecture/scripts/check.mjs", "--help"],
    { encoding: "utf8" },
  );
  assert(helpOut.includes("--data <data.json>"));

  const tmpDir = fs.mkdtempSync("/tmp/storysmith-data-guard-");
  try {
    const dataObj = {
      services: [
        { id: "edge", name: "edge-api", junP50: 50, sepP50: 48, junP99: 150, sepP99: 1860, spotlight: true },
        { id: "core", name: "core-api", junP50: 50, sepP50: 48, junP99: 180, sepP99: 174 },
      ],
      summary: {
        serviceCount: 2,
        fleetMeanP50DeltaPct: -4.0,
        spotlightSepP99Ms: 1860,
        postFixP99Ms: 148,
        peakDropPct: 92.04,
      },
      bindings: [
        { id: "svc-count", path: "summary.serviceCount", unit: "count", tolerance: 0 },
        { id: "p50-delta", path: "summary.fleetMeanP50DeltaPct", abs: true, unit: "%", tolerance: 0.1 },
        { id: "peak-p99", path: "summary.spotlightSepP99Ms", unit: "ms", tolerance: 0 },
        { id: "post-p99", path: "summary.postFixP99Ms", unit: "ms", tolerance: 0 },
        { id: "peak-drop", path: "summary.peakDropPct", unit: "%", tolerance: 0.5 },
      ],
    };

    const storyObj = {
      version: 1,
      approved: false,
      title: "Tail latency bound test",
      audience: "Platform engineers",
      before: "Teams trust median latency dashboards.",
      after: "Teams gate deploys on tail latency.",
      resistance: "Median p50 looks green.",
      success: "Tail latency cap adopted.",
      reason: "Averages hide blocking tail spikes.",
      targetSeconds: 15,
      open: [],
      choice: "direct",
      routes: [
        {
          id: "direct",
          opening: "Open with calm medians.",
          turn: "Reveal the tail outlier.",
          close: "Show verified recovery.",
          tradeoff: "Immediate proof over suspense.",
        },
      ],
      sources: [
        { id: "d1", locator: "data.json", evidence: "2 services improved 4% on median; peak p99 1,860 ms dropped 92% to 148 ms.", limit: "Two services." },
      ],
      beats: [
        {
          id: "b1",
          chapter: "Calm",
          cue: "Calm averages hide the tail.",
          visual: "Two service bars hold steady.",
          delivery: "Steady, measured pace.",
          effect: "Creates contrast before the spike.",
          spoken: "Across 2 services median latency improved 4%, while peak tail latency hit 1,860 ms.",
          sources: ["d1"],
          dependsOn: [],
          pause: 1.5,
        },
        {
          id: "b2",
          chapter: "Fix",
          cue: "Show the verified drop.",
          visual: "Tail curve drops cleanly.",
          delivery: "Clear and grounded.",
          effect: "Lands the verified payoff.",
          spoken: "After the patch, tail latency fell 92% down to 148 ms.",
          sources: ["d1"],
          dependsOn: ["b1"],
          pause: 1.5,
        },
      ],
    };

    const dataPath = `${tmpDir}/data.json`;
    const storyPath = `${tmpDir}/story.json`;
    const visualsPath = `${tmpDir}/visuals.js`;
    fs.writeFileSync(dataPath, JSON.stringify(dataObj, null, 2));
    fs.writeFileSync(storyPath, JSON.stringify(storyObj, null, 2));
    fs.writeFileSync(
      visualsPath,
      "function illustrate(ctx, beat) { ctx.fillText(beat.id === 'b1' ? '1,860 ms · 4%' : '148 ms · 92%', 100, 100); }\n",
    );

    // 1. Clean pass with --data --json
    const jsonOut = execFileSync(
      process.execPath,
      ["skills/story-architecture/scripts/check.mjs", storyPath, "--data", dataPath, "--json"],
      { encoding: "utf8" },
    );
    const parsed = JSON.parse(jsonOut);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.matchedCount, parsed.totalClaims);
    assert(parsed.totalClaims >= 5);

    // 2. Combined --mode short-film --coherence --data --json works seamlessly
    const comboOut = execFileSync(
      process.execPath,
      [
        "skills/story-architecture/scripts/check.mjs",
        storyPath,
        "--mode",
        "short-film",
        "--coherence",
        "--visuals",
        visualsPath,
        "--data",
        dataPath,
        "--json",
      ],
      { encoding: "utf8" },
    );
    const combo = JSON.parse(comboOut);
    assert.equal(combo.dataBinding.ok, true);
    assert.equal(combo.coherence.ok, true);
    assert.equal(combo.shortFilm.ok, true);

    // 3. Rounding overflow (92% -> 93%) fails cleanly
    const driftStory = structuredClone(storyObj);
    driftStory.beats[1].spoken = "After the patch, tail latency fell 93% down to 148 ms.";
    const driftPath = `${tmpDir}/story-drift.json`;
    fs.writeFileSync(driftPath, JSON.stringify(driftStory, null, 2));
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          ["skills/story-architecture/scripts/check.mjs", driftPath, "--data", dataPath],
          { encoding: "utf8", stdio: "pipe" },
        ),
      (err) => err.status !== 0 && /Numeric drift/.test(err.stdout || err.stderr),
    );

    // 4. Unit mismatch (148 ms -> 148%) fails cleanly
    const unitStory = structuredClone(storyObj);
    unitStory.beats[1].spoken = "After the patch, tail latency fell 92% down to 148%.";
    const unitPath = `${tmpDir}/story-unit.json`;
    fs.writeFileSync(unitPath, JSON.stringify(unitStory, null, 2));
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          ["skills/story-architecture/scripts/check.mjs", unitPath, "--data", dataPath],
          { encoding: "utf8", stdio: "pipe" },
        ),
      (err) => err.status !== 0 && /Unit mismatch/.test(err.stdout || err.stderr),
    );

    // 5. Tampered summary rollup (4.5 -> 6.5) fails cleanly
    const badData = structuredClone(dataObj);
    badData.summary.fleetMeanP50DeltaPct = 6.5;
    const badDataPath = `${tmpDir}/data-tampered.json`;
    fs.writeFileSync(badDataPath, JSON.stringify(badData, null, 2));
    const directAudit = auditDataBinding(storyObj, badData);
    assert.equal(directAudit.ok, false);
    assert(directAudit.integrity.failures.some((e) => e.name === "summary.fleetMeanP50DeltaPct"));
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          ["skills/story-architecture/scripts/check.mjs", storyPath, "--data", badDataPath],
          { encoding: "utf8", stdio: "pipe" },
        ),
      (err) => err.status !== 0 && /fleetMeanP50DeltaPct/.test(err.stdout || err.stderr),
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("stage-3d.js imports cleanly in plain Node with zero DOM, syncs Look-Kit themes, and enforces preserveDrawingBuffer", async () => {
  const stageSrc = read("production/kit/stage-3d.js");
  const lookSrc = read("production/kit/look-kit.js");
  assert(
    !/https?:\/\//i.test(stageSrc),
    "stage-3d.js must be 100% offline with zero remote URLs",
  );
  assert.equal(typeof globalThis.document, "undefined");

  const stage3d = await import(
    `data:text/javascript;base64,${Buffer.from(stageSrc, "utf8").toString("base64")}`
  );
  const lookKit = await import(
    `data:text/javascript;base64,${Buffer.from(lookSrc, "utf8").toString("base64")}`
  );

  // WebGL contract defaults
  assert.equal(stage3d.STAGE_WEBGL_DEFAULTS.preserveDrawingBuffer, true);
  assert.equal(stage3d.STAGE_WEBGL_DEFAULTS.shadowMapSize, 2048);

  // Both primary aesthetic poles + editorial/swiss presets
  const obsidian = stage3d.getStageLook("obsidian");
  const studio = stage3d.getStageLook("studio");
  assert.equal(obsidian.mode, "dark");
  assert.equal(obsidian.accent, "#F59E0B");
  assert(obsidian.keyIntensity > 0 && obsidian.rimIntensity > 0);
  assert.equal(studio.mode, "light");
  assert.equal(studio.bgHex, "#F3EDE2");
  assert(studio.towerRoughness > obsidian.towerRoughness);
  assert.equal(stage3d.getStageLook("editorial").accent, lookKit.LOOKS.editorial.accent);
  assert.equal(stage3d.getStageLook("swiss").pillRadius, 0);
  assert.throws(() => stage3d.getStageLook("unknown"), /Unknown 3D look/);

  // Look-Kit token resolution & custom extensibility
  const resolvedEditorial = stage3d.resolveStageLook(lookKit.LOOKS.editorial);
  assert.equal(resolvedEditorial.bgHex, lookKit.LOOKS.editorial.bg);
  assert.equal(resolvedEditorial.fogHex, lookKit.LOOKS.editorial.bg);
  assert.equal(resolvedEditorial.accent, lookKit.LOOKS.editorial.accent);
  assert.equal(resolvedEditorial.ink, lookKit.LOOKS.editorial.ink);
  assert.equal(resolvedEditorial.pillRadius, 2);

  const resolvedSwiss = stage3d.resolveStageLook(lookKit.LOOKS.swiss, { exposure: 1.12 });
  assert.equal(resolvedSwiss.accent, "#FF3B00");
  assert.equal(resolvedSwiss.pillRadius, 0);
  assert.equal(resolvedSwiss.exposure, 1.12);

  const customDark = stage3d.resolveStageLook({
    id: "custom-night",
    mode: "dark",
    bg: "#05070D",
    ink: "#FFFFFF",
    accent: "#22D3EE",
  });
  assert.equal(customDark.mode, "dark");
  assert.equal(customDark.bgHex, "#05070D");
  assert.equal(customDark.towerMetalness, obsidian.towerMetalness);

  // Offscreen WebGL -> Canvas2D compositing helper & software backend detector
  const callOrder = [];
  const mockRenderer = {
    render() {
      callOrder.push("webgl.render");
    },
    getContext() {
      return {
        RENDERER: 1,
        VENDOR: 2,
        getExtension() {
          return { UNMASKED_RENDERER_WEBGL: 10, UNMASKED_VENDOR_WEBGL: 11 };
        },
        getParameter(k) {
          return k === 10 ? "Google SwiftShader" : "Google";
        },
      };
    },
  };
  assert.equal(stage3d.detectWebGLBackend(mockRenderer).isSoftware, true);

  const mockCanvas = makeMockCanvas2D();
  mockCanvas.ctx.drawImage = () => callOrder.push("ctx2d.drawImage");
  stage3d.compositeWebGLToCanvas2D({
    renderer: mockRenderer,
    scene: {},
    camera: {},
    glCanvas: {},
    ctx2d: mockCanvas.ctx,
    width: 1920,
    height: 1080,
    look: obsidian,
    vignette: 0.25,
    grain: false,
  });
  assert.deepEqual(callOrder, ["webgl.render", "ctx2d.drawImage"]);
});

test("stage-3d.js camera rail helpers (dolly, orbit, craneUp, rackFocusCut) evaluate deterministically", async () => {
  const stageSrc = read("production/kit/stage-3d.js");
  const {
    dolly,
    orbit,
    craneUp,
    rackFocusCut,
    CameraMoves,
    evaluateCameraRail,
    ease,
  } = await import(
    `data:text/javascript;base64,${Buffer.from(stageSrc, "utf8").toString("base64")}`
  );

  assert.equal(CameraMoves.dolly, dolly);
  assert.equal(CameraMoves.orbit, orbit);
  assert.equal(CameraMoves.craneUp, craneUp);
  assert.equal(CameraMoves.rackFocusCut, rackFocusCut);

  // dolly endpoints + midpoint
  const dMove = dolly({
    fromPos: [0, 3, 18],
    toPos: [0, 3, 12],
    fromTarget: [0, 1, 0],
    toTarget: [2, 1, 0],
    fov: 38,
    toFov: 32,
  });
  assert.deepEqual(dMove(0), { pos: [0, 3, 18], target: [0, 1, 0], fov: 38 });
  assert.deepEqual(dMove(1), { pos: [0, 3, 12], target: [2, 1, 0], fov: 32 });
  assert.equal(dMove(0.5).pos[2], 15);
  assert.equal(dMove(0.5).fov, 35);

  // orbit sweeps radius and azimuth around center
  const oMove = orbit({
    center: [1, 2, -1],
    radius: 10,
    azimuthStart: 0,
    azimuthEnd: Math.PI / 2,
    elevStart: 4,
    elevEnd: 6,
    easeFn: ease.linear,
  });
  const oStart = oMove(0);
  const oEnd = oMove(1);
  assert(Math.abs(oStart.pos[0] - 1) < 1e-9);
  assert(Math.abs(oStart.pos[2] - 9) < 1e-9);
  assert(Math.abs(oEnd.pos[0] - 11) < 1e-9);
  assert(Math.abs(oEnd.pos[2] - -1) < 1e-9);
  assert.equal(oEnd.pos[1], 6);

  // craneUp adds arcLift at midpoint while landing cleanly at endpoints
  const cMove = craneUp({
    fromPos: [0, 2, 16],
    toPos: [0, 6, 16],
    fromTarget: [0, 2, 0],
    toTarget: [0, -1, 0],
    arcLift: 2.0,
    easeFn: ease.linear,
  });
  assert.deepEqual(cMove(0).pos, [0, 2, 16]);
  assert.deepEqual(cMove(1).pos, [0, 6, 16]);
  assert(Math.abs(cMove(0.5).pos[1] - 6.0) < 1e-9, "midpoint should include full arcLift (+2.0 above linear 4.0)");

  // rackFocusCut snaps fast with outExpo and settles at target
  const rMove = rackFocusCut({
    cutPos: [0, 4, 14],
    settlePos: [0, 4, 16],
    cutTarget: [0, 0, 0],
    settleTarget: [0, -1, 0],
    fovKick: 30,
    fovSettle: 36,
  });
  assert.equal(rMove(0).fov, 30);
  assert.equal(rMove(1).fov, 36);
  assert(rMove(0.35).fov > 35.4, "rackFocusCut should rapidly settle toward fovSettle");

  // Segment rail evaluation + non-monotonic scrubbing determinism
  const segments = [
    { start: 0, end: 10, move: dMove },
    { start: 10, end: 20, move: cMove },
    { start: 20, end: 28, move: rMove },
  ];
  const at5a = evaluateCameraRail(segments, 5);
  const at15 = evaluateCameraRail(segments, 15);
  const at5b = evaluateCameraRail(segments, 5);
  assert.deepEqual(at5a, at5b, "non-monotonic scrubbing must be bit-identical");
  assert.deepEqual(evaluateCameraRail(segments, -3), dMove(0));
  assert.deepEqual(evaluateCameraRail(segments, 99), rMove(1));
  assert(Math.abs(at15.pos[1] - 6.0) < 1e-9);

  // Declarative keyframe rail evaluation
  const keyframes = [
    { t: 0, pos: [0, 2, 20], target: [0, 1, 0], fov: 36 },
    { t: 4, pos: [4, 6, 16], target: [0, 0, 0], fov: 32, easeFn: ease.linear },
    { t: 8, pos: [8, 6, 12], target: [0, -2, 0], fov: 34, easeFn: ease.linear },
  ];
  assert.deepEqual(evaluateCameraRail(keyframes, -1).pos, [0, 2, 20]);
  assert.deepEqual(evaluateCameraRail(keyframes, 2).pos, [2, 4, 18]);
  assert.equal(evaluateCameraRail(keyframes, 2).fov, 34);
  assert.deepEqual(evaluateCameraRail(keyframes, 12).pos, [8, 6, 12]);
  assert.throws(() => evaluateCameraRail([], 0), /at least one/);
});

test("stage-3d.js projectToCanvas2D and clampCanvasAnchor accurately project 3D anchors and prevent HUD clipping", async () => {
  const stageSrc = read("production/kit/stage-3d.js");
  const { projectToCanvas2D, clampCanvasAnchor } = await import(
    `data:text/javascript;base64,${Buffer.from(stageSrc, "utf8").toString("base64")}`
  );

  const cam = { pos: [0, 0, 10], target: [0, 0, 0], fov: 36, near: 0.1, far: 140 };

  // Center target lands dead-center on 1920x1080
  const center = projectToCanvas2D([0, 0, 0], cam, { width: 1920, height: 1080 });
  assert.equal(center.visible, true);
  assert.equal(center.inBounds, true);
  assert(Math.abs(center.x - 960) < 1e-6);
  assert(Math.abs(center.y - 540) < 1e-6);
  assert(Math.abs(center.depth - 10) < 1e-6);

  // Right (+x) increases screen x; up (+y) decreases screen y (Canvas Y-down)
  const rightUp = projectToCanvas2D([2, 1.5, 0], cam, { width: 1920, height: 1080 });
  assert.equal(rightUp.visible, true);
  assert(rightUp.x > 960);
  assert(rightUp.y < 540);

  // Point behind camera or beyond far plane is not visible
  const behind = projectToCanvas2D([0, 0, 14], cam, { width: 1920, height: 1080 });
  assert.equal(behind.visible, false);
  assert.equal(behind.inBounds, false);
  const tooFar = projectToCanvas2D([0, 0, -200], cam, { width: 1920, height: 1080 });
  assert.equal(tooFar.visible, false);

  // Anchor clamping keeps labels below top scrim (minY) and inside viewport edges
  const clampedTopLeft = clampCanvasAnchor({
    x: 10,
    y: 40,
    boxWidth: 260,
    boxHeight: 54,
    width: 1920,
    height: 1080,
    marginX: 68,
    marginY: 38,
    minY: 232,
  });
  assert.equal(clampedTopLeft.clamped, true);
  assert.equal(clampedTopLeft.x, 68 + 130);
  assert.equal(clampedTopLeft.y, 232 + 27);
  assert.equal(clampedTopLeft.left, 68);
  assert.equal(clampedTopLeft.top, 232);

  // Integrated clamp option on projectToCanvas2D
  const farRight = projectToCanvas2D([30, 12, 0], cam, {
    width: 1920,
    height: 1080,
    clamp: { boxWidth: 200, boxHeight: 54, marginX: 68, minY: 232 },
  });
  assert.equal(farRight.visible, true);
  assert.equal(farRight.inBounds, false);
  assert.equal(farRight.clamped, true);
  assert.equal(farRight.x, 1920 - 68 - 100);
  assert.equal(farRight.y, 232 + 27);

  // Live THREE.Camera-style matrix path (identity view + identity projection -> NDC center)
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const matProj = projectToCanvas2D(
    { x: 0.5, y: -0.5, z: 0 },
    {
      matrixWorldInverse: { elements: identity },
      projectionMatrix: { elements: identity },
    },
    { width: 1920, height: 1080 },
  );
  assert.equal(matProj.visible, true);
  assert.equal(matProj.x, 1440);
  assert.equal(matProj.y, 810);
});

test("deliver-audio.mjs parseArgs validates flags, looks, and .mp3/.m4a extensions", () => {
  const defaults = parseDeliverAudioArgs([]);
  assert.equal(defaults.source, "launch/calls/story.json");
  assert.equal(defaults.out, null);
  assert.equal(defaults.look, null);
  assert.equal(defaults.help, false);

  const custom = parseDeliverAudioArgs([
    "projects/demo/story.json",
    "--out",
    "build/demo/cut.m4a",
    "--look",
    "editorial",
    "--cues",
    "projects/demo/cues.json",
    "--notes",
    "build/demo/notes.md",
    "--voice",
    "bm_fable",
  ]);
  assert.equal(custom.source, "projects/demo/story.json");
  assert.equal(custom.out, "build/demo/cut.m4a");
  assert.equal(custom.look, "editorial");
  assert.equal(custom.cues, "projects/demo/cues.json");
  assert.equal(custom.notes, "build/demo/notes.md");
  assert.equal(custom.voice, "bm_fable");

  assert.equal(parseDeliverAudioArgs(["--help"]).help, true);
  assert.throws(() => parseDeliverAudioArgs(["--look", "neon"]), /Invalid --look/);
  assert.throws(
    () => parseDeliverAudioArgs(["--out", "build/demo/cut.ogg"]),
    /Unsupported output extension/,
  );
  assert.throws(() => parseDeliverAudioArgs(["--unknown-flag"]), /Unknown option/);
});

test("deliver-audio.mjs inferDefaultCues, buildChapterMetadata, and buildShowNotes handle multi-voice stories and caveats", () => {
  const multiStory = {
    version: 1,
    approved: false,
    title: "Quiet Green Light; Line=4",
    audience: "Plant reliability leads",
    before: "Green dashboards mean healthy lines.",
    after: "Verify dead-sensor heartbeats, not just spike alarms.",
    resistance: "Spikes already trigger alerts.",
    success: "Freeze-alert check added.",
    reason: "Stuck gauges stay green.",
    targetSeconds: 45,
    look: "swiss",
    sources: [
      {
        id: "log1",
        locator: "telemetry-2026-04.csv",
        evidence: "Float gauge held 41.2 psi for 11 days without variance.",
        limit: "Single boiler line sample; does not measure fleet-wide prevalence.",
      },
    ],
    open: ["Confirm sensor firmware revision across Plant B."],
    beats: [
      {
        id: "opening",
        chapter: "Green Board",
        cue: "Steady telemetry",
        spoken: "For eleven days the control wall glowed green. Nobody questioned it.",
        speaker: "narrator",
        voice: "bm_fable",
        pause: 0.7,
      },
      {
        id: "tension",
        chapter: "Flatline",
        cue: "Zero variance",
        spoken: "The pressure trace never moved a tenth of a bar.",
        speaker: "ops",
        voice: "bf_emma",
        pause: 1.8,
      },
      {
        id: "turn",
        chapter: "The Reveal; #1",
        cue: "Jammed float",
        spoken: "The mechanic tapped the gauge. It was frozen.",
        speaker: "mechanic",
        voice: "am_onyx",
        pause: 1.4,
      },
      {
        id: "evidence",
        chapter: "Audit Trail",
        cue: "Check variance",
        spoken: "Four hundred alerts watched for spikes. Zero watched for stillness.",
        speaker: "narrator",
        voice: "bm_fable",
        pause: 0.8,
      },
      {
        id: "close",
        chapter: "New Rule",
        cue: "Hear silence",
        spoken: "A healthy line breathes. Alert when it stops.",
        speaker: "narrator",
        voice: "bm_fable",
        pause: 2.0,
      },
    ],
  };

  const timing = [
    { id: "opening", start: 0.0, seconds: 6.5, speaker: "narrator", voice: "bm_fable", sentences: [{ text: "For eleven days the control wall glowed green.", start: 0.35, end: 3.1, duration: 2.75, voice: "bm_fable" }, { text: "Nobody questioned it.", start: 3.5, end: 5.2, duration: 1.7, voice: "bm_fable" }] },
    { id: "tension", start: 6.5, seconds: 6.8, speaker: "ops", voice: "bf_emma", sentences: [{ text: "The pressure trace never moved a tenth of a bar.", start: 6.85, end: 10.6, duration: 3.75, voice: "bf_emma" }] },
    { id: "turn", start: 13.3, seconds: 6.4, speaker: "mechanic", voice: "am_onyx", sentences: [{ text: "The mechanic tapped the gauge.", start: 13.65, end: 15.8, duration: 2.15, voice: "am_onyx" }, { text: "It was frozen.", start: 16.2, end: 17.5, duration: 1.3, voice: "am_onyx" }] },
    { id: "evidence", start: 19.7, seconds: 6.2, speaker: "narrator", voice: "bm_fable", sentences: [{ text: "Four hundred alerts watched for spikes.", start: 20.05, end: 22.4, duration: 2.35, voice: "bm_fable" }, { text: "Zero watched for stillness.", start: 22.8, end: 24.9, duration: 2.1, voice: "bm_fable" }] },
    { id: "close", start: 25.9, seconds: 6.6, speaker: "narrator", voice: "bm_fable", sentences: [{ text: "A healthy line breathes.", start: 26.25, end: 28.0, duration: 1.75, voice: "bm_fable" }, { text: "Alert when it stops.", start: 28.4, end: 30.1, duration: 1.7, voice: "bm_fable" }] },
  ];

  // 1. Auto-inferred cues
  const cues = inferDefaultCues(multiStory, timing);
  assert.equal(cues.theme, "swiss");
  assert.equal(cues.hushBefore.beat, "turn");
  assert.equal(cues.hushBefore.leadSec, 1.8);
  assert.equal(cues.turnMoment.beat, "turn");
  assert.equal(cues.turnMoment.accentSentenceIndex, 1);
  assert.deepEqual(cues.speakerShifts, ["tension", "turn", "evidence"]);
  assert.equal(cues.evidencePulse.beat, "evidence");
  assert.equal(cues.resolveChord.beat, "close");

  // Also test pause-driven turn inference on a story with no beat named "turn" (Three calls)
  const callsCues = inferDefaultCues(sample(), null, { look: "studio" });
  assert.equal(callsCues.theme, "studio");
  assert.equal(callsCues.hushBefore.beat, "call2");
  assert.equal(callsCues.resolveChord.beat, "call3");

  // 2. FFMETADATA1 chapter generation with proper escaping and monotonic ms boundaries
  const ffmeta = buildChapterMetadata(multiStory, timing, { look: "swiss" });
  assert(ffmeta.startsWith(";FFMETADATA1\n"));
  assert(ffmeta.includes("title=Quiet Green Light\\; Line\\=4"));
  assert(ffmeta.includes("title=The Reveal\\; \\#1"));
  const chapterCount = (ffmeta.match(/\[CHAPTER\]/g) || []).length;
  assert.equal(chapterCount, 5);
  assert(ffmeta.includes("TIMEBASE=1/1000\nSTART=13300\nEND=19700\ntitle=The Reveal\\; \\#1"));

  // 3. Companion show notes include timestamps, voice cast, transcript, and sources[].limit caveats
  const notes = buildShowNotes(multiStory, timing, { look: "swiss", audioFile: "build/line4/line4.mp3" });
  assert(notes.includes("# Quiet Green Light; Line=4 — Show Notes & Transcript"));
  assert(notes.includes("`line4.mp3`"));
  assert(notes.includes("`bm_fable`") && notes.includes("`bf_emma`") && notes.includes("`am_onyx`"));
  assert(notes.includes("`00:13` **The Reveal; #1**"));
  assert(notes.includes("### [00:13] The Reveal; #1 *(mechanic)*"));
  assert(notes.includes("Single boiler line sample; does not measure fleet-wide prevalence."));
  assert(notes.includes("Confirm sensor firmware revision across Plant B."));
});

test("deliver-brief.mjs compiles a zero-CDN Look-Kit Executive Decision Brief that preserves coreContract facts and sources[].limit caveats", async () => {
  const defaults = parseDeliverBriefArgs([]);
  assert.equal(defaults.source, "launch/calls/story.json");
  assert.equal(defaults.look, "swiss");
  assert.equal(defaults.help, false);
  assert.throws(() => parseDeliverBriefArgs(["--look", "cyber"]), /Invalid --look/);
  assert.throws(() => parseDeliverBriefArgs(["--bogus"]), /Unknown option/);

  const story = sample();
  story.sources = [
    {
      id: "dispatch-log",
      locator: "dispatch-sample.csv",
      evidence: "Three logged calls showing manual routing overhead.",
      limit: "Illustrative three-call dispatch sample; does not measure annual fleet volume.",
    },
  ];
  const swissHtml = renderExecutiveBriefHtml(story, { look: "swiss" });
  const editorialHtml = renderExecutiveBriefHtml(story, { look: "editorial" });

  // Zero CDN / external resource references
  assert(!/https?:\/\//i.test(swissHtml), "Executive Brief must contain zero external URLs");
  assert(swissHtml.includes('data-look="swiss"'));
  assert(editorialHtml.includes('data-look="editorial"'));
  assert(swissHtml.includes("Executive Decision Brief"));

  // Every sources[].limit caveat is preserved explicitly
  for (const src of story.sources) {
    if (src.limit) {
      assert(
        swissHtml.includes(src.limit),
        `Executive Brief must preserve source caveat: ${src.limit}`,
      );
    }
  }

  // Passes Layer 1 checkArtifactContract strictly (0 errors, 0 dropped caveats)
  const audit = checkArtifactContract(story, swissHtml, {
    strict: true,
    artifactName: "exec-brief.html",
    checkColors: false,
  });
  assert.equal(audit.ok, true, `Expected strict contract pass, got: ${JSON.stringify(audit.findings)}`);
  assert(audit.checkedCaveats >= 1 && audit.matchedCaveats === audit.checkedCaveats);
  assert.equal(audit.findings.filter((i) => i.rule === "contract-caveat-dropped").length, 0);
});

test("deliver-scrolly.mjs compiles a zero-CDN interactive Scrollytelling Essay with renderFrame(t), 16:9/9:16 toggle, and preserved caveats", async () => {
  const defaults = parseDeliverScrollyArgs([]);
  assert.equal(defaults.source, "launch/calls/story.json");
  assert.equal(defaults.look, null);
  assert.equal(defaults.help, false);
  assert.throws(() => parseDeliverScrollyArgs(["--look", "invalid"]), /Invalid --look/);
  assert.throws(() => parseDeliverScrollyArgs(["--unknown"]), /Unknown option/);

  const story = sample();
  story.sources = [
    {
      id: "dispatch-log",
      locator: "dispatch-sample.csv",
      evidence: "Three logged calls showing manual routing overhead.",
      limit: "Illustrative three-call dispatch sample; does not measure annual fleet volume.",
    },
  ];
  const customVisuals = "window.__customSceneMarker = true; window.renderFrame = function(t) { window.__lastT = t; };";
  const html = renderScrollyHtml(story, {
    look: "editorial",
    visualsSource: customVisuals,
  });

  // Zero CDN / remote references
  assert(!/https?:\/\//i.test(html), "Scrollytelling Essay must contain zero external URLs");
  assert(html.includes('data-look="editorial"'));
  assert(html.includes("window.renderFrame"));
  assert(html.includes("window.__customSceneMarker = true"));
  assert(html.includes('data-aspect="16:9"') && html.includes('data-aspect="9:16"'));
  assert(html.includes("aspectWideBtn") && html.includes("aspectTallBtn"));

  // Preserves every sources[].limit caveat
  for (const src of story.sources) {
    if (src.limit) {
      assert(html.includes(src.limit), `Scrollytelling Essay must preserve caveat: ${src.limit}`);
    }
  }

  // Passes Layer 1 checkArtifactContract strictly
  const audit = checkArtifactContract(story, html, {
    strict: true,
    artifactName: "scrollytelling.html",
    checkColors: false,
  });
  assert.equal(audit.ok, true, `Expected strict contract pass, got: ${JSON.stringify(audit.findings)}`);
  assert(audit.checkedCaveats >= 1 && audit.matchedCaveats === audit.checkedCaveats);
});

test("transmute.mjs parses CLI flags, resolves room aliases, and compiles & verifies offline rooms end-to-end", async () => {
  const defaults = parseTransmuteArgs([]);
  assert.equal(defaults.source, "launch/calls/story.json");
  assert.deepEqual(defaults.rooms, [
    "brief",
    "pptx",
    "film16x9",
    "film9x16",
    "scrolly",
    "audio",
    "live",
  ]);
  assert.equal(defaults.verify, false);

  assert.deepEqual(resolveRooms("all"), [
    "brief",
    "pptx",
    "film16x9",
    "film9x16",
    "scrolly",
    "audio",
    "live",
  ]);
  assert.deepEqual(resolveRooms("offline"), ["brief", "scrolly", "live"]);
  assert.deepEqual(resolveRooms("film,audio,film16x9"), ["film16x9", "film9x16", "audio"]);
  assert.throws(() => resolveRooms("brief,hologram"), /Unknown room/);
  assert.throws(() => parseTransmuteArgs(["--unknown"]), /Unknown option/);

  const parsed = parseTransmuteArgs([
    "launch/calls/story.json",
    "--rooms",
    "brief,pptx,film16x9,film9x16,scrolly,audio,live",
    "--out",
    "build/test-rooms",
    "--verify",
    "--strict",
  ]);
  assert.equal(parsed.rooms.length, 7);
  assert.equal(parsed.verify, true);
  assert.equal(parsed.strict, true);
  assert.equal(parsed.out, "build/test-rooms");

  // Dry-run does not touch disk or invoke heavy tools
  const dry = transmute("launch/calls/story.json", {
    rooms: ["brief", "pptx", "audio", "live"],
    out: "build/dry-check",
    dryRun: true,
  });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.outputs.length, 4);

  // Real end-to-end compilation of zero-dependency rooms (brief + scrolly + live) with --verify --strict
  const tmpDir = fs.mkdtempSync("/tmp/storysmith-transmute-");
  try {
    const result = transmute("launch/calls/story.json", {
      rooms: ["brief", "scrolly", "live"],
      out: tmpDir,
      verify: true,
      strict: true,
    });
    assert.equal(result.outputs.length, 3);
    assert.equal(result.verification.ok, true);
    assert.equal(result.verification.results.length, 3);
    assert(fs.existsSync(`${tmpDir}/exec-brief.html`));
    assert(fs.existsSync(`${tmpDir}/scrollytelling.html`));
    assert(fs.existsSync(`${tmpDir}/live-stage.html`));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("field/redteam-report.mjs validates schema, enforces Split-Channel Defense, computes before/after deltas, and renders zero-CDN progressive-disclosure HTML", () => {
  const cli = parseRedteamArgs(["redteam.json", "--story", "story.json", "--full", "--look", "obsidian"]);
  assert.equal(cli.sim, "redteam.json");
  assert.equal(cli.story, "story.json");
  assert.equal(cli.full, true);
  assert.equal(cli.look, "obsidian");
  assert.throws(() => parseRedteamArgs(["--look", "invalid"]), /Invalid --look/);

  const storyV1 = sample();
  const storyV2 = structuredClone(storyV1);
  storyV2.beats[1].spoken = `${storyV2.beats[1].spoken} Add a two-week canary with instant rollback.`;

  const makeSim = ({ story, trustBoost = 0, cut = "v1", longSpokenRepair = false, longQa = false } = {}) => ({
    version: 1,
    kind: "adversarial-room-simulation",
    epistemicStatus: "simulated-hypothesis",
    storyTitle: story.title,
    storyCut: cut,
    roomContext: {
      roomSummary: "Operations leadership deciding whether to approve a two-week routing pilot.",
      decisionStakes: "Approve a low-risk pilot or keep existing manual triage.",
      speakerAssumptions: ["Pilot uses existing call logs without hiring headcount."],
    },
    personas: [
      { id: "skeptical_cfo", name: "Skeptical CFO", role: "Resource Owner", incentive: "Protect operating margin and avoid hidden transition costs" },
      { id: "burntout_staff_eng", name: "Staff Engineer", role: "Operator", incentive: "Avoid dual-maintenance tax and pager load" },
      { id: "risk_compliance_advocate", name: "Risk Lead", role: "Customer Advocate", incentive: "Bound customer blast radius and audit exposure" },
      { id: "impatient_exec", name: "VP Ops", role: "Decision-Maker", incentive: "Get a crisp bounded ask without throat-clearing" },
    ],
    beats: story.beats.map((b, idx) => ({
      beatId: b.id,
      chapter: b.chapter,
      spoken: b.spoken,
      evaluations: [
        {
          personaId: "skeptical_cfo",
          attention: 6 + (trustBoost ? 2 : 0),
          trust_delta: idx === 1 ? -1 + trustBoost : 1,
          inner_monologue: "What does this cost and what stops if we fund it?",
          objection_triggered: idx === 1 && !trustBoost ? "No transition cost or pilot bound stated." : null,
          defect_type: idx === 1 && !trustBoost ? "unstated_cost" : null,
          checkout_risk: idx === 1 && !trustBoost,
        },
        {
          personaId: "burntout_staff_eng",
          attention: 7,
          trust_delta: idx === 2 ? -1 + trustBoost : 1,
          inner_monologue: "Who carries the pager during cutover and rollback?",
          objection_triggered: idx === 2 && !trustBoost ? "Rollback path is not yet visible." : null,
          defect_type: idx === 2 && !trustBoost ? "dual_state_denial" : null,
          checkout_risk: false,
        },
        {
          personaId: "risk_compliance_advocate",
          attention: 7,
          trust_delta: idx === 1 ? 0 + trustBoost : 1,
          inner_monologue: "Are edge cohorts protected behind a canary gate?",
          objection_triggered: null,
          defect_type: null,
          checkout_risk: false,
        },
        {
          personaId: "impatient_exec",
          attention: 8,
          trust_delta: 1,
          inner_monologue: "Clear pacing; keep the closing ask concrete and owned.",
          objection_triggered: null,
          defect_type: null,
          checkout_risk: false,
        },
      ],
    })),
    top_structural_repairs: [
      {
        rank: 1,
        title: "Name the 2-week canary gate aloud and show rollback triggers on screen",
        target_beats: [story.beats[1].id],
        personas_affected: ["skeptical_cfo", "burntout_staff_eng"],
        defect_type: "unstated_cost",
        spoken_guardrail: longSpokenRepair
          ? "We will publish a full twelve-step cost breakdown covering every engineering team, migration budget, staging cluster, compliance review, procurement cycle, audit log, and contingency threshold right here in the spoken opening."
          : "Run a two-week single-team canary with instant rollback before scaling.",
        visual_channel: "Visual gate card: 2-week canary · auto-rollback on >1% error rate · zero dual-write.",
        qa_offload_ids: ["q1", "q2"],
      },
      {
        rank: 2,
        title: "Keep high-risk cohorts on manual approval until two clean audits",
        target_beats: [story.beats[2].id],
        personas_affected: ["risk_compliance_advocate"],
        defect_type: "blast_radius_blindspot",
        spoken_guardrail: "Keep the existing approval path live for high-risk cohorts.",
        visual_channel: "Cohort gate table on beat visual.",
        qa_offload_ids: ["q3"],
      },
    ],
    hardest_questions: [
      {
        id: "q1",
        personaId: "skeptical_cfo",
        severity: "critical",
        target_beat: story.beats[1].id,
        question: "What stops on the roadmap if we fund this pilot?",
        "15_second_counter_answer": longQa
          ? "This answer intentionally exceeds forty five words so the deterministic Split-Channel Defense gate flags it for trimming before rehearsal because long defensive monologues during executive Q and A lose the room, obscure the concrete proof, and break the fifteen second counter-answer discipline that keeps a live discussion crisp and credible."
          : "Nothing stops; the two-week pilot reuses existing call logs and takes one engineer two days.",
        if_pressed_harder_proof: "Cite existing log sample and two-day scoping note from source 1.",
      },
      {
        id: "q2",
        personaId: "burntout_staff_eng",
        severity: "high",
        target_beat: story.beats[2].id,
        question: "How fast can we roll back if routing misfires?",
        "15_second_counter_answer": "One feature flag reverts routing in under thirty seconds with zero schema change.",
        if_pressed_harder_proof: "Point to the rollback gate shown on the beat visual.",
      },
      {
        id: "q3",
        personaId: "risk_compliance_advocate",
        severity: "high",
        target_beat: story.beats[2].id,
        question: "How are edge accounts shielded from silent misrouting?",
        "15_second_counter_answer": "Edge accounts stay on the manual path until two consecutive clean weekly audits pass.",
        if_pressed_harder_proof: "Reference the explicit source limit caveat in story.json.",
      },
      {
        id: "q4",
        personaId: "impatient_exec",
        severity: "critical",
        target_beat: story.beats[story.beats.length - 1].id,
        question: "What exact decision do you want before we leave this room?",
        "15_second_counter_answer": "Approve the two-week pilot with one named owner and a Friday go/no-go review.",
        if_pressed_harder_proof: "Named pilot owner, start date, and Friday review slot.",
      },
      {
        id: "q5",
        personaId: "skeptical_cfo",
        severity: "medium",
        target_beat: story.beats[0].id,
        question: "Is the three-call sample representative of full monthly volume?",
        "15_second_counter_answer": "No—it is an illustrative sample, which is why we test on two weeks of live volume first.",
        if_pressed_harder_proof: "Explicitly echoes sources[].limit rather than overclaiming.",
      },
      {
        id: "q6",
        personaId: "burntout_staff_eng",
        severity: "medium",
        target_beat: story.beats[1].id,
        question: "Does this add a second on-call rotation for support engineering?",
        "15_second_counter_answer": "No new rotation; alerts route to the existing queue owner with an automated circuit breaker.",
        if_pressed_harder_proof: "Existing escalation policy covers the canary threshold.",
      },
    ],
  });

  const simV1 = makeSim({ story: storyV1, trustBoost: 0, cut: "v1" });
  const simV2 = makeSim({ story: storyV2, trustBoost: 1, cut: "v2" });

  // 1. Schema validation passes cleanly on valid simulation and rejects missing epistemic tag
  const v1Check = validateSimulation(simV1, storyV1);
  assert.equal(v1Check.ok, true, `Expected valid simulation, got: ${JSON.stringify(v1Check.errors)}`);
  const badSim = structuredClone(simV1);
  badSim.epistemicStatus = "real-audience-data";
  const badCheck = validateSimulation(badSim, storyV1);
  assert.equal(badCheck.ok, false);
  assert(badCheck.errors.some((e) => /simulated-hypothesis/.test(e)));

  // 2. Split-Channel Defense passes on tight repairs & flags long spoken repair / >45w Q&A
  const splitOk = checkSplitChannelDefense(simV1);
  assert.equal(splitOk.ok, true, `Expected clean Split-Channel audit, got: ${JSON.stringify(splitOk.errors)}`);
  const splitBad = checkSplitChannelDefense(makeSim({ story: storyV1, longSpokenRepair: true, longQa: true }));
  assert.equal(splitBad.ok, false);
  assert(splitBad.errors.some((e) => /spoken_guardrail/.test(e)));
  assert(splitBad.errors.some((e) => /15_second_counter_answer/.test(e)));

  // 3. Metrics, Before/After Delta & Zero-Bloat gate
  const m1 = computeRoomMetrics(simV1);
  const m2 = computeRoomMetrics(simV2);
  assert(m2.overall.netTrust > m1.overall.netTrust);
  const delta = compareSimulations(simV1, simV2);
  assert(delta.overallDelta.netTrustDelta > 0);
  const bloat = checkZeroBloat(storyV1, storyV2);
  assert.equal(bloat.ok, true);

  // 4. Offline Look-Kit HTML generation: compact default collapses deep dive, --full expands it
  const compactHtml = renderRedteamReportHtml({
    sim: simV2,
    story: storyV2,
    simBefore: simV1,
    storyBefore: storyV1,
    defaultLook: "swiss",
    defaultView: "compact",
  });
  const fullHtml = renderRedteamReportHtml({
    sim: simV2,
    story: storyV2,
    simBefore: simV1,
    storyBefore: storyV1,
    defaultLook: "obsidian",
    defaultView: "full",
  });

  assert(!/https?:\/\//i.test(compactHtml), "Red-team report must have zero external URLs");
  assert(compactHtml.includes("Top 2 Surgical Repairs"));
  assert(compactHtml.includes("Q&amp;A Battle Card"));
  assert(compactHtml.includes('<details class="deep-dive" id="deep-dive-drawer">'), "Compact mode keeps deep-dive collapsed");
  assert(fullHtml.includes('<details class="deep-dive" id="deep-dive-drawer" open>'), "--full expands deep-dive drawer");
  assert(fullHtml.includes("Before / After") || fullHtml.includes("Before/After"));
  assert(fullHtml.includes("simulated hypotheses"));
});

test("theme-forge.mjs synthesizes APCA + WCAG + CVD-clean 5-modality tokens across light and dark custom brands", () => {
  const cli = parseThemeForgeArgs([
    "--name",
    "FjordGrid",
    "--primary",
    "#0E5A6D",
    "--accent",
    "#E5A93C",
    "--surface",
    "light",
    "--tone",
    "technical",
    "--density",
    "airy",
  ]);
  assert.equal(cli.inline.name, "FjordGrid");
  assert.equal(cli.inline.primaryHex, "#0E5A6D");
  assert.equal(cli.inline.accentHex, "#E5A93C");
  assert.equal(cli.inline.surface, "light");
  assert.throws(() => parseThemeForgeArgs(["--bogus"]), /Unknown argument/);

  const brands = [
    {
      name: "FjordGrid",
      primaryHex: "#0E5A6D",
      accentHex: "#E5A93C",
      surface: "light",
      tone: "technical",
      density: "airy",
    },
    {
      name: "AegisOps",
      primaryHex: "#1C4ED8",
      accentHex: "#F97316",
      surface: "dark",
      tone: "bold",
      density: "structured",
    },
    {
      name: "LumenCare",
      primaryHex: "#1F6E5C",
      accentHex: "#D4845E",
      surface: "light",
      tone: "warm",
      density: "airy",
    },
  ];

  for (const dna of brands) {
    const forged = forgeTheme(dna);
    assert.equal(forged.audit.allPassed, true, `${dna.name} should pass APCA + WCAG + CVD audit`);
    assert.equal(forged.audit.failCount, 0, `${dna.name} must have 0 contrast failures`);
    assert.equal(forged.audit.cvdAudit.pass, true, `${dna.name} must pass Deuteranopia chart separation`);

    // Independent re-audit matches
    const reaudit = auditTheme(forged);
    assert.equal(reaudit.allPassed, true);
    assert.equal(reaudit.failCount, 0);

    // All 5 Studio modalities present with valid contract shape
    assert(forged.lookKit && forged.lookKit.id === dna.name.toLowerCase());
    assert.equal(forged.lookKit.mode, dna.surface);
    assert(forged.lookKit.bg && forged.lookKit.bgTop && forged.lookKit.bgBottom && forged.lookKit.ink);
    assert(Array.isArray(forged.lookKit.chartSeries) && forged.lookKit.chartSeries.length === 5);

    assert(forged.stage3d && forged.stage3d.bgHex === forged.lookKit.bg && forged.stage3d.keyColor && forged.stage3d.rimColor);
    assert(forged.cssVars && forged.cssVars.map["--bg"] === forged.lookKit.bg && forged.cssVars.map["--accent"] === forged.lookKit.accent);
    assert(typeof forged.cssVars.cssText === "string" && forged.cssVars.cssText.includes(":root {"));
    assert(forged.pptxPalette && forged.pptxPalette.bg === forged.lookKit.bg.slice(1) && forged.pptxPalette.accent === forged.lookKit.accent.slice(1));
    assert(forged.sonicRecipe && forged.sonicRecipe.basePreset && forged.sonicRecipe.bpm > 0);
    assert(Array.isArray(forged.repairs));
  }
});

test("theme-forge.mjs repairs all 5 hostile-color traps to 0 contrast failures and passing CVD separation", () => {
  const suite = buildHostileStressSuite();
  assert.equal(suite.length, 5);
  const results = runStressTests(suite);
  assert.equal(results.length, 5);
  const passedCount = results.filter((r) => r.passed).length;
  assert.equal(passedCount, 5, "All 5 hostile-color traps must be repaired cleanly");

  for (const r of results) {
    assert.equal(r.passed, true, `${r.name} forged theme must pass`);
    assert.equal(r.forgedContrastFails, 0, `${r.name} must have 0 contrast failures`);
    assert.equal(r.forgedCvdPass, true, `${r.name} must pass CVD separation`);
    assert(r.naiveContrastFails > 0, `${r.name} naive baseline must actually be hostile`);
    assert(r.repairCount > 0 && r.repairs.length > 0, `${r.name} must log human-readable repair ledger`);
  }
});

test("story-charts.js and look-kit.js accept custom forged themes (e.g. id: 'fjordgrid') via 100% token-driven rendering", async () => {
  const lookSrc = read("production/kit/look-kit.js");
  const chartSrc = read("production/kit/story-charts.js");
  assert(!/look\.id\s*===\s*["']obsidian["']/.test(chartSrc), "story-charts.js must not hardcode look.id === 'obsidian'");

  const lookKit = await import(
    "data:text/javascript;base64," + Buffer.from(lookSrc, "utf8").toString("base64")
  );
  const charts = await import(
    "data:text/javascript;base64," + Buffer.from(chartSrc, "utf8").toString("base64")
  );

  const fjordLight = forgeTheme({
    name: "FjordGrid",
    primary: "#0E5A6D",
    accent: "#E5A93C",
    surface: "light",
    tone: "technical",
    density: "airy",
  });
  const aegisDark = forgeTheme({
    name: "AegisOps",
    primary: "#1C4ED8",
    accent: "#F97316",
    surface: "dark",
    tone: "bold",
    density: "structured",
  });

  // Register custom forged look without mutating built-in LOOKS keys
  const registered = lookKit.registerLook(fjordLight);
  assert.equal(registered.id, "fjordgrid");
  assert.equal(lookKit.getLook("fjordgrid").bg, fjordLight.lookKit.bg);
  assert.deepEqual(Object.keys(lookKit.LOOKS).sort(), ["editorial", "obsidian", "studio", "swiss"]);

  // Verify drawStageBackdrop uses forged tokens rather than obsidian hardcoded hexes
  const capturedStops = [];
  const baseCanvas = makeMockCanvas2D();
  baseCanvas.ctx.createLinearGradient = () => ({
    addColorStop(pos, color) {
      capturedStops.push({ type: "linear", pos, color });
    },
  });
  baseCanvas.ctx.createRadialGradient = () => ({
    addColorStop(pos, color) {
      capturedStops.push({ type: "radial", pos, color });
    },
  });

  const resolvedLight = charts.drawStageBackdrop(baseCanvas.ctx, fjordLight.lookKit);
  assert.equal(resolvedLight.id, "fjordgrid");
  assert.equal(resolvedLight.isDark, false);
  assert.equal(resolvedLight.sem.warn, fjordLight.lookKit.warn, "resolveLook must use look.warn without ad-hoc override");
  assert.equal(resolvedLight.sem.metaInk, fjordLight.lookKit.inkMuted, "resolveLook must use look.inkMuted without ad-hoc override");
  assert(
    capturedStops.some((s) => s.type === "linear" && s.color === fjordLight.lookKit.bgTop),
    "backdrop linear gradient must start at forged bgTop",
  );
  assert(
    capturedStops.some((s) => s.type === "linear" && s.color === fjordLight.lookKit.bgBottom),
    "backdrop linear gradient must end at forged bgBottom",
  );
  assert(
    !capturedStops.some((s) => s.color === "#0B0E16" || s.color === "#07090E"),
    "custom forged look must never fall back to obsidian backdrop hexes",
  );

  // All 5 primitives render deterministically & respect legibility floor on custom light & dark forged looks
  const sampleData = makeSampleChartData();
  const primitiveNames = ["morphBars", "slopeShift", "zoomOutlier", "annotatedTimeline", "counterfactualSplit"];
  for (const forged of [fjordLight, aegisDark]) {
    for (const name of primitiveNames) {
      const a = makeMockCanvas2D();
      const b = makeMockCanvas2D();
      charts[name](a.ctx, forged.lookKit, sampleData, { progress: 0.88, timeSec: 4.2 });
      charts[name](b.ctx, forged.lookKit, sampleData, { progress: 0.88, timeSec: 4.2 });
      assert(a.ops.length > 20, `${name} (${forged.lookKit.id}) should draw full scene`);
      assert.deepEqual(a.ops, b.ops, `${name} (${forged.lookKit.id}) must draw deterministically`);
      for (const f of a.fonts) {
        const m = /(\d+(?:\.\d+)?)px/.exec(f);
        assert(m && Number(m[1]) >= charts.LEGIBILITY.MIN_META_PX, `${name} (${forged.lookKit.id}) broke legibility floor: ${f}`);
      }
    }
  }
});

test("foley.py exposes two-pass linear loudnorm CLI and helpers while remaining backward-compatible", () => {
  const foleySrc = read("production/kit/foley.py");
  assert(foleySrc.includes("def measure_loudnorm("));
  assert(foleySrc.includes("def apply_linear_loudnorm("));
  assert(foleySrc.includes("linear_loudnorm=False"));
  assert(foleySrc.includes("--linear-loudnorm"));
  assert(foleySrc.includes("linear=true"));
  assert(foleySrc.includes("DEFAULT_LINEAR_LOUDNORM_LRA = 7.0"));
  assert(foleySrc.includes("DEFAULT_LINEAR_LOUDNORM_LUFS = -16.0"));
});

test("rehearsal/eye-physics.py exists, exposes physics CLI flags, and passes --help and --self-test", (t) => {
  assert(fs.existsSync("rehearsal/eye-physics.py"), "rehearsal/eye-physics.py must exist");
  const pkg = JSON.parse(read("package.json"));
  assert.equal(
    pkg.scripts["rehearsal:physics"],
    "uv run --with numpy,scipy,pillow python rehearsal/eye-physics.py",
  );

  const src = read("rehearsal/eye-physics.py");
  assert(src.includes("focal_dominance_margin"));
  assert(src.includes("cognitive_load_index"));
  assert(src.includes("simulate_projector_15m"));
  assert(src.includes("simulate_cvd"));
  assert(src.includes("--atlas"));
  assert(src.includes("--self-test"));

  let hasUv = false;
  try {
    execFileSync("uv", ["--version"], { stdio: "ignore" });
    hasUv = true;
  } catch {
    hasUv = false;
  }
  if (!hasUv) {
    t.skip("uv is not installed on PATH");
    return;
  }

  const helpOut = execFileSync(
    "uv",
    ["run", "--with", "numpy,scipy,pillow", "python", "rehearsal/eye-physics.py", "--help"],
    { encoding: "utf8" },
  );
  assert(helpOut.includes("--atlas"));
  assert(helpOut.includes("--json"));
  assert(helpOut.includes("--self-test"));

  const selfTestOut = execFileSync(
    "uv",
    ["run", "--with", "numpy,scipy,pillow", "python", "rehearsal/eye-physics.py", "--self-test"],
    { encoding: "utf8" },
  );
  assert(selfTestOut.includes("PASSED"));
});

test("shot-grammar.mjs detects monotony, <18px micro-labels, and rigid A/V lock while scoring clean 6-scale cinema plans 100/100", () => {
  assert.equal(VALID_SCALES.length, 6);
  assert.equal(MIN_MICRO_LABEL_PX, 18);
  assert.deepEqual(VALID_SCALES, [
    "MACRO_WORLD",
    "HERO_STAT",
    "DATA_PROOF",
    "HUMAN_ARTIFACT",
    "TENSION_CONTRAST",
    "QUIET_BREATH",
  ]);

  const cli = parseShotGrammarArgs(["--plan", "plan.json", "--json", "hb.json", "--strict"]);
  assert.equal(cli.plan, "plan.json");
  assert.equal(cli.jsonOut, "hb.json");
  assert.equal(cli.strict, true);
  assert.throws(() => parseShotGrammarArgs(["--bogus"]), /Unknown option/);

  // Explicit classification respects valid scales and infers scales when omitted
  assert.equal(classifyShotScale({ shotScale: "HERO_STAT" }, 0, 5), "HERO_STAT");
  assert.equal(classifyShotScale({ id: "exhale", pause: 1.4, spoken: "Hold here." }, 2, 5), "QUIET_BREATH");
  assert.equal(classifyShotScale({ id: "dispatch-log", spoken: "One operator note." }, 2, 5), "HUMAN_ARTIFACT");

  const { monotonousPlan, cinemaPlan } = buildShotGrammarFixtures();
  const bad = analyzePacing(monotonousPlan);
  const badCodes = new Set(bad.diagnostics.map((d) => d.code));
  assert(badCodes.has("CONSECUTIVE_SCALE_REPEAT"));
  assert(badCodes.has("NO_QUIET_BREATH_IN_FILM"));
  assert(badCodes.has("FLAT_PACING_VARIANCE"));
  assert(badCodes.has("RIGID_AV_LOCK"));
  assert(badCodes.has("UNIFORM_TRANSITIONS"));
  assert(badCodes.has("MICRO_LABEL_BELOW_FLOOR"));
  assert(bad.summary.microLabelViolationCount >= 2);
  assert(bad.summary.healthScore < 40);

  // Adding a single <18px label to an otherwise clean cinema plan must trigger MICRO_LABEL_BELOW_FLOOR and drop score
  const microLabelPlan = structuredClone(cinemaPlan);
  microLabelPlan.beats[2].labels = [{ text: "axis-tick", fontSizePx: 13 }];
  const withTinyLabel = analyzePacing(microLabelPlan);
  assert(withTinyLabel.diagnostics.some((d) => d.code === "MICRO_LABEL_BELOW_FLOOR" && d.measuredPx === 13));
  assert(withTinyLabel.summary.healthScore < 100);

  // Clean 6-scale cinema plan achieves 100/100 with 0 violations and detailed pacing series
  const good = analyzePacing(cinemaPlan);
  assert.equal(good.diagnostics.length, 0);
  assert.equal(good.summary.healthScore, 100);
  assert.equal(good.summary.cinemaRhythmScore, 100);
  assert.equal(good.summary.uniqueScaleCount, 6);
  assert.equal(good.summary.lockedCutCount, 0);
  assert(good.series.length > 100);
  assert(good.series.some((pt) => pt.avOverlap === true));

  const selfRes = runShotGrammarSelfTest();
  assert.equal(selfRes.passed, true);
  assert.equal(selfRes.cinemaScore, 100);
});

test("cinema-cut.mjs compiles clause-anchored J/L-cut timelines, sonic bridges, WebVTT sidecars, and zero-URL heartbeat HTML", () => {
  const cli = parseCinemaCutArgs([
    "--plan",
    "plan.json",
    "--out",
    "build/tl.json",
    "--vtt",
    "build/film.vtt",
    "--heartbeat",
    "build/hb.html",
  ]);
  assert.equal(cli.plan, "plan.json");
  assert.equal(cli.out, "build/tl.json");
  assert.equal(cli.vtt, "build/film.vtt");
  assert.equal(cli.heartbeat, "build/hb.html");
  assert.throws(() => parseCinemaCutArgs(["--mode", "invalid"]), /--mode must be/);

  const plan = buildCinemaCutSelfTestPlan();
  const timeline = compileCinemaTimeline(plan, null, { mode: "cinema", fps: 30 });
  assert.equal(timeline.heartbeat.summary.healthScore, 100);
  assert.equal(timeline.heartbeat.diagnostics.length, 0);
  assert(timeline.heartbeat.summary.jCutCount >= 2);
  assert(timeline.heartbeat.summary.lCutCount >= 2);
  assert.equal(timeline.heartbeat.summary.lockedCutCount, 0);

  // Verify J/L-cut overlap math and contiguous visual coverage
  assert.equal(timeline.beats[0].visualStart, 0);
  assert.equal(timeline.beats[timeline.beats.length - 1].visualEnd, timeline.durationSec);
  for (let i = 1; i < timeline.beats.length; i++) {
    const prev = timeline.beats[i - 1];
    const curr = timeline.beats[i];
    assert(Math.abs(curr.visualStart - prev.visualEnd) <= 0.002, `Visual continuity failed at ${curr.id}`);
    assert(
      Math.abs(curr.visualStart - (curr.audioStart + curr.avOffsetSec)) <= 0.002,
      `Offset math failed at ${curr.id}`,
    );
    if (curr.cutType === "J_CUT") {
      assert(curr.avOffsetSec >= 0.6 && curr.avOffsetSec <= 1.1, `J-cut offset out of range: ${curr.avOffsetSec}`);
    } else if (curr.cutType === "L_CUT") {
      assert(curr.avOffsetSec <= -0.6 && curr.avOffsetSec >= -1.0, `L-cut offset out of range: ${curr.avOffsetSec}`);
    }
    assert(curr.anchor && curr.anchor.token, `Missing word/clause anchor at ${curr.id}`);
    assert(Object.prototype.hasOwnProperty.call(TRANSITION_SPECS, curr.transition));
  }

  // Verify narrative-driven cut direction allows consecutive J-cuts on rising reveals (not mechanical alternation)
  const risingTensionPlan = {
    title: "Rising Tension Sequence",
    beats: [
      { id: "open", shotScale: "MACRO_WORLD", spoken: "Four regions ran at steady baseline load.", seconds: 6.5 },
      { id: "stat", shotScale: "HERO_STAT", spoken: "Suddenly, ninety thousand circuits tripped together.", seconds: 6.5 },
      { id: "contrast", shotScale: "TENSION_CONTRAST", spoken: "Instead of recovering in seconds, the grid split in half.", seconds: 7.0 },
      { id: "breath", shotScale: "QUIET_BREATH", spoken: "Silence filled the control room.", seconds: 6.0 },
    ],
  };
  const risingTl = compileCinemaTimeline(risingTensionPlan);
  assert.equal(risingTl.beats[1].cutType, "J_CUT", "HERO_STAT reveal should use J-cut audio lead");
  assert.equal(risingTl.beats[2].cutType, "J_CUT", "TENSION_CONTRAST turn should allow consecutive J-cut");
  assert.equal(risingTl.beats[3].cutType, "L_CUT", "QUIET_BREATH exhale should use L-cut visual linger");

  // Sonic bridges and Layer 1 two-pass linear loudnorm compatibility
  assert.equal(timeline.sonicBridges.length, timeline.beats.length - 1);
  assert.equal(timeline.soundSpec.scorePresetsCompatible, true);
  assert.deepEqual(timeline.soundSpec.loudnorm, LOUDNORM_SPEC);
  assert.equal(timeline.soundSpec.loudnorm.mode, "linear-two-pass");
  assert.equal(timeline.soundSpec.loudnorm.lra, 7);
  assert(timeline.soundSpec.hushWindows.length >= 1);

  // Automatic WebVTT sidecar captions
  const vtt = generateWebVtt(timeline);
  assert(vtt.startsWith("WEBVTT\n\n"));
  const cueMatches = [...vtt.matchAll(/(\d{2}:\d{2}:\d{2}\.\d{3}) --> (\d{2}:\d{2}:\d{2}\.\d{3})/g)];
  assert(cueMatches.length >= timeline.beats.length, "Expected at least one VTT cue per beat");
  const parseVttSec = (ts) => {
    const [h, m, s] = ts.split(":");
    return Number(h) * 3600 + Number(m) * 60 + Number(s);
  };
  let lastEnd = 0;
  for (const m of cueMatches) {
    const start = parseVttSec(m[1]);
    const end = parseVttSec(m[2]);
    assert(start >= lastEnd - 0.002, `VTT cues must be monotonic: ${m[1]} < ${lastEnd}`);
    assert(end > start, `VTT cue end must exceed start: ${m[0]}`);
    lastEnd = end;
  }

  // Offline interactive heartbeat HTML contains 0 external URLs
  const html = renderHeartbeatHtml(timeline);
  assert(!/https?:\/\//i.test(html), "Heartbeat HTML must contain 0 external URLs");
  assert(html.includes("nleTimeline") && html.includes("heartbeatSvg") && html.includes("cutTable"));

  const selfRes = runCinemaCutSelfTest();
  assert.equal(selfRes.passed, true);
});

test("render-canvas.mjs accepts --cinema-plan / --timeline without breaking existing flags and advertises it in --help", () => {
  const withPlan = parseRenderCanvasArgs([
    "film.html",
    "--cinema-plan",
    "build/timeline.json",
    "--capture",
    "fast",
    "--sheets-only",
    "--sheet",
    "build/sheet.jpg",
    "--aspect",
    "9:16",
  ]);
  assert.equal(withPlan.cinemaPlan, "build/timeline.json");
  assert.equal(withPlan.capture, "fast");
  assert.equal(withPlan.sheetsOnly, true);
  assert.equal(withPlan.aspect, "9:16");
  assert.equal(withPlan.width, 1080);
  assert.equal(withPlan.height, 1920);

  const withAlias = parseRenderCanvasArgs(["film.html", "--timeline", "build/tl.json"]);
  assert.equal(withAlias.cinemaPlan, "build/tl.json");

  // resolveCinemaTimeline handles both raw plans and pre-compiled cinema timelines
  const rawPlan = buildCinemaCutSelfTestPlan();
  const fromRaw = resolveCinemaTimeline(rawPlan, { fps: 30, width: 1920, height: 1080 });
  assert.equal(fromRaw.schemaVersion, "storysmith-cinema-timeline/v1");
  const fromCompiled = resolveCinemaTimeline(fromRaw);
  assert.strictEqual(fromCompiled, fromRaw);

  const helpOut = execFileSync("node", ["production/kit/render-canvas.mjs", "--help"], {
    encoding: "utf8",
  });
  assert(helpOut.includes("--cinema-plan"));
  assert(helpOut.includes("--timeline"));
  assert(helpOut.includes("window.__CINEMA_TIMELINE__"));
});

function makeInteractiveFixture() {
  const story = sample();
  story.sources = [
    {
      id: "pilot-adoption",
      locator: "pilot-cohort-summary.csv",
      evidence: "Cohort deflection ranged from 25% to 55% with a 42% baseline.",
      limit: "Observed pilot deflection ranged from 25% to 55% across four cohorts; extrapolation outside 25% to 55% is unverified.",
    },
    {
      id: "pilot-csat",
      locator: "csat-audit.csv",
      evidence: "Baseline CSAT held at 91.4% with churn delta bounded between -0.4pp and +0.8pp.",
      limit: "Observed churn delta spanned -0.4pp to +0.8pp during the 90-day pilot.",
    },
  ];
  story.interactiveModel = {
    constants: {
      monthlyVolume: 18000,
      unitSavings: 18,
      fixedAnnualCost: 420000,
      buildCostOneTime: 420000,
      portfolioArr: 48000000,
      baselineCsat: 91.4,
      hurdlePaybackMonths: 12,
    },
    levers: [
      {
        id: "deflection",
        label: "Deflection Rate",
        unit: "%",
        baseline: 42,
        min: 15,
        max: 75,
        step: 1,
        verifiedMin: 25,
        verifiedMax: 55,
        sourceId: "pilot-adoption",
      },
      {
        id: "churnDelta",
        label: "Churn Delta",
        unit: "pp",
        baseline: 0,
        min: -0.5,
        max: 3.0,
        step: 0.1,
        verifiedMin: -0.4,
        verifiedMax: 0.8,
        sourceId: "pilot-csat",
      },
    ],
    outputs: [
      {
        id: "netAnnual",
        label: "Net Annual Savings",
        format: "usd_compact",
        formula: "monthlyVolume * (deflection / 100) * unitSavings * 12 - fixedAnnualCost - portfolioArr * max(0, churnDelta) / 100",
      },
      {
        id: "paybackMonths",
        label: "Payback",
        format: "months",
        formula: "netAnnual > 0 ? buildCostOneTime / (netAnnual / 12) : 99.9",
      },
      {
        id: "csatPct",
        label: "Projected CSAT",
        format: "pct",
        formula: "clamp(baselineCsat - max(0, churnDelta) * 1.4, 70, 99)",
      },
    ],
    killSwitches: [
      {
        id: "csat-floor",
        label: "CSAT 90% Kill-Switch",
        metric: "csatPct",
        op: "<",
        threshold: 90.0,
        action: "Automatically roll back to human routing when CSAT drops below 90%.",
      },
    ],
    presets: [
      {
        id: "verified_base",
        label: "Verified Baseline",
        tag: "Pilot Anchor",
        values: { deflection: 42, churnDelta: 0 },
      },
      {
        id: "slow_adoption",
        label: "Slow Adoption (29%)",
        tag: "In-Bounds Stress",
        values: { deflection: 29, churnDelta: 0 },
      },
      {
        id: "churn_spike",
        label: "Churn Spike (+2.0pp)",
        tag: "Kill-Switch Trip",
        values: { deflection: 42, churnDelta: 2.0 },
      },
    ],
  };

  // Compute exact preset values for clean Q&A cards
  const slowEv = evaluateModel(story.interactiveModel, { deflection: 29, churnDelta: 0 }, story.sources);
  const churnEv = evaluateModel(story.interactiveModel, { deflection: 42, churnDelta: 2.0 }, story.sources);
  story.qaBattleCard = [
    {
      id: "qa-slow",
      persona: "CFO",
      question: "What if adoption is 30% slower?",
      spokenCounter: `At 29% deflection inside our 25%–55% pilot band, net annual savings hold at ${slowEv.metrics.netAnnual.exactDisplay} with ${slowEv.metrics.paybackMonths.exactDisplay} payback.`,
      ifPressedProof: "Source: pilot-adoption verified 25%–55% cohort range.",
      presetId: "slow_adoption",
    },
    {
      id: "qa-churn",
      persona: "CFO",
      question: "What if churn climbs two percentage points?",
      spokenCounter: `At +2.0pp churn, net value drops to ${churnEv.metrics.netAnnual.exactDisplay} and CSAT falls to ${churnEv.metrics.csatPct.exactDisplay}, tripping our 90% kill-switch to roll back before churn compounds.`,
      ifPressedProof: "Kill-switch threshold is enforced automatically at 90% CSAT.",
      presetId: "churn_spike",
    },
  ];
  return story;
}

test("sensitivity-engine.mjs enforces Epistemic Precision Degradation outside verified bounds and evaluates kill-switches", () => {
  assert.equal(evaluateFormula("2 + 3 * 4", {}), 14);
  assert.equal(evaluateFormula("clamp(max(10, 25) - 5, 0, 15)", {}), 15);
  assert.equal(evaluateFormula("a > 5 ? 100 : 50", { a: 6 }), 100);

  const story = makeInteractiveFixture();
  const model = normalizeInteractiveModel(story.interactiveModel);

  // 1. Verified Baseline
  const base = evaluateModel(model, {}, story.sources);
  assert.equal(base.epistemicState, "verified");
  assert.equal(base.epistemicBadge, "Verified Baseline");
  assert.equal(base.degraded, false);
  assert.equal(base.killSwitchTripped, false);
  assert.equal(base.metrics.netAnnual.display, base.metrics.netAnnual.exactDisplay);

  // 2. Non-baseline still inside [verifiedMin, verifiedMax] -> exact precision, In-Bounds Modeled
  const inBounds = evaluateModel(model, { deflection: 29, churnDelta: 0 }, story.sources);
  assert.equal(inBounds.epistemicState, "in-bounds");
  assert.equal(inBounds.epistemicBadge, "In-Bounds Modeled");
  assert.equal(inBounds.degraded, false);
  assert.equal(inBounds.boundaryWarnings.length, 0);
  assert.equal(inBounds.metrics.netAnnual.display, inBounds.metrics.netAnnual.exactDisplay);

  // 3. Outside verified bounds -> Epistemic Precision Degradation (range display + warning banner)
  const extrap = evaluateModel(model, { deflection: 70, churnDelta: 0 }, story.sources);
  assert.equal(extrap.epistemicState, "extrapolated");
  assert.equal(extrap.epistemicBadge, "Extrapolated — Outside Pilot Bounds");
  assert.equal(extrap.degraded, true);
  assert.equal(extrap.precisionMode, "degraded");
  assert.equal(extrap.boundaryWarnings.length, 1);
  assert.equal(extrap.boundaryWarnings[0].leverId, "deflection");
  assert(extrap.warningBanner && extrap.warningBanner.includes("Extrapolated"));
  assert(extrap.metrics.netAnnual.display.startsWith("~"), "Degraded USD display must render an approximate range");
  assert(extrap.metrics.netAnnual.display.includes("–"), "Degraded display must show a bounded uncertainty range");

  // 4. Kill-switch breach on churn spike (+2.0pp pushes CSAT to 88.6% < 90.0%)
  const tripped = evaluateModel(model, { deflection: 42, churnDelta: 2.0 }, story.sources);
  assert.equal(tripped.killSwitchTripped, true);
  assert.equal(tripped.verdictStatus, "abort");
  assert.equal(tripped.triggeredKillSwitches.length, 1);
  assert.equal(tripped.triggeredKillSwitches[0].id, "csat-floor");
  assert.equal(tripped.degraded, true);
});

test("deliver-live.mjs compiles zero-URL Live Stage Deck passing strict contract with built-in looks and forged themes", () => {
  const defaults = parseDeliverLiveArgs([]);
  assert.equal(defaults.source, "launch/calls/story.json");
  assert.equal(defaults.look, null);
  assert.equal(defaults.theme, null);
  assert.throws(() => parseDeliverLiveArgs(["--look", "invalid"]), /Invalid --look/);
  assert.throws(() => parseDeliverLiveArgs(["--unknown"]), /Unknown option/);

  const story = makeInteractiveFixture();

  // Built-in look (obsidian)
  const obsidianHtml = renderLiveStageHtml(story, { look: "obsidian" });
  assert(!/https?:\/\//i.test(obsidianHtml), "Live Stage Deck must contain 0 external URLs");
  assert(obsidianHtml.includes('data-look="obsidian"'));
  assert(obsidianHtml.includes("Verified Baseline"));
  assert(obsidianHtml.includes("Reset to Verified"));
  assert(obsidianHtml.includes("Q&amp;A Battle Card"));
  assert(obsidianHtml.includes("Presenter Teleprompter"));
  for (const src of story.sources) {
    assert(obsidianHtml.includes(src.limit), `Live Stage Deck must preserve source caveat: ${src.limit}`);
  }
  const obsidianAudit = checkArtifactContract(story, obsidianHtml, {
    strict: true,
    artifactName: "live-stage-obsidian.html",
    paletteMode: "dark",
  });
  assert.equal(obsidianAudit.ok, true, `Strict contract failed: ${JSON.stringify(obsidianAudit.findings)}`);

  // Layer 1 forged custom theme via --theme JSON file
  const forged = forgeTheme({
    name: "NordicGrid",
    primary: "#0E5A6D",
    accent: "#E5A93C",
    surface: "light",
    tone: "technical",
    density: "airy",
  });
  const tmpDir = fs.mkdtempSync("/tmp/storysmith-live-");
  try {
    const storyPath = `${tmpDir}/story.json`;
    const themePath = `${tmpDir}/forged-theme.json`;
    const outPath = `${tmpDir}/live-forged.html`;
    fs.writeFileSync(storyPath, JSON.stringify(story, null, 2));
    fs.writeFileSync(themePath, JSON.stringify(forged, null, 2));

    const res = deliverLive(storyPath, { out: outPath, theme: themePath, verify: true, strict: true });
    assert.equal(res.look, "nordicgrid");
    assert.equal(res.mode, "light");
    assert.equal(res.verification.ok, true, `Forged theme strict contract failed: ${JSON.stringify(res.verification.findings)}`);
    assert(!/https?:\/\//i.test(res.html), "Forged-theme Live Stage Deck must contain 0 external URLs");
    assert(res.html.includes(forged.lookKit.bg), "Forged theme bg token must be embedded in Live Stage Deck CSS");

    // Story without interactiveModel degrades gracefully
    const plainStory = sample();
    const plainHtml = renderLiveStageHtml(plainStory, { look: "swiss" });
    assert(plainHtml.includes("No interactive levers configured"));
    assert(!/https?:\/\//i.test(plainHtml));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("check-coherence.mjs enforces preset-qa-drift, model-bounds-vs-sources, and kill-switch-parity only on interactive stories", () => {
  // 1. Existing non-interactive story is 100% unaffected
  const plainFindings = [];
  checkInteractiveHonesty(sample(), plainFindings);
  assert.equal(plainFindings.length, 0);

  // 2. Clean interactive fixture passes all 3 mechanical guardrails with 0 errors
  const clean = makeInteractiveFixture();
  const cleanFindings = [];
  checkInteractiveHonesty(clean, cleanFindings);
  assert.equal(cleanFindings.length, 0, `Expected 0 interactive findings on clean fixture, got: ${JSON.stringify(cleanFindings)}`);

  // 3. Broken fixture A: preset-qa-drift (numeric outcome drift + omitted kill-switch breach)
  const driftStory = makeInteractiveFixture();
  driftStory.qaBattleCard[0].spokenCounter = "At 29% deflection, net annual savings stay at $1.95M with 2.1 months payback.";
  driftStory.qaBattleCard[1].spokenCounter = "At +2.0pp churn, net value holds at $250k and CSAT lands at 88.6% with minimal impact.";
  const driftFindings = [];
  checkInteractiveHonesty(driftStory, driftFindings);
  const driftRules = driftFindings.filter((f) => f.rule === "preset-qa-drift");
  assert(driftRules.length >= 2, `Expected >=2 preset-qa-drift findings, got: ${JSON.stringify(driftFindings)}`);
  assert(
    driftRules.some((f) => /omits the kill-switch/i.test(f.message)),
    "preset-qa-drift must flag Q&A counter omitting a triggered kill-switch",
  );
  assert(
    driftRules.some((f) => /\$1\.95M/.test(f.message)),
    "preset-qa-drift must flag Q&A counter citing drifted USD outcome",
  );

  // 4. Broken fixture B: model-bounds-vs-sources (missing bounds + missing source limit + out-of-range bounds)
  const boundsStory = makeInteractiveFixture();
  delete boundsStory.interactiveModel.levers[0].verifiedMin;
  boundsStory.interactiveModel.levers[1].verifiedMax = 2.5; // exceeds sources[].limit (-0.4pp to +0.8pp)
  const boundsFindings = [];
  checkInteractiveHonesty(boundsStory, boundsFindings);
  const boundErrors = boundsFindings.filter((f) => f.rule === "model-bounds-vs-sources");
  assert(boundErrors.length >= 2, `Expected >=2 model-bounds-vs-sources errors, got: ${JSON.stringify(boundsFindings)}`);

  // 5. Broken fixture C: kill-switch-parity (Q&A cites 95% kill-switch vs model's 90%, preset claims trip without tripping)
  const ksStory = makeInteractiveFixture();
  ksStory.qaBattleCard[1].spokenCounter = ksStory.qaBattleCard[1].spokenCounter.replace("90% kill-switch", "95% kill-switch");
  ksStory.interactiveModel.presets[1].killSwitchTripped = true; // slow_adoption does NOT trip 90% CSAT floor
  const ksFindings = [];
  checkInteractiveHonesty(ksStory, ksFindings);
  const ksErrors = ksFindings.filter((f) => f.rule === "kill-switch-parity");
  assert(ksErrors.length >= 2, `Expected >=2 kill-switch-parity errors, got: ${JSON.stringify(ksFindings)}`);
});

test("intake/mine-corpus.mjs detects contradictions, CSV mismatches, orphan claims, caveats, drifts, and unseen domain corpora", () => {
  assert.equal(parseMineCorpusArgs(["--help"]).help, true);
  assert.equal(parseMineCorpusArgs(["--self-test"]).selfTest, true);
  assert.throws(() => parseMineCorpusArgs(["--unknown-opt"]), /Unknown option/);

  // Built-in deterministic two-corpus self-test (multi-file corpus + unseen clinic domain)
  const selfTestLines = runMineCorpusSelfTest();
  assert.equal(selfTestLines.length, 2);
  assert(selfTestLines.every((line) => line.startsWith("PASS ")));

  // Direct API test on a fresh temporary synthetic corpus (zero private data)
  const tmpDir = fs.mkdtempSync(join(tmpdir(), "storysmith-discover-unit-"));
  try {
    fs.writeFileSync(
      join(tmpDir, "01-telemetry-metrics.csv"),
      [
        "# Caveat: Sample n = 200 accounts during holiday promotion week caused seasonal skew.",
        "segment,order_share_pct,q3_latency_ms,q4_latency_ms,latency_change_pct,v2_gmv_migrated_pct",
        "cached_card,30,1000,560,-44.0,88",
        "new_checkout,70,2000,1760,-12.0,55",
        "all_orders_weighted,100,1700,1333,-21.6,64",
      ].join("\n"),
    );
    fs.writeFileSync(
      join(tmpDir, "02-draft-memo.md"),
      [
        "# DRAFT Q2 Migration Update",
        "Date: March 15, 2026",
        "Checkout latency improved 44% faster across all customers.",
        "The outage incident impact was only $190K.",
        "Migration is 92% complete ahead of cutover.",
        "This puts us 18 months ahead of competitors and unlocks $3.8M in guaranteed upsell.",
      ].join("\n"),
    );
    fs.writeFileSync(
      join(tmpDir, "03-standup-notes.txt"),
      [
        "Date: March 14, 2026",
        "Eng Lead: 44% faster was only cached cards; overall median latency improved 21.6%.",
        "PM: Only 78% of merchant accounts are switched, representing 64% of checkout GMV.",
      ].join("\n"),
    );
    fs.writeFileSync(
      join(tmpDir, "04-finance-reconciliation.md"),
      [
        "# FP&A Incident Reconciliation",
        "Date: March 15, 2026",
        "All-in P&L margin impact was $520K ($190K direct cart loss + $210K preliminary SLA credits + $120K overtime).",
        "Limitation: $210K SLA credits are preliminary because 2 enterprise disputes remain unaudited.",
        "Verified telemetry confirms 64% of checkout GMV is migrated to v2.",
      ].join("\n"),
    );

    const ledger = scanCorpus(tmpDir);
    assert.equal(ledger.summary.fileCount, 4);
    assert(ledger.assertions.length > 0);
    assert(ledger.assertions.every((a) => /^[^:]+:\d+$/.test(a.locator)), "Every assertion must have exact file:line locator");
    assert(ledger.contradictions.length >= 3, `Expected >=3 contradictions, got ${ledger.contradictions.length}`);
    assert(ledger.csvMismatches.length >= 1, `Expected >=1 CSV mismatch, got ${ledger.csvMismatches.length}`);
    assert(ledger.orphanClaims.length >= 1, `Expected >=1 orphan claim, got ${ledger.orphanClaims.length}`);
    assert(ledger.caveats.length >= 2, `Expected >=2 caveats, got ${ledger.caveats.length}`);
    assert(ledger.definitionDrifts.length >= 1, `Expected >=1 definition/date drift, got ${ledger.definitionDrifts.length}`);

    const md = formatLedgerMarkdown(ledger);
    assert(md.includes("Cross-Document Contradictions"));
    assert(md.includes("CSV Ground-Truth Mismatches"));
    assert(md.includes("Unsupported Orphan Claims"));
    assert(md.includes("Buried Caveats"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("intake/render-dossier.mjs emits zero-external-URL offline Discovery Dossier HTML in full and fallback modes", () => {
  assert.equal(parseRenderDossierArgs(["--help"]).help, true);
  assert.equal(parseRenderDossierArgs(["--self-test"]).selfTest, true);
  assert.throws(() => parseRenderDossierArgs(["--look", "neon"]), /Invalid --look/);
  assert.throws(() => parseRenderDossierArgs(["--bogus"]), /Unknown option/);

  // Built-in self-test verifies both full (--angles) and ledger-only fallback modes
  const stLines = runRenderDossierSelfTest();
  assert.equal(stLines.length, 2);
  assert(stLines.every((line) => line.startsWith("PASS ")));

  // Explicit Look-Kit check & structural assertions across full and ledger-only modes
  const { ledger, angles } = buildSelfTestDossierData();
  const fullHtml = renderDossierHtml(ledger, angles, { look: "editorial" });
  assert(fullHtml.startsWith("<!doctype html>"));
  assert(!/https?:\/\//i.test(fullHtml), "Discovery Dossier must contain 0 external URLs");
  assert(fullHtml.includes('data-look="editorial"'));
  assert(fullHtml.includes("Contradiction Radar"));
  assert(fullHtml.includes("01-draft.md:3"));
  assert(fullHtml.includes("What This Angle Cuts"));
  assert(fullHtml.includes("Three Surgical Socratic Questions"));

  const fallbackHtml = renderDossierHtml(ledger, null, { look: "swiss" });
  assert(fallbackHtml.startsWith("<!doctype html>"));
  assert(!/https?:\/\//i.test(fallbackHtml), "Fallback dossier must contain 0 external URLs");
  assert(fallbackHtml.includes('data-look="swiss"'));
  assert(fallbackHtml.includes("Contradiction Radar"));
});

test("skill symlink parity: all six core StorySmith skills are linked under .agents/skills and .claude/skills", () => {
  const expectedSkills = [
    "storysmith",
    "story-discovery",
    "story-architecture",
    "story-rehearsal",
    "story-production",
    "story-redteam",
  ];

  for (const name of expectedSkills) {
    const canonicalSkill = join("skills", name, "SKILL.md");
    assert(fs.existsSync(canonicalSkill), `Missing canonical skill file: ${canonicalSkill}`);

    for (const root of [".agents/skills", ".claude/skills"]) {
      const linkPath = join(root, name);
      const stat = fs.lstatSync(linkPath);
      assert(stat.isSymbolicLink(), `${linkPath} must be a relative symlink`);
      const target = fs.readlinkSync(linkPath);
      assert.equal(target, `../../skills/${name}`, `${linkPath} should point to ../../skills/${name}`);
      assert(fs.existsSync(join(linkPath, "SKILL.md")), `${linkPath}/SKILL.md must resolve cleanly`);
    }
  }
});

test("color-script.mjs enforces brand-aware 3-position intensity defaults (0.55 unbranded vs 0.0 brand-locked) and explicit overrides", () => {
  assert.deepEqual(INTENSITY_PRESETS, { static: 0.0, executive: 0.55, cinema: 1.0 });

  // Unbranded Look-Kits default to Executive (0.55) on narrative arcs and Static (0.0) on static arc
  for (const look of ["obsidian", "editorial", "swiss", "studio"]) {
    const cs = compileColorScript({ base: look, arc: "classic-arc" });
    assert.equal(cs.base.brandLocked, false);
    assert.equal(cs.arc.intensity, 0.55, `${look} unbranded classic-arc should default to 0.55 Executive`);
    assert.equal(cs.arc.intensityPreset, "executive");
    assert.equal(cs.arc.intensitySource, "unbranded-executive-default");

    const staticCs = compileColorScript({ base: look, arc: "static" });
    assert.equal(staticCs.arc.intensity, 0.0);
    assert.equal(staticCs.arc.intensityPreset, "static");
  }

  // Corporate brand-locked themes (theme-forge presets & forged bundles) default to Static (0.0)
  for (const preset of ["fjordgrid", "aegisops", "lumencare"]) {
    const cs = compileColorScript({ base: preset, arc: "classic-arc" });
    assert.equal(cs.base.brandLocked, true);
    assert.equal(cs.arc.intensity, 0.0, `${preset} brand-locked theme must default to 0.0 Static`);
    assert.equal(cs.arc.intensityPreset, "static");
    assert.equal(cs.arc.intensitySource, "brand-lock-default");
    assert.equal(cs.summary.maxSurfaceDriftDeltaE, 0);
  }

  const customBrand = forgeTheme({
    name: "Northwind Energy",
    primaryHex: "#0B4F6C",
    accentHex: "#D97706",
    surface: "light",
    tone: "technical",
    density: "structured",
  });
  const lockedByBundle = compileColorScript({ base: customBrand, arc: "classic-arc" });
  assert.equal(lockedByBundle.base.brandLocked, true);
  assert.equal(lockedByBundle.arc.intensity, 0.0);

  // Explicit opt-in overrides are respected on brand-locked themes
  const optInNumeric = compileColorScript({ base: customBrand, arc: "classic-arc", intensity: 0.35 });
  assert.equal(optInNumeric.base.brandLocked, true);
  assert.equal(optInNumeric.arc.intensity, 0.35);
  assert.equal(optInNumeric.arc.intensitySource, "explicit");
  assert(optInNumeric.summary.maxSurfaceDriftDeltaE > 0);

  const optInNamed = resolveIntensity({ intensity: "cinema", brandLocked: true, arc: "classic-arc" });
  assert.equal(optInNamed.value, 1.0);
  assert.equal(optInNamed.preset, "cinema");

  // CLI flag parsing & --theme implies brand-locked unless overridden
  const parsedTheme = parseColorScriptArgs(["--theme", "fjordgrid", "--arc", "classic-arc"]);
  assert.equal(parsedTheme.brandLocked, true);
  assert.equal(parsedTheme.base, "fjordgrid");
  assert.equal(parsedTheme.intensity, null);

  const parsedOptIn = parseColorScriptArgs(["--theme", "fjordgrid", "--intensity", "0.55"]);
  assert.equal(parsedOptIn.brandLocked, true);
  assert.equal(parsedOptIn.intensity, 0.55);

  const cliOut = execFileSync(
    process.execPath,
    ["production/kit/color-script.mjs", "--base", "obsidian", "--arc", "classic-arc"],
    { encoding: "utf8" },
  );
  const cliJson = JSON.parse(cliOut);
  assert.equal(cliJson.arc.intensity, 0.55);
  assert.equal(cliJson.summary.allBeatsPassed, true);
});

test("color-script.mjs guarantees per-beat APCA/WCAG/Deuteranopia compliance across Look-Kits + hostile brands and crisis-vs-resolution hue separation", () => {
  const report = runColorScriptSelfTest();
  assert.equal(report.passed, true);
  assert.equal(report.totalContrastFails, 0);
  assert.equal(report.totalCvdFails, 0);
  assert.equal(report.failedChecks.length, 0);
  assert(report.totalBeatsVerified >= 200);

  // Crisis (crimson/terracotta) vs Resolution (cool daylight/slate-emerald) never collapse into same warm-amber hue
  for (const look of ["obsidian", "editorial", "swiss", "studio"]) {
    for (const intensity of [0.55, 1.0]) {
      const cs = compileColorScript({ base: look, arc: "classic-arc", intensity });
      assert.equal(cs.summary.allBeatsPassed, true, `${look} @ k=${intensity} failed beat audit`);
      const sep = checkCrisisResolutionSeparation(cs.beats, { intensity });
      assert.equal(sep.checked, true);
      assert.equal(sep.passed, true, `${look} @ k=${intensity} crisis/resolution hue separation failed: ${JSON.stringify(sep)}`);
      assert(
        sep.minSurfaceHueDeltaDeg >= MIN_CRISIS_RESOLUTION_HUE_DEG,
        `${look} @ k=${intensity} surface hue delta ${sep.minSurfaceHueDeltaDeg} < ${MIN_CRISIS_RESOLUTION_HUE_DEG}`,
      );
      assert(
        sep.minGlowHueDeltaDeg >= MIN_CRISIS_RESOLUTION_HUE_DEG,
        `${look} @ k=${intensity} glow hue delta ${sep.minGlowHueDeltaDeg} < ${MIN_CRISIS_RESOLUTION_HUE_DEG}`,
      );
    }
  }

  // Hostile corporate brand stress cases pass per-beat APCA, WCAG, and Deuteranopia even when pushed to cinema intensity
  for (const hostile of buildHostileStressSuite()) {
    const forged = forgeTheme(hostile);
    const cs = compileColorScript({ base: forged, arc: "crisis-to-clarity", intensity: 1.0 });
    assert.equal(cs.summary.allBeatsPassed, true, `${hostile.id} failed color-script audit`);
    assert.equal(cs.summary.totalContrastFails, 0);
    assert.equal(cs.summary.totalCvdFails, 0);
    assert.equal(cs.summary.crisisResolutionSeparation.passed, true);
  }
});

test("living-motion.js enforces executive-first presets (executive <=2% overshoot/0 bounces, cinema <=6% clamp, minimal 0%), staggerWave, arcInterpolate, and motionBudgetGuard", async () => {
  const motionSrc = read("production/kit/living-motion.js");
  assert(!/https?:\/\//i.test(motionSrc), "living-motion.js must be offline with zero remote URLs");
  assert.equal(typeof globalThis.document, "undefined");

  const lm = await import(
    `data:text/javascript;base64,${Buffer.from(motionSrc, "utf8").toString("base64")}`
  );

  assert.equal(lm.DEFAULT_MOTION_PRESET, "executive");
  assert.deepEqual(lm.VALID_MOTION_PRESETS, ["executive", "cinema", "minimal"]);

  // Executive (default): <= 1% coil, <= 2% peak overshoot, 0 secondary bounces
  const defProfile = lm.profileMotionCurve((t) => lm.anticipateAndSettle(t));
  const execProfile = lm.profileMotionCurve((t) => lm.anticipateAndSettle(t, { preset: "executive" }));
  assert.deepEqual(defProfile, execProfile);
  assert(execProfile.coilDipPct <= 1.0, `executive coil ${execProfile.coilDipPct}% must be <= 1%`);
  assert(execProfile.overshootPct > 0 && execProfile.overshootPct <= 2.0, `executive overshoot ${execProfile.overshootPct}% must be within (0, 2%]`);
  assert.equal(execProfile.secondaryBounce, false);
  assert.equal(execProfile.endValue, 1);

  // Cinema (opt-in): calibrated -2.6% phase-locked coil + +3.4% overshoot, 0 bounces, hard <= 6% clamp
  const cinemaProfile = lm.profileMotionCurve((t) => lm.anticipateAndSettle(t, { preset: "cinema" }));
  assert.equal(cinemaProfile.coilDipPct, 2.6);
  assert.equal(cinemaProfile.overshootPct, 3.4);
  assert.equal(cinemaProfile.secondaryBounce, false);
  assert.equal(lm.anticipateAndSettle(0, { preset: "cinema" }), 0);
  assert.equal(lm.anticipateAndSettle(1, { preset: "cinema" }), 1);

  const clampedCinema = lm.profileMotionCurve((t) =>
    lm.anticipateAndSettle(t, { preset: "cinema", overshoot: 0.25, coilDepth: 0.2 }),
  );
  assert(clampedCinema.overshootPct <= 6.01, `clamped overshoot ${clampedCinema.overshootPct}% exceeded 6%`);
  assert(clampedCinema.coilDipPct <= 5.01, `clamped coil ${clampedCinema.coilDipPct}% exceeded 5%`);
  assert.equal(clampedCinema.secondaryBounce, false);

  // Minimal: pure smooth ease-out, 0% coil, 0% overshoot, 0 bounces
  const minProfile = lm.profileMotionCurve((t) => lm.anticipateAndSettle(t, { preset: "minimal" }));
  assert.equal(minProfile.coilDipPct, 0);
  assert.equal(minProfile.overshootPct, 0);
  assert.equal(minProfile.secondaryBounce, false);
  assert.equal(minProfile.endValue, 1);

  // staggerWave: purposeful 65-85ms lead-in ordering
  assert(lm.MOTION_PRESETS.executive.stepMs >= 65 && lm.MOTION_PRESETS.executive.stepMs <= 85);
  assert(lm.MOTION_PRESETS.cinema.stepMs >= 65 && lm.MOTION_PRESETS.cinema.stepMs <= 85);
  assert(lm.MOTION_PRESETS.minimal.stepMs >= 65 && lm.MOTION_PRESETS.minimal.stepMs <= 85);
  const w0 = lm.staggerWave(0.25, 0);
  const w1 = lm.staggerWave(0.25, 1);
  const w2 = lm.staggerWave(0.25, 2);
  const w3 = lm.staggerWave(0.25, 3);
  assert(w0 > w1 && w1 > w2 && w2 > w3, "staggerWave must stagger arrivals in readable order");

  // arcInterpolate: gentle curved path for executive/cinema, linear for minimal, hard curvature clamp <= 0.22
  const arcStart = lm.arcInterpolate({ x: 0, y: 100 }, { x: 200, y: 100 }, 0);
  const arcMid = lm.arcInterpolate({ x: 0, y: 100 }, { x: 200, y: 100 }, 0.5);
  const arcEnd = lm.arcInterpolate({ x: 0, y: 100 }, { x: 200, y: 100 }, 1);
  assert.equal(arcStart.x, 0);
  assert.equal(arcEnd.x, 200);
  assert(Math.abs(arcMid.y - 100) > 1, "executive arcInterpolate should gently curve off the linear chord");
  const minArcMid = lm.arcInterpolate({ x: 0, y: 100 }, { x: 200, y: 100 }, 0.5, undefined, { preset: "minimal" });
  assert.equal(minArcMid.y, 100);
  const clampedArc = lm.arcInterpolate({ x: 0, y: 0 }, { x: 100, y: 0 }, 0.5, 0.9);
  assert(Math.abs(clampedArc.y) <= 100 * 0.22 * 0.5 + 1e-6);

  // motionBudgetGuard: hard cap <= 4 concurrent movers & <= 6% overshoot
  const cleanBudget = lm.motionBudgetGuard({
    overshoot: lm.MOTION_PRESETS.executive.overshoot,
    coilDepth: lm.MOTION_PRESETS.executive.coilDepth,
    stepMs: lm.MOTION_PRESETS.executive.stepMs,
    concurrentMovers: 4,
    curvature: lm.MOTION_PRESETS.executive.curvature,
  });
  assert.equal(cleanBudget.clamped, false);
  assert.equal(cleanBudget.verdict, "executive-clean");

  const overBudget = lm.motionBudgetGuard({
    overshoot: 0.18,
    coilDepth: 0.12,
    concurrentMovers: 7,
    movers: ["a", "b", "c", "d", "e", "f", "g"],
    curvature: 0.5,
  });
  assert.equal(overBudget.clamped, true);
  assert.equal(overBudget.verdict, "over-budget");
  assert.equal(overBudget.safe.concurrentMovers, 4);
  assert.equal(overBudget.safe.movers.length, 4);
  assert.equal(overBudget.safe.overshoot, 0.06);
  assert.equal(overBudget.safe.coilDepth, 0.05);
  assert.equal(overBudget.safe.curvature, 0.22);
});

test("look-kit.js, theme-forge.mjs, and render-canvas.mjs integrate beat Color Scripts and Living Motion presets cleanly with full backward compatibility", async () => {
  const lookSrc = read("production/kit/look-kit.js");
  const lookKit = await import(
    `data:text/javascript;base64,${Buffer.from(lookSrc, "utf8").toString("base64")}`
  );

  // 1. look-kit.js preserves backward compatibility and resolves beat tokens without mutating LOOKS
  const baseObsidian = lookKit.resolveLook("obsidian");
  const origBg = baseObsidian.bg;
  const cs = compileColorScript({ base: "obsidian", arc: "classic-arc" });
  const crisisLook = lookKit.resolveLook("obsidian", { colorScript: cs, role: "crisis" });
  const resolutionLook = lookKit.resolveBeatLook("obsidian", cs, "resolution");
  assert.equal(lookKit.LOOKS.obsidian.bg, origBg);
  assert.equal(crisisLook.colorBeat.role, "crisis");
  assert.equal(resolutionLook.colorBeat.role, "resolution");
  assert.notEqual(crisisLook.bg, resolutionLook.bg);
  assert.equal(lookKit.resolveBeatLook("obsidian", null).bg, origBg);

  // 2. theme-forge.mjs marks forged corporate bundles as brandLocked and applies optional beat tokens cleanly
  const forged = forgeTheme({
    name: "FjordGrid",
    primaryHex: "#0B4F6C",
    accentHex: "#D97706",
    surface: "light",
    tone: "technical",
    density: "structured",
  });
  assert.equal(forged.brandLocked, true);
  assert.equal(forged.lookKit.brandLocked, true);
  assert.equal(forged.colorScriptDefaults.defaultIntensity, 0.0);

  const optInBrandScript = compileColorScript({ base: forged, arc: "classic-arc", intensity: 0.55 });
  const forgedOrigBg = forged.lookKit.bg;
  const beatBundle = applyThemeBeatColorScript(forged, optInBrandScript, "crisis");
  assert.equal(forged.lookKit.bg, forgedOrigBg, "applyBeatColorScript must not mutate original forged bundle");
  assert.equal(beatBundle.activeBeat.role, "crisis");
  assert.equal(beatBundle.lookKit.bg, optInBrandScript.beats.find((b) => b.role === "crisis").lookKit.bg);
  assert.equal(applyThemeBeatColorScript(forged, null), forged);

  // 3. render-canvas.mjs exposes --color-script & --motion-preset cleanly without breaking existing flags
  assert.equal(DEFAULT_MOTION_PRESET, "executive");
  assert.deepEqual(VALID_MOTION_PRESETS, ["executive", "cinema", "minimal"]);

  const helpOut = execFileSync(process.execPath, ["production/kit/render-canvas.mjs", "--help"], {
    encoding: "utf8",
  });
  assert(helpOut.includes("--color-script"));
  assert(helpOut.includes("--motion-preset"));

  const parsed = parseRenderCanvasArgs([
    "demo/film.html",
    "--out",
    "build/out.mp4",
    "--color-script",
    "classic-arc",
    "--motion-preset",
    "cinema",
  ]);
  assert.equal(parsed.colorScript, "classic-arc");
  assert.equal(parsed.motionPreset, "cinema");

  const defaultParsed = parseRenderCanvasArgs(["demo/film.html", "--out", "build/out.mp4"]);
  assert.equal(defaultParsed.colorScript, null);
  assert.equal(defaultParsed.motionPreset, null);

  assert.throws(
    () => parseRenderCanvasArgs(["demo/film.html", "--motion-preset", "bouncy"]),
    /--motion-preset must be one of/,
  );

  const resolvedArc = resolveColorScript("classic-arc");
  assert.equal(resolvedArc.beats.length, 6);
  assert.equal(resolvedArc.arc.intensity, 0.55);
  assert.equal(resolvedArc.summary.allBeatsPassed, true);
});

test("rehearsal/silhouette-check.py passes --self-test, separates clean vs overlapping/trapped frames, and enforces progressive disclosure", (t) => {
  assert(fs.existsSync("rehearsal/silhouette-check.py"), "rehearsal/silhouette-check.py must exist");
  const pkg = JSON.parse(read("package.json"));
  assert.equal(
    pkg.scripts["rehearsal:silhouette"],
    "uv run --with numpy,scipy,pillow python rehearsal/silhouette-check.py",
  );
  assert(read("rehearsal/README.md").includes("rehearsal:silhouette"));
  assert(read("skills/story-rehearsal/SKILL.md").includes("rehearsal:silhouette"));
  assert(read("production/kit/critic-graphic.md").includes("rehearsal:silhouette"));

  let hasUv = false;
  try {
    execFileSync("uv", ["--version"], { stdio: "ignore" });
    hasUv = true;
  } catch {
    hasUv = false;
  }
  if (!hasUv) {
    t.skip("uv is not installed on PATH");
    return;
  }

  const selfTestOut = execFileSync(
    "uv",
    ["run", "--with", "numpy,scipy,pillow", "python", "rehearsal/silhouette-check.py", "--self-test"],
    { encoding: "utf8" },
  );
  const selfTestPayload = JSON.parse(selfTestOut);
  assert.equal(selfTestPayload.selfTest, "PASS");
  assert.equal(selfTestPayload.checksPassed, 4);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "storysmith-silhouette-"));
  try {
    const framesDir = path.join(tmp, "frames");
    fs.mkdirSync(framesDir);

    execFileSync(
      "uv",
      [
        "run",
        "--with",
        "numpy,scipy,pillow",
        "python",
        "-c",
        `
import importlib.util, sys
from pathlib import Path
from PIL import Image
spec = importlib.util.spec_from_file_location("sc", "rehearsal/silhouette-check.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
out = Path(sys.argv[1])
frames = mod._make_synthetic_test_frames()
Image.fromarray(frames["staged_silhouette"]).save(out / "01-staged.png")
Image.fromarray(frames["overlapping_blobs"]).save(out / "02-overlap.png")
Image.fromarray(frames["trapped_low_lum_text"]).save(out / "03-trapped.png")
`,
        framesDir,
      ],
      { encoding: "utf8" },
    );

    const beforeFiles = fs.readdirSync(tmp).sort();
    const beforeFrameFiles = fs.readdirSync(framesDir).sort();

    // Default run: concise summary + machine-readable JSON verdict, ZERO plates written.
    const defaultOut = execFileSync(
      "uv",
      ["run", "--with", "numpy,scipy,pillow", "python", "rehearsal/silhouette-check.py", "--dir", framesDir],
      { encoding: "utf8" },
    );
    assert(defaultOut.includes("[silhouette-check]"));
    const jsonLine = defaultOut.trim().split("\n").at(-1);
    const verdictJson = JSON.parse(jsonLine);
    assert.equal(verdictJson.frameCount, 3);
    assert.equal(verdictJson.passCount, 1);
    assert.equal(verdictJson.failCount, 2);
    assert.deepEqual(fs.readdirSync(tmp).sort(), beforeFiles, "Default run must not write plates or atlas files");
    assert.deepEqual(fs.readdirSync(framesDir).sort(), beforeFrameFiles);

    // Explicit opt-in plates + atlas + full JSON report
    const platesDir = path.join(tmp, "plates");
    const atlasPath = path.join(tmp, "atlas.html");
    const reportPath = path.join(tmp, "report.json");
    execFileSync(
      "uv",
      [
        "run",
        "--with",
        "numpy,scipy,pillow",
        "python",
        "rehearsal/silhouette-check.py",
        "--dir",
        framesDir,
        "--save-silhouettes",
        platesDir,
        "--atlas",
        atlasPath,
        "--json",
        reportPath,
      ],
      { encoding: "utf8" },
    );

    const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    const byId = Object.fromEntries(report.frames.map((f) => [f.id, f]));
    assert.equal(byId["01-staged"].verdict, "PASS");
    assert.equal(byId["01-staged"].mergedOverlapDetected, false);
    assert.equal(byId["01-staged"].trappedTextDetected, false);

    assert.equal(byId["02-overlap"].verdict, "FAIL");
    assert.equal(byId["02-overlap"].mergedOverlapDetected, true);

    assert.equal(byId["03-trapped"].verdict, "FAIL");
    assert.equal(byId["03-trapped"].trappedTextDetected, true);

    assert.equal(fs.readdirSync(platesDir).filter((f) => f.endsWith(".png")).length, 3);
    const atlasHtml = fs.readFileSync(atlasPath, "utf8");
    assert(atlasHtml.includes("Silhouette Staging"));
    assert(!/https?:\/\//i.test(atlasHtml), "Silhouette atlas must be 100% offline with zero external URLs");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("rehearsal/liubai-metric.py passes --self-test, separates unified breathing space from boxed clutter and BARREN slides, and enforces progressive disclosure", (t) => {
  assert(fs.existsSync("rehearsal/liubai-metric.py"), "rehearsal/liubai-metric.py must exist");
  const pkg = JSON.parse(read("package.json"));
  assert.equal(
    pkg.scripts["rehearsal:liubai"],
    "uv run --with numpy,scipy,pillow python rehearsal/liubai-metric.py",
  );
  assert(read("rehearsal/README.md").includes("rehearsal:liubai"));
  assert(read("skills/story-rehearsal/SKILL.md").includes("rehearsal:liubai"));
  assert(read("production/kit/critic-graphic.md").includes("rehearsal:liubai"));

  let hasUv = false;
  try {
    execFileSync("uv", ["--version"], { stdio: "ignore" });
    hasUv = true;
  } catch {
    hasUv = false;
  }
  if (!hasUv) {
    t.skip("uv is not installed on PATH");
    return;
  }

  const selfTestOut = execFileSync(
    "uv",
    ["run", "--with", "numpy,scipy,pillow", "python", "rehearsal/liubai-metric.py", "--self-test"],
    { encoding: "utf8" },
  );
  assert(selfTestOut.includes("PASSED"));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "storysmith-liubai-"));
  try {
    const framesDir = path.join(tmp, "frames");
    fs.mkdirSync(framesDir);

    execFileSync(
      "uv",
      [
        "run",
        "--with",
        "numpy,scipy,pillow",
        "python",
        "-c",
        `
import importlib.util, sys
from pathlib import Path
from PIL import Image
spec = importlib.util.spec_from_file_location("lm", "rehearsal/liubai-metric.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
out = Path(sys.argv[1])
frames = mod._make_synthetic_archetypes()
Image.fromarray(frames["song_liubai"]).save(out / "01-unified.png")
Image.fromarray(frames["fragmented_grid"]).save(out / "02-boxed.png")
Image.fromarray(frames["barren_thin_text"]).save(out / "03-barren.png")
`,
        framesDir,
      ],
      { encoding: "utf8" },
    );

    const beforeFiles = fs.readdirSync(tmp).sort();

    // Default run: summary + JSON verdict, no visual maps written
    const jsonStdout = execFileSync(
      "uv",
      ["run", "--with", "numpy,scipy,pillow", "python", "rehearsal/liubai-metric.py", "--dir", framesDir, "--json"],
      { encoding: "utf8" },
    );
    assert.deepEqual(fs.readdirSync(tmp).sort(), beforeFiles, "Default run must not write void maps or atlas");
    const report = JSON.parse(jsonStdout);
    const byId = Object.fromEntries(report.frames.map((f) => [f.id, f]));

    assert.equal(byId["01-unified"].visualQuietGrade, "PASS");
    assert(byId["01-unified"].largestContiguousVoidRatio >= 0.45);
    assert(byId["01-unified"].liubaiScore >= 85);

    assert.equal(byId["02-boxed"].visualQuietGrade, "CROWDED");
    assert(byId["02-boxed"].openCanvasRatio >= 0.45, "Boxed grid must show high raw open space to prove contiguous void catches it");
    assert(byId["02-boxed"].largestContiguousVoidRatio < 0.25);

    assert.equal(byId["03-barren"].visualQuietGrade, "BARREN");
    assert.equal(byId["03-barren"].verdict, "FAIL");
    assert.equal(report.summary.barrenCount, 1);

    const atlasPath = path.join(tmp, "liubai-atlas.html");
    execFileSync(
      "uv",
      ["run", "--with", "numpy,scipy,pillow", "python", "rehearsal/liubai-metric.py", "--dir", framesDir, "--atlas", atlasPath],
      { encoding: "utf8" },
    );
    const atlasHtml = fs.readFileSync(atlasPath, "utf8");
    assert(atlasHtml.includes("Liúbái"));
    assert(!/https?:\/\//i.test(atlasHtml), "Liúbái atlas must be 100% offline with zero external URLs");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("rehearsal/eye-physics.py --with-composition integrates Silhouette and Liúbái gates while preserving default behavior", (t) => {
  let hasUv = false;
  try {
    execFileSync("uv", ["--version"], { stdio: "ignore" });
    hasUv = true;
  } catch {
    hasUv = false;
  }
  if (!hasUv) {
    t.skip("uv is not installed on PATH");
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "storysmith-eyephysics-comp-"));
  try {
    const framePath = path.join(tmp, "staged.png");
    execFileSync(
      "uv",
      [
        "run",
        "--with",
        "numpy,scipy,pillow",
        "python",
        "-c",
        `
import importlib.util, sys
from PIL import Image
spec = importlib.util.spec_from_file_location("sc", "rehearsal/silhouette-check.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
Image.fromarray(mod._make_synthetic_test_frames()["staged_silhouette"]).save(sys.argv[1])
`,
        framePath,
      ],
      { encoding: "utf8" },
    );

    const defaultJsonPath = path.join(tmp, "default.json");
    execFileSync(
      "uv",
      ["run", "--with", "numpy,scipy,pillow", "python", "rehearsal/eye-physics.py", "--frame", framePath, "--json", defaultJsonPath],
      { encoding: "utf8" },
    );
    const defaultReport = JSON.parse(fs.readFileSync(defaultJsonPath, "utf8"));
    assert.equal(defaultReport.beats[0].composition, undefined);
    assert.equal(defaultReport.summary.composition, undefined);

    const compJsonPath = path.join(tmp, "comp.json");
    execFileSync(
      "uv",
      [
        "run",
        "--with",
        "numpy,scipy,pillow",
        "python",
        "rehearsal/eye-physics.py",
        "--frame",
        framePath,
        "--with-composition",
        "--json",
        compJsonPath,
      ],
      { encoding: "utf8" },
    );
    const compReport = JSON.parse(fs.readFileSync(compJsonPath, "utf8"));
    assert.equal(compReport.beats[0].composition.silhouette.verdict, "PASS");
    assert.equal(compReport.beats[0].composition.liubai.visualQuietGrade, "PASS");
    assert(compReport.summary.composition.mean_silhouette_score >= 85);
    assert(compReport.summary.composition.mean_liubai_score >= 60);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("johakyu-pacing.mjs: self-test, Jo-Ha-Kyū curves, visual/audio-only Ma ceilings, anti-monotony, and Ma budget guard", () => {
  const selfRes = runJoHaKyuSelfTest();
  assert.equal(selfRes.passed, true);
  assert(selfRes.assertions >= 15);

  const cliOut = execFileSync("node", ["production/kit/johakyu-pacing.mjs", "--self-test"], {
    encoding: "utf8",
  });
  assert(cliOut.includes("--self-test PASSED"));

  const story = buildJoHaKyuSelfTestStory();
  const visual = compileJoHaKyuTimeline(story, null, {
    mode: "johakyu",
    medium: "visual",
    maDurationSec: 1.45,
    maBudget: DEFAULT_MA_BUDGET,
  });
  assert(visual.movementShares.JO >= 0.2 && visual.movementShares.JO <= 0.35);
  assert(visual.movementShares.HA >= 0.4);
  assert(visual.pacingSummary.haAccelerationRatio >= 1.05 && visual.pacingSummary.haAccelerationRatio <= 1.15);
  assert(visual.pacingSummary.avgWpmByMovement.HA > visual.pacingSummary.avgWpmByMovement.JO);

  // Calm Kokoro speed ceiling (<= 0.90), natural sentence gaps (>= 0.26s), non-zero pauses (>= 0.35s)
  assert.deepEqual(MOVEMENTS.JO.speedRange, [0.78, 0.82]);
  assert.deepEqual(MOVEMENTS.HA.speedRange, [0.83, 0.88]);
  assert.deepEqual(MOVEMENTS.KYU.speedRange, [0.78, 0.83]);
  assert(visual.beats.every((b) => b.speed >= 0.78 && b.speed <= CALM_NARRATION_LIMITS.defaultMaxSpeed));
  assert(visual.beats.every((b) => b.gap >= CALM_NARRATION_LIMITS.minSentenceGapSec));
  assert(visual.beats.every((b) => b.pause >= CALM_NARRATION_LIMITS.minInterBeatPauseSec));
  assert(visual.voiceReadyStory.beats.every((b) => b.speed >= 0.78 && b.speed <= CALM_NARRATION_LIMITS.defaultMaxSpeed));
  assert(visual.voiceReadyStory.beats.every((b) => b.gap >= CALM_NARRATION_LIMITS.minSentenceGapSec));
  assert(visual.voiceReadyStory.beats.every((b) => b.pause >= CALM_NARRATION_LIMITS.minInterBeatPauseSec));
  assert.equal(visual.narrationAudit.passed, true);

  // role: "breath" (and "quiet"/"dialogue"/"pivot") inside HA decelerates cleanly instead of rushing
  const breathStory = {
    ...story,
    beats: [
      ...story.beats.slice(0, 3),
      {
        id: "b3b-ha-breath",
        role: "breath",
        spoken: "Pause for a beat and listen to what the room actually noticed.",
      },
      {
        id: "b3c-ha-dialogue",
        role: "dialogue",
        spoken: "Why are we still looking at the deploy log?",
      },
      ...story.beats.slice(3),
    ],
  };
  const breathCompiled = compileJoHaKyuTimeline(breathStory, null, {
    mode: "johakyu",
    medium: "visual",
    maDurationSec: 1.45,
  });
  const haBreath = breathCompiled.beats.find((b) => b.id === "b3b-ha-breath");
  const haDialogue = breathCompiled.beats.find((b) => b.id === "b3c-ha-dialogue");
  assert(haBreath && haBreath.movement === "HA");
  assert(haBreath.speed >= 0.79 && haBreath.speed <= 0.82);
  assert(haBreath.gap >= 0.38);
  assert(haBreath.pause >= 0.45);
  assert(haDialogue && haDialogue.movement === "HA");
  assert(haDialogue.speed >= 0.79 && haDialogue.speed <= 0.82);
  assert(haDialogue.gap >= 0.38);
  assert(haDialogue.pause >= 0.45);

  // Rushed-narration guardrail catches over-sped (> 0.92), crushed-gap (< 0.22s), zero pause, and > 165 WPM
  const rushedDirect = auditNarrationPacing([
    { id: "rushed-speed", speed: 1.05, gap: 0.32, pause: 0.45, realizedWpm: 150 },
    { id: "crushed-gap", speed: 0.84, gap: 0.08, pause: 0.45, realizedWpm: 145 },
    { id: "zero-pause", speed: 0.84, gap: 0.32, pause: 0, realizedWpm: 145 },
    { id: "auctioneer-wpm", speed: 0.88, gap: 0.3, pause: 0.4, realizedWpm: 182 },
  ]);
  assert.equal(rushedDirect.passed, false);
  assert(rushedDirect.violations.some((v) => v.code === "RUSHED_SPEECH_SPEED" && v.beatId === "rushed-speed"));
  assert(rushedDirect.violations.some((v) => v.code === "CRUSHED_SENTENCE_GAP" && v.beatId === "crushed-gap"));
  assert(rushedDirect.violations.some((v) => v.code === "ZERO_INTER_BEAT_PAUSE" && v.beatId === "zero-pause"));
  assert(rushedDirect.violations.some((v) => v.code === "RUSHED_MEASURED_WPM" && v.beatId === "auctioneer-wpm"));

  // Explicit rushed overrides in story JSON fail compileJoHaKyuTimeline narrationAudit and --strict CLI
  const rushedStory = {
    ...story,
    beats: story.beats.map((b, idx) => (idx === 2 ? { ...b, speed: 1.08, gap: 0.06 } : b)),
  };
  const rushedCompiled = compileJoHaKyuTimeline(rushedStory, null, { mode: "johakyu" });
  assert.equal(rushedCompiled.narrationAudit.passed, false);
  assert(rushedCompiled.narrationAudit.violations.some((v) => v.code === "RUSHED_SPEECH_SPEED"));
  assert(rushedCompiled.narrationAudit.violations.some((v) => v.code === "CRUSHED_SENTENCE_GAP"));

  // Measured WPM > 165 in timing.json is flagged by narrationAudit and rejected by --strict CLI
  const rushedTiming = story.beats.map((b, idx) => {
    const start = idx * 4;
    // Beat 2 has 15 words; 4.2s speech = 214 WPM (> 165 WPM ceiling)
    const speechDur = idx === 2 ? 4.2 : 6.0;
    const pause = idx === 4 ? 1.45 : 0.5;
    return {
      id: b.id,
      start,
      seconds: speechDur + pause,
      sentences: [{ text: b.spoken, start, end: start + speechDur }],
    };
  });
  const rushedTimingCompiled = compileJoHaKyuTimeline(story, rushedTiming, { mode: "johakyu" });
  assert.equal(rushedTimingCompiled.narrationAudit.passed, false);
  assert(
    rushedTimingCompiled.narrationAudit.violations.some(
      (v) => v.code === "RUSHED_MEASURED_WPM" && v.beatId === "b3-ha-rush",
    ),
  );

  const tmpStrict = fs.mkdtempSync(path.join(os.tmpdir(), "storysmith-johakyu-strict-"));
  try {
    const rushedPlanPath = path.join(tmpStrict, "rushed-story.json");
    fs.writeFileSync(rushedPlanPath, JSON.stringify(rushedStory, null, 2));
    assert.throws(
      () =>
        execFileSync("node", ["production/kit/johakyu-pacing.mjs", "--plan", rushedPlanPath, "--strict"], {
          encoding: "utf8",
          stdio: "pipe",
        }),
      /Strict pacing audit failed/,
    );
  } finally {
    fs.rmSync(tmpStrict, { recursive: true, force: true });
  }

  assert(visual.maEvent.durationSec >= MA_SILENCE_LIMITS.visual.minSec);
  assert(visual.maEvent.durationSec <= MA_SILENCE_LIMITS.visual.maxSec);
  assert.equal(visual.maEvent.visualDrift.required, true);
  assert(visual.maEvent.visualDrift.scaleDeltaPerSec > 0);
  assert(
    visual.maEvent.acousticDecay.roomToneDbfs >= ROOM_TONE_FLOOR_DBFS.minDbfs &&
      visual.maEvent.acousticDecay.roomToneDbfs <= ROOM_TONE_FLOOR_DBFS.maxDbfs,
  );
  assert.equal(visual.loudnorm.foleyFlag, "--linear-loudnorm");
  assert.equal(visual.antiRepetition.passed, true);

  // Audio-only Ma ceiling (0.9-1.2s)
  const audioOnly = compileJoHaKyuTimeline(story, null, {
    mode: "johakyu",
    medium: "audio-only",
    maDurationSec: 1.5, // exceeds 1.2s -> clamped to audio-only ceiling
  });
  assert.equal(audioOnly.maPolicy.maDurationClamped, true);
  assert(audioOnly.maEvent.durationSec >= MA_SILENCE_LIMITS.audioOnly.minSec);
  assert(audioOnly.maEvent.durationSec <= MA_SILENCE_LIMITS.audioOnly.maxSec);
  assert.equal(audioOnly.maEvent.visualDrift, null);
  assert.equal(audioOnly.maEvent.audit.verdict, "RESONANT_MA");

  // Hard digital mute (-120 dBFS), AGC, and ceiling violations caught by auditMaSilence
  const digitalMute = auditMaSilence({
    durationSec: 1.45,
    medium: "visual",
    hasAcousticDecay: false,
    roomToneDbfs: -120.0,
    linearLoudnorm: false,
    hasVisualDrift: false,
  });
  assert.equal(digitalMute.verdict, "DEAD_AIR_RISK");
  assert.equal(digitalMute.hardDigitalMute, true);
  assert(digitalMute.issues.some((i) => i.code === "HARD_DIGITAL_MUTE"));
  assert(digitalMute.issues.some((i) => i.code === "LINEAR_LOUDNORM_REQUIRED"));
  assert(digitalMute.issues.some((i) => i.code === "MISSING_VISUAL_MICRO_DRIFT"));

  const audioTooLong = auditMaSilence({
    durationSec: 1.45,
    medium: "audio-only",
    hasAcousticDecay: true,
    roomToneDbfs: -39.0,
    linearLoudnorm: true,
  });
  assert(audioTooLong.issues.some((i) => i.code === "MA_EXCEEDS_CEILING"));

  // Anti-monotony checker flags >= 3 consecutive identical beats
  const monotone = auditVariety([
    { id: "m1", layoutTemplate: "card_grid", densityTier: "dense", speed: 1.0, pause: 0.35 },
    { id: "m2", layoutTemplate: "card_grid", densityTier: "dense", speed: 1.0, pause: 0.35 },
    { id: "m3", layoutTemplate: "card_grid", densityTier: "dense", speed: 1.0, pause: 0.35 },
    { id: "m4", layoutTemplate: "signal_in_void", densityTier: "sparse", speed: 0.9, pause: 1.45 },
  ]);
  assert.equal(monotone.passed, false);
  assert(monotone.violations.some((v) => v.code === "SPATIAL_TEMPLATE_RUN" && v.runLength === 3));
  assert(monotone.violations.some((v) => v.code === "DENSITY_TIER_RUN" && v.runLength === 3));
  assert(monotone.violations.some((v) => v.code === "PACING_PATTERN_RUN" && v.runLength === 3));

  // Ma budget flags > 2 Ma beats and caps active turning points to budget
  const overused = {
    ...story,
    beats: story.beats.map((b, idx) => ({ ...b, maAfter: idx < 3 })),
  };
  const directBudget = auditMaBudget(overused.beats, { maxMaBeats: 2 });
  assert.equal(directBudget.passed, false);
  assert.equal(directBudget.overBudget, true);
  assert(directBudget.issues.some((i) => i.code === "MA_OVERUSE"));

  const compiledOverused = compileJoHaKyuTimeline(overused, null, { mode: "johakyu", maBudget: 2 });
  assert.equal(compiledOverused.antiRepetition.maBudget.overBudget, true);
  assert.equal(compiledOverused.antiRepetition.maBudget.passed, false);
  assert.equal(compiledOverused.maEvents.length, 2);

  // CLI argument parsing
  const parsed = parseJoHaKyuArgs([
    "--plan",
    "story.json",
    "--medium",
    "audio-only",
    "--ma-budget",
    "1",
    "--ma-duration",
    "1.1",
    "--strict",
  ]);
  assert.equal(parsed.medium, "audio-only");
  assert.equal(parsed.maBudget, 1);
  assert.equal(parsed.maDurationSec, 1.1);
  assert.equal(parsed.strict, true);
  assert.throws(() => parseJoHaKyuArgs(["--ma-budget", "3"]), /1 and 2/);
});

test("cinema-cut.mjs --pacing johakyu and deliver-audio.mjs --pacing johakyu preserve defaults and emit selective Ma metadata", () => {
  const plan = buildCinemaCutSelfTestPlan();

  // Default behavior (without --pacing) remains 100% backward compatible
  const defaultTl = compileCinemaTimeline(plan, null, { mode: "cinema", fps: 30 });
  assert.equal(defaultTl.pacing, undefined);
  assert.equal(defaultTl.johakyu, undefined);
  assert.equal(defaultTl.soundSpec.maWindows, undefined);
  assert.equal(defaultTl.heartbeat.summary.healthScore, 100);

  // --pacing johakyu applies Jo-Ha-Kyū timing, selective Ma markers, and living visual micro-drift
  const parsedCut = parseCinemaCutArgs([
    "--plan",
    "story.json",
    "--pacing",
    "johakyu",
    "--ma-budget",
    "2",
    "--ma-duration",
    "1.45",
  ]);
  assert.equal(parsedCut.pacing, "johakyu");
  assert.equal(parsedCut.maBudget, 2);
  assert.equal(parsedCut.maDurationSec, 1.45);

  const jhkTl = compileCinemaTimeline(plan, null, {
    mode: "cinema",
    pacing: "johakyu",
    maBudget: 2,
    maDurationSec: 1.45,
    fps: 30,
  });
  assert.equal(jhkTl.pacing, "johakyu");
  assert(jhkTl.johakyu.movementShares.JO > 0);
  assert(jhkTl.johakyu.movementShares.HA > 0);
  assert(jhkTl.johakyu.movementShares.KYU > 0);
  assert(jhkTl.soundSpec.maWindows.length >= 1 && jhkTl.soundSpec.maWindows.length <= 2);
  assert.equal(jhkTl.soundSpec.loudnorm.foleyFlag, "--linear-loudnorm");
  const maBeat = jhkTl.beats.find((b) => b.isMaAnchor);
  assert(maBeat, "Expected a selective Ma anchor beat in --pacing johakyu timeline");
  assert(maBeat.maWindow && maBeat.maWindow.durationSec >= 1.3 && maBeat.maWindow.durationSec <= 1.6);
  assert(maBeat.visualDrift && maBeat.visualDrift.required === true);

  // deliver-audio.mjs --pacing johakyu uses 0.9-1.2s audio-only Ma ceiling
  const audioArgs = parseDeliverAudioArgs(["story.json", "--pacing", "johakyu", "--ma-budget", "1"]);
  assert.equal(audioArgs.pacing, "johakyu");
  assert.equal(audioArgs.maBudget, 1);
  const audioStory = buildJoHaKyuSelfTestStory();
  const defaultAudioCues = inferDefaultCues(audioStory, null, { look: "editorial" });
  assert.equal(defaultAudioCues.pacing, undefined);
  const jhkAudioCues = inferDefaultCues(audioStory, null, {
    look: "editorial",
    pacing: "johakyu",
    maBudget: 1,
  });
  assert.equal(jhkAudioCues.pacing, "johakyu");
  assert.equal(jhkAudioCues.medium, "audio-only");
  assert.equal(jhkAudioCues.linearLoudnorm.foleyFlag, "--linear-loudnorm");
  assert(jhkAudioCues.hushBefore.leadSec >= 0.9 && jhkAudioCues.hushBefore.leadSec <= 1.2);
  assert.equal(jhkAudioCues.maWindows.length, 1);
});

test("foley.py Ma-window validation enforces --linear-loudnorm and prevents hard digital mute cliffs", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "storysmith-foley-ma-"));
  try {
    const timelinePath = path.join(tmp, "johakyu-timeline.json");
    const jhk = compileJoHaKyuTimeline(buildJoHaKyuSelfTestStory(), null, {
      mode: "johakyu",
      medium: "visual",
      maDurationSec: 1.45,
    });
    const { voiceReadyStory, ...timelinePayload } = jhk;
    fs.writeFileSync(timelinePath, JSON.stringify(timelinePayload, null, 2));

    // 1. CLI --ma-windows --validate-ma-only passes cleanly on compiled Jo-Ha-Kyū timeline
    const cliValidation = JSON.parse(
      execFileSync(
        "python3",
        ["production/kit/foley.py", "--ma-windows", timelinePath, "--validate-ma-only", "--json"],
        { encoding: "utf8" },
      ),
    );
    assert.equal(cliValidation.ok, true);
    assert.equal(cliValidation.linear_loudnorm_enforced, true);
    assert.equal(cliValidation.window_count, 1);

    // 2. Python unit verification: reject AGC & -120 dBFS mute, and lift hard-zero WAV gap to -42..-36 dBFS
    const pyOut = JSON.parse(
      execFileSync(
        "python3",
        [
          "-c",
          `
import array, json, math, sys, wave
from pathlib import Path
sys.path.insert(0, "production/kit")
import foley

tmp = Path(sys.argv[1])
tl_path = Path(sys.argv[2])
windows = foley.extract_ma_windows(tl_path)

bad_agc = foley.validate_ma_windows(windows, medium="visual", linear_loudnorm=False)
bad_mute = foley.validate_ma_windows(
    [{"startSec": 1.0, "endSec": 2.45, "durationSec": 1.45, "roomToneDbfs": -120.0}],
    medium="visual",
    linear_loudnorm=True,
)
bad_audio_dur = foley.validate_ma_windows(
    [{"startSec": 1.0, "endSec": 2.45, "durationSec": 1.45, "roomToneDbfs": -39.0}],
    medium="audio-only",
    linear_loudnorm=True,
)

# Synthesize a tiny 3s 48kHz stereo PCM16 WAV containing a hard digital-zero gap at 0.80..2.25s
sr = 48000
n = 3 * sr
samples = array.array("h", [0] * (n * 2))
for i in range(n):
    t = i / sr
    if t < 0.80 or t >= 2.25:
        v = int(round(0.25 * 32767 * math.sin(2.0 * math.pi * 220.0 * t)))
        samples[2 * i] = v
        samples[2 * i + 1] = v
src_wav = tmp / "digital-mute.wav"
dst_wav = tmp / "warm-ma.wav"
with wave.open(str(src_wav), "wb") as wf:
    wf.setnchannels(2)
    wf.setsampwidth(2)
    wf.setframerate(sr)
    wf.writeframes(samples.tobytes())

ma_res = foley.apply_ma_windows_to_wav(
    src_wav,
    dst_wav,
    [{"afterBeatId": "b5-kyu-signal", "startSec": 0.80, "endSec": 2.25, "durationSec": 1.45, "roomToneDbfs": -39.0}],
    room_tone_dbfs=-39.0,
)
print(json.dumps({
    "bad_agc_codes": [i["code"] for i in bad_agc["issues"]],
    "bad_mute_codes": [i["code"] for i in bad_mute["issues"]],
    "bad_audio_dur_codes": [i["code"] for i in bad_audio_dur["issues"]],
    "ma_res": ma_res,
}))
`,
          tmp,
          timelinePath,
        ],
        { encoding: "utf8" },
      ),
    );
    assert(pyOut.bad_agc_codes.includes("LINEAR_LOUDNORM_REQUIRED"));
    assert(pyOut.bad_mute_codes.includes("HARD_DIGITAL_MUTE"));
    assert(pyOut.bad_audio_dur_codes.includes("MA_DURATION_OUT_OF_RANGE"));
    assert.equal(pyOut.ma_res.hard_mute_prevented, true);
    assert.equal(pyOut.ma_res.linear_loudnorm_enforced, true);
    const w0 = pyOut.ma_res.windows[0];
    assert.equal(w0.beforeRmsDbfs, -120);
    assert(w0.afterRmsDbfs >= -42 && w0.afterRmsDbfs <= -36, `Expected -42..-36 dBFS, got ${w0.afterRmsDbfs}`);
    assert(w0.lateRmsDbfs > -90, `Expected late Ma floor above digital mute cliff, got ${w0.lateRmsDbfs}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// v4 Layer 4: Kishōtenketsu Spines, Causality Linter & check.mjs --causality
// ---------------------------------------------------------------------------

function makeCausalityFixture(title, spineMode, beats, extra = {}) {
  return {
    version: 1,
    approved: false,
    title,
    ...(spineMode ? { spineMode } : {}),
    audience: extra.audience || "Engineering leadership",
    before: extra.before || "We should keep rewriting static wiki pages.",
    after: extra.after || "Harvest working examples directly from live pull requests.",
    resistance: extra.resistance || "Platform docs owners already spent three sprints on the portal.",
    success: extra.success || "Team aligns on a six-week collector pilot.",
    targetSeconds: 90,
    choice: "main",
    reason: extra.reason || "Evidence-driven spine selection.",
    routes: [{ id: "main", opening: "Start", turn: "Turn", close: "Close", tradeoff: "Tradeoff" }],
    sources: [{ id: "s1", locator: "metrics.csv", evidence: "Synthetic pilot metrics.", limit: "Single org sample." }],
    open: [],
    beats,
  };
}

test("check-causality.mjs --self-test passes via module export and CLI", () => {
  const suite = runCausalitySelfTest();
  assert.equal(suite.ok, true);
  assert.equal(suite.passed, suite.total);
  assert(suite.total >= 10, `Expected >=10 causality self-test cases, got ${suite.total}`);

  const cliOut = JSON.parse(
    execFileSync(
      process.execPath,
      ["skills/story-architecture/scripts/check-causality.mjs", "--self-test", "--json"],
      { encoding: "utf8" },
    ),
  );
  assert.equal(cliOut.ok, true);
  assert.equal(cliOut.passed, cliOut.total);
});

test("check-causality flags flat 'And-Then' decks (0/100) vs valid Western causal chains", () => {
  const flatDeck = makeCausalityFixture("Flat Status Readout", "western", [
    {
      id: "f1", chapter: "Q1", cue: "Q1", visual: "Q1 numbers", delivery: "Even",
      effect: "Report status for Q1", pause: 0.5, dependsOn: [], sources: ["s1"],
      spoken: "First, in Q1 we migrated four hundred pages into the internal docs portal.",
    },
    {
      id: "f2", chapter: "Q2", cue: "Q2", visual: "Q2 numbers", delivery: "Even",
      effect: "Share update for Q2", pause: 0.5, dependsOn: [], sources: ["s1"],
      spoken: "Next, in Q2 we also ran three documentation sprints and refreshed templates.",
    },
    {
      id: "f3", chapter: "Q3", cue: "Q3", visual: "Q3 numbers", delivery: "Even",
      effect: "Summarize Q3 timeline", pause: 0.5, dependsOn: [], sources: ["s1"],
      spoken: "Additionally, in Q3 we reviewed portal dashboards and logged low senior traffic.",
    },
    {
      id: "f4", chapter: "Q4", cue: "Q4", visual: "Q4 roadmap", delivery: "Even",
      effect: "Present Q4 roadmap", pause: 0.5, dependsOn: [], sources: ["s1"],
      spoken: "Finally, we also plan to collect feedback next quarter and update the taxonomy.",
    },
  ]);

  const flatRes = auditCausality(flatDeck);
  assert.equal(flatRes.ok, false);
  assert.equal(flatRes.score, 0);
  assert(flatRes.findings.some((f) => f.rule === "flat-and-then-chain"));
  assert(flatRes.findings.some((f) => f.rule === "western-missing-but"));
  assert(flatRes.findings.some((f) => f.rule === "western-missing-therefore"));

  const westernChain = makeCausalityFixture("Cut Repeat Onboarding Cost", "western", [
    {
      id: "w1", chapter: "Baseline", cue: "Portal work", visual: "Portal overview", delivery: "Direct",
      effect: "Establish shared investment", pause: 0.8, dependsOn: [], sources: ["s1"],
      spoken: "We spent two quarters rebuilding our internal docs portal for self-serve answers.",
    },
    {
      id: "w2", chapter: "Friction", cue: "Drop & cost", visual: "Drop curve", delivery: "Firm",
      effect: "Expose contradiction and cost", pause: 1.0, dependsOn: ["w1"], sources: ["s1"],
      spoken: "But senior engineer visits dropped sixty percent, and repeat setup questions drain eighteen hours a week.",
    },
    {
      id: "w3", chapter: "Decision", cue: "Freeze & fund", visual: "Pilot budget", delivery: "Decisive",
      effect: "Force clear funding decision", pause: 1.2, dependsOn: ["w2"], sources: ["s1"],
      spoken: "Therefore, we must freeze manual wiki rewrites and fund a six-week pilot that extracts live pull-request examples.",
    },
  ]);

  const westRes = auditCausality(westernChain, { strict: true });
  assert.equal(westRes.ok, true);
  assert.equal(westRes.spineMode, "western");
  assert(westRes.geometry.butCount >= 1);
  assert(westRes.geometry.thereforeCount >= 1);
  assert.equal(westRes.flatTransitionCount, 0);
});

test("check-causality validates kishotenketsu, kishotenketsu-decisive, and warn-by-default Ketsu bridge", () => {
  const baseBeats = [
    {
      id: "k1", phase: "ki", chapter: "Ki — Portal", cue: "Portal", visual: "Clean portal", delivery: "Calm",
      effect: "Establish shared baseline", pause: 0.8, dependsOn: [], sources: ["s1"],
      spoken: "Last year our platform group built a clean internal docs portal with four hundred guides.",
    },
    {
      id: "k2", phase: "sho", chapter: "Sho — Craft", cue: "Three sprints", visual: "Sprint cards", delivery: "Warm",
      effect: "Deepen earnest craft without blame", pause: 1.0, dependsOn: ["k1"], sources: ["s1"],
      spoken: "Over two quarters we ran documentation sprints and simplified templates, yet senior visits stayed flat.",
    },
    {
      id: "k3", phase: "ten", chapter: "Ten — Elsewhere", cue: "PR diffs", visual: "Live PR thread", delivery: "Curious",
      effect: "Shift to an orthogonal vantage point", pause: 1.2, dependsOn: ["k2"], sources: ["s1"],
      spoken: "Then someone stepped outside the portal and read pull-request reviews. Turns out senior engineers were teaching constantly by pasting live diff examples straight inside code review.",
    },
  ];

  // 1. Valid conflict-free kishotenketsu
  const classicKisho = makeCausalityFixture("Living Diffs", "kishotenketsu", [
    ...baseBeats,
    {
      id: "k4", phase: "ketsu", chapter: "Ketsu — Bridge", cue: "One bridge", visual: "Joined flow", delivery: "Unhurried",
      effect: "Reconcile portal and live diffs into one lens", pause: 1.4, dependsOn: ["k1", "k2", "k3"], sources: ["s1"],
      spoken: "Seen together, both truths point to one quiet move: connect the docs portal directly to living pull-request diff examples through a small experiment.",
    },
  ]);
  const classicRes = auditCausality(classicKisho, { strict: true });
  assert.equal(classicRes.ok, true);
  assert.equal(classicRes.spineMode, "kishotenketsu");
  assert(classicRes.score >= 85);

  // 2. kishotenketsu-decisive passes with explicit decision & fails on exploratory-only Ketsu
  const decisivePass = makeCausalityFixture(
    "Living Diffs — Steering Vote",
    "kishotenketsu-decisive",
    [
      ...baseBeats,
      {
        id: "k4", phase: "ketsu", chapter: "Ketsu — Freeze & Fund", cue: "Stop/Fund", visual: "Two-line budget gate", delivery: "Clear",
        effect: "Reconcile portal and live diffs and secure budget approval", pause: 1.4, dependsOn: ["k1", "k2", "k3"], sources: ["s1"],
        spoken: "Seen together, both truths give us a clean trade: freeze manual docs portal rewrites and approve $40K to fund a six-week pilot harvesting live pull-request diff examples with an owner assigned by Friday.",
      },
    ],
    {
      audience: "CFO steering committee and platform docs owners",
      success: "Committee freezes wiki rewrites and approves funding for the pilot",
    },
  );
  const decPassRes = auditCausality(decisivePass, { strict: true });
  assert.equal(decPassRes.ok, true);
  assert.equal(decPassRes.geometry.ketsuReconciliation.hasExplicitDecision, true);
  assert.equal(recommendSpine(decisivePass).recommended, "kishotenketsu-decisive");

  const decisiveFail = makeCausalityFixture("Tentative Close", "kishotenketsu-decisive", [
    ...baseBeats,
    {
      id: "k4", phase: "ketsu", chapter: "Ketsu — Wonder", cue: "Question", visual: "Single question", delivery: "Soft",
      effect: "Reconcile portal and diffs gently", pause: 1.4, dependsOn: ["k1", "k2", "k3"], sources: ["s1"],
      spoken: "Seen together, both the docs portal and those pull-request diff examples leave us with one question to sit with: what if we reflected on how engineers teach?",
    },
  ]);
  const decFailRes = auditCausality(decisiveFail);
  assert.equal(decFailRes.ok, false);
  assert(decFailRes.findings.some((f) => f.rule === "kisho-ketsu-missing-decision"));

  // 3. Lexical Ketsu stem-bridging warns by default and errors only on --strict
  const pronounBridge = makeCausalityFixture("Pronoun Coreference", "kishotenketsu", [
    ...baseBeats,
    {
      id: "k4", phase: "ketsu", chapter: "Ketsu — One Flow", cue: "Meet them there", visual: "Joined line", delivery: "Warm",
      effect: "Synthesize both habits into one flow", pause: 1.4, dependsOn: ["k1", "k2", "k3"], sources: ["s1"],
      spoken: "Seen together, both habits belong in one flow—meet them where they already teach instead of forcing another rewrite.",
    },
  ]);
  const defaultRes = auditCausality(pronounBridge, { strict: false });
  assert.equal(defaultRes.ok, true);
  const defaultBridge = defaultRes.findings.find((f) => f.rule === "kisho-ketsu-unreconciled");
  assert(defaultBridge && defaultBridge.severity === "warning");

  const strictRes = auditCausality(pronounBridge, { strict: true });
  assert.equal(strictRes.ok, false);
  const strictBridge = strictRes.findings.find((f) => f.rule === "kisho-ketsu-unreconciled");
  assert(strictBridge && strictBridge.severity === "error");
});

test("check.mjs --causality integrates cleanly while preserving backward compatibility", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "storysmith-causality-cli-"));
  try {
    // 1. Existing flagship story passes check.mjs --causality --json
    const callsJson = JSON.parse(
      execFileSync(
        process.execPath,
        ["skills/story-architecture/scripts/check.mjs", "launch/calls/story.json", "--causality", "--json"],
        { encoding: "utf8" },
      ),
    );
    assert.equal(callsJson.ok, true);
    assert.equal(callsJson.spineMode, "western");
    assert(callsJson.score >= 70);

    // 2. Flat deck passes base check.mjs (backward compatible) but fails with --causality
    const flatPath = path.join(tmp, "flat.json");
    const flatDeck = makeCausalityFixture("Flat Deck CLI", "western", [
      {
        id: "b1", chapter: "Q1", cue: "Q1", visual: "Q1", delivery: "Even",
        effect: "Report status for Q1", pause: 0.5, dependsOn: [], sources: ["s1"],
        spoken: "First, in Q1 we shipped four hundred pages into the portal.",
      },
      {
        id: "b2", chapter: "Q2", cue: "Q2", visual: "Q2", delivery: "Even",
        effect: "Share update for Q2", pause: 0.5, dependsOn: [], sources: ["s1"],
        spoken: "Next, in Q2 we also ran three sprints and added fresh templates.",
      },
      {
        id: "b3", chapter: "Q3", cue: "Q3", visual: "Q3", delivery: "Even",
        effect: "Summarize Q3 timeline", pause: 0.5, dependsOn: [], sources: ["s1"],
        spoken: "Additionally, in Q3 we reviewed dashboards and noted low visits.",
      },
    ]);
    fs.writeFileSync(flatPath, JSON.stringify(flatDeck, null, 2));

    const baseOut = execFileSync(
      process.execPath,
      ["skills/story-architecture/scripts/check.mjs", flatPath],
      { encoding: "utf8" },
    );
    assert.match(baseOut, /Structure valid\./);

    const failRun = spawnSync(
      process.execPath,
      ["skills/story-architecture/scripts/check.mjs", flatPath, "--causality", "--json"],
      { encoding: "utf8" },
    );
    assert.notEqual(failRun.status, 0);
    const failPayload = JSON.parse(failRun.stdout);
    assert.equal(failPayload.ok, false);
    assert(failPayload.findings.some((f) => f.rule === "flat-and-then-chain"));
    assert.equal(inferSpineMode(flatDeck).spineMode, "western");
    assert.match(formatCausalityReport(failPayload), /\[FAIL\] Flat Deck CLI/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});








