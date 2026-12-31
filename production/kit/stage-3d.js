// StorySmith Hybrid 3D Stage Kit — reusable offline-first 3D camera choreography,
// Look-Kit-synced lighting/material worlds, pure 3D-to-2D screen projection, and
// offscreen WebGL (preserveDrawingBuffer: true) -> visible Canvas2D HUD compositing.
// Served automatically at /kit/stage-3d.js by production/kit/draw.mjs and render-canvas.mjs.
//
// Pure theme, camera-rail, math, and projection exports require zero DOM, WebGL, or
// installed packages so Node tests stay fast and browser-free. Browser/Chrome stages pass
// Three.js via createHybridStage({ THREE, ... }) or await createHybridStageAsync(...).

export const STAGE_WEBGL_DEFAULTS = Object.freeze({
  preserveDrawingBuffer: true,
  antialias: true,
  powerPreference: "high-performance",
  alpha: false,
  shadows: true,
  shadowMapSize: 2048,
});

export const STAGE_LOOKS = {
  obsidian: {
    id: "obsidian",
    name: "Obsidian Glass & Amber",
    mode: "dark",
    bgHex: "#090D16",
    bgTop: "#0D1322",
    bgBottom: "#060910",
    fogHex: "#090D16",
    fogDensity: 0.014,
    // Architecture materials
    towerBody: "#1B263B",
    towerMetalness: 0.58,
    towerRoughness: 0.26,
    towerTrim: "#4C638C",
    towerFin: "#283754",
    plazaSolid: "#141D30",
    plazaGlass: "#19263F",
    plazaGrid: "#314468",
    vaultWall: "#0C1220",
    beamBase: "#24324E",
    conduitColor: "#48608C",
    // Lighting
    exposure: 1.24,
    hemiSky: "#A6CEFF",
    hemiGround: "#1E1A16",
    hemiIntensity: 0.88,
    keyColor: "#FFF3DC",
    keyIntensity: 2.9,
    rimColor: "#F59E0B",
    rimIntensity: 1.85,
    fillColor: "#38BDF8",
    fillIntensity: 0.85,
    // Locked semantic palette
    accent: "#F59E0B",
    accentSoft: "rgba(245, 158, 11, 0.18)",
    danger: "#FB7185",
    dangerCore: "#E11D48",
    dangerSoft: "rgba(251, 113, 133, 0.18)",
    ok: "#34D399",
    okCore: "#10B981",
    okSoft: "rgba(52, 211, 153, 0.16)",
    coolNeutral: "#60A5FA",
    // Typography / HUD tokens (Look-Kit aligned)
    ink: "#F6F8FC",
    inkMuted: "#BAC6DA",
    inkFaint: "#7E8DA6",
    pillBg: "rgba(10, 14, 24, 0.84)",
    pillBorder: "rgba(255, 255, 255, 0.18)",
    pillRadius: 8,
    scrimColor: "rgba(7, 10, 17, 0.72)",
    grainAlpha: 0.026,
    fontDisplay:
      '"SF Pro Display", "Inter", "Helvetica Neue", -apple-system, sans-serif',
    fontBody:
      '"SF Pro Text", "Inter", "Helvetica Neue", -apple-system, sans-serif',
    fontMono: '"SF Mono", "JetBrains Mono", "Menlo", ui-monospace, monospace',
  },

  studio: {
    id: "studio",
    name: "Warm Studio Architectural",
    mode: "light",
    bgHex: "#F3EDE2",
    bgTop: "#F8F3EA",
    bgBottom: "#EAE1D3",
    fogHex: "#F3EDE2",
    fogDensity: 0.015,
    // Architecture materials (ceramic/vellum architectural maquette)
    towerBody: "#FCF9F2",
    towerMetalness: 0.08,
    towerRoughness: 0.68,
    towerTrim: "#2C2721",
    towerFin: "#DDD1BE",
    plazaSolid: "#E2D7C4",
    plazaGlass: "#EDE4D5",
    plazaGrid: "#B3A58E",
    vaultWall: "#CFC2AC",
    beamBase: "#D4C6AF",
    conduitColor: "#4D453B",
    // Lighting (sunlit Scandinavian architectural maquette)
    exposure: 1.05,
    hemiSky: "#FFFDF8",
    hemiGround: "#C9BDA9",
    hemiIntensity: 1.05,
    keyColor: "#FFF6E5",
    keyIntensity: 2.35,
    rimColor: "#D8E8EE",
    rimIntensity: 0.85,
    fillColor: "#F6DFC0",
    fillIntensity: 0.55,
    // Locked semantic palette (high-contrast daylight values)
    accent: "#D97706",
    accentSoft: "rgba(217, 119, 6, 0.16)",
    danger: "#C23B3B",
    dangerCore: "#A82828",
    dangerSoft: "rgba(194, 59, 59, 0.15)",
    ok: "#0F766E",
    okCore: "#0D635C",
    okSoft: "rgba(15, 118, 110, 0.14)",
    coolNeutral: "#2E5B7C",
    // Typography / HUD tokens
    ink: "#1A1714",
    inkMuted: "#4E463E",
    inkFaint: "#786E63",
    pillBg: "rgba(252, 249, 243, 0.90)",
    pillBorder: "rgba(26, 23, 20, 0.20)",
    pillRadius: 10,
    scrimColor: "rgba(245, 239, 229, 0.78)",
    grainAlpha: 0.022,
    fontDisplay: '"Avenir Next", "SF Pro Display", "Helvetica Neue", sans-serif',
    fontBody: '"Avenir Next", "SF Pro Text", "Helvetica Neue", sans-serif',
    fontMono: '"SF Mono", "Menlo", ui-monospace, monospace',
  },

  editorial: {
    id: "editorial",
    name: "Editorial Poster Architectural",
    mode: "light",
    bgHex: "#F4EFE6",
    bgTop: "#F6F1E9",
    bgBottom: "#EFE8DC",
    fogHex: "#F4EFE6",
    fogDensity: 0.015,
    // Architecture materials (warm archival stone & print-studio ink)
    towerBody: "#FAF6EE",
    towerMetalness: 0.06,
    towerRoughness: 0.74,
    towerTrim: "#161513",
    towerFin: "#DDD3C2",
    plazaSolid: "#E6DDD0",
    plazaGlass: "#EFE7DB",
    plazaGrid: "#B4A898",
    vaultWall: "#D2C6B5",
    beamBase: "#D6CBB8",
    conduitColor: "#4C463E",
    // Lighting
    exposure: 1.04,
    hemiSky: "#FFFDF9",
    hemiGround: "#C9BDA9",
    hemiIntensity: 1.02,
    keyColor: "#FFF5E4",
    keyIntensity: 2.3,
    rimColor: "#E8D7C8",
    rimIntensity: 0.8,
    fillColor: "#DCE4E0",
    fillIntensity: 0.5,
    // Locked semantic palette (synced with look-kit.js editorial)
    accent: "#C84228",
    accentSoft: "rgba(200, 66, 40, 0.14)",
    danger: "#B83227",
    dangerCore: "#96241B",
    dangerSoft: "rgba(184, 50, 39, 0.14)",
    ok: "#1B5E4B",
    okCore: "#14493A",
    okSoft: "rgba(27, 94, 75, 0.14)",
    coolNeutral: "#4A5D6A",
    // Typography / HUD tokens
    ink: "#161513",
    inkMuted: "#5E564B",
    inkFaint: "#8E8476",
    pillBg: "rgba(252, 249, 243, 0.92)",
    pillBorder: "rgba(22, 21, 19, 0.24)",
    pillRadius: 2,
    scrimColor: "rgba(244, 239, 230, 0.82)",
    grainAlpha: 0.03,
    fontDisplay: '"New York", "Iowan Old Style", "Palatino", "Georgia", serif',
    fontBody: '"Avenir Next", "Helvetica Neue", -apple-system, sans-serif',
    fontMono: '"SF Mono", "Menlo", "Courier New", ui-monospace, monospace',
  },

  swiss: {
    id: "swiss",
    name: "Kinetic Swiss Architectural",
    mode: "light",
    bgHex: "#F7F7F4",
    bgTop: "#F9F9F6",
    bgBottom: "#F3F3EE",
    fogHex: "#F7F7F4",
    fogDensity: 0.013,
    // Architecture materials (gallery chalk plaster & sharp charcoal trim)
    towerBody: "#FFFFFF",
    towerMetalness: 0.04,
    towerRoughness: 0.72,
    towerTrim: "#0B0B0C",
    towerFin: "#E0E0D8",
    plazaSolid: "#ECECE5",
    plazaGlass: "#F4F4EE",
    plazaGrid: "#B8B8B0",
    vaultWall: "#DADAD2",
    beamBase: "#E2E2DA",
    conduitColor: "#3A3C42",
    // Lighting (clean neutral gallery daylight)
    exposure: 1.03,
    hemiSky: "#FFFFFF",
    hemiGround: "#D4D4CE",
    hemiIntensity: 1.08,
    keyColor: "#FFFDF8",
    keyIntensity: 2.25,
    rimColor: "#D8E4F0",
    rimIntensity: 0.78,
    fillColor: "#EAEAE6",
    fillIntensity: 0.55,
    // Locked semantic palette (synced with look-kit.js swiss)
    accent: "#FF3B00",
    accentSoft: "rgba(255, 59, 0, 0.13)",
    danger: "#D92626",
    dangerCore: "#B51D1D",
    dangerSoft: "rgba(217, 38, 38, 0.13)",
    ok: "#0E7A4D",
    okCore: "#0A603C",
    okSoft: "rgba(14, 122, 77, 0.12)",
    coolNeutral: "#16335B",
    // Typography / HUD tokens
    ink: "#0B0B0C",
    inkMuted: "#4E5056",
    inkFaint: "#8A8C92",
    pillBg: "rgba(255, 255, 255, 0.94)",
    pillBorder: "rgba(11, 11, 12, 0.28)",
    pillRadius: 0,
    scrimColor: "rgba(247, 247, 244, 0.84)",
    grainAlpha: 0.018,
    fontDisplay: '"Helvetica Neue", "Avenir Next", "Inter", Arial, sans-serif',
    fontBody: '"Helvetica Neue", "Avenir Next", "Inter", Arial, sans-serif',
    fontMono: '"SF Mono", "Menlo", "Consolas", ui-monospace, monospace',
  },
};

export function getStageLook(id = "obsidian") {
  const look = STAGE_LOOKS[id];
  if (!look) {
    throw new Error(
      `Unknown 3D look "${id}". Valid: ${Object.keys(STAGE_LOOKS).join(", ")}`,
    );
  }
  return look;
}

// Accepts either a built-in look ID ("obsidian" | "studio" | "editorial" | "swiss")
// or a Look Kit token object from production/kit/look-kit.js (getLook(id)), merging
// Look-Kit palette and typography tokens onto the matching 3D lighting & material rig.
export function resolveStageLook(lookOrId = "obsidian", overrides = {}) {
  if (typeof lookOrId === "string") {
    return { ...getStageLook(lookOrId), ...overrides };
  }
  if (!lookOrId || typeof lookOrId !== "object") {
    throw new Error(
      'resolveStageLook expects a look ID string or a Look Kit token object (e.g. getLook("editorial")).',
    );
  }

  const baseId =
    lookOrId.id && Object.prototype.hasOwnProperty.call(STAGE_LOOKS, lookOrId.id)
      ? lookOrId.id
      : lookOrId.mode === "dark"
        ? "obsidian"
        : "studio";
  const base = STAGE_LOOKS[baseId];

  const mapped = {};
  if (lookOrId.id) mapped.id = lookOrId.id;
  if (lookOrId.name) mapped.name = lookOrId.name;
  if (lookOrId.mode) mapped.mode = lookOrId.mode;
  if (lookOrId.bg) {
    mapped.bgHex = lookOrId.bg;
    mapped.fogHex = lookOrId.bg;
  }
  if (lookOrId.bgHex) mapped.bgHex = lookOrId.bgHex;
  if (lookOrId.fogHex) mapped.fogHex = lookOrId.fogHex;
  if (lookOrId.ink) mapped.ink = lookOrId.ink;
  if (lookOrId.inkMuted) mapped.inkMuted = lookOrId.inkMuted;
  if (lookOrId.inkFaint) mapped.inkFaint = lookOrId.inkFaint;
  if (lookOrId.accent) mapped.accent = lookOrId.accent;
  if (lookOrId.accentSoft) mapped.accentSoft = lookOrId.accentSoft;
  if (lookOrId.danger) mapped.danger = lookOrId.danger;
  if (lookOrId.dangerSoft) mapped.dangerSoft = lookOrId.dangerSoft;
  if (lookOrId.ok) mapped.ok = lookOrId.ok;
  if (lookOrId.okSoft) mapped.okSoft = lookOrId.okSoft;
  if (lookOrId.secondary) mapped.coolNeutral = lookOrId.secondary;
  if (lookOrId.surface) mapped.pillBg = lookOrId.surface;
  if (lookOrId.line) mapped.pillBorder = lookOrId.line;
  if (lookOrId.fontDisplay) mapped.fontDisplay = lookOrId.fontDisplay;
  if (lookOrId.fontBody) mapped.fontBody = lookOrId.fontBody;
  if (lookOrId.fontMono) mapped.fontMono = lookOrId.fontMono;
  if (lookOrId.radius !== undefined) {
    const parsedRadius = parseFloat(lookOrId.radius);
    if (Number.isFinite(parsedRadius)) mapped.pillRadius = parsedRadius;
  }
  if (typeof lookOrId.grainOpacity === "number") {
    mapped.grainAlpha = lookOrId.grainOpacity;
  }

  // Pass through any explicit 3D material/lighting overrides already on lookOrId
  for (const key of Object.keys(base)) {
    if (lookOrId[key] !== undefined && mapped[key] === undefined) {
      mapped[key] = lookOrId[key];
    }
  }

  return { ...base, ...mapped, ...overrides };
}

// ---------- Deterministic Easing & Math ----------
export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, u) => a + (b - a) * u;
export const invLerp = (a, b, v) =>
  b === a ? (v >= b ? 1 : 0) : clamp((v - a) / (b - a), 0, 1);

export const ease = {
  linear: (u) => clamp(u),
  inOutCubic: (u) => {
    const x = clamp(u);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  },
  inCubic: (u) => {
    const x = clamp(u);
    return x * x * x;
  },
  outCubic: (u) => 1 - Math.pow(1 - clamp(u), 3),
  inOutQuint: (u) => {
    const x = clamp(u);
    return x < 0.5 ? 16 * x ** 5 : 1 - Math.pow(-2 * x + 2, 5) / 2;
  },
  outExpo: (u) => {
    const x = clamp(u);
    return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
  },
  inOutSine: (u) => -(Math.cos(Math.PI * clamp(u)) - 1) / 2,
};

export function lerpVec3(a, b, u) {
  return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
}

// Smooth window envelope: fades in over [start, start + fadeIn], holds, fades out over [end - fadeOut, end]
export function envelope(t, start, end, fadeIn = 0.45, fadeOut = 0.45) {
  if (t <= start || t >= end) return 0;
  const inK = fadeIn > 0 ? ease.outCubic(invLerp(start, start + fadeIn, t)) : 1;
  const outK =
    fadeOut > 0 ? ease.outCubic(invLerp(end, end - fadeOut, t)) : 1;
  return Math.min(inK, outK);
}

// ---------- Cinematic Camera Rail Primitives ----------
export function dolly({
  fromPos,
  toPos,
  fromTarget,
  toTarget,
  fov = 36,
  toFov = fov,
  easeFn = ease.inOutCubic,
}) {
  return (u) => {
    const k = easeFn(u);
    return {
      pos: lerpVec3(fromPos, toPos, k),
      target: lerpVec3(fromTarget, toTarget, k),
      fov: lerp(fov, toFov, k),
    };
  };
}

export function orbit({
  center = [0, 1.5, 0],
  radius = 13.5,
  radiusEnd = radius,
  azimuthStart = -0.35,
  azimuthEnd = 0.35,
  elevStart = 3.2,
  elevEnd = elevStart,
  fov = 36,
  toFov = fov,
  easeFn = ease.inOutSine,
} = {}) {
  return (u) => {
    const k = easeFn(u);
    const az = lerp(azimuthStart, azimuthEnd, k);
    const r = lerp(radius, radiusEnd, k);
    const y = lerp(elevStart, elevEnd, k);
    return {
      pos: [center[0] + Math.sin(az) * r, y, center[2] + Math.cos(az) * r],
      target: [...center],
      fov: lerp(fov, toFov, k),
    };
  };
}

export function craneUp({
  fromPos,
  toPos,
  fromTarget,
  toTarget,
  fovStart = 36,
  fovEnd = 33,
  arcLift = 1.6,
  easeFn = ease.inOutQuint,
}) {
  return (u) => {
    const k = easeFn(u);
    const pos = lerpVec3(fromPos, toPos, k);
    // Graceful crane arc lift mid-transition
    pos[1] += Math.sin(Math.PI * k) * arcLift;
    return {
      pos,
      target: lerpVec3(fromTarget, toTarget, k),
      fov: lerp(fovStart, fovEnd, k),
    };
  };
}

export function rackFocusCut({
  cutPos,
  settlePos,
  cutTarget,
  settleTarget,
  fovKick = 31,
  fovSettle = 35,
  easeFn = ease.outExpo,
}) {
  return (u) => {
    const k = easeFn(u);
    return {
      pos: lerpVec3(cutPos, settlePos, k),
      target: lerpVec3(cutTarget, settleTarget, k),
      fov: lerp(fovKick, fovSettle, k),
    };
  };
}

export const CameraMoves = { dolly, orbit, craneUp, rackFocusCut };

// Evaluates either:
//   1. Segment rail: [{ start, end, move: (u, t) => ({ pos, target, fov }) }, ...]
//   2. Keyframe rail: [{ t, pos, target, fov = 36, easeFn = ease.inOutCubic }, ...]
export function evaluateCameraRail(keyframes, t) {
  if (!Array.isArray(keyframes) || keyframes.length === 0) {
    throw new Error("evaluateCameraRail requires at least one segment or keyframe");
  }

  // Segment-based rail (CameraMoves.dolly / orbit / craneUp / rackFocusCut)
  if (typeof keyframes[0].move === "function") {
    let seg = keyframes[0];
    for (let i = 0; i < keyframes.length; i++) {
      if (t >= keyframes[i].start) seg = keyframes[i];
    }
    const u = invLerp(seg.start, seg.end, t);
    return seg.move(u, t);
  }

  // Declarative keyframe rail ({ t, pos, target, fov, easeFn })
  const sorted = [...keyframes].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) {
    return {
      pos: [...sorted[0].pos],
      target: [...sorted[0].target],
      fov: sorted[0].fov ?? 36,
    };
  }
  const last = sorted[sorted.length - 1];
  if (t >= last.t) {
    return {
      pos: [...last.pos],
      target: [...last.target],
      fov: last.fov ?? 36,
    };
  }

  let a = sorted[0];
  let b = sorted[1];
  for (let i = 0; i < sorted.length - 1; i++) {
    if (t >= sorted[i].t && t <= sorted[i + 1].t) {
      a = sorted[i];
      b = sorted[i + 1];
      break;
    }
  }
  const u = invLerp(a.t, b.t, t);
  const easeFn = b.easeFn || a.easeFn || ease.inOutCubic;
  const k = easeFn(u);
  return {
    pos: lerpVec3(a.pos, b.pos, k),
    target: lerpVec3(a.target, b.target, k),
    fov: lerp(a.fov ?? 36, b.fov ?? a.fov ?? 36, k),
  };
}

// ---------- Pure 3D-to-2D Projection & Safe Viewport Anchor Clamping ----------
function sub3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function norm3(v) {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-12) return [0, 0, 1];
  return [v[0] / len, v[1] / len, v[2] / len];
}

function mulMat4Vec4(m, x, y, z, w) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w,
    m[3] * x + m[7] * y + m[11] * z + m[15] * w,
  ];
}

// Clamps a 2D callout/HUD anchor cleanly within the viewport safe zone so labels never
// clip viewport edges or collide with the top headline scrim.
export function clampCanvasAnchor({
  x,
  y,
  boxWidth = 0,
  boxHeight = 0,
  width = 1920,
  height = 1080,
  marginX = 68,
  marginY = 38,
  minY = 232,
  maxY = null,
}) {
  const halfW = boxWidth / 2;
  const halfH = boxHeight / 2;
  const loX = marginX + halfW;
  const hiX = Math.max(loX, width - marginX - halfW);
  const loY = minY + halfH;
  const hiY = Math.max(loY, (maxY ?? height - marginY) - halfH);

  const cx = clamp(x, loX, hiX);
  const cy = clamp(y, loY, hiY);
  return {
    x: cx,
    y: cy,
    left: Math.round(cx - halfW),
    top: Math.round(cy - halfH),
    clamped: cx !== x || cy !== y,
  };
}

// Projects a 3D world point [x, y, z] (or { x, y, z }) into 2D Canvas pixel space.
// Works identically with:
//   - A pure camera state { pos, target, fov = 36, up = [0, 1, 0], near = 0.1, far = 140 }
//     (zero DOM/WebGL/Three.js required — safe in plain Node tests), OR
//   - A live THREE.Camera with matrixWorldInverse.elements & projectionMatrix.elements.
export function projectToCanvas2D(
  worldPos,
  cameraOrState,
  {
    width = 1920,
    height = 1080,
    offsetX = 0,
    offsetY = 0,
    clamp: clampOpts = false,
  } = {},
) {
  const wx = Array.isArray(worldPos) ? worldPos[0] : worldPos.x;
  const wy = Array.isArray(worldPos) ? worldPos[1] : worldPos.y;
  const wz = Array.isArray(worldPos) ? worldPos[2] : worldPos.z;

  let ndcX;
  let ndcY;
  let ndcZ;
  let depth;
  let inFront;

  if (
    cameraOrState &&
    cameraOrState.matrixWorldInverse?.elements &&
    cameraOrState.projectionMatrix?.elements
  ) {
    const view = mulMat4Vec4(
      cameraOrState.matrixWorldInverse.elements,
      wx,
      wy,
      wz,
      1,
    );
    const clip = mulMat4Vec4(
      cameraOrState.projectionMatrix.elements,
      view[0],
      view[1],
      view[2],
      view[3],
    );
    depth = -view[2];
    inFront = clip[3] > 1e-6;
    ndcX = inFront ? clip[0] / clip[3] : NaN;
    ndcY = inFront ? clip[1] / clip[3] : NaN;
    ndcZ = inFront ? clip[2] / clip[3] : Infinity;
  } else {
    const {
      pos,
      target,
      fov = 36,
      up = [0, 1, 0],
      near = 0.1,
      far = 140,
    } = cameraOrState || {};
    if (!Array.isArray(pos) || !Array.isArray(target)) {
      throw new Error(
        "projectToCanvas2D requires a THREE.Camera or camera state { pos: [x,y,z], target: [x,y,z], fov }",
      );
    }

    const zAxis = norm3(sub3(pos, target));
    let xAxis = cross3(up, zAxis);
    if (Math.hypot(xAxis[0], xAxis[1], xAxis[2]) < 1e-6) {
      xAxis = cross3([0, 0, -1], zAxis);
    }
    xAxis = norm3(xAxis);
    const yAxis = cross3(zAxis, xAxis);

    const d = sub3([wx, wy, wz], pos);
    const vx = dot3(d, xAxis);
    const vy = dot3(d, yAxis);
    const vz = dot3(d, zAxis);

    const aspect = width / height;
    const f = 1 / Math.tan((fov * Math.PI) / 360);
    const clipX = (vx * f) / aspect;
    const clipY = vy * f;
    const clipZ =
      vz * (-(far + near) / (far - near)) + (-2 * far * near) / (far - near);
    const clipW = -vz;

    depth = clipW;
    inFront = clipW > 1e-6;
    ndcX = inFront ? clipX / clipW : NaN;
    ndcY = inFront ? clipY / clipW : NaN;
    ndcZ = inFront ? clipZ / clipW : Infinity;
  }

  const rawX = inFront ? (ndcX * 0.5 + 0.5) * width + offsetX : NaN;
  const rawY = inFront ? (-ndcY * 0.5 + 0.5) * height + offsetY : NaN;
  const visible = inFront && ndcZ >= -1 && ndcZ <= 1;
  const inBounds =
    visible && ndcX >= -1 && ndcX <= 1 && ndcY >= -1 && ndcY <= 1;

  let x = rawX;
  let y = rawY;
  let clamped = false;
  if (clampOpts && visible) {
    const bounds = typeof clampOpts === "object" ? clampOpts : {};
    const c = clampCanvasAnchor({
      x: rawX,
      y: rawY,
      width,
      height,
      ...bounds,
    });
    x = c.x;
    y = c.y;
    clamped = c.clamped;
  }

  return {
    x,
    y,
    z: ndcZ,
    ndcX,
    ndcY,
    depth,
    visible,
    inBounds,
    clamped,
  };
}

// ---------- WebGL Diagnostics & Offscreen-to-Canvas2D Compositing ----------
export function detectWebGLBackend(renderer) {
  try {
    const gl = renderer?.getContext?.();
    if (!gl) return { renderer: "unknown", vendor: "unknown", isSoftware: false };
    const ext = gl.getExtension?.("WEBGL_debug_renderer_info");
    const rendererStr = String(
      (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null) ||
        gl.getParameter(gl.RENDERER) ||
        "unknown",
    );
    const vendorStr = String(
      (ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : null) ||
        gl.getParameter(gl.VENDOR) ||
        "unknown",
    );
    const isSoftware = /swiftshader|llvmpipe|software|basic render/i.test(
      rendererStr,
    );
    return { renderer: rendererStr, vendor: vendorStr, isSoftware };
  } catch {
    return { renderer: "unknown", vendor: "unknown", isSoftware: false };
  }
}

// Renders Three.js into its offscreen preserveDrawingBuffer canvas, blits synchronously
// onto the visible Canvas2D surface, and layers optional optical vignette & deterministic grain.
export function compositeWebGLToCanvas2D({
  renderer,
  scene,
  camera,
  glCanvas,
  ctx2d,
  width = 1920,
  height = 1080,
  look = STAGE_LOOKS.obsidian,
  vignette = 0.28,
  grain = true,
  grainPattern = null,
}) {
  renderer.render(scene, camera);
  ctx2d.save();
  ctx2d.globalCompositeOperation = "source-over";
  ctx2d.drawImage(glCanvas, 0, 0, width, height);

  if (vignette > 0) {
    const vg = ctx2d.createRadialGradient(
      width * 0.5,
      height * 0.48,
      width * 0.26,
      width * 0.5,
      height * 0.5,
      width * 0.72,
    );
    vg.addColorStop(0, "rgba(0,0,0,0)");
    if (look.mode === "dark") {
      vg.addColorStop(1, `rgba(4, 6, 12, ${vignette})`);
    } else {
      vg.addColorStop(1, `rgba(110, 96, 76, ${vignette * 0.42})`);
    }
    ctx2d.fillStyle = vg;
    ctx2d.fillRect(0, 0, width, height);
  }

  if (grain && grainPattern) {
    ctx2d.globalAlpha = look.grainAlpha ?? 0.024;
    ctx2d.globalCompositeOperation =
      look.mode === "dark" ? "screen" : "multiply";
    ctx2d.fillStyle = grainPattern;
    ctx2d.fillRect(0, 0, width, height);
  }
  ctx2d.restore();
}

// ---------- Offscreen WebGL + Visible Canvas2D Hybrid Stage ----------
export function createHybridStage({
  canvas,
  width = 1920,
  height = 1080,
  lookId = "obsidian",
  look: lookInput = null,
  shadows = STAGE_WEBGL_DEFAULTS.shadows,
  antialias = STAGE_WEBGL_DEFAULTS.antialias,
  THREE: threeLib = globalThis.THREE,
  documentRef = globalThis.document,
} = {}) {
  if (!threeLib) {
    throw new Error(
      'createHybridStage requires Three.js: pass { THREE } (from `import * as THREE from "three"`) or call await createHybridStageAsync(options).',
    );
  }
  if (!documentRef) {
    throw new Error(
      "createHybridStage requires a DOM document (run in browser / headless Chrome, or pass documentRef).",
    );
  }

  const look = resolveStageLook(lookInput || lookId);
  const outCanvas = canvas || documentRef.querySelector("canvas");
  if (!outCanvas) {
    throw new Error("No output <canvas> found for createHybridStage");
  }
  outCanvas.width = width;
  outCanvas.height = height;

  const ctx2d = outCanvas.getContext("2d", { willReadFrequently: true });

  // Offscreen WebGL canvas: kept detached from DOM so render-canvas.mjs (--capture fast / raw)
  // reads from a single visible Canvas2D surface (window.RENDER_CANVAS) with zero WebGL2 context conflict.
  const glCanvas = documentRef.createElement("canvas");
  glCanvas.width = width;
  glCanvas.height = height;

  const renderer = new threeLib.WebGLRenderer({
    canvas: glCanvas,
    antialias,
    preserveDrawingBuffer: STAGE_WEBGL_DEFAULTS.preserveDrawingBuffer,
    powerPreference: STAGE_WEBGL_DEFAULTS.powerPreference,
    alpha: STAGE_WEBGL_DEFAULTS.alpha,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  if (threeLib.SRGBColorSpace) {
    renderer.outputColorSpace = threeLib.SRGBColorSpace;
  }
  if (threeLib.ACESFilmicToneMapping) {
    renderer.toneMapping = threeLib.ACESFilmicToneMapping;
  }
  renderer.toneMappingExposure = look.exposure;
  renderer.shadowMap.enabled = shadows;
  if (threeLib.PCFSoftShadowMap) {
    renderer.shadowMap.type = threeLib.PCFSoftShadowMap;
  }

  const backend = detectWebGLBackend(renderer);

  const scene = new threeLib.Scene();
  scene.background = new threeLib.Color(look.bgHex);
  scene.fog = new threeLib.FogExp2(look.fogHex, look.fogDensity);

  const camera = new threeLib.PerspectiveCamera(36, width / height, 0.1, 140);

  // Studio-grade 3-point + hemisphere architectural rig
  const hemi = new threeLib.HemisphereLight(
    look.hemiSky,
    look.hemiGround,
    look.hemiIntensity,
  );
  scene.add(hemi);

  const keyLight = new threeLib.DirectionalLight(
    look.keyColor,
    look.keyIntensity,
  );
  keyLight.position.set(11, 16, 12);
  keyLight.castShadow = shadows;
  keyLight.shadow.mapSize.set(
    STAGE_WEBGL_DEFAULTS.shadowMapSize,
    STAGE_WEBGL_DEFAULTS.shadowMapSize,
  );
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 48;
  keyLight.shadow.camera.left = -13;
  keyLight.shadow.camera.right = 13;
  keyLight.shadow.camera.top = 13;
  keyLight.shadow.camera.bottom = -13;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.025;
  scene.add(keyLight);

  const rimLight = new threeLib.DirectionalLight(
    look.rimColor,
    look.rimIntensity,
  );
  rimLight.position.set(-12, 8, -10);
  scene.add(rimLight);

  const fillLight = new threeLib.DirectionalLight(
    look.fillColor,
    look.fillIntensity,
  );
  fillLight.position.set(-9, 5, 11);
  scene.add(fillLight);

  // Pre-generate deterministic subtle film grain tile once (zero per-frame RNG cost, 100% reproducible)
  let grainPattern = null;
  if (typeof ctx2d?.createPattern === "function") {
    const grainCanvas = documentRef.createElement("canvas");
    grainCanvas.width = 256;
    grainCanvas.height = 256;
    const gCtx = grainCanvas.getContext("2d");
    if (gCtx && typeof gCtx.createImageData === "function") {
      const gImg = gCtx.createImageData(256, 256);
      let seed = 133742;
      for (let i = 0; i < gImg.data.length; i += 4) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const v = seed >>> 24;
        gImg.data[i] = v;
        gImg.data[i + 1] = v;
        gImg.data[i + 2] = v;
        gImg.data[i + 3] = 255;
      }
      gCtx.putImageData(gImg, 0, 0);
      grainPattern = ctx2d.createPattern(grainCanvas, "repeat");
    }
  }

  function applyCameraState(camState) {
    camera.position.set(camState.pos[0], camState.pos[1], camState.pos[2]);
    camera.lookAt(camState.target[0], camState.target[1], camState.target[2]);
    if (camState.fov && Math.abs(camera.fov - camState.fov) > 0.001) {
      camera.fov = camState.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }

  function projectToScreen(worldPos, options = {}) {
    return projectToCanvas2D(worldPos, camera, { width, height, ...options });
  }

  function composite3D({ vignette = 0.28, grain = true } = {}) {
    compositeWebGLToCanvas2D({
      renderer,
      scene,
      camera,
      glCanvas,
      ctx2d,
      width,
      height,
      look,
      vignette,
      grain,
      grainPattern,
    });
  }

  // ---------- Crisp Canvas2D Typography & Projected Callout Primitives ----------
  function roundRectPath(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx2d.beginPath();
    ctx2d.moveTo(x + rr, y);
    ctx2d.arcTo(x + w, y, x + w, y + h, rr);
    ctx2d.arcTo(x + w, y + h, x, y + h, rr);
    ctx2d.arcTo(x, y + h, x, y, rr);
    ctx2d.arcTo(x, y, x + w, y, rr);
    ctx2d.closePath();
  }

  function drawTopScrim(alpha = 1, heightPx = 280) {
    if (alpha <= 0.005) return;
    ctx2d.save();
    ctx2d.globalAlpha = clamp(alpha);
    const g = ctx2d.createLinearGradient(0, 0, 0, heightPx);
    if (look.mode === "dark") {
      g.addColorStop(0, "rgba(6, 9, 15, 0.90)");
      g.addColorStop(0.62, "rgba(6, 9, 15, 0.44)");
      g.addColorStop(1, "rgba(6, 9, 15, 0.0)");
    } else {
      g.addColorStop(0, "rgba(243, 237, 226, 0.92)");
      g.addColorStop(0.62, "rgba(243, 237, 226, 0.48)");
      g.addColorStop(1, "rgba(243, 237, 226, 0.0)");
    }
    ctx2d.fillStyle = g;
    ctx2d.fillRect(0, 0, width, heightPx);
    ctx2d.restore();
  }

  function drawHeadline({
    kicker = "",
    title = "",
    subtitle = "",
    x = 96,
    y = 108,
    alpha = 1,
    accentColor = look.accent,
    titleSize = 62,
    align = "left",
    scrim = true,
  }) {
    if (alpha <= 0.005) return;
    if (scrim) drawTopScrim(alpha * 0.92, 265);

    ctx2d.save();
    ctx2d.globalAlpha = clamp(alpha);
    ctx2d.textAlign = align;
    ctx2d.textBaseline = "top";

    let curY = y;
    if (kicker) {
      ctx2d.font = `600 22px ${look.fontMono}`;
      const kText = kicker.toUpperCase();
      if (align === "left") {
        ctx2d.fillStyle = accentColor;
        ctx2d.beginPath();
        ctx2d.arc(x + 6, curY + 11, 5, 0, Math.PI * 2);
        ctx2d.fill();
        ctx2d.fillStyle = look.inkMuted;
        ctx2d.fillText(kText, x + 22, curY);
      } else {
        ctx2d.fillStyle = accentColor;
        ctx2d.fillText(kText, x, curY);
      }
      curY += 36;
    }

    if (title) {
      ctx2d.font = `650 ${titleSize}px ${look.fontDisplay}`;
      ctx2d.fillStyle = look.ink;
      const lines = Array.isArray(title) ? title : String(title).split("\n");
      for (const line of lines) {
        ctx2d.fillText(line, x, curY);
        curY += Math.round(titleSize * 1.12);
      }
    }

    if (subtitle) {
      curY += 6;
      ctx2d.font = `500 28px ${look.fontBody}`;
      ctx2d.fillStyle = look.inkMuted;
      ctx2d.fillText(subtitle, x, curY);
    }

    ctx2d.restore();
  }

  // Right-aligned architectural telemetry readout in top-right safe zone (never collides with 3D cutaway)
  function drawCornerDatum({
    label,
    value,
    fraction = null,
    tone = "accent",
    alpha = 1,
  }) {
    if (alpha <= 0.005) return;
    const toneColor =
      tone === "danger" ? look.danger : tone === "ok" ? look.ok : look.accent;

    ctx2d.save();
    ctx2d.globalAlpha = clamp(alpha);

    const panelW = 420;
    const panelH = fraction !== null ? 108 : 88;
    const px = width - 96 - panelW;
    const py = 104;

    roundRectPath(px, py, panelW, panelH, look.pillRadius ?? 10);
    ctx2d.fillStyle = look.pillBg;
    ctx2d.fill();
    ctx2d.strokeStyle = toneColor;
    ctx2d.lineWidth = 2;
    ctx2d.stroke();

    ctx2d.textAlign = "left";
    ctx2d.textBaseline = "top";
    ctx2d.font = `600 20px ${look.fontMono}`;
    ctx2d.fillStyle = look.inkMuted;
    ctx2d.fillText(label.toUpperCase(), px + 24, py + 16);

    ctx2d.font = `700 34px ${look.fontMono}`;
    ctx2d.fillStyle = toneColor;
    ctx2d.fillText(value, px + 24, py + 44);

    if (fraction !== null) {
      const barX = px + 24;
      const barY = py + 86;
      const barW = panelW - 48;
      const barH = 9;
      roundRectPath(barX, barY, barW, barH, 4.5);
      ctx2d.fillStyle =
        look.mode === "dark"
          ? "rgba(255,255,255,0.14)"
          : "rgba(26,23,20,0.14)";
      ctx2d.fill();
      roundRectPath(barX, barY, Math.max(10, barW * clamp(fraction)), barH, 4.5);
      ctx2d.fillStyle = toneColor;
      ctx2d.fill();
    }

    ctx2d.restore();
  }

  // Draws a crisp screen-space architectural callout anchored to a projected 3D point
  function drawProjectedCallout({
    worldPos,
    label,
    metric = "",
    tone = "neutral", // neutral | accent | danger | ok
    offsetX = 0,
    offsetY = -68,
    alpha = 1,
    leader = true,
    minY = 232,
  }) {
    if (alpha <= 0.005) return;
    const p = projectToScreen(worldPos);
    if (!p.visible) return;

    const toneColor =
      tone === "danger"
        ? look.danger
        : tone === "accent"
          ? look.accent
          : tone === "ok"
            ? look.ok
            : look.inkMuted;

    ctx2d.save();
    ctx2d.globalAlpha = clamp(alpha);

    ctx2d.font = `650 26px ${look.fontDisplay}`;
    const labelW = ctx2d.measureText(label).width;
    ctx2d.font = `700 24px ${look.fontMono}`;
    const metricW = metric ? ctx2d.measureText(metric).width + 20 : 0;

    const padX = 24; // >= 20px horizontal internal padding rule
    const dotSpace = 18;
    const pillW = Math.ceil(padX * 2 + dotSpace + labelW + metricW);
    const pillH = 54;

    const anchor = clampCanvasAnchor({
      x: p.x + offsetX,
      y: p.y + offsetY,
      boxWidth: pillW,
      boxHeight: pillH,
      width,
      height,
      marginX: 68,
      marginY: 38,
      minY,
    });
    const cx = anchor.x;
    const cy = anchor.y;
    const bx = anchor.left;
    const by = anchor.top;

    // Architectural leader line from 3D anchor dot to callout box
    if (leader) {
      const anchorEdgeY = cy < p.y ? by + pillH : by;
      ctx2d.strokeStyle = toneColor;
      ctx2d.globalAlpha = clamp(alpha) * 0.78;
      ctx2d.lineWidth = 2;
      ctx2d.beginPath();
      ctx2d.moveTo(p.x, p.y);
      ctx2d.lineTo(cx, anchorEdgeY);
      ctx2d.stroke();

      ctx2d.globalAlpha = clamp(alpha);
      ctx2d.fillStyle = toneColor;
      ctx2d.beginPath();
      ctx2d.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx2d.fill();
    }

    const r = look.pillRadius ?? (look.id === "studio" ? 10 : 8);
    roundRectPath(bx, by, pillW, pillH, r);
    ctx2d.fillStyle = look.pillBg;
    ctx2d.fill();
    ctx2d.strokeStyle = tone === "neutral" ? look.pillBorder : toneColor;
    ctx2d.lineWidth = tone === "neutral" ? 1.5 : 2;
    ctx2d.stroke();

    ctx2d.fillStyle = toneColor;
    ctx2d.beginPath();
    ctx2d.arc(bx + padX + 4, cy, 5, 0, Math.PI * 2);
    ctx2d.fill();

    ctx2d.textBaseline = "middle";
    ctx2d.textAlign = "left";
    ctx2d.font = `650 26px ${look.fontDisplay}`;
    ctx2d.fillStyle = look.ink;
    ctx2d.fillText(label, bx + padX + dotSpace, cy + 1);

    if (metric) {
      ctx2d.font = `700 24px ${look.fontMono}`;
      ctx2d.fillStyle = toneColor;
      ctx2d.fillText(metric, bx + padX + dotSpace + labelW + 20, cy + 1);
    }

    ctx2d.restore();
  }

  // Draws a clean dashed air-gap dimension bracket between two 3D points (e.g. "0 LINKS")
  function drawGapBracket({
    worldA,
    worldB,
    label,
    tone = "neutral",
    alpha = 1,
  }) {
    if (alpha <= 0.005) return;
    const a = projectToScreen(worldA);
    const b = projectToScreen(worldB);
    if (!a.visible || !b.visible) return;
    const color =
      tone === "danger" ? look.danger : tone === "ok" ? look.ok : look.inkMuted;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;

    ctx2d.save();
    ctx2d.globalAlpha = clamp(alpha);
    ctx2d.strokeStyle = color;
    ctx2d.lineWidth = 2;
    ctx2d.setLineDash([7, 7]);
    ctx2d.beginPath();
    ctx2d.moveTo(a.x, a.y);
    ctx2d.lineTo(b.x, b.y);
    ctx2d.stroke();
    ctx2d.setLineDash([]);

    // End ticks
    for (const pt of [a, b]) {
      ctx2d.beginPath();
      ctx2d.moveTo(pt.x, pt.y - 10);
      ctx2d.lineTo(pt.x, pt.y + 10);
      ctx2d.stroke();
    }

    ctx2d.font = `700 22px ${look.fontMono}`;
    const tw = ctx2d.measureText(label).width;
    const pw = tw + 36;
    const ph = 40;
    roundRectPath(
      mx - pw / 2,
      my - ph / 2,
      pw,
      ph,
      Math.min(6, look.pillRadius ?? 6),
    );
    ctx2d.fillStyle = look.pillBg;
    ctx2d.fill();
    ctx2d.strokeStyle = color;
    ctx2d.lineWidth = 1.5;
    ctx2d.stroke();

    ctx2d.textAlign = "center";
    ctx2d.textBaseline = "middle";
    ctx2d.fillStyle = color;
    ctx2d.fillText(label, mx, my + 1);
    ctx2d.restore();
  }

  // Draws an anchored bottom-band telemetry datum (never a slide footer bar; only when narratively relevant)
  function drawBottomDatum({
    label,
    value,
    fraction = null,
    tone = "accent",
    alpha = 1,
  }) {
    if (alpha <= 0.005) return;
    const toneColor =
      tone === "danger" ? look.danger : tone === "ok" ? look.ok : look.accent;

    ctx2d.save();
    ctx2d.globalAlpha = clamp(alpha);

    const panelW = 760;
    const panelH = fraction !== null ? 98 : 74;
    const px = Math.round((width - panelW) / 2);
    const py = height - panelH - 64;

    roundRectPath(px, py, panelW, panelH, look.pillRadius ?? 10);
    ctx2d.fillStyle = look.pillBg;
    ctx2d.fill();
    ctx2d.strokeStyle = toneColor;
    ctx2d.lineWidth = 2;
    ctx2d.stroke();

    ctx2d.textBaseline = "middle";
    ctx2d.textAlign = "left";
    ctx2d.font = `600 24px ${look.fontMono}`;
    ctx2d.fillStyle = look.inkMuted;
    ctx2d.fillText(
      label.toUpperCase(),
      px + 28,
      py + (fraction !== null ? 32 : 37),
    );

    ctx2d.textAlign = "right";
    ctx2d.font = `700 28px ${look.fontMono}`;
    ctx2d.fillStyle = toneColor;
    ctx2d.fillText(value, px + panelW - 28, py + (fraction !== null ? 32 : 37));

    if (fraction !== null) {
      const barX = px + 28;
      const barY = py + 64;
      const barW = panelW - 56;
      const barH = 12;
      roundRectPath(barX, barY, barW, barH, 6);
      ctx2d.fillStyle =
        look.mode === "dark"
          ? "rgba(255,255,255,0.12)"
          : "rgba(26,23,20,0.12)";
      ctx2d.fill();
      roundRectPath(
        barX,
        barY,
        Math.max(12, barW * clamp(fraction)),
        barH,
        6,
      );
      ctx2d.fillStyle = toneColor;
      ctx2d.fill();
    }

    ctx2d.restore();
  }

  function dispose() {
    renderer.dispose?.();
  }

  return {
    THREE: threeLib,
    look,
    width,
    height,
    outCanvas,
    glCanvas,
    ctx2d,
    renderer,
    scene,
    camera,
    backend,
    lights: { hemi, keyLight, rimLight, fillLight },
    applyCameraState,
    projectToScreen,
    projectToCanvas2D: projectToScreen,
    composite3D,
    drawTopScrim,
    drawHeadline,
    drawCornerDatum,
    drawProjectedCallout,
    drawGapBracket,
    drawBottomDatum,
    dispose,
  };
}

// Async convenience wrapper that loads "three" on demand when not passed explicitly.
export async function createHybridStageAsync(options = {}) {
  const threeLib =
    options.THREE || globalThis.THREE || (await import("three"));
  return createHybridStage({ ...options, THREE: threeLib });
}
