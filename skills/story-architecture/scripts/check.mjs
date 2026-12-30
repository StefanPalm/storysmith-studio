import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { auditCoherence, formatCoherenceReport } from "./check-coherence.mjs";
function requireThat(ok, msg) {
  if (!ok) throw Error(msg);
}
function fields(obj, list, label) {
  for (const key of list.split(" "))
    requireThat(
      typeof obj?.[key] === "string" && obj[key].trim(),
      label + " needs " + key,
    );
}
const plain = (words) => words.trim().replace(/\s+/g, " ");
export function check(s, wpm = 135) {
  requireThat(
    s?.version === 1 && typeof s.approved === "boolean",
    "Expected story v1 and approved boolean",
  );
  fields(
    s,
    "title audience before after resistance success reason choice",
    "Story",
  );
  requireThat(
    Number.isFinite(s.targetSeconds) &&
      s.targetSeconds > 0 &&
      Number.isFinite(wpm) &&
      wpm > 0,
    "Invalid timing",
  );
  requireThat(
    Array.isArray(s.open) &&
      s.open.every((x) => typeof x === "string" && x.trim()),
    "Invalid open issues",
  );
  function group(name, keys) {
    const ids = new Set();
    requireThat(
      Array.isArray(s[name]) && (name === "sources" || s[name].length),
      "Invalid " + name,
    );
    for (const row of s[name]) {
      fields(row, "id " + keys, name);
      requireThat(
        /^[a-zA-Z0-9_-]+$/.test(row.id) && !ids.has(row.id),
        "Bad or duplicate ID " + row.id,
      );
      ids.add(row.id);
    }
    return ids;
  }
  requireThat(
    group("routes", "opening turn close tradeoff").has(s.choice),
    "Unknown route",
  );
  const sources = group("sources", "locator evidence limit");
  const beatIds = group("beats", "chapter spoken cue visual delivery effect");
  if (s.why !== undefined) {
    fields(s.why, "question limit", "why");
    for (const kind of ["original", "alternative"]) {
      const entry = s.why[kind];
      fields(entry, "beat reason", "why." + kind);
      requireThat(beatIds.has(entry.beat), "Unknown why beat " + entry.beat);
    }
    fields(s.why.alternative, "line", "why.alternative");
  }
  const seen = new Set();
  let time = 0;
  for (const b of s.beats) {
    requireThat(
      Array.isArray(b.dependsOn) && b.dependsOn.every((id) => seen.has(id)),
      b.id + " needs an earlier setup from " + b.dependsOn,
    );
    requireThat(
      Array.isArray(b.sources) && b.sources.every((id) => sources.has(id)),
      b.id + " cites an unknown source",
    );
    requireThat(
      Number.isFinite(b.pause) && b.pause >= 0,
      b.id + " needs a nonnegative pause",
    );
    if (b.options !== undefined) {
      requireThat(
        Array.isArray(b.options) && b.options.length && b.options.length <= 3,
        b.id + " needs one to three options",
      );
      const said = new Set([plain(b.spoken)]);
      for (const o of b.options) {
        fields(o, "label spoken", b.id + " option");
        requireThat(!said.has(plain(o.spoken)), b.id + " repeats an option");
        said.add(plain(o.spoken));
      }
    }
    seen.add(b.id);
    time += (60 * b.spoken.trim().split(/\s+/).length) / wpm + b.pause;
  }
  return Math.round(time);
}
export function rehearse(s, wpm = 135) {
  const t = check(s, wpm);
  return [
    "# " + s.title,
    (s.approved ? "Approved" : "Draft") +
      " · " +
      t +
      " seconds estimated at " +
      wpm +
      " wpm · " +
      s.targetSeconds +
      " seconds planned",
    "## Try it from memory",
    s.beats.map((b) => "- " + b.cue).join("\n"),
    "## Tell it aloud",
    ...s.beats.flatMap((b, i) => {
      const last = s.beats[i - 1];
      return [
        last?.chapter === b.chapter ? null : "### " + b.chapter,
        b.spoken,
        "*" + b.delivery + "*" + (b.pause ? " (" + b.pause + "s pause)" : ""),
        last?.visual === b.visual ? null : "On screen — " + b.visual,
      ].filter(Boolean);
    }),
    "## Listen for the change",
    s.before + " → " + s.after,
    s.success,
    "## Check before presenting",
    ...[
      ...s.sources.map((x) => x.locator + " — " + x.evidence + " " + x.limit),
      ...s.open,
    ],
    "",
  ].join("\n\n").trimEnd()+"\n";
}
const SLIDE_CHROME_PATTERNS = [
  { label: "slide counter", re: /\b(?:slide|deck)\s*#?\s*\d+\b/i },
  {
    label: "slide fraction badge",
    re: /\b(?:0\d\s*\/\s*\d{1,2}|\d{1,2}\s+\/\s+\d{1,2})\b/,
  },
  { label: "bullet glyph", re: /[•▪▫◦‣⁃]/ },
  { label: "dash list item", re: /(?:^|\n|;)\s*[-*]\s+\S/ },
  {
    label: "slide chrome widget",
    re: /\b(?:bullet(?:ed)?\s+(?:list|points?)|kpi\s+(?:box(?:es)?|cards?)|slide\s+(?:number|header|footer|title)|eyebrow\s+(?:label|tag|bar))\b/i,
  },
];

export function checkShortFilm(s) {
  check(s);
  const findings = [];
  const wordCount = s.beats.reduce(
    (sum, b) => sum + b.spoken.trim().split(/\s+/).filter(Boolean).length,
    0,
  );
  if (wordCount > 185) {
    findings.push({
      severity: "error",
      rule: "short-film-word-budget",
      beatId: null,
      message: `Spoken script has ${wordCount} words, exceeding the Short Film Mode ceiling of 185 words.`,
    });
  } else if (wordCount < 90) {
    findings.push({
      severity: "warning",
      rule: "short-film-word-budget",
      beatId: null,
      message: `Spoken script has ${wordCount} words (below the typical 90–170 word sweet spot for a 60–90s film).`,
    });
  } else if (wordCount > 170) {
    findings.push({
      severity: "warning",
      rule: "short-film-word-budget",
      beatId: null,
      message: `Spoken script has ${wordCount} words (approaching the 185-word Short Film Mode ceiling).`,
    });
  }

  const longPauseIndices = s.beats
    .map((b, i) => (b.pause >= 0.8 ? i : -1))
    .filter((i) => i >= 0);
  if (longPauseIndices.length === 0) {
    findings.push({
      severity: "error",
      rule: "short-film-deliberate-pause",
      beatId: null,
      message:
        "Short Film Mode requires at least one deliberate silent breath (pause >= 0.8s) before a turn or at the close.",
    });
  } else if (s.beats.length >= 2) {
    const turnFloor = Math.floor((s.beats.length - 1) / 2);
    const hasTurnOrClosePause = longPauseIndices.some((idx) => {
      if (idx >= turnFloor) return true;
      const b = s.beats[idx];
      return /\b(?:turn|reveal|pivot|close|closing|ending)\b/i.test(
        `${b.id} ${b.chapter} ${b.effect}`,
      );
    });
    if (!hasTurnOrClosePause) {
      findings.push({
        severity: "warning",
        rule: "short-film-deliberate-pause",
        beatId: s.beats[longPauseIndices[0]].id,
        message:
          "Deliberate pause (>= 0.8s) only appears in the opening; add one before the central turn or at the closing beat.",
      });
    }
  }

  for (const b of s.beats) {
    const visual = b.visual || "";
    for (const { label, re } of SLIDE_CHROME_PATTERNS) {
      const m = visual.match(re);
      if (m) {
        findings.push({
          severity: "error",
          rule: "short-film-slide-chrome",
          beatId: b.id,
          message: `Visual field contains slide chrome (${label}: "${m[0].trim()}"). Short Film Mode requires zero slide chrome.`,
        });
      }
    }
  }

  const errorCount = findings.filter((f) => f.severity === "error").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;
  return {
    mode: "short-film",
    title: s.title,
    wordCount,
    ok: errorCount === 0,
    errorCount,
    warningCount,
    findings,
  };
}

export function formatShortFilmReport(result) {
  const status = result.ok ? "PASS" : "FAIL";
  const lines = [
    `[${status}] ${result.title} (short-film · ${result.wordCount} words · ${result.errorCount} errors, ${result.warningCount} warnings)`,
  ];
  for (const f of result.findings) {
    const tag = f.severity === "error" ? "ERROR" : "WARN";
    const loc = f.beatId ? ` [${f.beatId}]` : "";
    lines.push(`  ${tag}${loc} (${f.rule}): ${f.message}`);
  }
  return lines.join("\n");
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const argv = process.argv.slice(2);
    const positional = [];
    let coherence = false;
    let strict = false;
    let json = false;
    let mode = "standard";
    let visualsPath = null;
    const sourcePaths = [];
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === "--coherence") coherence = true;
      else if (a === "--strict") strict = true;
      else if (a === "--json") json = true;
      else if (a === "--mode") {
        mode = argv[++i];
        if (!mode || !["standard", "short-film"].includes(mode)) {
          throw Error(`Unknown --mode "${mode ?? ""}". Expected standard or short-film.`);
        }
      } else if (a === "--visuals") visualsPath = argv[++i];
      else if (a === "--sources") {
        while (i + 1 < argv.length && !argv[i + 1].startsWith("--"))
          sourcePaths.push(argv[++i]);
      } else positional.push(a);
    }
    const [file, out, talk] = positional;
    const s = JSON.parse(fs.readFileSync(file, "utf8")),
      wpm = Number(process.env.WPM ?? 135);
    const md = rehearse(s, wpm);
    if (talk && (fs.existsSync(talk) || talk === out))
      throw Error("Choose a new speech file");
    let coherenceResult = null;
    let shortFilmResult = null;
    if (coherence) {
      const storyDir = path.dirname(path.resolve(file));
      const resolvedVisuals =
        visualsPath ||
        (fs.existsSync(path.join(storyDir, "visuals.js"))
          ? path.join(storyDir, "visuals.js")
          : null);
      const visualsCode = resolvedVisuals
        ? fs.readFileSync(resolvedVisuals, "utf8")
        : null;
      const resolvedSources = sourcePaths.length
        ? sourcePaths
        : fs.existsSync(path.join(storyDir, "sources.md"))
          ? [path.join(storyDir, "sources.md")]
          : [];
      const externalSourceTexts = resolvedSources.map((p) => ({
        path: p,
        text: fs.readFileSync(p, "utf8"),
      }));
      coherenceResult = auditCoherence(s, {
        visualsCode,
        externalSourceTexts,
        wpm,
      });
      if (
        !coherenceResult.ok ||
        (strict && coherenceResult.warningCount > 0)
      ) {
        process.exitCode = 1;
      }
    }
    if (mode === "short-film") {
      shortFilmResult = checkShortFilm(s);
      if (
        !shortFilmResult.ok ||
        (strict && shortFilmResult.warningCount > 0)
      ) {
        process.exitCode = 1;
      }
    }
    if (process.exitCode) {
      if (json) {
        if (coherence && shortFilmResult) {
          console.log(
            JSON.stringify(
              { coherence: coherenceResult, shortFilm: shortFilmResult },
              null,
              2,
            ),
          );
        } else if (shortFilmResult) {
          console.log(JSON.stringify(shortFilmResult, null, 2));
        } else {
          console.log(JSON.stringify(coherenceResult, null, 2));
        }
      } else {
        if (coherenceResult && (!coherenceResult.ok || (strict && coherenceResult.warningCount > 0))) {
          console.error(formatCoherenceReport(coherenceResult));
        }
        if (shortFilmResult && (!shortFilmResult.ok || (strict && shortFilmResult.warningCount > 0))) {
          console.error(formatShortFilmReport(shortFilmResult));
        }
      }
    } else {
      if (out) fs.writeFileSync(out, md, { flag: "wx" });
      if (talk)
        fs.writeFileSync(
          talk,
          ["# " + s.title, ...s.beats.map((b) => b.spoken)].join("\n\n") + "\n",
          { flag: "wx" },
        );
      if (json && (coherence || shortFilmResult)) {
        if (coherence && shortFilmResult) {
          console.log(
            JSON.stringify(
              { coherence: coherenceResult, shortFilm: shortFilmResult },
              null,
              2,
            ),
          );
        } else if (shortFilmResult) {
          console.log(JSON.stringify(shortFilmResult, null, 2));
        } else {
          console.log(JSON.stringify(coherenceResult, null, 2));
        }
      } else {
        console.log(
          "Structure valid.",
          check(s, wpm),
          "seconds estimated.",
          s.open.length,
          "open issues.",
        );
        if (coherence) console.log(formatCoherenceReport(coherenceResult));
        if (shortFilmResult) console.log(formatShortFilmReport(shortFilmResult));
      }
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
