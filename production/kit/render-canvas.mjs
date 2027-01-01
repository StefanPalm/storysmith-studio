#!/usr/bin/env node
// Deterministic Canvas2D / HTML short-film renderer. Run from the StorySmith checkout.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compileCinemaTimeline } from "./cinema-cut.mjs";
import { compileColorScript, ARC_PRESETS as COLOR_SCRIPT_ARCS } from "./color-script.mjs";

export const DEFAULT_MOTION_PRESET = "executive";
export const VALID_MOTION_PRESETS = Object.freeze(["executive", "cinema", "minimal"]);

export const ASPECT_SIZES = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
};

export const HELP = `node production/kit/render-canvas.mjs <film.html> [options]

Renders any self-contained HTML film exposing window.renderFrame(t) via Chrome
at 1920x1080 (30 fps default), piping frames to ffmpeg (yuv420p, tv range,
CRF 20) and optionally compositing a 12-frame blind-critic contact sheet via
HTML Canvas (no ffmpeg libfreetype/drawtext required).

Options:
  --out <file.mp4>          Output H.264 MP4 path (yuv420p, tv range, crf 20)
  --duration <seconds>      Film duration in seconds (default: window.FILM_DURATION)
  --fps <number>            Frame rate (default: 30)
  --aspect <16:9|9:16|1:1>  Preset aspect ratio (sets default --size and ?aspect= param)
  --size <WxH>              Viewport and output size (default: 1920x1080; overrides --aspect)
  --audio <file>            Optional audio file (WAV/M4A/MP3) muxed as stereo AAC
  --cinema-plan <file.json> Optional cinema timeline or beat plan JSON injected as
                            window.__CINEMA_TIMELINE__ (alias: --timeline <file>)
  --color-script <file|arc> Optional compiled Color Script JSON or arc name injected as
                            window.__COLOR_SCRIPT__ (and served at /__color-script.json)
  --motion-preset <name>    Optional Living Motion preset: executive | cinema | minimal
                            (default: executive; exposed as window.__MOTION_PRESET__)
  --sheet <file.jpg|png>    Write a Canvas-composited blind-critic contact sheet
  --sheets-only             Generate contact sheet / --frames-dir only (skip MP4 encode)
  --sheet-cols <n>          Columns in the contact sheet grid (default: 4)
  --frames <n|dir|t1,t2..>  Contact-sheet frame count (default: 12), output folder
                            for individual PNG stills, or comma-separated timestamps
  --frames-dir <dir>        Write sampled PNG frames to <dir>
  --crf <number>            H.264 CRF quality (default: 20)
  --preset <name>           x264 preset (default: medium)
  --capture <mode>          auto | fast | raw | screenshot (default: auto)
  --scale <number>          Device pixel ratio for capture (default: 1)
  --help, -h                Show this help`;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
};

const KIT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(KIT_DIR, "../..");

export function parseArgs(argv) {
  const opts = {
    help: false,
    html: null,
    out: null,
    audio: null,
    cinemaPlan: null,
    colorScript: null,
    motionPreset: null,
    sheet: null,
    sheetsOnly: false,
    framesDir: null,
    sheetCount: 12,
    sheetCols: 4,
    explicitTimes: null,
    duration: null,
    fps: 30,
    aspect: null,
    width: 1920,
    height: 1080,
    crf: 20,
    preset: "medium",
    capture: "auto",
    scale: 1,
  };
  let sizeExplicit = false;

  const nextValue = (flag, i) => {
    const val = argv[i + 1];
    if (val === undefined || val.startsWith("--")) {
      throw Error(`${flag} requires a value`);
    }
    return val;
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if (a === "--out") {
      opts.out = nextValue(a, i++);
    } else if (a === "--audio") {
      opts.audio = nextValue(a, i++);
    } else if (a === "--cinema-plan" || a === "--timeline") {
      opts.cinemaPlan = nextValue(a, i++);
    } else if (a === "--color-script") {
      opts.colorScript = nextValue(a, i++);
    } else if (a === "--motion-preset") {
      const raw = nextValue(a, i++).trim().toLowerCase();
      if (!VALID_MOTION_PRESETS.includes(raw)) {
        throw Error(
          `--motion-preset must be one of: ${VALID_MOTION_PRESETS.join(", ")}`,
        );
      }
      opts.motionPreset = raw;
    } else if (a === "--sheet") {
      opts.sheet = nextValue(a, i++);
    } else if (a === "--sheets-only") {
      opts.sheetsOnly = true;
    } else if (a === "--sheet-cols") {
      opts.sheetCols = Number(nextValue(a, i++));
    } else if (a === "--frames-dir") {
      opts.framesDir = nextValue(a, i++);
    } else if (a === "--frames") {
      const val = nextValue(a, i++);
      if (/^\d+$/.test(val)) {
        opts.sheetCount = Number(val);
      } else if (/^\d+(?:\.\d+)?(?:,\s*\d+(?:\.\d+)?)+$/.test(val)) {
        opts.explicitTimes = val.split(",").map((s) => Number(s.trim()));
      } else {
        opts.framesDir = val;
      }
    } else if (a === "--duration") {
      opts.duration = Number(nextValue(a, i++));
    } else if (a === "--fps") {
      opts.fps = Number(nextValue(a, i++));
    } else if (a === "--aspect") {
      const raw = nextValue(a, i++);
      if (!Object.prototype.hasOwnProperty.call(ASPECT_SIZES, raw)) {
        throw Error("--aspect must be one of: 16:9, 9:16, 1:1");
      }
      opts.aspect = raw;
      if (!sizeExplicit) {
        opts.width = ASPECT_SIZES[raw].width;
        opts.height = ASPECT_SIZES[raw].height;
      }
    } else if (a === "--size") {
      const raw = nextValue(a, i++);
      const parts = raw.toLowerCase().split("x").map(Number);
      if (parts.length !== 2 || !(parts[0] >= 16 && parts[1] >= 16)) {
        throw Error("--size needs WxH (for example 1920x1080)");
      }
      opts.width = Math.round(parts[0]);
      opts.height = Math.round(parts[1]);
      sizeExplicit = true;
    } else if (a === "--crf") {
      opts.crf = Number(nextValue(a, i++));
    } else if (a === "--preset") {
      opts.preset = nextValue(a, i++);
    } else if (a === "--capture") {
      opts.capture = nextValue(a, i++);
    } else if (a === "--scale") {
      opts.scale = Number(nextValue(a, i++));
    } else if (a.startsWith("-")) {
      throw Error(`Unknown option: ${a}`);
    } else if (!opts.html) {
      opts.html = a;
    } else {
      throw Error(`Unexpected positional argument: ${a}`);
    }
  }

  if (opts.help) return opts;

  if (!Number.isFinite(opts.fps) || opts.fps <= 0) {
    throw Error("--fps must be a positive number");
  }
  if (
    opts.duration !== null &&
    (!Number.isFinite(opts.duration) || opts.duration <= 0)
  ) {
    throw Error("--duration must be a positive number");
  }
  if (!Number.isFinite(opts.crf) || opts.crf < 0 || opts.crf > 51) {
    throw Error("--crf must be between 0 and 51");
  }
  if (!Number.isInteger(opts.sheetCount) || opts.sheetCount < 1) {
    throw Error("--frames count must be a positive integer");
  }
  if (!Number.isInteger(opts.sheetCols) || opts.sheetCols < 1) {
    throw Error("--sheet-cols must be a positive integer");
  }
  if (!["auto", "fast", "raw", "screenshot"].includes(opts.capture)) {
    throw Error("--capture must be one of: auto, fast, raw, screenshot");
  }
  if (!Number.isFinite(opts.scale) || opts.scale <= 0) {
    throw Error("--scale must be a positive number");
  }

  return opts;
}

export function buildPageUrl(origin, htmlPath, aspect = null) {
  const raw = String(htmlPath);
  const qIndex = raw.indexOf("?");
  const filePart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const existingQuery = qIndex >= 0 ? raw.slice(qIndex + 1) : "";
  const url = new URL(`${origin}/${encodeURIComponent(path.basename(filePart))}`);
  if (existingQuery) {
    for (const [k, v] of new URLSearchParams(existingQuery)) {
      url.searchParams.append(k, v);
    }
  }
  if (aspect && !url.searchParams.has("aspect")) {
    url.searchParams.set("aspect", aspect);
  }
  return url.toString();
}

export function formatTimestamp(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${mins}:${rem.toFixed(1).padStart(4, "0")}`;
}

export function selectSheetTimestamps(
  duration,
  count = 12,
  explicitTimes = null,
) {
  if (!Number.isFinite(duration) || duration <= 0) {
    throw Error("Duration must be a positive number");
  }
  if (Array.isArray(explicitTimes) && explicitTimes.length > 0) {
    return explicitTimes.map((t) =>
      Number(Math.min(Math.max(0, t), Math.max(0, duration - 0.001)).toFixed(3)),
    );
  }
  const n = Math.max(1, Math.round(count));
  const out = [];
  for (let i = 0; i < n; i++) {
    // Center of each slice avoids pure fade-in at t=0 and fade-out at t=duration.
    const t = ((i + 0.5) / n) * duration;
    out.push(Number(Math.min(t, Math.max(0, duration - 0.001)).toFixed(3)));
  }
  return out;
}

export function buildFfmpegArgs({
  width = 1920,
  height = 1080,
  fps = 30,
  crf = 20,
  preset = "medium",
  captureMode = "raw",
  audio = null,
  duration = null,
  out,
}) {
  if (!out) throw Error("Output path (--out) is required for ffmpeg encoding");
  const args = ["-y", "-loglevel", "error"];

  if (captureMode === "fast") {
    args.push(
      "-f",
      "image2pipe",
      "-vcodec",
      "mjpeg",
      "-r",
      String(fps),
      "-i",
      "-",
    );
  } else if (captureMode === "raw") {
    args.push(
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-s",
      `${width}x${height}`,
      "-r",
      String(fps),
      "-i",
      "-",
    );
  } else {
    args.push(
      "-f",
      "image2pipe",
      "-vcodec",
      "png",
      "-r",
      String(fps),
      "-i",
      "-",
    );
  }

  if (audio) {
    args.push("-i", audio, "-map", "0:v:0", "-map", "1:a:0");
  }

  // Enforce standard limited-range 8-bit 4:2:0 H.264 to avoid yuvj420p bloat and QuickTime issues.
  args.push(
    "-vf",
    "format=yuv420p",
    "-color_range",
    "tv",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-c:v",
    "libx264",
    "-preset",
    String(preset),
    "-crf",
    String(crf),
    "-movflags",
    "+faststart",
  );

  if (audio) {
    args.push("-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "192k");
  }

  if (Number.isFinite(duration) && duration > 0) {
    args.push("-t", String(duration));
  }

  args.push(out);
  return args;
}

export function renderContactSheetHtml({
  title = "Short Film Contact Sheet",
  duration = 0,
  fps = 30,
  width = 1920,
  height = 1080,
  cols = 4,
  tiles = [],
  mimeType = "image/jpeg",
  quality = 0.92,
}) {
  const payload = JSON.stringify({
    title,
    duration,
    fps,
    width,
    height,
    cols,
    mimeType,
    quality,
    tiles,
  }).replaceAll("<", "\\u003c");

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Contact Sheet</title></head>
<body style="margin:0;background:#0e1117">
<canvas id="sheet"></canvas>
<script>
(async () => {
  const cfg = ${payload};
  const cols = Math.max(1, cfg.cols);
  const rows = Math.max(1, Math.ceil(cfg.tiles.length / cols));
  const tileW = cfg.height > cfg.width ? 360 : 640;
  const tileH = Math.round((tileW * cfg.height) / cfg.width);
  const gap = 16;
  const pad = 24;
  const headerH = 52;
  const totalW = pad * 2 + cols * tileW + (cols - 1) * gap;
  const totalH = pad * 2 + headerH + rows * tileH + (rows - 1) * gap;

  const canvas = document.getElementById("sheet");
  canvas.width = totalW;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#0E1117";
  ctx.fillRect(0, 0, totalW, totalH);

  ctx.fillStyle = "#F0F4F8";
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif';
  ctx.textBaseline = "middle";
  ctx.fillText(cfg.title, pad, pad + 18);

  const meta = cfg.tiles.length + " frames  ·  " + cfg.duration.toFixed(1) + "s  ·  " + cfg.width + "x" + cfg.height + " @ " + cfg.fps + " fps";
  ctx.fillStyle = "#9AA7B8";
  ctx.font = '500 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  const metaW = ctx.measureText(meta).width;
  ctx.fillText(meta, totalW - pad - metaW, pad + 18);

  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, pad + headerH - 12);
  ctx.lineTo(totalW - pad, pad + headerH - 12);
  ctx.stroke();

  const loadImg = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

  const roundRect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  for (let i = 0; i < cfg.tiles.length; i++) {
    const tile = cfg.tiles[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (tileW + gap);
    const y = pad + headerH + row * (tileH + gap);

    const img = await loadImg(tile.dataUrl);
    ctx.drawImage(img, x, y, tileW, tileH);

    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, tileW - 1, tileH - 1);

    const badge = "#" + String(i + 1).padStart(2, "0") + "  " + tile.label + "  f" + String(tile.frame).padStart(4, "0");
    ctx.font = '600 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const textW = ctx.measureText(badge).width;
    const bx = x + 10;
    const by = y + 10;
    const bw = textW + 18;
    const bh = 26;

    roundRect(bx, by, bw, bh, 6);
    ctx.fillStyle = "rgba(9, 11, 16, 0.82)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#F5F7FA";
    ctx.textBaseline = "middle";
    ctx.fillText(badge, bx + 9, by + bh / 2 + 0.5);
  }

  window.sheetDataUrl = canvas.toDataURL(cfg.mimeType, cfg.quality);
  window.sheetReady = true;
})();
</script>
</body>
</html>`;
}

export function resolveCinemaTimeline(
  data,
  { fps = 30, width = 1920, height = 1080 } = {},
) {
  if (!data || typeof data !== "object" || !Array.isArray(data.beats)) {
    throw Error("Cinema plan JSON must be an object containing a beats[] array");
  }
  const alreadyCompiled =
    typeof data.schemaVersion === "string" &&
    data.schemaVersion.includes("cinema-timeline") &&
    data.beats.every(
      (b) => b.visualStart !== undefined && b.visualEnd !== undefined,
    );
  if (alreadyCompiled) {
    return data;
  }
  return compileCinemaTimeline(data, null, { fps, width, height });
}

export function loadCinemaTimeline(
  planPath,
  { fps = 30, width = 1920, height = 1080 } = {},
) {
  const resolved = path.resolve(planPath);
  if (!fs.existsSync(resolved)) {
    throw Error(`Cinema plan not found: ${planPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(resolved, "utf8"));
  return resolveCinemaTimeline(raw, { fps, width, height });
}

export function resolveColorScript(dataOrArc, opts = {}) {
  if (typeof dataOrArc === "string") {
    const key = dataOrArc.trim();
    if (Object.prototype.hasOwnProperty.call(COLOR_SCRIPT_ARCS, key)) {
      return compileColorScript({
        base: opts.base || "obsidian",
        arc: key,
        ...(opts.intensity !== undefined ? { intensity: opts.intensity } : {}),
        ...(opts.brandLocked !== undefined ? { brandLocked: opts.brandLocked } : {}),
      });
    }
    throw Error(
      `Unknown color script arc "${dataOrArc}". Provide a JSON file path or one of: ${Object.keys(COLOR_SCRIPT_ARCS).join(", ")}`,
    );
  }
  if (!dataOrArc || typeof dataOrArc !== "object") {
    throw Error("Color script must be an arc name or a JSON object");
  }
  const alreadyCompiled =
    typeof dataOrArc.schemaVersion === "string" &&
    dataOrArc.schemaVersion.includes("color-script") &&
    Array.isArray(dataOrArc.beats) &&
    dataOrArc.beats.every((b) => b && b.lookKit && typeof b.lookKit === "object");
  if (alreadyCompiled) {
    return dataOrArc;
  }
  return compileColorScript(dataOrArc);
}

export function loadColorScript(spec, opts = {}) {
  const raw = String(spec || "").trim();
  if (!raw) throw Error("--color-script requires a JSON path or arc name");
  const resolved = path.resolve(raw);
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    const data = JSON.parse(fs.readFileSync(resolved, "utf8"));
    return resolveColorScript(data, opts);
  }
  if (Object.prototype.hasOwnProperty.call(COLOR_SCRIPT_ARCS, raw)) {
    return resolveColorScript(raw, opts);
  }
  throw Error(`Color script not found: ${spec}`);
}

function startStaticServer(
  htmlPath,
  onFrame,
  cinemaTimeline = null,
  colorScript = null,
) {
  const here = path.dirname(path.resolve(htmlPath));
  const shared = {
    "/node_modules/": path.join(REPO_ROOT, "node_modules"),
    "/kit/": KIT_DIR,
  };

  const server = http.createServer((req, res) => {
    const asked = decodeURIComponent(
      new URL(req.url, "http://127.0.0.1").pathname,
    );
    if (req.method === "GET" && asked === "/__cinema-timeline.json") {
      if (!cinemaTimeline) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify(cinemaTimeline));
      return;
    }
    if (req.method === "GET" && asked === "/__color-script.json") {
      if (!colorScript) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify(colorScript));
      return;
    }
    if (req.method === "POST" && asked === "/__frame") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", async () => {
        try {
          await onFrame(Buffer.concat(chunks));
          res.statusCode = 200;
          res.end();
        } catch (err) {
          res.statusCode = 500;
          res.end(String(err?.message || err));
        }
      });
      return;
    }

    const prefix = Object.keys(shared).find((k) => asked.startsWith(k));
    const base = prefix ? shared[prefix] : here;
    const rel = prefix ? asked.slice(prefix.length) : asked.replace(/^\/+/, "");
    const file = path.resolve(base, rel);
    if (
      !file.startsWith(base + path.sep) ||
      !fs.existsSync(file) ||
      !fs.statSync(file).isFile()
    ) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader(
      "content-type",
      TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
    );
    res.end(fs.readFileSync(file));
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        origin: `http://127.0.0.1:${server.address().port}`,
      });
    });
  });
}

function spawnFfmpeg(args) {
  const proc = spawn("ffmpeg", args, {
    stdio: ["pipe", "inherit", "inherit"],
  });
  let stdinError = null;
  const drainWaiters = [];

  // Single reusable listeners avoid attaching a new error listener on every
  // backpressure event (prevents MaxListenersExceededWarning on long encodes).
  proc.stdin.on("drain", () => {
    while (drainWaiters.length) {
      drainWaiters.shift().resolve();
    }
  });
  proc.stdin.on("error", (err) => {
    stdinError = err;
    while (drainWaiters.length) {
      drainWaiters.shift().reject(err);
    }
  });

  const done = new Promise((resolve, reject) => {
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(Error(`ffmpeg exited with code ${code}`));
    });
  });
  return {
    write(buf) {
      if (stdinError) return Promise.reject(stdinError);
      if (proc.stdin.write(buf)) return Promise.resolve();
      return new Promise((resolve, reject) => {
        drainWaiters.push({ resolve, reject });
      });
    },
    async end() {
      proc.stdin.end();
      await done;
    },
  };
}

export async function renderCanvas(rawOptions) {
  const opts = { ...rawOptions };
  if (!opts.html) throw Error("Missing HTML film path");
  const rawHtml = String(opts.html);
  const qIdx = rawHtml.indexOf("?");
  const htmlFile = qIdx >= 0 ? rawHtml.slice(0, qIdx) : rawHtml;
  const htmlPath = path.resolve(htmlFile);
  if (!fs.existsSync(htmlPath)) throw Error(`HTML film not found: ${opts.html}`);
  const encodeMp4 = Boolean(opts.out && !opts.sheetsOnly);
  if (!encodeMp4 && !opts.sheet && !opts.framesDir) {
    throw Error(
      opts.sheetsOnly
        ? "--sheets-only requires --sheet <file.jpg|png> or --frames-dir <dir>"
        : "Specify at least one output: --out <file.mp4>, --sheet <file.jpg>, or --frames <dir>",
    );
  }
  if (encodeMp4 && opts.audio && !fs.existsSync(path.resolve(opts.audio))) {
    throw Error(`Audio file not found: ${opts.audio}`);
  }
  const cinemaTimeline = opts.cinemaPlan
    ? loadCinemaTimeline(opts.cinemaPlan, {
        fps: opts.fps,
        width: opts.width,
        height: opts.height,
      })
    : null;
  const colorScript = opts.colorScript
    ? loadColorScript(opts.colorScript)
    : null;
  const motionPreset = opts.motionPreset || DEFAULT_MOTION_PRESET;

  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    throw Error(
      'Playwright is not installed. Run "npm ci && npx playwright install chromium" first.',
    );
  }

  let frameSink = async () => {};
  const { server, origin } = await startStaticServer(
    htmlPath,
    (buf) => frameSink(buf),
    cinemaTimeline,
    colorScript,
  );
  const launchArgs = ["--enable-gpu", "--ignore-gpu-blocklist"];
  if (process.platform === "darwin") launchArgs.push("--use-angle=metal");

  let browser;
  try {
    browser = await chromium.launch({
      channel: "chrome",
      headless: true,
      args: launchArgs,
    });
  } catch {
    browser = await chromium.launch({ headless: true, args: launchArgs });
  }

  try {
    const context = await browser.newContext({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: opts.scale,
    });
    await context.route(
      (u) => /^https?:$/.test(u.protocol) && u.origin !== origin,
      (route) => route.abort(),
    );

    const page = await context.newPage();
    await page.addInitScript(
      ({ cs, preset }) => {
        window.__MOTION_PRESET__ = preset;
        if (cs) {
          window.__COLOR_SCRIPT__ = cs;
        }
      },
      { cs: colorScript, preset: motionPreset },
    );
    if (cinemaTimeline) {
      await page.addInitScript((tl) => {
        window.__CINEMA_TIMELINE__ = tl;
        window.__CINEMA_CUTS__ = (tl.beats || []).map((b) => ({
          id: b.id,
          shotScale: b.shotScale,
          audioStart: b.audioStart,
          audioEnd: b.audioEnd,
          visualStart: b.visualStart,
          visualEnd: b.visualEnd,
          avOffsetSec: b.avOffsetSec,
          cutType: b.cutType,
          transition: b.transition,
          transitionDurationSec: b.transitionDurationSec,
          anchor: b.anchor || null,
        }));
      }, cinemaTimeline);
    }
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.stack || e.message));
    page.on("response", (r) => {
      if (r.status() >= 400 && !r.url().endsWith("/favicon.ico")) {
        errors.push(`HTTP ${r.status()}: ${r.url()}`);
      }
    });

    const pageUrl = buildPageUrl(origin, rawHtml, opts.aspect);
    await page.goto(pageUrl, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.ready !== false, null, {
      timeout: 120000,
    });
    await page.evaluate(() => document.fonts.ready);

    const probe = await page.evaluate((needRawProbe) => {
      const hasRender = typeof window.renderFrame === "function";
      const dur = Number(
        window.FILM_DURATION ?? window.duration ?? window.DURATION,
      );
      const canvas = window.RENDER_CANVAS || document.querySelector("canvas");
      let fastOk = false;
      let rawOk = false;
      if (canvas) {
        try {
          const nonCanvasVisible = Array.from(document.body.children).some(
            (el) => {
              if (
                el === canvas ||
                el.tagName === "SCRIPT" ||
                el.tagName === "STYLE"
              ) {
                return false;
              }
              const style = getComputedStyle(el);
              return (
                style.display !== "none" &&
                style.visibility !== "hidden" &&
                Number(style.opacity) > 0
              );
            },
          );
          fastOk = typeof canvas.toBlob === "function" && !nonCanvasVisible;
          if (needRawProbe && !nonCanvasVisible) {
            rawOk = Boolean(canvas.getContext("2d"));
          }
        } catch {
          fastOk = false;
          rawOk = false;
        }
      }
      return {
        hasRender,
        dur: Number.isFinite(dur) && dur > 0 ? dur : null,
        fastOk,
        rawOk,
      };
    }, opts.capture === "raw");

    if (!probe.hasRender) {
      throw Error("HTML film must expose window.renderFrame(t)");
    }
    if (errors.length) {
      throw Error(`Page error while loading film:\n${errors.join("\n")}`);
    }

    const duration =
      opts.duration ?? probe.dur ?? cinemaTimeline?.durationSec ?? null;
    if (!Number.isFinite(duration) || duration <= 0) {
      throw Error(
        "Duration not found; pass --duration <seconds> or set window.FILM_DURATION",
      );
    }

    const captureMode =
      opts.capture === "auto"
        ? probe.fastOk && opts.scale === 1
          ? "fast"
          : probe.rawOk && opts.scale === 1
            ? "raw"
            : "screenshot"
        : opts.capture;
    const totalFrames = Math.max(1, Math.round(duration * opts.fps));
    const started = Date.now();

    if (encodeMp4) {
      fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
      const ffArgs = buildFfmpegArgs({
        width: opts.width,
        height: opts.height,
        fps: opts.fps,
        crf: opts.crf,
        preset: opts.preset,
        captureMode,
        audio: opts.audio ? path.resolve(opts.audio) : null,
        duration,
        out: path.resolve(opts.out),
      });
      const enc = spawnFfmpeg(ffArgs);
      frameSink = (buf) => enc.write(buf);

      if (captureMode === "fast") {
        await page.evaluate(
          ([w, h]) => {
            const src = window.RENDER_CANVAS || document.querySelector("canvas");
            if (!src || typeof src.toBlob !== "function") {
              throw Error("--capture fast requires window.RENDER_CANVAS or a <canvas> element");
            }
            const useStage = src.width !== w || src.height !== h;
            const stage = useStage
              ? Object.assign(document.createElement("canvas"), {
                  width: w,
                  height: h,
                })
              : src;
            const stageCtx = useStage ? stage.getContext("2d") : null;
            const encodeBlob = () =>
              new Promise((resolve, reject) => {
                stage.toBlob(
                  (blob) => (blob ? resolve(blob) : reject(Error("canvas.toBlob returned null"))),
                  "image/jpeg",
                  0.98,
                );
              });
            window.__renderFastRange = async (startFrame, endFrame, fps, postUrl) => {
              for (let n = startFrame; n < endFrame; n++) {
                await window.renderFrame(n / fps);
                if (useStage) {
                  stageCtx.clearRect(0, 0, w, h);
                  stageCtx.drawImage(src, 0, 0, w, h);
                }
                const blob = await encodeBlob();
                const resp = await fetch(postUrl, {
                  method: "POST",
                  body: blob,
                });
                if (!resp.ok) throw Error(`Frame upload failed: ${resp.status}`);
              }
            };
          },
          [opts.width, opts.height],
        );

        const chunkSize = Math.max(1, Math.round(opts.fps * 5));
        for (let start = 0; start < totalFrames; start += chunkSize) {
          const end = Math.min(totalFrames, start + chunkSize);
          await page.evaluate(
            ([s, e, fps, u]) => window.__renderFastRange(s, e, fps, u),
            [start, end, opts.fps, `${origin}/__frame`],
          );
          if (end < totalFrames) {
            console.log(
              `frame ${end}/${totalFrames} (${((Date.now() - started) / 1000).toFixed(1)}s)`,
            );
          }
        }
      } else if (captureMode === "raw") {
        await page.evaluate(
          ([w, h]) => {
            const src = window.RENDER_CANVAS || document.querySelector("canvas");
            const stage =
              src.width === w && src.height === h
                ? src
                : Object.assign(document.createElement("canvas"), {
                    width: w,
                    height: h,
                  });
            const stageCtx = stage.getContext("2d", {
              willReadFrequently: true,
            });
            window.__grabRawFrame = async (t, postUrl) => {
              await window.renderFrame(t);
              if (stage !== src) {
                stageCtx.clearRect(0, 0, w, h);
                stageCtx.drawImage(src, 0, 0, w, h);
              }
              const pixels = stageCtx.getImageData(0, 0, w, h).data;
              const resp = await fetch(postUrl, {
                method: "POST",
                body: pixels,
              });
              if (!resp.ok) throw Error(`Frame upload failed: ${resp.status}`);
            };
          },
          [opts.width, opts.height],
        );

        for (let n = 0; n < totalFrames; n++) {
          const t = n / opts.fps;
          await page.evaluate(
            ([sec, u]) => window.__grabRawFrame(sec, u),
            [t, `${origin}/__frame`],
          );
          if (n > 0 && n % (opts.fps * 5) === 0) {
            console.log(
              `frame ${n}/${totalFrames} (${((Date.now() - started) / 1000).toFixed(1)}s)`,
            );
          }
        }
      } else {
        for (let n = 0; n < totalFrames; n++) {
          const t = n / opts.fps;
          await page.evaluate((sec) => window.renderFrame(sec), t);
          const png = await page.screenshot({ type: "png" });
          await enc.write(png);
          if (n > 0 && n % (opts.fps * 5) === 0) {
            console.log(
              `frame ${n}/${totalFrames} (${((Date.now() - started) / 1000).toFixed(1)}s)`,
            );
          }
        }
      }

      await enc.end();
      console.log(
        `Wrote ${opts.out} (${totalFrames} frames, ${duration.toFixed(2)}s, ${captureMode})`,
      );
    }

    if (opts.sheet || opts.framesDir) {
      const timestamps = selectSheetTimestamps(
        duration,
        opts.sheetCount,
        opts.explicitTimes,
      );
      const tiles = [];
      if (opts.framesDir) {
        fs.mkdirSync(path.resolve(opts.framesDir), { recursive: true });
      }
      for (let i = 0; i < timestamps.length; i++) {
        const t = timestamps[i];
        await page.evaluate((sec) => window.renderFrame(sec), t);
        const png = await page.screenshot({ type: "png" });
        const frameNum = Math.round(t * opts.fps);
        if (opts.framesDir) {
          const outPng = path.join(
            path.resolve(opts.framesDir),
            `frame-${String(i + 1).padStart(2, "0")}.png`,
          );
          fs.writeFileSync(outPng, png);
        }
        if (opts.sheet) {
          tiles.push({
            label: formatTimestamp(t),
            frame: frameNum,
            dataUrl: `data:image/png;base64,${png.toString("base64")}`,
          });
        }
      }

      if (opts.sheet) {
        const sheetPath = path.resolve(opts.sheet);
        fs.mkdirSync(path.dirname(sheetPath), { recursive: true });
        const isPng = sheetPath.toLowerCase().endsWith(".png");
        const sheetPage = await context.newPage();
        const sheetHtml = renderContactSheetHtml({
          title: path.basename(htmlPath, path.extname(htmlPath)),
          duration,
          fps: opts.fps,
          width: opts.width,
          height: opts.height,
          cols: opts.sheetCols,
          tiles,
          mimeType: isPng ? "image/png" : "image/jpeg",
          quality: 0.92,
        });
        await sheetPage.setContent(sheetHtml, { waitUntil: "load" });
        await sheetPage.waitForFunction(() => window.sheetReady === true, null, {
          timeout: 60000,
        });
        const dataUrl = await sheetPage.evaluate(() => window.sheetDataUrl);
        await sheetPage.close();
        const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
        fs.writeFileSync(sheetPath, Buffer.from(base64, "base64"));
        console.log(`Wrote ${opts.sheet} (${tiles.length}-frame contact sheet)`);
      }
    }

    return { duration, totalFrames, captureMode };
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections?.();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help || !opts.html) {
      console.log(HELP);
      process.exit(opts.help ? 0 : 1);
    }
    await renderCanvas(opts);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
