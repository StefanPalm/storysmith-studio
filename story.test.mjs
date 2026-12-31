import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  check,
  rehearse,
  checkShortFilm,
} from "./skills/story-architecture/scripts/check.mjs";
import {
  auditCoherence,
  extractCoreContract,
  checkArtifactContract,
} from "./skills/story-architecture/scripts/check-coherence.mjs";
import {
  parseArgs as parseRenderCanvasArgs,
  buildPageUrl,
  selectSheetTimestamps,
  buildFfmpegArgs,
  renderContactSheetHtml,
} from "./production/kit/render-canvas.mjs";
import { execFileSync } from "node:child_process";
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
