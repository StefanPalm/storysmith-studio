#!/usr/bin/env node
// StorySmith Preflight Doctor (zero dependencies — works before `npm ci`).
// Checks local tooling in <1s and prints a Capability Tier Report + exact one-line fixes.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

function parseArgs(argv) {
  const opts = { json: false, root: null, requireTier: null, noColor: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--no-color") opts.noColor = true;
    else if (a === "--root") opts.root = argv[++i];
    else if (a === "--require-tier") opts.requireTier = Number(argv[++i]);
    else if (a === "-h" || a === "--help") opts.help = true;
  }
  return opts;
}

function usageText() {
  return `Usage: node scripts/storysmith-doctor.mjs [options]

Options:
  --json                 Output machine-readable JSON report
  --root <dir>           StorySmith repo root to check for node_modules (defaults to cwd or script parent)
  --require-tier <1|2|3> Exit non-zero if detected capability tier is lower than N
  --no-color             Disable ANSI color formatting

Simulation / Override Env Vars (for testing):
  STORYSMITH_DOCTOR_ROOT          Override repo root directory
  STORYSMITH_DOCTOR_PATH          Override PATH used to locate binaries
  STORYSMITH_DOCTOR_CHROME        Override Chrome binary path (or "none" to simulate missing)
  STORYSMITH_DOCTOR_NODE_VERSION  Override reported Node version (e.g. "16.20.0")
  STORYSMITH_DOCTOR_PLATFORM      Override platform ("darwin" | "linux" | "win32")
  KOKORO_DIR                      Override Kokoro TTS directory (default ~/.cache/hyperframes/tts)`;
}

function detectRepoRoot(explicitRoot) {
  if (explicitRoot) return path.resolve(explicitRoot);
  if (process.env.STORYSMITH_DOCTOR_ROOT) return path.resolve(process.env.STORYSMITH_DOCTOR_ROOT);
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, "package.json"))) return cwd;
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  for (const candidate of [scriptDir, path.resolve(scriptDir, "..")]) {
    if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
  }
  return cwd;
}

function parseSemver(raw) {
  const m = String(raw || "").match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), raw: m[0] } : null;
}

function findInPath(names, pathEnv, platform) {
  const dirs = (pathEnv || "").split(path.delimiter).filter(Boolean);
  const exts = platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const dir of dirs) {
    for (const name of names) {
      for (const ext of exts) {
        const full = path.join(dir, name + ext);
        try {
          fs.accessSync(full, fs.constants.X_OK);
          if (fs.statSync(full).isFile()) return full;
        } catch {}
      }
    }
  }
  return null;
}

function runVersion(bin, args = ["--version"]) {
  try {
    const r = spawnSync(bin, args, {
      encoding: "utf8",
      timeout: 650,
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (r.error) return null;
    const text = (r.stdout || r.stderr || "").trim();
    return text ? text.split(/\r?\n/)[0].trim() : null;
  } catch {
    return null;
  }
}

function checkNode() {
  const versionStr = process.env.STORYSMITH_DOCTOR_NODE_VERSION || process.versions.node;
  const v = parseSemver(versionStr);
  const ok18 = Boolean(v && v.major >= 18);
  const ok20 = Boolean(v && v.major >= 20);
  return {
    id: "node",
    label: "Node.js",
    ok: ok18,
    recommended: ok20,
    version: v ? `v${v.raw}` : versionStr,
    detail: ok20
      ? `v${v.raw} (meets >=18 core & >=20 film kit)`
      : ok18
        ? `v${v.raw} (meets >=18 core; v20+ recommended for Film Kit)`
        : `v${versionStr} (requires >=18)`,
    fix: {
      darwin: "brew install node@22",
      linux: "curl -fsSL https://fnm.vercel.app/install | bash && fnm install 22",
      win32: "winget install OpenJS.NodeJS.LTS",
    },
  };
}

function checkNodeModules(repoRoot) {
  const nm = path.join(repoRoot, "node_modules");
  const hasPlaywright = fs.existsSync(path.join(nm, "playwright", "package.json"));
  const hasPptx = fs.existsSync(path.join(nm, "pptxgenjs", "package.json"));
  const hasJszip = fs.existsSync(path.join(nm, "jszip", "package.json"));
  let pwVersion = null;
  let pptxVersion = null;
  try {
    if (hasPlaywright)
      pwVersion = JSON.parse(fs.readFileSync(path.join(nm, "playwright", "package.json"), "utf8")).version;
    if (hasPptx)
      pptxVersion = JSON.parse(fs.readFileSync(path.join(nm, "pptxgenjs", "package.json"), "utf8")).version;
  } catch {}
  const ok = hasPlaywright && hasPptx;
  const missing = [
    !hasPlaywright && "playwright",
    !hasPptx && "pptxgenjs",
    !hasJszip && "jszip",
  ].filter(Boolean);
  return {
    id: "node_modules",
    label: "npm packages (Playwright & pptxgenjs)",
    ok,
    hasPlaywright,
    hasPptx,
    hasJszip,
    detail: ok
      ? `playwright@${pwVersion}, pptxgenjs@${pptxVersion}`
      : `missing ${missing.join(", ")} in ${path.basename(repoRoot)}/node_modules`,
    fix: {
      darwin: "npm ci",
      linux: "npm ci",
      win32: "npm ci",
    },
  };
}

function checkChrome(pathEnv, platform) {
  const override = process.env.STORYSMITH_DOCTOR_CHROME;
  let bin = null;
  if (override) {
    bin = override.toLowerCase() === "none" ? null : fs.existsSync(override) ? override : null;
  } else {
    const candidates =
      platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            path.join(os.homedir(), "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
          ]
        : platform === "win32"
          ? [
              "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
              "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
            ]
          : [];
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        bin = c;
        break;
      }
    }
    if (!bin) {
      bin = findInPath(["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"], pathEnv, platform);
    }
  }
  let version = null;
  if (bin && !override) {
    version = runVersion(bin, ["--version"]);
  } else if (bin && override) {
    version = runVersion(bin, ["--version"]) || "custom path";
  }
  return {
    id: "chrome",
    label: "Google Chrome",
    ok: Boolean(bin),
    path: bin,
    version,
    detail: bin ? `${version || "found"} (${bin})` : "not found",
    fix: {
      darwin: "brew install --cask google-chrome",
      linux: "npx playwright install chromium",
      win32: "winget install Google.Chrome",
    },
  };
}

function checkBinary({ id, label, names, versionArgs, pathEnv, platform, fix }) {
  const bin = findInPath(names, pathEnv, platform);
  let version = null;
  if (bin && versionArgs) {
    version = runVersion(bin, versionArgs);
    if (version) version = version.replace(/\s+Copyright\b.*$/i, "").trim();
  }
  return {
    id,
    label,
    ok: Boolean(bin),
    path: bin,
    version,
    detail: bin ? `${version ? version.slice(0, 64) : bin}` : "not found on PATH",
    fix,
  };
}

function checkKokoro() {
  const kokoroDir = process.env.KOKORO_DIR
    ? path.resolve(process.env.KOKORO_DIR)
    : path.join(os.homedir(), ".cache", "hyperframes", "tts");
  const modelPath = path.join(kokoroDir, "models", "kokoro-v1.0.onnx");
  const voicesPath = path.join(kokoroDir, "voices", "voices-v1.0.bin");
  const hasModel = fs.existsSync(modelPath) && fs.statSync(modelPath).size > 1_000_000;
  const hasVoices = fs.existsSync(voicesPath) && fs.statSync(voicesPath).size > 100_000;
  const modelMB = hasModel ? Math.round(fs.statSync(modelPath).size / 1_048_576) : 0;
  const voicesMB = hasVoices ? Math.round(fs.statSync(voicesPath).size / 1_048_576) : 0;
  const ok = hasModel && hasVoices;
  const missing = [!hasModel && "models/kokoro-v1.0.onnx", !hasVoices && "voices/voices-v1.0.bin"].filter(Boolean);
  const dlCmd =
    "mkdir -p ~/.cache/hyperframes/tts/models ~/.cache/hyperframes/tts/voices && " +
    "curl -fsSL -o ~/.cache/hyperframes/tts/models/kokoro-v1.0.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx && " +
    "curl -fsSL -o ~/.cache/hyperframes/tts/voices/voices-v1.0.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin";
  return {
    id: "kokoro",
    label: "Kokoro v1.0 ONNX + voices",
    ok,
    kokoroDir,
    hasModel,
    hasVoices,
    detail: ok
      ? `model (${modelMB} MB) + voices (${voicesMB} MB) in ${kokoroDir}`
      : `missing ${missing.join(" & ")} under ${kokoroDir}`,
    fix: {
      darwin: dlCmd,
      linux: dlCmd,
      win32: dlCmd,
    },
  };
}

function checkOsTts(pathEnv, platform) {
  if (platform === "darwin") {
    const bin = findInPath(["say"], pathEnv, platform);
    return {
      id: "os_tts",
      label: "OS TTS fallback (macOS say)",
      ok: Boolean(bin),
      engine: bin ? "say" : null,
      path: bin,
      detail: bin ? `macOS say (${bin})` : "say not found on PATH",
      fix: { darwin: "Ensure /usr/bin is on PATH (macOS includes `say` by default)" },
    };
  }
  if (platform === "linux") {
    const bin = findInPath(["espeak-ng", "espeak", "spd-say"], pathEnv, platform);
    return {
      id: "os_tts",
      label: "OS TTS fallback (espeak-ng)",
      ok: Boolean(bin),
      engine: bin ? path.basename(bin) : null,
      path: bin,
      detail: bin ? `${path.basename(bin)} (${bin})` : "no Linux OS TTS found",
      fix: { linux: "sudo apt-get install -y espeak-ng" },
    };
  }
  return {
    id: "os_tts",
    label: "OS TTS fallback (Windows SAPI)",
    ok: true,
    engine: "System.Speech",
    path: "powershell",
    detail: "Windows System.Speech (built-in)",
    fix: { win32: "Built into Windows via PowerShell System.Speech" },
  };
}

function evaluateTiers(checks) {
  const byId = Object.fromEntries(checks.map((c) => [c.id, c]));

  // Tier 1: Instant Browser HTML Playback (+ story validation if Node >= 18)
  const tier1Ready = byId.chrome.ok;
  // Tier 2 sub-capabilities:
  //   2a: Editable .pptx Export (Node >= 18 + node_modules + Chrome)
  //   2b: Fast MP4 with OS Voice (Node >= 18 + node_modules + Chrome + ffmpeg + OS TTS)
  const canPptx = byId.node.ok && byId.node_modules.ok && byId.chrome.ok;
  const canFastMp4 = canPptx && byId.ffmpeg.ok && byId.os_tts.ok;
  const tier2Ready = canPptx && canFastMp4;
  // Tier 3: Full Kokoro Neural MP4 + Studio + Film Kit
  const tier3Ready = canPptx && byId.ffmpeg.ok && byId.uv.ok && byId.kokoro.ok;

  const currentTier = tier3Ready ? 3 : tier2Ready ? 2 : tier1Ready ? 1 : 0;

  const tiers = [
    {
      tier: 1,
      name: "Instant Browser HTML Playback",
      ready: tier1Ready,
      capabilities: [
        "Open demo/Three-calls.html & offline single-file playbacks in Chrome",
        byId.node.ok
          ? "Validate story.json via `npm run test:stories` (zero install)"
          : "Install Node 18+ to validate story.json",
      ],
      missing: [!byId.chrome.ok && "chrome"].filter(Boolean),
    },
    {
      tier: 2,
      name: "Fast MP4 (OS Voice) + Editable .pptx Export",
      ready: tier2Ready,
      partial: !tier2Ready && canPptx,
      capabilities: [
        canPptx
          ? "READY: Editable 16:9 .pptx export (`npm run deliver:pptx`)"
          : "Editable 16:9 .pptx export (`npm run deliver:pptx`)",
        canFastMp4
          ? "READY: Fast MP4 scratch render with OS voice (`ffmpeg` + OS TTS)"
          : "Fast MP4 scratch render with OS voice (`ffmpeg` + OS TTS)",
      ],
      missing: [
        !byId.node.ok && "node",
        !byId.node_modules.ok && "node_modules",
        !byId.chrome.ok && "chrome",
        !byId.ffmpeg.ok && "ffmpeg",
        !byId.os_tts.ok && "os_tts",
      ].filter(Boolean),
    },
    {
      tier: 3,
      name: "Full Kokoro Neural MP4 + Studio + Film Kit",
      ready: tier3Ready,
      capabilities: [
        "Live StorySmith Studio (`npm run studio`) with neural Kokoro voice",
        "Narrated MP4 preview (`npm run preview`) & animated Film Kit (`production/kit/render.mjs`)",
      ],
      missing: [
        !byId.node.ok && "node",
        !byId.node_modules.ok && "node_modules",
        !byId.chrome.ok && "chrome",
        !byId.ffmpeg.ok && "ffmpeg",
        !byId.uv.ok && "uv",
        !byId.kokoro.ok && "kokoro",
      ].filter(Boolean),
    },
  ];

  return { currentTier, canPptx, canFastMp4, tiers };
}

export function formatReport(report, useColor) {
  const c = useColor
    ? {
        reset: "\x1b[0m",
        bold: "\x1b[1m",
        dim: "\x1b[2m",
        green: "\x1b[32m",
        yellow: "\x1b[33m",
        red: "\x1b[31m",
        cyan: "\x1b[36m",
      }
    : { reset: "", bold: "", dim: "", green: "", yellow: "", red: "", cyan: "" };

  const okBadge = `${c.green}✓${c.reset}`;
  const warnBadge = `${c.yellow}◐${c.reset}`;
  const missBadge = `${c.red}✗${c.reset}`;

  const lines = [];
  lines.push(
    `${c.bold}StorySmith Doctor${c.reset} ${c.dim}(${report.platform} · ${report.elapsedMs}ms · root: ${report.repoRoot})${c.reset}`,
  );
  lines.push("");
  lines.push(`${c.bold}Checks${c.reset}`);
  for (const chk of report.checks) {
    const icon = chk.ok ? okBadge : missBadge;
    const label = chk.label.padEnd(36);
    lines.push(`  ${icon} ${label} ${c.dim}${chk.detail}${c.reset}`);
  }

  lines.push("");
  const tierColor =
    report.currentTier >= 3
      ? c.green
      : report.currentTier >= 2
        ? c.cyan
        : report.currentTier === 1
          ? c.yellow
          : c.red;
  lines.push(
    `${c.bold}Capability Tier:${c.reset} ${tierColor}${c.bold}Tier ${report.currentTier}${c.reset}` +
      (report.currentTier === 3
        ? " — Full Kokoro Neural MP4 + Studio + Film Kit"
        : report.currentTier === 2
          ? " — Fast MP4 (OS Voice) + Editable .pptx Export"
          : report.currentTier === 1
            ? report.canPptx
              ? " — Browser Playback + Editable .pptx Export (partial Tier 2)"
              : " — Instant Browser HTML Playback"
            : report.checks.find((x) => x.id === "node")?.ok
              ? " — Chat Coaching & Story Validation Only"
              : " — Chat Coaching Only (upgrade Node to 18+ for validation)"),
  );
  lines.push("");

  for (const t of report.tiers) {
    const badge = t.ready ? okBadge : t.partial ? warnBadge : missBadge;
    const state = t.ready
      ? `${c.green}READY${c.reset}`
      : t.partial
        ? `${c.yellow}PARTIAL${c.reset}`
        : `${c.dim}LOCKED${c.reset}`;
    lines.push(`  ${badge} ${c.bold}Tier ${t.tier}: ${t.name}${c.reset}  [${state}]`);
    for (const cap of t.capabilities) {
      lines.push(`      ${c.dim}• ${cap}${c.reset}`);
    }
    if (t.missing.length) {
      lines.push(`      ${c.yellow}Needs:${c.reset} ${t.missing.join(", ")}`);
    }
  }

  if (report.fixes.length) {
    lines.push("");
    lines.push(`${c.bold}Copy-paste fixes for missing tools${c.reset}`);
    for (const f of report.fixes) {
      lines.push(`  ${c.cyan}# ${f.label} (${f.unlocks})${c.reset}`);
      lines.push(`  ${f.command}`);
    }
  } else {
    lines.push("");
    lines.push(
      `${c.green}${c.bold}All tools verified — ready for Tier 3 Studio, Neural MP4, Film Kit, and .pptx delivery.${c.reset}`,
    );
  }

  return lines.join("\n");
}

export function runDoctor(opts = {}) {
  const startedAt = performance.now();
  const platform = process.env.STORYSMITH_DOCTOR_PLATFORM || process.platform;
  const pathEnv = process.env.STORYSMITH_DOCTOR_PATH ?? process.env.PATH ?? "";
  const repoRoot = detectRepoRoot(opts.root);

  const checks = [
    checkNode(),
    checkNodeModules(repoRoot),
    checkChrome(pathEnv, platform),
    checkBinary({
      id: "ffmpeg",
      label: "ffmpeg",
      names: ["ffmpeg"],
      versionArgs: ["-version"],
      pathEnv,
      platform,
      fix: {
        darwin: "brew install ffmpeg",
        linux: "sudo apt-get install -y ffmpeg",
        win32: "winget install Gyan.FFmpeg",
      },
    }),
    checkBinary({
      id: "uv",
      label: "uv (Python runner)",
      names: ["uv"],
      versionArgs: ["--version"],
      pathEnv,
      platform,
      fix: {
        darwin: "brew install uv",
        linux: "curl -LsSf https://astral.sh/uv/install.sh | sh",
        win32: "winget install astral-sh.uv",
      },
    }),
    checkKokoro(),
    checkOsTts(pathEnv, platform),
  ];

  const { currentTier, canPptx, canFastMp4, tiers } = evaluateTiers(checks);

  const unlocksMap = {
    chrome: "unlocks Tier 1 playback & Tier 2/3 rendering",
    node: "unlocks story validation & Tier 2/3 tooling",
    node_modules: "unlocks Tier 2 .pptx export & Tier 3 rendering",
    ffmpeg: "unlocks Tier 2 Fast MP4 & Tier 3 video assembly",
    os_tts: "unlocks Tier 2 Fast MP4 with OS voice",
    uv: "unlocks Tier 3 Kokoro neural narration & Film Kit audio",
    kokoro: "unlocks Tier 3 Kokoro neural voice synthesis",
  };

  const fixes = checks
    .filter((chk) => !chk.ok)
    .map((chk) => ({
      id: chk.id,
      label: chk.label,
      unlocks: unlocksMap[chk.id] || "unlocks higher tier",
      command: chk.fix?.[platform] || chk.fix?.linux || chk.fix?.darwin || "",
    }))
    .filter((f) => f.command);

  const elapsedMs = Math.round(performance.now() - startedAt);
  return {
    platform,
    repoRoot,
    elapsedMs,
    currentTier,
    canPptx,
    canFastMp4,
    checks,
    tiers,
    fixes,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(usageText());
    process.exit(0);
  }
  const report = runDoctor(opts);
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const useColor = !opts.noColor && process.stdout.isTTY;
    console.log(formatReport(report, useColor));
  }
  if (Number.isFinite(opts.requireTier) && report.currentTier < opts.requireTier) {
    process.exit(1);
  }
}
