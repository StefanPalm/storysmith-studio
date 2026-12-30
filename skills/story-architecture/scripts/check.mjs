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
    let visualsPath = null;
    const sourcePaths = [];
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === "--coherence") coherence = true;
      else if (a === "--strict") strict = true;
      else if (a === "--json") json = true;
      else if (a === "--visuals") visualsPath = argv[++i];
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
        if (json) console.log(JSON.stringify(coherenceResult, null, 2));
        else console.error(formatCoherenceReport(coherenceResult));
        process.exitCode = 1;
      }
    }
    if (!process.exitCode) {
      if (out) fs.writeFileSync(out, md, { flag: "wx" });
      if (talk)
        fs.writeFileSync(
          talk,
          ["# " + s.title, ...s.beats.map((b) => b.spoken)].join("\n\n") + "\n",
          { flag: "wx" },
        );
      if (coherence && json) {
        console.log(JSON.stringify(coherenceResult, null, 2));
      } else {
        console.log(
          "Structure valid.",
          check(s, wpm),
          "seconds estimated.",
          s.open.length,
          "open issues.",
        );
        if (coherence) console.log(formatCoherenceReport(coherenceResult));
      }
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
