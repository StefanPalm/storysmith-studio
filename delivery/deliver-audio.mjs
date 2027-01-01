#!/usr/bin/env node
// StorySmith Broadcast Audio-Only Story Cut Delivery (zero-Chrome CLI).
// Orchestrates preview/voice.py -> production/kit/score-presets.py (-16 LUFS) -> ffmpeg (.mp3/.m4a)
// with embedded FFMETADATA1 chapters and companion show-notes & transcript Markdown.

import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { check } from "../skills/story-architecture/scripts/check.mjs";
import {
  DEFAULT_MA_BUDGET,
  MAX_MA_BUDGET,
  compileJoHaKyuTimeline,
} from "../production/kit/johakyu-pacing.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const VALID_LOOKS = ["obsidian", "editorial", "swiss", "studio"];
export const SUPPORTED_FORMATS = [".mp3", ".m4a"];

function tidy(text) {
  return String(text ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

export function formatTimestamp(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function escapeFfmeta(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/=/g, "\\=")
    .replace(/;/g, "\\;")
    .replace(/#/g, "\\#")
    .replace(/\r?\n/g, " ");
}

export function parseArgs(argv) {
  const opts = {
    source: null,
    out: null,
    look: null,
    cues: null,
    notes: null,
    voice: null,
    timing: null,
    track: null,
    workDir: null,
    bitrate: "192k",
    pacing: null,
    maBudget: DEFAULT_MA_BUDGET,
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" || arg === "-o") {
      opts.out = argv[++i];
    } else if (arg === "--look" || arg === "--theme") {
      opts.look = argv[++i];
    } else if (arg === "--cues") {
      opts.cues = argv[++i];
    } else if (arg === "--notes") {
      opts.notes = argv[++i];
    } else if (arg === "--voice") {
      opts.voice = argv[++i];
    } else if (arg === "--timing") {
      opts.timing = argv[++i];
    } else if (arg === "--track") {
      opts.track = argv[++i];
    } else if (arg === "--work-dir") {
      opts.workDir = argv[++i];
    } else if (arg === "--bitrate") {
      opts.bitrate = argv[++i];
    } else if (arg === "--pacing") {
      const p = argv[++i];
      if (p !== "default" && p !== "johakyu") {
        throw new Error(`Invalid --pacing "${p}". Expected "default" or "johakyu"`);
      }
      opts.pacing = p === "johakyu" ? "johakyu" : null;
    } else if (arg === "--ma-budget") {
      const b = Number(argv[++i]);
      if (!Number.isInteger(b) || b < 1 || b > MAX_MA_BUDGET) {
        throw new Error(`Invalid --ma-budget "${b}". Expected integer 1..${MAX_MA_BUDGET}`);
      }
      opts.maBudget = b;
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
  if (opts.out) {
    const ext = extname(opts.out).toLowerCase();
    if (!SUPPORTED_FORMATS.includes(ext)) {
      throw new Error(
        `Unsupported output extension "${ext || "(none)"}". Expected .mp3 or .m4a`,
      );
    }
  }
  return opts;
}

export function printUsage() {
  console.log(`Usage: node delivery/deliver-audio.mjs <story.json> [options]

Deliver a broadcast-ready (-16.0 LUFS) audio-only StorySmith cut (.mp3 or .m4a)
with embedded FFMETADATA1 chapters and companion show-notes & transcript Markdown.
Requires zero Chrome/Playwright: uses preview/voice.py -> score-presets.py -> ffmpeg.

Options:
  --out <file.mp3|m4a>      Output stereo audio path (default: build/<name>/<name>.mp3)
  --look <theme>            Sonic theme (${VALID_LOOKS.join("|")}; defaults to story.look or obsidian)
  --cues <cues.json>        Optional declarative sonic cues (auto-inferred from story.json if omitted)
  --notes <notes.md>        Companion show-notes & transcript path (default: <out>-notes.md)
  --voice <voice_id>        Optional voice override passed to preview/voice.py
  --timing <timing.json>    Reuse existing timing.json (requires --track)
  --track <track.wav>       Reuse existing narration track.wav (requires --timing)
  --work-dir <dir>          Directory for intermediate WAV/timing files (default: beside output)
  --bitrate <rate>          Output audio bitrate (default: 192k)
  --pacing <default|johakyu> Optional Jo-Ha-Kyū pacing (enforces 0.9-1.2s audio-only Ma ceiling)
  --ma-budget <1|2>         Max earned Ma turning points with --pacing johakyu (default: 2)
  -h, --help                Show this help message`);
}

function normalizeTimingEntries(story, timing) {
  const beats = Array.isArray(story?.beats) ? story.beats : [];
  const entries = Array.isArray(timing) ? timing : [];
  let cursor = 0;
  return beats.map((beat, idx) => {
    const tm = entries[idx] || {};
    const start = Number.isFinite(Number(tm.start)) ? Number(tm.start) : cursor;
    const seconds = Number.isFinite(Number(tm.seconds))
      ? Math.max(0.1, Number(tm.seconds))
      : Math.max(1.0, (tidy(beat.spoken).split(" ").filter(Boolean).length / 150) * 60 + Number(beat.pause || 0));
    const sentences = Array.isArray(tm.sentences) && tm.sentences.length
      ? tm.sentences
      : Array.isArray(tm.lines)
        ? tm.lines.map((ln) => ({
            text: ln.text || "",
            start: Number((start + Number(ln.at || 0)).toFixed(4)),
            end: Number((start + Number(ln.at || 0) + Number(ln.duration || 0)).toFixed(4)),
            duration: Number(Number(ln.duration || 0).toFixed(4)),
            ...(ln.voice ? { voice: ln.voice } : {}),
            ...(ln.speaker ? { speaker: ln.speaker } : {}),
          }))
        : [];
    cursor = start + seconds;
    return {
      id: tm.id || beat.id || `beat-${idx}`,
      chapter: beat.chapter || tm.chapter || beat.id || `Chapter ${idx + 1}`,
      start,
      end: start + seconds,
      seconds,
      pause: Number(tm.pause ?? beat.pause ?? 0),
      speaker: tm.speaker || beat.speaker || null,
      voice: tm.voice || beat.voice || null,
      sentences,
      beat,
    };
  });
}

export function inferDefaultCues(story, timing = null, opts = {}) {
  const entries = normalizeTimingEntries(story, timing);
  const n = entries.length;
  if (n === 0) {
    throw new Error("Story must contain at least one beat to infer sonic cues");
  }

  // Locate the turning point: explicit turn/reveal beat id/chapter, else beat following longest interior pause, else midpoint
  let turnIdx = -1;
  for (let i = 0; i < n; i++) {
    const b = entries[i].beat;
    const text = `${entries[i].id} ${b.chapter || ""} ${b.cue || ""}`.toLowerCase();
    if (/\b(turn|reveal|pivot|twist)\b/.test(text)) {
      turnIdx = i;
      break;
    }
  }
  if (turnIdx === -1 && n >= 2) {
    let bestScore = -Infinity;
    for (let i = 0; i < n - 1; i++) {
      const pause = entries[i].pause;
      if (pause >= 0.8) {
        const score = pause - Math.abs(i + 1 - n * 0.55) * 0.1;
        if (score > bestScore) {
          bestScore = score;
          turnIdx = i + 1;
        }
      }
    }
  }
  if (turnIdx === -1) {
    turnIdx = n > 1 ? Math.min(n - 1, Math.max(1, Math.floor(n / 2))) : 0;
  }

  const turnEntry = entries[turnIdx];
  const prevPause = turnIdx > 0 ? entries[turnIdx - 1].pause : 0.8;
  const leadSec = Number(
    Math.min(1.8, Math.max(0.65, prevPause >= 0.5 ? prevPause : 1.1)).toFixed(2),
  );

  const turnSentenceCount =
    turnEntry.sentences.length ||
    tidy(turnEntry.beat.spoken)
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean).length;
  const closeEntry = entries[n - 1];
  const closeSentenceCount =
    closeEntry.sentences.length ||
    tidy(closeEntry.beat.spoken)
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean).length;

  const speakerShifts = [];
  let prevSig = null;
  for (let i = 0; i < n; i++) {
    const sig = `${entries[i].speaker || ""}|${entries[i].voice || ""}`;
    if (i > 0 && sig !== "|" && sig !== prevSig) {
      speakerShifts.push(entries[i].id);
    }
    prevSig = sig;
  }

  const requestedTheme = opts.look || opts.theme || story.look || "obsidian";
  const theme = VALID_LOOKS.includes(requestedTheme) ? requestedTheme : "obsidian";

  const cues = {
    theme,
    duck: 0.58,
    targetLufs: -16.0,
    openingBeat: entries[0].id,
    tensionRamp: {
      fromBeat: entries[Math.max(0, turnIdx - 2)].id,
      toBeat: entries[Math.max(0, turnIdx - 1)].id,
    },
    hushBefore: {
      beat: turnEntry.id,
      leadSec,
      depth: 0.08,
    },
    turnMoment: {
      beat: turnEntry.id,
      sentenceIndex: 0,
      accentSentenceIndex: Math.max(0, turnSentenceCount - 1),
    },
    speakerShifts,
    resolveChord: {
      beat: closeEntry.id,
      sentenceIndex: Math.max(0, closeSentenceCount - 1),
      offsetSec: 0.12,
    },
  };

  if (turnIdx + 1 < n - 1) {
    cues.evidencePulse = {
      beat: entries[turnIdx + 1].id,
      intervalSec: 1.15,
    };
  }

  if (opts.pacing === "johakyu" && n >= 3) {
    const jhk = compileJoHaKyuTimeline(story, timing, {
      mode: "johakyu",
      medium: "audio-only",
      maBudget: opts.maBudget ?? DEFAULT_MA_BUDGET,
    });
    cues.pacing = "johakyu";
    cues.medium = "audio-only";
    cues.linearLoudnorm = jhk.loudnorm;
    cues.maPolicy = jhk.maPolicy;
    cues.maWindows = jhk.scoreCues.maWindows;
    if (jhk.maEvent) {
      cues.hushBefore = {
        beat: jhk.maEvent.beforeBeatId || turnEntry.id,
        leadSec: Number(Math.min(1.2, Math.max(0.9, jhk.maEvent.durationSec)).toFixed(2)),
        depth: 0.1,
      };
    }
  }
  return cues;
}

export function buildChapterMetadata(story, timing, opts = {}) {
  const entries = normalizeTimingEntries(story, timing);
  const look = opts.look || opts.theme || story.look || "obsidian";
  const lines = [
    ";FFMETADATA1",
    `title=${escapeFfmeta(story.title || "StorySmith Audio Cut")}`,
    `artist=${escapeFfmeta(opts.artist || story.audience || "StorySmith")}`,
    `album=${escapeFfmeta(opts.album || "StorySmith Audio Cut")}`,
    `comment=${escapeFfmeta(`Sonic theme: ${look} · Broadcast -16.0 LUFS`)}`,
    "",
  ];

  let prevEndMs = 0;
  for (const item of entries) {
    const startMs = Math.max(prevEndMs, Math.round(item.start * 1000));
    const endMs = Math.max(startMs + 1, Math.round(item.end * 1000));
    lines.push("[CHAPTER]");
    lines.push("TIMEBASE=1/1000");
    lines.push(`START=${startMs}`);
    lines.push(`END=${endMs}`);
    lines.push(`title=${escapeFfmeta(item.chapter)}`);
    lines.push("");
    prevEndMs = endMs;
  }

  return lines.join("\n");
}

export function buildShowNotes(story, timing, opts = {}) {
  const entries = normalizeTimingEntries(story, timing);
  const totalSec = entries.length ? entries[entries.length - 1].end : 0;
  const look = opts.look || opts.theme || story.look || "obsidian";
  const audioName = opts.audioFile ? basename(opts.audioFile) : null;

  const lines = [];
  lines.push(`# ${tidy(story.title || "StorySmith Audio Cut")} — Show Notes & Transcript`);
  lines.push("");
  if (audioName) lines.push(`- **Audio file:** \`${audioName}\``);
  lines.push(`- **Duration:** ${formatTimestamp(totalSec)} (${totalSec.toFixed(1)}s)`);
  lines.push(`- **Sonic theme:** \`${look}\` (-16.0 LUFS broadcast master)`);
  if (story.audience) lines.push(`- **Audience:** ${tidy(story.audience)}`);
  if (story.after) lines.push(`- **Intended shift:** ${tidy(story.after)}`);

  const voices = [
    ...new Set(
      entries
        .flatMap((e) => [e.voice, ...e.sentences.map((s) => s.voice)])
        .filter(Boolean),
    ),
  ];
  if (voices.length > 0) {
    lines.push(`- **Voice cast:** ${voices.map((v) => `\`${v}\``).join(", ")}`);
  }

  lines.push("");
  lines.push("## Chapters");
  lines.push("");
  for (const item of entries) {
    const cueNote = item.beat.cue && tidy(item.beat.cue) !== tidy(item.chapter)
      ? ` — ${tidy(item.beat.cue)}`
      : "";
    lines.push(`- \`${formatTimestamp(item.start)}\` **${tidy(item.chapter)}**${cueNote}`);
  }

  lines.push("");
  lines.push("## Transcript");
  lines.push("");
  for (const item of entries) {
    const who = item.speaker ? ` *(${tidy(item.speaker)})*` : "";
    lines.push(`### [${formatTimestamp(item.start)}] ${tidy(item.chapter)}${who}`);
    lines.push("");
    lines.push(tidy(item.beat.spoken));
    lines.push("");
  }

  const sources = Array.isArray(story.sources) ? story.sources : [];
  const openItems = Array.isArray(story.open) ? story.open : [];
  const whyLimit = story.why?.limit ? tidy(story.why.limit) : null;

  lines.push("## Sources & Limitations");
  lines.push("");
  if (sources.length > 0) {
    for (const src of sources) {
      const label = src.id ? `**${tidy(src.id)}**` : "**Source**";
      const locator = src.locator ? ` (${tidy(src.locator)})` : "";
      const evidence = src.evidence ? `: ${tidy(src.evidence)}` : "";
      lines.push(`- ${label}${locator}${evidence}`);
      if (src.limit) {
        lines.push(`  - *Limit:* ${tidy(src.limit)}`);
      }
    }
  } else {
    lines.push("- No external sources listed in `story.json`.");
  }
  if (whyLimit) {
    lines.push(`- **Story scope limit:** ${whyLimit}`);
  }
  for (const item of openItems) {
    lines.push(`- **Open caveat:** ${tidy(item)}`);
  }
  lines.push("");

  return lines.join("\n");
}

function runCommand(cmd, args, label) {
  const res = spawnSync(cmd, args, { stdio: "inherit", cwd: REPO_ROOT });
  if (res.error) {
    throw new Error(`${label} failed to launch (${cmd}): ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`${label} exited with status ${res.status}`);
  }
}

export function deliverAudio(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    printUsage();
    return null;
  }

  const sourcePath = resolve(opts.source);
  const story = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  check(story);

  const projectName = basename(dirname(sourcePath)) || "story";
  const outPath = resolve(opts.out || join(REPO_ROOT, "build", projectName, `${projectName}.mp3`));
  const outExt = extname(outPath).toLowerCase();
  if (!SUPPORTED_FORMATS.includes(outExt)) {
    throw new Error(`Unsupported output extension "${outExt}". Expected .mp3 or .m4a`);
  }

  const notesPath = resolve(
    opts.notes || join(dirname(outPath), `${basename(outPath, outExt)}-notes.md`),
  );
  const workDir = resolve(opts.workDir || join(dirname(outPath), ".audio-work"));
  fs.mkdirSync(dirname(outPath), { recursive: true });
  fs.mkdirSync(dirname(notesPath), { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });

  const look = opts.look || (VALID_LOOKS.includes(story.look) ? story.look : "obsidian");

  // Step 1: Narration synthesis (or reuse supplied track + timing)
  let trackPath;
  let timingPath;
  if (opts.track || opts.timing) {
    if (!opts.track || !opts.timing) {
      throw new Error("--track and --timing must be supplied together");
    }
    trackPath = resolve(opts.track);
    timingPath = resolve(opts.timing);
  } else {
    const voiceArgs = [
      "run",
      "--python",
      "3.12",
      "--with",
      "soundfile",
      "--with",
      "kokoro-onnx",
      "preview/voice.py",
      sourcePath,
      workDir,
    ];
    if (opts.voice) voiceArgs.push("--voice", opts.voice);
    runCommand("uv", voiceArgs, "preview/voice.py");
    trackPath = join(workDir, "track.wav");
    timingPath = join(workDir, "timing.json");
  }

  const timing = JSON.parse(fs.readFileSync(timingPath, "utf8"));

  // Step 2: Declarative Look-Kit sonic score (-16.0 LUFS stereo master WAV)
  let cuesPath = opts.cues ? resolve(opts.cues) : null;
  if (!cuesPath) {
    const inferred = inferDefaultCues(story, timing, {
      look,
      pacing: opts.pacing,
      maBudget: opts.maBudget,
    });
    cuesPath = join(workDir, "cues.inferred.json");
    fs.writeFileSync(cuesPath, JSON.stringify(inferred, null, 2) + "\n", "utf8");
  }

  const masterWav = join(workDir, `master-${look}.wav`);
  runCommand(
    "uv",
    [
      "run",
      "--with",
      "numpy,scipy",
      "python",
      "production/kit/score-presets.py",
      "--timing",
      timingPath,
      "--voice",
      trackPath,
      "--story",
      sourcePath,
      "--cues",
      cuesPath,
      "--theme",
      look,
      "--out",
      masterWav,
    ],
    "production/kit/score-presets.py",
  );

  // Step 3: Embed FFMETADATA1 chapters and encode stereo .mp3 or .m4a via ffmpeg
  const ffmetaPath = join(workDir, "chapters.ffmeta");
  const ffmeta = buildChapterMetadata(story, timing, { look });
  fs.writeFileSync(ffmetaPath, ffmeta, "utf8");

  const codecArgs =
    outExt === ".mp3"
      ? ["-c:a", "libmp3lame", "-b:a", opts.bitrate, "-id3v2_version", "3"]
      : ["-c:a", "aac", "-b:a", opts.bitrate, "-movflags", "+faststart"];

  runCommand(
    "ffmpeg",
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      masterWav,
      "-i",
      ffmetaPath,
      "-map",
      "0:a:0",
      "-map_metadata",
      "1",
      "-map_chapters",
      "1",
      "-ac",
      "2",
      "-ar",
      "48000",
      ...codecArgs,
      outPath,
    ],
    "ffmpeg audio cut encode",
  );

  // Step 4: Companion show-notes & transcript Markdown
  const notesMd = buildShowNotes(story, timing, { look, audioFile: outPath });
  fs.writeFileSync(notesPath, notesMd, "utf8");

  console.log(`\nDelivered broadcast audio cut:`);
  console.log(`  Audio : ${outPath}`);
  console.log(`  Notes : ${notesPath}`);
  console.log(`  Theme : ${look} (-16.0 LUFS stereo, ${story.beats.length} embedded chapters)`);

  return { outPath, notesPath, masterWav, timingPath, look };
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  try {
    deliverAudio(process.argv.slice(2));
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}
