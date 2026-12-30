import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { check, rehearse } from "./skills/story-architecture/scripts/check.mjs";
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
