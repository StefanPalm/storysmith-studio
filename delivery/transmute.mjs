#!/usr/bin/env node
// StorySmith Multi-Room Transmuter ("One Spine, Six Rooms").
// Generates room-native deliverables from one canonical story.json:
//   1. brief    -> 90-second Executive Decision Brief HTML (delivery/deliver-brief.mjs)
//   2. pptx     -> Editable 16:9 Team Presentation (.pptx via delivery/deliver-pptx.mjs)
//   3. film16x9 / film9x16 -> Multi-aspect Short Motion Films (production/kit/render-canvas.mjs)
//   4. scrolly  -> Optional Interactive Offline Scrollytelling Essay HTML (delivery/deliver-scrolly.mjs)
//   5. audio    -> Broadcast -16 LUFS Audio-Only Cut (.mp3/.m4a + show notes via delivery/deliver-audio.mjs)
//   6. live     -> Offline Live Presenter Stage Deck HTML (delivery/deliver-live.mjs)
// Runs Layer 1's checkArtifactContract across generated text/HTML/notes rooms when --verify is enabled.

import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "../skills/story-architecture/scripts/check.mjs";
import { checkArtifactContract } from "../skills/story-architecture/scripts/check-coherence.mjs";
import { deliverBrief, VALID_LOOKS as BRIEF_LOOKS } from "./deliver-brief.mjs";
import { deliverScrolly } from "./deliver-scrolly.mjs";
import { deliverLive } from "./deliver-live.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(p, "utf8");

export const ROOM_IDS = ["brief", "pptx", "film16x9", "film9x16", "scrolly", "audio", "live"];

export const ROOM_CATALOG = {
  brief: {
    id: "brief",
    roomNumber: 1,
    label: "Executive Decision Brief (HTML)",
    defaultFile: "exec-brief.html",
    verifiableText: true,
    requiresBrowser: false,
  },
  pptx: {
    id: "pptx",
    roomNumber: 2,
    label: "Live Team Presentation (.pptx)",
    defaultFile: "team-deck.pptx",
    verifiableText: false,
    requiresBrowser: true,
  },
  film16x9: {
    id: "film16x9",
    roomNumber: 3,
    label: "Short Motion Film 16:9 (.mp4)",
    defaultFile: "film-16x9.mp4",
    verifiableText: false,
    requiresBrowser: true,
  },
  film9x16: {
    id: "film9x16",
    roomNumber: 3,
    label: "Short Motion Film 9:16 (.mp4)",
    defaultFile: "film-9x16.mp4",
    verifiableText: false,
    requiresBrowser: true,
  },
  scrolly: {
    id: "scrolly",
    roomNumber: 4,
    label: "Interactive Scrollytelling Web Essay (HTML)",
    defaultFile: "scrollytelling.html",
    verifiableText: true,
    requiresBrowser: false,
  },
  audio: {
    id: "audio",
    roomNumber: 5,
    label: "Broadcast Audio-Only Cut (.mp3/.m4a + notes)",
    defaultFile: "audio-cut.mp3",
    verifiableText: true,
    requiresBrowser: false,
  },
  live: {
    id: "live",
    roomNumber: 6,
    label: "Live Presenter Stage Deck (HTML)",
    defaultFile: "live-stage.html",
    verifiableText: true,
    requiresBrowser: false,
  },
};

function slugify(name) {
  return (
    String(name || "story")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "story"
  );
}

export function resolveRooms(raw) {
  if (!raw) return [...ROOM_IDS];
  const tokens = (Array.isArray(raw) ? raw : String(raw).split(","))
    .map((s) => String(s).trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) {
    throw new Error(`--rooms requires at least one room (${ROOM_IDS.join(", ")})`);
  }

  const expanded = [];
  for (const tok of tokens) {
    if (tok === "all") {
      expanded.push(...ROOM_IDS);
    } else if (tok === "offline" || tok === "html") {
      expanded.push("brief", "scrolly", "live");
    } else if (tok === "film") {
      expanded.push("film16x9", "film9x16");
    } else if (ROOM_IDS.includes(tok)) {
      expanded.push(tok);
    } else {
      throw new Error(
        `Unknown room "${tok}". Expected a comma-separated subset of: ${ROOM_IDS.join(", ")} (or shorthand: all, offline, film)`,
      );
    }
  }
  return [...new Set(expanded)];
}

export function parseArgs(argv) {
  const opts = {
    source: null,
    rooms: [...ROOM_IDS],
    out: null,
    look: null,
    briefLook: null,
    themeFile: null,
    visuals: null,
    filmHtml: null,
    timing: null,
    audio: null,
    audioFormat: "mp3",
    verify: false,
    strict: false,
    dryRun: false,
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--rooms" || arg === "-r") {
      opts.rooms = resolveRooms(argv[++i]);
    } else if (arg === "--out" || arg === "-o") {
      opts.out = argv[++i];
    } else if (arg === "--look") {
      opts.look = argv[++i];
    } else if (arg === "--theme") {
      const val = argv[++i];
      if (val && (val.endsWith(".json") || (!BRIEF_LOOKS.includes(val) && fs.existsSync(val)))) {
        opts.themeFile = val;
      } else {
        opts.look = val;
      }
    } else if (arg === "--brief-look") {
      opts.briefLook = argv[++i];
    } else if (arg === "--visuals" || arg === "--art") {
      opts.visuals = argv[++i];
    } else if (arg === "--film-html") {
      opts.filmHtml = argv[++i];
    } else if (arg === "--timing") {
      opts.timing = argv[++i];
    } else if (arg === "--audio") {
      opts.audio = argv[++i];
    } else if (arg === "--audio-format") {
      const fmt = String(argv[++i] || "").toLowerCase().replace(/^\./, "");
      if (fmt !== "mp3" && fmt !== "m4a") {
        throw new Error(`Invalid --audio-format "${fmt}". Expected mp3 or m4a`);
      }
      opts.audioFormat = fmt;
    } else if (arg === "--verify") {
      opts.verify = true;
    } else if (arg === "--strict") {
      opts.strict = true;
      opts.verify = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (!arg.startsWith("-")) {
      positional.push(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  opts.source = positional[0] || "launch/calls/story.json";
  if (opts.look && !BRIEF_LOOKS.includes(opts.look)) {
    throw new Error(
      `Invalid --look "${opts.look}". Expected one of: ${BRIEF_LOOKS.join(", ")}`,
    );
  }
  if (opts.briefLook && !BRIEF_LOOKS.includes(opts.briefLook)) {
    throw new Error(
      `Invalid --brief-look "${opts.briefLook}". Expected one of: ${BRIEF_LOOKS.join(", ")}`,
    );
  }
  return opts;
}

export function printUsage() {
  console.log(`Usage: node delivery/transmute.mjs <story.json> [options]

One Spine, Six Rooms — compile room-native artifacts from one canonical story.json
and optionally verify zero fact drift and zero dropped caveats via checkArtifactContract.

Rooms (--rooms):
  brief       Room 1: 90-second Executive Decision Brief HTML (zero-CDN)
  pptx        Room 2: Live Team Presentation (.pptx with Presenter View notes)
  film16x9    Room 3a: Short Motion Film 16:9 (1920x1080 H.264 MP4)
  film9x16    Room 3b: Short Motion Film 9:16 (1080x1920 H.264 MP4)
  scrolly     Room 4: Optional Interactive Offline Scrollytelling Web Essay (HTML)
  audio       Room 5: Broadcast Audio-Only Cut (-16 LUFS .mp3/.m4a + show notes)
  live        Room 6: Offline Live Presenter Stage Deck HTML (What-If + Q&A + Teleprompter)
  (Shorthands: all, offline [= brief,scrolly,live], film [= film16x9,film9x16])

Options:
  --rooms <list>          Comma-separated rooms (default: ${ROOM_IDS.join(",")})
  --out <dir>             Output directory (default: build/<name>/rooms)
  --look <theme>          Look-Kit theme override (${BRIEF_LOOKS.join("|")})
  --theme <file.json>     Forged theme JSON (theme-forge.mjs) for live room, or Look-Kit name
  --brief-look <theme>    Look override for brief room only (default: swiss)
  --visuals <file.js>     Optional visuals.js / scene script for scrolly & pptx
  --film-html <file.html> HTML entry for film16x9 / film9x16 (defaults to <storyDir>/film.html)
  --timing <timing.json>  Optional timing.json for scrolly & pptx
  --audio <file>          Optional audio file to mux into film16x9 / film9x16
  --audio-format <fmt>    Audio cut format: mp3 or m4a (default: mp3)
  --verify                Run Layer 1 checkArtifactContract across generated text/HTML rooms
  --strict                Escalate caveat/color warnings to errors (implies --verify)
  --dry-run               Validate story & print planned room outputs without running builders
  -h, --help              Show this help message`);
}

function runNodeScript(scriptRelPath, args, label) {
  const res = spawnSync(process.execPath, [join(REPO_ROOT, scriptRelPath), ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    stdio: "inherit",
  });
  if (res.status !== 0) {
    throw new Error(`${label} failed with exit code ${res.status}`);
  }
}

/**
 * Pure contract verifier across generated room text/HTML/Markdown artifacts.
 */
export function verifyRoomArtifacts(story, artifacts, opts = {}) {
  const strict = Boolean(opts.strict);
  const results = [];
  for (const item of artifacts) {
    const text =
      typeof item.text === "string"
        ? item.text
        : item.path && fs.existsSync(item.path)
          ? read(item.path)
          : null;
    if (text === null) continue;
    const res = checkArtifactContract(story, text, {
      artifactName: item.artifactName || item.room,
      strict,
      paletteMode: item.paletteMode || undefined,
      checkColors: item.checkColors,
    });
    results.push({
      room: item.room,
      path: item.path || null,
      ok: res.ok,
      errorCount: res.errorCount,
      warningCount: res.warningCount,
      checkedFacts: res.checkedFacts,
      matchedFacts: res.matchedFacts,
      checkedCaveats: res.checkedCaveats,
      matchedCaveats: res.matchedCaveats,
      findings: res.findings,
    });
  }
  const passed = results.filter((r) => r.ok).length;
  return {
    ok: results.every((r) => r.ok),
    passed,
    total: results.length,
    results,
  };
}

export function transmute(storyPath, opts = {}) {
  const absStory = resolve(storyPath);
  const story = JSON.parse(read(absStory));
  check(story);

  const rooms = resolveRooms(opts.rooms || ROOM_IDS);
  const storyDir = dirname(absStory);
  const storySlug = slugify(basename(storyDir) === "launch" ? story.title : basename(storyDir));
  const outDir = resolve(opts.out || join(REPO_ROOT, "build", storySlug, "rooms"));
  const audioFormat = opts.audioFormat || "mp3";

  const planned = rooms.map((room) => ({
    room,
    label: ROOM_CATALOG[room].label,
    path: join(
      outDir,
      room === "audio" ? `audio-cut.${audioFormat}` : ROOM_CATALOG[room].defaultFile,
    ),
  }));

  if (opts.dryRun) {
    return { outDir, rooms, outputs: planned, verification: null, dryRun: true };
  }

  fs.mkdirSync(outDir, { recursive: true });
  const outputs = [];
  const verifiable = [];
  let producedAudioPath = opts.audio ? resolve(opts.audio) : null;

  // Execute audio before film if both are requested so film rooms can mux the generated audio track.
  const execOrder = [
    ...rooms.filter((r) => r !== "film16x9" && r !== "film9x16"),
    ...rooms.filter((r) => r === "film16x9" || r === "film9x16"),
  ];

  for (const room of execOrder) {
    if (room === "brief") {
      const briefLook = opts.briefLook || opts.look || "swiss";
      const res = deliverBrief(absStory, {
        out: join(outDir, ROOM_CATALOG.brief.defaultFile),
        look: briefLook,
      });
      outputs.push({ room, path: res.outPath, look: res.look });
      verifiable.push({
        room,
        artifactName: "room1-exec-brief.html",
        path: res.outPath,
        text: res.html,
        paletteMode: briefLook === "obsidian" ? "dark" : "light",
      });
    } else if (room === "scrolly") {
      const scrollyLook = opts.look || story.look || "obsidian";
      const res = deliverScrolly(absStory, {
        out: join(outDir, ROOM_CATALOG.scrolly.defaultFile),
        look: scrollyLook,
        visuals: opts.visuals,
        timing: opts.timing,
      });
      outputs.push({ room, path: res.outPath, look: res.look });
      verifiable.push({
        room,
        artifactName: "room4-scrollytelling.html",
        path: res.outPath,
        text: res.html,
        paletteMode: scrollyLook === "obsidian" ? "dark" : "light",
      });
    } else if (room === "live") {
      const liveLook = opts.look || story.look || "obsidian";
      const res = deliverLive(absStory, {
        out: join(outDir, ROOM_CATALOG.live.defaultFile),
        look: liveLook,
        theme: opts.themeFile || opts.theme || null,
      });
      outputs.push({ room, path: res.outPath, look: res.look });
      verifiable.push({
        room,
        artifactName: "room6-live-stage.html",
        path: res.outPath,
        text: res.html,
        paletteMode: res.mode || (liveLook === "obsidian" ? "dark" : "light"),
      });
    } else if (room === "pptx") {
      const outPath = join(outDir, ROOM_CATALOG.pptx.defaultFile);
      const args = [absStory, "--out", outPath];
      if (opts.look) args.push("--look", opts.look);
      if (opts.visuals) args.push("--art", resolve(opts.visuals));
      if (opts.timing) args.push("--timing", resolve(opts.timing));
      runNodeScript("delivery/deliver-pptx.mjs", args, "Room 2 (Team PPTX)");
      outputs.push({ room, path: outPath });
    } else if (room === "audio") {
      const outPath = join(outDir, `audio-cut.${audioFormat}`);
      const notesPath = join(outDir, "audio-cut-notes.md");
      const args = [absStory, "--out", outPath, "--notes", notesPath];
      if (opts.look) args.push("--look", opts.look);
      runNodeScript("delivery/deliver-audio.mjs", args, "Room 5 (Audio-Only Cut)");
      producedAudioPath = outPath;
      outputs.push({ room, path: outPath, notesPath });
      if (fs.existsSync(notesPath)) {
        verifiable.push({
          room,
          artifactName: "room5-audio-notes.md",
          path: notesPath,
          checkColors: false,
        });
      }
    } else if (room === "film16x9" || room === "film9x16") {
      const filmHtml = opts.filmHtml
        ? resolve(opts.filmHtml)
        : join(storyDir, "film.html");
      if (!fs.existsSync(filmHtml)) {
        throw new Error(
          `Room "${room}" requires a film HTML entry exposing window.renderFrame(t). Pass --film-html <file.html> or place film.html beside ${absStory}.`,
        );
      }
      const aspect = room === "film9x16" ? "9:16" : "16:9";
      const outPath = join(outDir, ROOM_CATALOG[room].defaultFile);
      const args = [filmHtml, "--aspect", aspect, "--out", outPath];
      if (producedAudioPath && fs.existsSync(producedAudioPath)) {
        args.push("--audio", producedAudioPath);
      }
      runNodeScript("production/kit/render-canvas.mjs", args, `Room 3 (${aspect} Film)`);
      outputs.push({ room, path: outPath, aspect });
    }
  }

  let verification = null;
  if (opts.verify) {
    verification = verifyRoomArtifacts(story, verifiable, { strict: opts.strict });
    const reportPath = join(outDir, "contract-report.json");
    fs.writeFileSync(
      reportPath,
      JSON.stringify(
        {
          story: story.title,
          verifiedAt: new Date().toISOString(),
          strict: Boolean(opts.strict),
          ...verification,
        },
        null,
        2,
      ),
      "utf8",
    );
    verification.reportPath = reportPath;
  }

  return { outDir, rooms, outputs, verification, dryRun: false };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }
  const result = transmute(opts.source, opts);
  if (result.dryRun) {
    console.log(`Dry run for ${opts.source} -> ${result.outDir}`);
    for (const item of result.outputs) {
      console.log(`  [${item.room}] ${item.label} -> ${item.path}`);
    }
    return;
  }

  console.log(`\nTransmuted ${result.outputs.length} room(s) into ${result.outDir}:`);
  for (const item of result.outputs) {
    console.log(`  ✓ ${item.room}: ${item.path}`);
  }

  if (result.verification) {
    const v = result.verification;
    console.log(
      `\nCross-room contract verification: ${v.ok ? "PASS" : "FAIL"} (${v.passed}/${v.total} checked rooms passed)`,
    );
    for (const r of v.results) {
      console.log(
        `  [${r.ok ? "PASS" : "FAIL"}] ${r.room} (${r.matchedFacts}/${r.checkedFacts} facts, ${r.matchedCaveats}/${r.checkedCaveats} caveats, ${r.errorCount} err, ${r.warningCount} warn)`,
      );
      if (!r.ok) {
        for (const f of r.findings) console.error(`      [${f.severity}] ${f.rule}: ${f.message}`);
      }
    }
    if (!v.ok) process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
