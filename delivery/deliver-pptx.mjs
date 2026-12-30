#!/usr/bin/env node
// Unified StorySmith PowerPoint Delivery (editable 16:9 .pptx).
// Captures crisp 1920x1080 hero keyframes from visuals.js or board/board.json via Chrome
// and builds an editable, room-ready .pptx styled with any StorySmith look and full Presenter View notes.

import fs from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import PptxGenJS from "pptxgenjs";
import { artwork } from "../preview/art.mjs";
import { check } from "../skills/story-architecture/scripts/check.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(p, "utf8");
// production/kit/look-kit.js uses ESM syntax for browser modules under a "type": "commonjs" package.
const { LOOKS, getLook } = await import(
  `data:text/javascript;base64,${Buffer.from(read(join(REPO_ROOT, "production/kit/look-kit.js")), "utf8").toString("base64")}`
);

function parseArgs(argv) {
  const opts = {
    source: null,
    art: null,
    look: null,
    out: null,
    framesDir: null,
    sheet: null,
    timing: null,
    pureBleed: false,
    appendix: true,
    jpeg: false,
    jpegQuality: 0.92,
    kicker: null,
    subtitle: null,
    at: {},
    help: false,
  };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") opts.out = argv[++i];
    else if (a === "--art") opts.art = argv[++i];
    else if (a === "--look") opts.look = argv[++i];
    else if (a === "--frames-dir") opts.framesDir = argv[++i];
    else if (a === "--sheet") opts.sheet = argv[++i];
    else if (a === "--timing") opts.timing = argv[++i];
    else if (a === "--kicker") opts.kicker = argv[++i];
    else if (a === "--subtitle") opts.subtitle = argv[++i];
    else if (a === "--pure-bleed") opts.pureBleed = true;
    else if (a === "--no-appendix") opts.appendix = false;
    else if (a === "--jpeg") opts.jpeg = true;
    else if (a === "--jpeg-quality") {
      opts.jpeg = true;
      const q = Number(argv[++i]);
      if (!Number.isFinite(q) || q <= 0 || q > 1)
        throw Error("--jpeg-quality must be a number in (0, 1]");
      opts.jpegQuality = q;
    } else if (a === "--at") {
      const pairs = String(argv[++i] || "").split(",");
      for (const pair of pairs) {
        const [k, v] = pair.split("=");
        if (k && Number.isFinite(Number(v))) opts.at[k.trim()] = Number(v);
      }
    } else if (a === "-h" || a === "--help") {
      opts.help = true;
    } else if (!a.startsWith("-")) {
      rest.push(a);
    } else {
      throw Error(`Unknown option: ${a}`);
    }
  }
  opts.source = rest[0] || "launch/calls/story.json";
  return opts;
}

function printUsage() {
  console.log(`Usage: node delivery/deliver-pptx.mjs <story.json> [options]

Options:
  --out <file.pptx>         Output .pptx path (default: build/<name>/<name>.pptx)
  --art <path>              Override visuals.js or board/board.json path
  --look <id>               StorySmith look (${Object.keys(LOOKS).join(", ")}; defaults to story.look or obsidian)
  --frames-dir <dir>        Directory for 1920x1080 hero keyframe images
  --sheet <file.png>        Write a visual contact sheet PNG of all captured slides
  --timing <timing.json>    Use existing narration timing.json instead of estimating
  --pure-bleed              Omit subtle editable chapter header/footer on beat slides
  --no-appendix             Omit the "Questions & Backup Sources" closing slide
  --jpeg                    Embed JPEG frames instead of PNG for smaller file size
  --jpeg-quality <0-1>      JPEG quality (default: 0.92; implies --jpeg)
  --kicker <text>           Override cover eyebrow label
  --subtitle <text>         Override cover subtitle text
  --at <id=sec,...>         Override hero keyframe timestamp(s), e.g. b1=6.8,b4=5.8`);
}

function tidy(text) {
  return String(text || "").trim().replace(/\s+/g, " ");
}

function splitSentences(text) {
  return tidy(text)
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean);
}

function hex6(color, fallback = "090B10") {
  const m = String(color || "").trim().match(/^#?([0-9a-fA-F]{6})$/);
  return m ? m[1].toUpperCase() : fallback;
}

function hexToRgba(hex, alpha) {
  const h = hex6(hex, "38BDF8");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function paletteForLook(look) {
  const isDark = look.mode === "dark";
  return {
    bg: hex6(look.bg, isDark ? "090B10" : "F7F7F4"),
    ink: hex6(look.ink, isDark ? "F5F7FA" : "161513"),
    inkMuted: hex6(look.inkMuted, isDark ? "B0BCD0" : "5E564B"),
    inkFaint: hex6(look.inkFaint, isDark ? "6E7B94" : "8E8476"),
    accent: hex6(look.accent, isDark ? "38BDF8" : "C84228"),
    secondary: hex6(look.secondary, isDark ? "818CF8" : "1B5E4B"),
    cardFill: isDark ? "0E1422" : "FFFFFF",
    cardTransparency: isDark ? 14 : 10,
    cardBorder: isDark ? "26354D" : "D4CCC0",
    fontDisplay: look.id === "editorial" ? "Georgia" : "Helvetica Neue",
    fontBody: "Helvetica Neue",
    fontMono: "Menlo",
    isDark,
  };
}

// Synthesize voice-compatible beat clocks when timing.json is not present
// (lets Tier 2 users export .pptx without needing Kokoro/ffmpeg first).
export function synthesizeTiming(story) {
  const speed = Number(story.previewSpeed ?? 0.78);
  const gap = Number(story.previewGap ?? 0.4);
  const wpm = 155 * (speed / 0.85);
  let cursor = 0;
  return story.beats.map((beat) => {
    const start = cursor;
    let local = 0.35;
    const lines = splitSentences(beat.spoken).map((sentence) => {
      const words = sentence.split(/\s+/).filter(Boolean).length;
      const duration = Math.max(0.9, (words / wpm) * 60);
      const mark = { text: sentence, at: Number(local.toFixed(3)), duration: Number(duration.toFixed(3)) };
      local += duration + gap;
      return mark;
    });
    const seconds = Number((local + Number(beat.pause ?? 0.8)).toFixed(3));
    cursor += seconds;
    return { start: Number(start.toFixed(3)), seconds, lines };
  });
}

function loadTiming(story, sourcePath, explicitTiming) {
  const candidates = [
    explicitTiming ? resolve(explicitTiming) : null,
    join(REPO_ROOT, "build", basename(dirname(sourcePath)), "timing.json"),
  ].filter(Boolean);
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      const parsed = JSON.parse(read(file));
      if (
        Array.isArray(parsed) &&
        parsed.length === story.beats.length &&
        parsed.every((t) => typeof t?.seconds === "number" && Array.isArray(t?.lines))
      ) {
        return { timing: parsed, source: file };
      }
    } catch {
      // Fall back to synthesized timing if file is malformed
    }
  }
  return { timing: synthesizeTiming(story), source: "synthesized" };
}

function candidateTimestamps(beat, beatClock, overrideSeconds) {
  if (Number.isFinite(overrideSeconds)) return [overrideSeconds];
  const pause = Number(beat.pause ?? 0);
  const speakDur = Math.max(2.5, beatClock.seconds - pause);
  const start = Math.max(2.0, speakDur * 0.35);
  const end = Math.max(start + 0.5, speakDur - 0.45);
  const steps = 10;
  const list = [];
  for (let i = 0; i < steps; i++) {
    const t = start + ((end - start) * i) / (steps - 1);
    list.push(Number(t.toFixed(2)));
  }
  return list;
}

function formatDuration(seconds) {
  const s = Math.round(seconds);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${String(rem).padStart(2, "0")}s` : `${rem}s`;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function truncate(str, max) {
  const s = tidy(str);
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const lastPeriod = cut.lastIndexOf(". ");
  if (lastPeriod >= max * 0.55) return cut.slice(0, lastPeriod + 1);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\-–—]+$/, "") + "…";
}

export function buildBeatNotes(story, beat, index, beatClock, sourceMap) {
  const lines = [];
  const total = story.beats.length;
  lines.push(`[${pad2(index + 1)} / ${pad2(total)}] ${beat.chapter.toUpperCase()}`);
  if (beat.cue) lines.push(`Cue: ${beat.cue}`);
  lines.push("");
  lines.push("SPOKEN SCRIPT");
  lines.push(tidy(beat.spoken));
  lines.push("");
  lines.push("DELIVERY & TIMING");
  if (beat.delivery) lines.push(`• Delivery: ${beat.delivery}`);
  lines.push(
    `• Timing: ~${Math.round(beatClock.seconds)}s total` +
      (beat.pause ? ` (hold ${beat.pause}s pause after beat)` : ""),
  );
  if (beat.effect) lines.push(`• Intended effect: ${beat.effect}`);

  const refs = (beat.sources || []).map((id) => sourceMap.get(id)).filter(Boolean);
  if (refs.length) {
    lines.push("");
    lines.push("EVIDENCE & SOURCES");
    for (const src of refs) {
      lines.push(`• [${src.id}] ${src.locator}`);
      lines.push(`  ${tidy(src.evidence)}`);
      if (src.limit) lines.push(`  Limit: ${tidy(src.limit)}`);
    }
  }

  if (Array.isArray(beat.options) && beat.options.length) {
    lines.push("");
    lines.push("ALTERNATIVE LINES (REHEARSAL OPTIONS)");
    beat.options.forEach((opt, j) => {
      lines.push(`• Option ${j + 1} — ${opt.label}:`);
      lines.push(`  "${tidy(opt.spoken)}"`);
    });
  }

  return lines.join("\n");
}

export function buildCoverNotes(story, totalSeconds) {
  const lines = [
    `${story.title.toUpperCase()} — COVER`,
    `Audience: ${tidy(story.audience)}`,
    `Target runtime: ${formatDuration(story.targetSeconds || totalSeconds)} (${story.beats.length} scenes)`,
    "",
    "AUDIENCE SHIFT",
    `• Before: ${tidy(story.before)}`,
    `• After:  ${tidy(story.after)}`,
    `• Likely resistance: ${tidy(story.resistance)}`,
    `• Success looks like: ${tidy(story.success)}`,
    "",
    "Advance to Scene 01 when the room settles.",
  ];
  return lines.join("\n");
}

export function buildAppendixNotes(story) {
  const lines = ["QUESTIONS & BACKUP SOURCES", ""];
  if (story.open?.length) {
    lines.push("OPEN QUESTIONS");
    story.open.forEach((q, i) => lines.push(`${i + 1}. ${tidy(q)}`));
    lines.push("");
  }
  if (story.sources?.length) {
    lines.push("FULL SOURCE EVIDENCE");
    for (const src of story.sources) {
      lines.push(`[${src.id}] ${src.locator}`);
      lines.push(`Evidence: ${tidy(src.evidence)}`);
      if (src.limit) lines.push(`Limit: ${tidy(src.limit)}`);
      lines.push("");
    }
  }
  if (story.why) {
    lines.push("FRAMING RATIONALE (WHY THIS STORY)");
    if (story.why.question) lines.push(`Question: ${story.why.question}`);
    if (story.why.original?.reason) lines.push(`Chosen path: ${story.why.original.reason}`);
    if (story.why.alternative?.reason) lines.push(`Alternative path: ${story.why.alternative.reason}`);
    if (story.why.limit) lines.push(`Note: ${story.why.limit}`);
  }
  return lines.join("\n");
}

// Render look-matched atmospheric backdrops (no baked text) + 1920x1080 hero frames for every beat.
async function renderKeyframes(story, clock, artScript, framesDir, opts, look) {
  fs.mkdirSync(framesDir, { recursive: true });
  const mime = opts.jpeg ? "image/jpeg" : "image/png";
  const ext = opts.jpeg ? "jpg" : "png";
  const quality = opts.jpeg ? opts.jpegQuality : undefined;
  const backdropTheme = {
    bg: look.bg,
    mode: look.mode,
    showGrid: Boolean(look.showGrid),
    accentGlow: hexToRgba(look.accent, look.mode === "dark" ? 0.14 : 0.1),
    secondaryGlow: hexToRgba(look.secondary, look.mode === "dark" ? 0.09 : 0.07),
    ringPrimary: hexToRgba(look.accent, look.mode === "dark" ? 0.16 : 0.18),
    ringSecondary: hexToRgba(look.secondary, look.mode === "dark" ? 0.1 : 0.12),
    gridDot: look.mode === "dark" ? "rgba(255,255,255,0.045)" : "rgba(20,20,20,0.055)",
  };

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.context().setOffline(true);
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:${look.bg}"><canvas id="c" width="1920" height="1080"></canvas></body></html>`,
    );
    await page.addScriptTag({ content: artScript });
    await page.addScriptTag({ content: read(join(REPO_ROOT, "preview/draw.js")) });

    await page.evaluate(async () => {
      if (typeof board !== "undefined") {
        await Promise.all(board.map((cut) => cut.img.decode()));
      }
      const probe = document.createElement("canvas");
      probe.width = 160;
      probe.height = 90;
      const pctx = probe.getContext("2d", { willReadFrequently: true });

      // Score a candidate frame: reward settled chromatic clarity in the interior,
      // penalize transient wipes or sweep beams flashing along the extreme left/right edges.
      window.scoreBeatFrame = (beat, beatClock, t) => {
        const canvas = document.getElementById("c");
        const ctx = canvas.getContext("2d");
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, 1920, 1080);
        ctx.setTransform(1.5, 0, 0, 1.5, 0, 0);
        drawScene(ctx, beat, beatClock, t);
        pctx.drawImage(canvas, 0, 0, 160, 90);
        const { data } = pctx.getImageData(0, 0, 160, 90);
        let interiorAccent = 0;
        let redFocal = 0;
        let edgeWash = 0;
        for (let y = 0; y < 90; y++) {
          for (let x = 0; x < 160; x++) {
            const idx = (y * 160 + x) * 4;
            const r = data[idx], g = data[idx + 1], b = data[idx + 2];
            const max = Math.max(r, g, b), min = Math.min(r, g, b);
            const sat = max - min;
            if (x < 18 || x > 142) {
              if (max > 65 && sat > 28) edgeWash += max;
            } else {
              if (sat > 45 && max > 80) interiorAccent += sat;
              if (r > 160 && r > g * 1.45 && r > b * 1.2) redFocal += r;
            }
          }
        }
        return interiorAccent + redFocal * 3 - edgeWash * 8;
      };

      window.renderBeatFrame = (beat, beatClock, t, imgMime, imgQuality) => {
        const canvas = document.getElementById("c");
        const ctx = canvas.getContext("2d");
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, 1920, 1080);
        ctx.setTransform(1.5, 0, 0, 1.5, 0, 0);
        drawScene(ctx, beat, beatClock, t);
        const uri = imgQuality ? canvas.toDataURL(imgMime, imgQuality) : canvas.toDataURL(imgMime);
        return uri.split(",")[1];
      };

      // Clean look-matched atmospheric backdrop for editable Cover & Appendix slides
      window.renderLookBackdrop = (variant, theme, imgMime, imgQuality) => {
        const canvas = document.getElementById("c");
        const ctx = canvas.getContext("2d");
        const W = 1920, H = 1080;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = theme.bg;
        ctx.fillRect(0, 0, W, H);

        const g1 = ctx.createRadialGradient(
          variant === "cover" ? 1380 : 960,
          variant === "cover" ? 420 : 280,
          80,
          variant === "cover" ? 1380 : 960,
          variant === "cover" ? 420 : 480,
          1150,
        );
        g1.addColorStop(0, variant === "cover" ? theme.accentGlow : theme.secondaryGlow);
        g1.addColorStop(0.5, variant === "cover" ? theme.secondaryGlow : theme.accentGlow);
        g1.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g1;
        ctx.fillRect(0, 0, W, H);

        if (theme.showGrid) {
          ctx.fillStyle = theme.gridDot;
          for (let gx = 96; gx < W; gx += 96) {
            for (let gy = 96; gy < H; gy += 96) {
              ctx.fillRect(gx, gy, 1.8, 1.8);
            }
          }
        }

        if (variant === "cover") {
          ctx.save();
          ctx.translate(1540, 520);
          [240, 380, 520].forEach((r, idx) => {
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.strokeStyle = idx === 1 ? theme.ringPrimary : theme.ringSecondary;
            ctx.lineWidth = idx === 1 ? 1.8 : 1.2;
            if (idx === 0) ctx.setLineDash([14, 12]);
            else ctx.setLineDash([]);
            ctx.stroke();
          });
          ctx.setLineDash([]);
          ctx.restore();
        }
        const uri = imgQuality ? canvas.toDataURL(imgMime, imgQuality) : canvas.toDataURL(imgMime);
        return uri.split(",")[1];
      };
    });

    const coverBgB64 = await page.evaluate(
      ([t, m, q]) => window.renderLookBackdrop("cover", t, m, q),
      [backdropTheme, mime, quality],
    );
    const appendixBgB64 = await page.evaluate(
      ([t, m, q]) => window.renderLookBackdrop("appendix", t, m, q),
      [backdropTheme, mime, quality],
    );
    const coverBgPath = join(framesDir, `_backdrop-cover.${ext}`);
    const appendixBgPath = join(framesDir, `_backdrop-appendix.${ext}`);
    fs.writeFileSync(coverBgPath, Buffer.from(coverBgB64, "base64"));
    fs.writeFileSync(appendixBgPath, Buffer.from(appendixBgB64, "base64"));

    const captured = [];
    for (let i = 0; i < story.beats.length; i++) {
      const beat = story.beats[i];
      const beatClock = clock[i];
      const candidates = candidateTimestamps(beat, beatClock, opts.at[beat.id]);
      let heroT = candidates[candidates.length - 1];
      if (candidates.length > 1) {
        let bestScore = -Infinity;
        for (const t of candidates) {
          const score = await page.evaluate(([b, c, ts]) => window.scoreBeatFrame(b, c, ts), [
            beat,
            beatClock,
            t,
          ]);
          if (score > bestScore) {
            bestScore = score;
            heroT = t;
          }
        }
      }
      const imgB64 = await page.evaluate(
        ([b, c, t, m, q]) => window.renderBeatFrame(b, c, t, m, q),
        [beat, beatClock, heroT, mime, quality],
      );
      const buf = Buffer.from(imgB64, "base64");
      const filename = `${pad2(i + 1)}-${beat.id}.${ext}`;
      const fullPath = join(framesDir, filename);
      fs.writeFileSync(fullPath, buf);
      captured.push({
        beat,
        clock: beatClock,
        heroT,
        path: fullPath,
        bytes: buf.length,
        dataUri: `${mime};base64,${imgB64}`,
      });
    }

    return {
      format: ext,
      coverBg: { path: coverBgPath, dataUri: `${mime};base64,${coverBgB64}` },
      appendixBg: { path: appendixBgPath, dataUri: `${mime};base64,${appendixBgB64}` },
      beats: captured,
    };
  } finally {
    await browser.close();
  }
}

async function buildDeck(story, clock, frames, opts, look) {
  const pal = paletteForLook(look);
  const deck = new PptxGenJS();
  deck.layout = "LAYOUT_WIDE"; // 13.333" x 7.5" (16:9)
  deck.author = "StorySmith";
  deck.subject = `StorySmith ${look.name} Delivery`;
  deck.title = story.title;

  const totalSeconds = clock.reduce((acc, c) => acc + c.seconds, 0);
  const sourceMap = new Map((story.sources || []).map((s) => [s.id, s]));
  const totalBeats = story.beats.length;
  const W = 40 / 3; // 13.3333...
  const H = 7.5;

  // Slide 1: Editable Cover Slide
  const cover = deck.addSlide();
  cover.background = { color: pal.bg };
  cover.addImage({
    data: frames.coverBg.dataUri,
    x: 0,
    y: 0,
    w: W,
    h: H,
    altText: `${look.name} cover backdrop`,
  });
  cover.addShape(deck.ShapeType.rect, {
    x: 0.92,
    y: 1.65,
    w: 0.8,
    h: 0.05,
    line: { transparency: 100 },
    fill: { color: pal.accent },
  });
  const kickerText = opts.kicker || `STORYSMITH  ·  ${look.name.toUpperCase()}`;
  cover.addText(kickerText, {
    x: 0.92,
    y: 1.9,
    w: 11.2,
    h: 0.36,
    fontFace: pal.fontMono,
    fontSize: 11,
    bold: true,
    color: pal.accent,
    charSpacing: 2.2,
    margin: 0,
  });
  const titleLines = story.title.length > 34 ? 2 : 1;
  cover.addText(story.title, {
    x: 0.92,
    y: 2.38,
    w: 10.6,
    h: titleLines > 1 ? 1.85 : 1.05,
    fontFace: pal.fontDisplay,
    fontSize: 52,
    bold: true,
    color: pal.ink,
    valign: "top",
    margin: 0,
    fit: "shrink",
  });
  const subtitleText = opts.subtitle || tidy(story.audience);
  if (subtitleText) {
    cover.addText(subtitleText, {
      x: 0.92,
      y: titleLines > 1 ? 4.35 : 3.68,
      w: 9.8,
      h: 1.15,
      fontFace: pal.fontBody,
      fontSize: 19,
      color: pal.inkMuted,
      valign: "top",
      lineSpacingMultiple: 1.3,
      margin: 0,
      fit: "shrink",
    });
  }
  const statusTag = story.approved ? "Approved talk" : "Working draft";
  cover.addText(
    `${totalBeats} scenes  ·  ~${formatDuration(story.targetSeconds || totalSeconds)}  ·  ${statusTag}`,
    {
      x: 0.92,
      y: 6.55,
      w: 11.2,
      h: 0.38,
      fontFace: pal.fontMono,
      fontSize: 11,
      color: pal.inkFaint,
      margin: 0,
    },
  );
  cover.addNotes(buildCoverNotes(story, totalSeconds));

  // Slides 2..(N+1): One 16:9 beat slide per beat
  for (let i = 0; i < frames.beats.length; i++) {
    const { beat, clock: beatClock, dataUri } = frames.beats[i];
    const slide = deck.addSlide();
    slide.background = { color: pal.bg };
    slide.addImage({
      data: dataUri,
      x: 0,
      y: 0,
      w: W,
      h: H,
      altText: beat.visual || beat.chapter,
    });

    if (!opts.pureBleed) {
      // Editable chrome placed in the clear top/bottom cinema safe zones (0..0.55" and 7.0..7.5")
      slide.addText(`${pad2(i + 1)}  ·  ${beat.chapter.toUpperCase()}`, {
        x: 0.62,
        y: 0.22,
        w: 9.2,
        h: 0.32,
        fontFace: pal.fontMono,
        fontSize: 10,
        bold: true,
        color: pal.inkMuted,
        charSpacing: 1.8,
        margin: 0,
      });
      slide.addText(story.title, {
        x: 0.62,
        y: 7.06,
        w: 8.0,
        h: 0.26,
        fontFace: pal.fontBody,
        fontSize: 9,
        color: pal.inkFaint,
        margin: 0,
      });
      slide.addText(`${pad2(i + 1)} / ${pad2(totalBeats)}`, {
        x: 11.3,
        y: 7.06,
        w: 1.41,
        h: 0.26,
        fontFace: pal.fontMono,
        fontSize: 9.5,
        color: pal.inkFaint,
        align: "right",
        margin: 0,
      });
    }

    slide.addNotes(buildBeatNotes(story, beat, i, beatClock, sourceMap));
  }

  // Final Slide (optional): Editable "Questions & Backup Sources" slide
  const hasAppendix = opts.appendix && (story.open?.length || story.sources?.length);
  if (hasAppendix) {
    const end = deck.addSlide();
    end.background = { color: pal.bg };
    end.addImage({
      data: frames.appendixBg.dataUri,
      x: 0,
      y: 0,
      w: W,
      h: H,
      altText: `${look.name} appendix backdrop`,
    });
    end.addText("DISCUSSION & EVIDENCE BACKUP", {
      x: 0.72,
      y: 0.44,
      w: 10.0,
      h: 0.3,
      fontFace: pal.fontMono,
      fontSize: 10.5,
      bold: true,
      color: pal.accent,
      charSpacing: 2.0,
      margin: 0,
    });
    end.addText("Questions & Backup Sources", {
      x: 0.72,
      y: 0.76,
      w: 11.8,
      h: 0.6,
      fontFace: pal.fontDisplay,
      fontSize: 30,
      bold: true,
      color: pal.ink,
      margin: 0,
    });

    // Left panel: Open Questions
    end.addShape(deck.ShapeType.roundRect, {
      x: 0.72,
      y: 1.54,
      w: 5.75,
      h: 5.34,
      rectRadius: look.id === "swiss" ? 0 : 0.08,
      fill: { color: pal.cardFill, transparency: pal.cardTransparency },
      line: { color: pal.cardBorder, width: 1 },
    });
    end.addText("OPEN QUESTIONS TO STRESS-TEST", {
      x: 1.0,
      y: 1.8,
      w: 5.2,
      h: 0.32,
      fontFace: pal.fontMono,
      fontSize: 10,
      bold: true,
      color: pal.accent,
      charSpacing: 1.5,
      margin: 0,
    });
    const openRuns = [];
    (story.open || []).forEach((item, idx) => {
      openRuns.push({
        text: `${pad2(idx + 1)}  `,
        options: { fontFace: pal.fontMono, fontSize: 12, bold: true, color: pal.accent },
      });
      openRuns.push({
        text: tidy(item) + (idx < story.open.length - 1 ? "\n\n" : ""),
        options: { fontFace: pal.fontBody, fontSize: 13.5, color: pal.ink },
      });
    });
    if (openRuns.length) {
      end.addText(openRuns, {
        x: 1.0,
        y: 2.24,
        w: 5.18,
        h: 4.38,
        valign: "top",
        lineSpacingMultiple: 1.25,
        margin: 0,
        fit: "shrink",
      });
    }

    // Right panel: Backup Sources & Limits
    end.addShape(deck.ShapeType.roundRect, {
      x: 6.86,
      y: 1.54,
      w: 5.75,
      h: 5.34,
      rectRadius: look.id === "swiss" ? 0 : 0.08,
      fill: { color: pal.cardFill, transparency: pal.cardTransparency },
      line: { color: pal.cardBorder, width: 1 },
    });
    end.addText("BACKUP SOURCES & LIMITS", {
      x: 7.14,
      y: 1.8,
      w: 5.2,
      h: 0.32,
      fontFace: pal.fontMono,
      fontSize: 10,
      bold: true,
      color: pal.secondary,
      charSpacing: 1.5,
      margin: 0,
    });
    const srcRuns = [];
    (story.sources || []).forEach((src, idx) => {
      srcRuns.push({
        text: `[${src.id.toUpperCase()}] ${src.locator}\n`,
        options: { fontFace: pal.fontMono, fontSize: 9.5, bold: true, color: pal.secondary },
      });
      srcRuns.push({
        text: truncate(src.evidence, 185) + "\n",
        options: { fontFace: pal.fontBody, fontSize: 11.5, color: pal.ink },
      });
      if (src.limit) {
        srcRuns.push({
          text: `Limit: ${truncate(src.limit, 130)}` + (idx < story.sources.length - 1 ? "\n\n" : ""),
          options: { fontFace: pal.fontBody, fontSize: 10, italic: true, color: pal.inkMuted },
        });
      } else if (idx < story.sources.length - 1) {
        srcRuns.push({ text: "\n", options: { fontSize: 8 } });
      }
    });
    if (srcRuns.length) {
      end.addText(srcRuns, {
        x: 7.14,
        y: 2.22,
        w: 5.18,
        h: 4.44,
        valign: "top",
        lineSpacingMultiple: 1.18,
        margin: 0,
        fit: "shrink",
      });
    } else {
      end.addText("No external sources cited in this draft.", {
        x: 7.14,
        y: 2.24,
        w: 5.18,
        h: 0.5,
        fontFace: pal.fontBody,
        fontSize: 12,
        italic: true,
        color: pal.inkMuted,
        margin: 0,
      });
    }

    end.addText(story.title, {
      x: 0.72,
      y: 7.06,
      w: 8.0,
      h: 0.26,
      fontFace: pal.fontBody,
      fontSize: 9,
      color: pal.inkFaint,
      margin: 0,
    });
    end.addText("BACKUP", {
      x: 11.3,
      y: 7.06,
      w: 1.31,
      h: 0.26,
      fontFace: pal.fontMono,
      fontSize: 9.5,
      color: pal.inkFaint,
      align: "right",
      margin: 0,
    });
    end.addNotes(buildAppendixNotes(story));
  }

  fs.mkdirSync(dirname(opts.out), { recursive: true });
  await deck.writeFile({ fileName: opts.out, compression: true });
  return {
    slideCount: 1 + frames.beats.length + (hasAppendix ? 1 : 0),
    outPath: opts.out,
  };
}

// Render a high-resolution contact sheet of captured slide images.
export async function renderContactSheet(title, subtitle, tiles, outPath, look = getLook("obsidian")) {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const cols = tiles.length <= 4 ? 2 : tiles.length <= 6 ? 3 : 4;
    const rows = Math.ceil(tiles.length / cols);
    const tileW = 580;
    const tileH = Math.round((tileW * 9) / 16);
    const gap = 28;
    const padX = 48;
    const headerH = 112;
    const padBottom = 44;
    const labelH = 34;
    const width = padX * 2 + cols * tileW + (cols - 1) * gap;
    const height = headerH + rows * (tileH + labelH) + (rows - 1) * gap + padBottom;

    const cardsHtml = tiles
      .map((t) => {
        const mime = /\.jpe?g$/i.test(t.path) ? "image/jpeg" : "image/png";
        return `
      <div class="card">
        <div class="frame"><img src="data:${mime};base64,${fs.readFileSync(t.path).toString("base64")}" /></div>
        <div class="meta">
          <span class="tag">${t.badge}</span>
          <span class="label">${t.label}</span>
          <span class="sub">${t.sub || ""}</span>
        </div>
      </div>`;
      })
      .join("");

    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html>
<html>
<head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${width}px; height: ${height}px;
    background: ${look.bg}; color: ${look.ink};
    font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    padding: 36px ${padX}px ${padBottom}px;
  }
  .head { margin-bottom: 24px; display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid ${look.line}; padding-bottom: 16px; }
  .head h1 { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; }
  .head p { font-family: Menlo, monospace; font-size: 13px; color: ${look.accent}; letter-spacing: 0.08em; text-transform: uppercase; }
  .grid { display: grid; grid-template-columns: repeat(${cols}, ${tileW}px); gap: ${gap}px; }
  .card { display: flex; flex-direction: column; gap: 8px; }
  .frame { width: ${tileW}px; height: ${tileH}px; border-radius: 10px; overflow: hidden; border: 1px solid ${look.line}; background: ${look.surfaceStrong}; }
  .frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .meta { display: flex; align-items: center; gap: 10px; height: ${labelH - 8}px; font-size: 13px; }
  .tag { font-family: Menlo, monospace; font-size: 11px; font-weight: 700; color: ${look.accent}; background: ${look.accentSoft}; border: 1px solid ${look.line}; padding: 2px 7px; border-radius: 5px; }
  .label { color: ${look.ink}; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { margin-left: auto; font-family: Menlo, monospace; font-size: 11px; color: ${look.inkMuted}; }
</style></head>
<body>
  <div class="head">
    <h1>${title}</h1>
    <p>${subtitle}</p>
  </div>
  <div class="grid">${cardsHtml}</div>
</body>
</html>`);
    fs.mkdirSync(dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath });
  } finally {
    await browser.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const sourcePath = resolve(opts.source);
  const story = JSON.parse(read(sourcePath));
  check(story);

  const look = getLook(opts.look || story.look || "obsidian");
  const projectName = basename(dirname(sourcePath));
  const outPath = resolve(opts.out || join(REPO_ROOT, "build", projectName, `${projectName}.pptx`));
  const framesDir = resolve(opts.framesDir || join(REPO_ROOT, "build", projectName, "slides"));
  opts.out = outPath;

  const { timing, source: timingSource } = loadTiming(story, sourcePath, opts.timing);
  const artScript = artwork(sourcePath, opts.art);
  const frames = await renderKeyframes(story, timing, artScript, framesDir, opts, look);
  const result = await buildDeck(story, timing, frames, opts, look);

  if (opts.sheet) {
    const tiles = frames.beats.map((b, i) => ({
      path: b.path,
      badge: `SLIDE ${pad2(i + 2)}`,
      label: b.beat.chapter,
      sub: `t=${b.heroT}s · 1920×1080`,
    }));
    await renderContactSheet(
      `${story.title} — 16:9 Slide Keyframes`,
      `${look.name} · ${frames.beats.length} scenes · 1920×1080 ${frames.format.toUpperCase()}`,
      tiles,
      resolve(opts.sheet),
      look,
    );
  }

  const stat = fs.statSync(result.outPath);
  console.log(
    JSON.stringify(
      {
        title: story.title,
        look: look.id,
        format: frames.format,
        slides: result.slideCount,
        timingSource,
        outPath: result.outPath,
        bytes: stat.size,
        frames: frames.beats.map((b) => ({
          id: b.beat.id,
          chapter: b.beat.chapter,
          heroT: b.heroT,
          bytes: b.bytes,
          path: b.path,
        })),
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exitCode = 1;
  });
}
