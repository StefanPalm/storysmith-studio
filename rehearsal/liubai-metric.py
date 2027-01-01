#!/usr/bin/env python3
"""Internal Liúbái (留白) Spatial Negative-Space QA Gate for StorySmith Studio.

100% local, zero-cloud computer-vision composition analyzer inspired by
Song-dynasty ink painting (Ma Yuan / Xia Gui "one-corner" composition) and
Japanese fukinsei (dynamic asymmetry). Distinguishes true unified breathing
space from boxed/fragmented card clutter that fools raw open-pixel ratios, and
guards against barren slides with thin text and no tonal focal anchor.

Metrics computed per frame:
  - openCanvasRatio             : Uncluttered breathing-field ratio (sweet spot 0.45-0.68)
  - largestContiguousVoidRatio  : Largest connected open breathing field after
                                  corridor opening (exposes fragmented box slivers)
  - voidFragmentationIndex      : 1 - largestContiguousVoid / openCanvas (0 = unified)
  - asymmetricTensionScore      : 0..1 score separating intentional off-center
                                  focal poise from dead-center symmetry or edge crush
  - liubaiScore                 : Composite 0..100 spatial breathing score
  - visualQuietGrade            : PASS | CROWDED | BARREN
  - verdict                     : PASS | WARN | FAIL
  - hints                       : Concrete spatial subtraction or anchoring advice

Progressive disclosure by default:
  - Backstage internal QA tool; prints a concise pass/warn/fail summary + compact
    machine-readable JSON verdict to stdout.
  - Visual negative-space maps and the offline HTML inspector are ONLY written
    when explicitly requested via `--atlas` (or `--mask-out` / `--mask-dir`).

Run with:
  npm run rehearsal:liubai -- --frame build/NAME/frame-01.png
  npm run rehearsal:liubai -- --dir build/NAME/frames --json build/NAME/liubai.json
  npm run rehearsal:liubai -- --frame build/NAME/frame-01.png --atlas build/NAME/liubai-atlas.html
  npm run rehearsal:liubai -- --self-test
"""

from __future__ import annotations

import argparse
import base64
import html as html_lib
import io
import json
import math
import re
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import (
    binary_dilation,
    binary_erosion,
    binary_opening,
    gaussian_filter,
    label,
    sobel,
)

# ---------------------------------------------------------------------------
# Colorimetry (exact D65 sRGB -> CIE L*a*b*, matching rehearsal/eye-physics.py)
# ---------------------------------------------------------------------------

SRGB_TO_XYZ = np.array(
    [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ],
    dtype=np.float64,
)
D65_WHITE_XYZ = np.array([0.95047, 1.00000, 1.08883], dtype=np.float64)

WORK_W = 480
WORK_H = 270


def srgb_to_linear(rgb: np.ndarray) -> np.ndarray:
    c = np.clip(rgb.astype(np.float64), 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def srgb_to_lab(rgb: np.ndarray) -> np.ndarray:
    lin = srgb_to_linear(rgb)
    xyz = lin @ SRGB_TO_XYZ.T
    xyz_n = xyz / D65_WHITE_XYZ
    eps = 216.0 / 24389.0
    kappa = 24389.0 / 27.0
    f = np.where(
        xyz_n > eps,
        np.cbrt(np.maximum(xyz_n, 0.0)),
        (kappa * xyz_n + 16.0) / 116.0,
    )
    L = 116.0 * f[..., 1] - 16.0
    a = 500.0 * (f[..., 0] - f[..., 1])
    b = 200.0 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], axis=-1)


def _disk_kernel(radius: int) -> np.ndarray:
    r = max(1, int(radius))
    yy, xx = np.ogrid[-r : r + 1, -r : r + 1]
    return (xx * xx + yy * yy) <= (r * r)


# ---------------------------------------------------------------------------
# Robust Smooth Background Surface Estimator (IRLS 2D Quadratic in CIE Lab)
# ---------------------------------------------------------------------------


def estimate_background_lab(lab: np.ndarray, iterations: int = 5) -> np.ndarray:
    """Fit a smooth 2D quadratic ground model to CIE Lab via IRLS redescending weights.

    Handles both dark cinema grounds (Obsidian/Sumi) and light archival paper
    grounds (Swiss/Editorial), including subtle vignettes and linear washes,
    without mistaking smooth lighting gradients for foreground clutter.
    """
    h, w, _ = lab.shape
    ys = np.linspace(-1.0, 1.0, h)
    xs = np.linspace(-1.0, 1.0, w)
    xx, yy = np.meshgrid(xs, ys)

    sy = slice(0, h, 4)
    sx = slice(0, w, 4)
    x_s = xx[sy, sx].ravel()
    y_s = yy[sy, sx].ravel()
    B_s = np.column_stack(
        [np.ones_like(x_s), x_s, y_s, x_s * x_s, x_s * y_s, y_s * y_s]
    )
    Y_s = lab[sy, sx].reshape(-1, 3)

    L_s = Y_s[:, 0]
    med_L = float(np.median(L_s))
    mad_L = max(1.5, float(np.median(np.abs(L_s - med_L))) * 1.4826)
    weights = 1.0 / (1.0 + ((L_s - med_L) / (2.0 * mad_L)) ** 2)

    rim = (np.abs(x_s) > 0.86) | (np.abs(y_s) > 0.86)
    weights = np.where(rim, weights * 1.25, weights)

    coeffs = np.zeros((6, 3), dtype=np.float64)
    for _ in range(iterations):
        W_sqrt = np.sqrt(np.clip(weights, 1e-4, 10.0))[:, None]
        Bw = B_s * W_sqrt
        Yw = Y_s * W_sqrt
        coeffs, *_ = np.linalg.lstsq(Bw, Yw, rcond=None)
        pred_s = B_s @ coeffs
        res = np.linalg.norm(Y_s - pred_s, axis=1)
        scale = max(1.2, float(np.percentile(res, 45)) * 1.35)
        u = res / (2.4 * scale)
        weights = np.where(u < 1.0, (1.0 - u * u) ** 2, 1e-4)

    B_full = np.stack(
        [np.ones_like(xx), xx, yy, xx * xx, xx * yy, yy * yy], axis=-1
    )
    return np.tensordot(B_full, coeffs, axes=([-1], [0]))


# ---------------------------------------------------------------------------
# Core Liúbái Spatial Analysis
# ---------------------------------------------------------------------------


def analyze_frame_array(rgb_u8: np.ndarray, source_name: str = "frame") -> dict[str, Any]:
    """Compute Liúbái spatial breathing, contiguous void, and asymmetric tension metrics."""
    orig_h, orig_w = rgb_u8.shape[:2]
    img = Image.fromarray(rgb_u8, mode="RGB")
    if (orig_w, orig_h) != (WORK_W, WORK_H):
        work_h = max(90, int(round(WORK_W * orig_h / max(orig_w, 1))))
        work_img = img.resize((WORK_W, work_h), Image.Resampling.LANCZOS)
    else:
        work_h = WORK_H
        work_img = img

    rgb = np.asarray(work_img, dtype=np.float64) / 255.0
    h, w, _ = rgb.shape
    lab = srgb_to_lab(rgb)

    # 1. Foreground departure from smooth background + local stroke/edge energy
    bg_lab = estimate_background_lab(lab)
    delta_e = np.linalg.norm(lab - bg_lab, axis=-1)

    L_smooth = gaussian_filter(lab[..., 0], sigma=0.7)
    gx = sobel(L_smooth, axis=1)
    gy = sobel(L_smooth, axis=0)
    edge_mag = np.hypot(gx, gy) / 4.0

    bg_noise_floor = float(np.percentile(delta_e, 35))
    de_thresh = max(4.2, min(8.5, bg_noise_floor * 2.2 + 2.8))
    edge_thresh = max(2.8, float(np.percentile(edge_mag, 45)) * 2.5 + 1.8)

    raw_ink = (delta_e > de_thresh) | (edge_mag > edge_thresh)

    clean_ink = binary_opening(raw_ink, structure=np.ones((2, 2), dtype=bool))
    halo_r = max(2, int(round(w * 0.008)))
    occupied_mask = binary_dilation(clean_ink, structure=_disk_kernel(halo_r))

    open_mask = ~occupied_mask
    open_canvas_ratio = float(np.mean(open_mask))
    raw_ink_ratio = float(np.mean(clean_ink))

    # 2. Contiguous Breathing Field (morphological corridor opening rejects thin box gutters)
    corridor_r = max(4, int(round(w * 0.017)))
    corridor_kernel = _disk_kernel(corridor_r)
    breathable_voids = binary_opening(open_mask, structure=corridor_kernel)

    labeled, num_features = label(breathable_voids)
    total_px = float(h * w)
    if num_features > 0:
        counts = np.bincount(labeled.ravel())[1:]
        largest_idx = int(np.argmax(counts)) + 1
        largest_void_mask = labeled == largest_idx
        largest_void_ratio = float(counts[largest_idx - 1]) / total_px
        significant_void_count = int(np.sum((counts / total_px) >= 0.02))
    else:
        largest_void_mask = np.zeros_like(open_mask, dtype=bool)
        largest_void_ratio = 0.0
        significant_void_count = 0

    fragmented_void_mask = open_mask & (~largest_void_mask)
    void_fragmentation = (
        max(0.0, min(1.0, 1.0 - (largest_void_ratio / open_canvas_ratio)))
        if open_canvas_ratio > 1e-6
        else 1.0
    )

    # 3. Visual Mass Distribution & Asymmetric Tension Score (Fukinsei / One-Corner Balance)
    mass_weight = np.where(occupied_mask, np.maximum(delta_e, edge_mag * 1.3) + 1.5, 0.0)
    total_mass = float(np.sum(mass_weight))

    yy, xx = np.meshgrid(
        np.linspace(0.0, 1.0, h), np.linspace(0.0, 1.0, w), indexing="ij"
    )

    if total_mass > 1e-6:
        cx = float(np.sum(xx * mass_weight) / total_mass)
        cy = float(np.sum(yy * mass_weight) / total_mass)
    else:
        cx, cy = 0.5, 0.5

    if np.any(largest_void_mask):
        vx = float(np.mean(xx[largest_void_mask]))
        vy = float(np.mean(yy[largest_void_mask]))
    else:
        vx, vy = 0.5, 0.5

    dx = cx - 0.5
    dy = cy - 0.5
    center_offset = float(math.hypot(dx, dy))

    flipped_mass = np.fliplr(mass_weight)
    denom = float(np.sum(np.maximum(mass_weight, flipped_mass)))
    lr_mirror_symmetry = (
        float(np.sum(np.minimum(mass_weight, flipped_mass)) / denom)
        if denom > 1e-6
        else 1.0
    )

    rim_mask = (xx < 0.05) | (xx > 0.95) | (yy < 0.05) | (yy > 0.95)
    edge_crowding_ratio = (
        float(np.sum(occupied_mask & rim_mask)) / max(1.0, float(np.sum(occupied_mask)))
        if np.any(occupied_mask)
        else 0.0
    )

    mass_void_sep = float(math.hypot(cx - vx, cy - vy))

    q_occ = [
        float(np.mean(occupied_mask[: h // 2, : w // 2])),
        float(np.mean(occupied_mask[: h // 2, w // 2 :])),
        float(np.mean(occupied_mask[h // 2 :, : w // 2])),
        float(np.mean(occupied_mask[h // 2 :, w // 2 :])),
    ]
    quadrants_crowded = int(sum(1 for q in q_occ if q > 0.42))
    quadrant_spread = float(np.std(q_occ))

    if center_offset < 0.14:
        offset_poise = max(0.0, min(1.0, (center_offset - 0.02) / 0.12))
    elif center_offset <= 0.28:
        offset_poise = 1.0
    else:
        offset_poise = max(0.0, 1.0 - (center_offset - 0.28) / 0.18)

    asym_break = max(0.0, min(1.0, (0.90 - lr_mirror_symmetry) / 0.55))

    if mass_void_sep < 0.28:
        dialogue_score = max(0.0, mass_void_sep / 0.28)
    elif mass_void_sep <= 0.55:
        dialogue_score = 1.0
    else:
        dialogue_score = max(0.2, 1.0 - (mass_void_sep - 0.55) / 0.35)

    edge_poise = max(0.0, 1.0 - max(0.0, edge_crowding_ratio - 0.04) / 0.16)
    anchor_presence = max(0.0, min(1.0, (1.0 - open_canvas_ratio) / 0.14))

    asymmetric_tension_score = float(
        anchor_presence
        * edge_poise
        * (0.40 * offset_poise + 0.32 * asym_break + 0.28 * dialogue_score)
    )

    # 4. Grade, Verdict & Composite Liúbái Score (0-100)
    # BARREN guard catches empty slides with thin text and no tonal focal anchor.
    if open_canvas_ratio > 0.86 or raw_ink_ratio < 0.015:
        grade = "BARREN"
    elif (
        open_canvas_ratio < 0.45
        or largest_void_ratio < 0.30
        or edge_crowding_ratio > 0.16
    ):
        grade = "CROWDED"
    else:
        grade = "PASS"

    if 0.45 <= open_canvas_ratio <= 0.68:
        open_score = 1.0
    elif open_canvas_ratio < 0.45:
        open_score = max(0.0, open_canvas_ratio / 0.45) ** 1.3
    else:
        open_score = max(0.0, 1.0 - (open_canvas_ratio - 0.68) / 0.24)

    void_score = anchor_presence * max(0.0, min(1.0, largest_void_ratio / 0.44))
    unity_score = anchor_presence * max(0.0, 1.0 - void_fragmentation * 1.15)

    liubai_score = round(
        100.0
        * (
            0.34 * open_score
            + 0.30 * void_score
            + 0.14 * unity_score
            + 0.22 * asymmetric_tension_score
        ),
        1,
    )

    if grade in ("CROWDED", "BARREN"):
        verdict = "FAIL"
    elif liubai_score < 70.0:
        verdict = "WARN"
    else:
        verdict = "PASS"

    # 5. Concrete Spatial Subtraction or Anchoring Hints
    hints: list[str] = []
    if grade == "BARREN":
        hints.append(
            f"BARREN frame ({open_canvas_ratio * 100:.1f}% open, {raw_ink_ratio * 100:.1f}% ink): "
            "thin text alone lacks a tonal focal anchor — add one grounded visual mass (target 32-55% occupied canvas)."
        )
    if open_canvas_ratio < 0.45:
        excess = (0.50 - open_canvas_ratio) * 100.0
        hints.append(
            f"Horror vacui detected ({open_canvas_ratio * 100:.1f}% open canvas, below 45% floor): "
            f"subtract ~{excess:.0f}% of secondary boxes, captions, or decorative cards to restore a 48-62% breathing field."
        )
    if open_canvas_ratio >= 0.42 and largest_void_ratio < 0.30:
        hints.append(
            f"Breathing space is fragmented into slivers (largest contiguous void {largest_void_ratio * 100:.1f}% vs. "
            f"{open_canvas_ratio * 100:.1f}% total open, fragmentation {void_fragmentation:.2f}): "
            "remove card borders/dividers and cluster elements into one asymmetric group so negative space merges."
        )
    if quadrants_crowded >= 3:
        hints.append(
            f"{quadrants_crowded}/4 canvas quadrants are heavily occupied ({[round(q * 100) for q in q_occ]}%): "
            "vacate at least two adjacent quadrants completely to create quiet scroll balance."
        )
    if edge_crowding_ratio > 0.10:
        hints.append(
            f"Outer bezel crowding ({edge_crowding_ratio * 100:.1f}% of occupied mass touches the outer 5% rim): "
            "strip footers, corner badges, or header chrome and restore >=6% outer air margin."
        )
    if grade != "BARREN" and center_offset < 0.065 and lr_mirror_symmetry > 0.72:
        hints.append(
            f"Dead-center symmetry (centroid ({cx:.2f}, {cy:.2f}), L/R mirror {lr_mirror_symmetry:.2f}): "
            "shift the primary focal anchor off-center (~34% or ~66% axis) so the eye enters a dynamic mass-void dialogue."
        )
    if grade == "PASS" and not hints:
        hints.append(
            f"Unified Liúbái breathing field achieved ({open_canvas_ratio * 100:.1f}% open, "
            f"{largest_void_ratio * 100:.1f}% contiguous void, asymmetric tension {asymmetric_tension_score:.2f})."
        )

    return {
        "id": Path(source_name).stem,
        "source": source_name,
        "width": int(orig_w),
        "height": int(orig_h),
        "openCanvasRatio": round(open_canvas_ratio, 4),
        "largestContiguousVoidRatio": round(largest_void_ratio, 4),
        "voidFragmentationIndex": round(void_fragmentation, 4),
        "significantVoidCount": significant_void_count,
        "asymmetricTensionScore": round(asymmetric_tension_score, 4),
        "liubaiScore": liubai_score,
        "visualQuietGrade": grade,
        "verdict": verdict,
        "telemetry": {
            "rawInkRatio": round(raw_ink_ratio, 4),
            "massCentroid": [round(cx, 4), round(cy, 4)],
            "voidCentroid": [round(vx, 4), round(vy, 4)],
            "centerOffset": round(center_offset, 4),
            "leftRightMirrorSymmetry": round(lr_mirror_symmetry, 4),
            "massVoidSeparation": round(mass_void_sep, 4),
            "edgeCrowdingRatio": round(edge_crowding_ratio, 4),
            "quadrantOccupancy": [round(q, 4) for q in q_occ],
            "quadrantsCrowded": quadrants_crowded,
            "quadrantSpread": round(quadrant_spread, 4),
            "adaptiveDeltaEThresh": round(de_thresh, 2),
        },
        "hints": hints,
        "_masks": {
            "work_rgb": np.asarray(work_img, dtype=np.uint8),
            "occupied": occupied_mask,
            "largest_void": largest_void_mask,
            "fragmented_void": fragmented_void_mask,
        },
    }


def render_void_mask_image(
    result: dict[str, Any], out_size: tuple[int, int] = (960, 540)
) -> Image.Image:
    """Render an opt-in Liúbái negative-space & mass-void vector overlay."""
    masks = result["_masks"]
    base = masks["work_rgb"].astype(np.float64)
    occupied = masks["occupied"]
    largest = masks["largest_void"]
    frag = masks["fragmented_void"]

    gray = 0.299 * base[..., 0] + 0.587 * base[..., 1] + 0.114 * base[..., 2]
    vis = np.stack([gray, gray, gray], axis=-1) * 0.52 + base * 0.48

    celadon = np.array([62.0, 210.0, 178.0])
    vis[largest] = vis[largest] * 0.55 + celadon * 0.45

    amber = np.array([235.0, 152.0, 62.0])
    vis[frag] = vis[frag] * 0.65 + amber * 0.35

    occ_edge = occupied ^ binary_erosion(occupied, structure=np.ones((3, 3), dtype=bool))
    vis[occ_edge] = np.array([244.0, 96.0, 114.0])

    void_edge = largest ^ binary_erosion(largest, structure=np.ones((3, 3), dtype=bool))
    vis[void_edge] = np.array([120.0, 245.0, 218.0])

    img = Image.fromarray(np.clip(vis, 0, 255).astype(np.uint8), mode="RGB")
    img = img.resize(out_size, Image.Resampling.LANCZOS)
    draw = ImageDraw.Draw(img)

    ow, oh = out_size
    cx, cy = result["telemetry"]["massCentroid"]
    vx, vy = result["telemetry"]["voidCentroid"]
    mx, my = int(cx * ow), int(cy * oh)
    vpx, vpy = int(vx * ow), int(vy * oh)

    for frac in (1 / 3, 2 / 3):
        gx = int(ow * frac)
        gy = int(oh * frac)
        draw.line([(gx, 0), (gx, oh)], fill=(255, 255, 255), width=1)
        draw.line([(0, gy), (ow, gy)], fill=(255, 255, 255), width=1)

    draw.line([(mx, my), (vpx, vpy)], fill=(250, 232, 165), width=2)

    r = 9
    draw.ellipse(
        [(mx - r, my - r), (mx + r, my + r)],
        fill=(244, 96, 114),
        outline=(255, 255, 255),
        width=2,
    )
    draw.text((mx + 13, my - 7), "MASS", fill=(255, 235, 238))

    draw.ellipse(
        [(vpx - r, vpy - r), (vpx + r, vpy + r)],
        fill=(62, 210, 178),
        outline=(14, 24, 26),
        width=2,
    )
    draw.text((vpx + 13, vpy - 7), "LIUBAI VOID", fill=(195, 255, 240))

    grade = result["visualQuietGrade"]
    badge_bg = (
        (16, 48, 42)
        if grade == "PASS"
        else ((68, 22, 28) if grade == "CROWDED" else (55, 45, 20))
    )
    badge_txt = (
        f"{grade}  |  Open {result['openCanvasRatio'] * 100:.1f}%  ·  "
        f"Contiguous Void {result['largestContiguousVoidRatio'] * 100:.1f}%  ·  "
        f"Asym {result['asymmetricTensionScore']:.2f}  ·  Score {result['liubaiScore']:.0f}/100"
    )
    draw.rectangle(
        [(12, 12), (min(ow - 12, 12 + len(badge_txt) * 7 + 18), 38)],
        fill=badge_bg,
        outline=(180, 215, 210),
    )
    draw.text((22, 20), badge_txt, fill=(242, 248, 246))

    return img


def _encode_image_data_uri(img: Image.Image, max_w: int = 960) -> str:
    im = img.convert("RGB")
    if im.width > max_w:
        new_h = max(1, round(im.height * (max_w / im.width)))
        im = im.resize((max_w, new_h), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def render_liubai_atlas_html(
    report: dict[str, Any],
    atlas_images_by_id: dict[str, dict[str, str]],
) -> str:
    """Emit an opt-in 100% offline HTML Liúbái negative-space inspector (0 external URLs)."""
    safe_title = html_lib.escape(str(report.get("label") or "StorySmith Liúbái Spatial Gate"))
    frames_payload = []
    for idx, f in enumerate(report["frames"]):
        fid = str(f.get("id") or f"frame-{idx + 1:02d}")
        frames_payload.append(
            {
                "index": idx + 1,
                "id": fid,
                "name": Path(str(f.get("source") or fid)).name,
                "visualQuietGrade": f["visualQuietGrade"],
                "verdict": f["verdict"],
                "liubaiScore": f["liubaiScore"],
                "openCanvasRatio": f["openCanvasRatio"],
                "largestContiguousVoidRatio": f["largestContiguousVoidRatio"],
                "voidFragmentationIndex": f["voidFragmentationIndex"],
                "asymmetricTensionScore": f["asymmetricTensionScore"],
                "hints": f["hints"],
                "images": atlas_images_by_id.get(fid, {}),
            }
        )

    data_json = json.dumps(
        {"summary": report["summary"], "frames": frames_payload}
    ).replace("</", "<\\/")

    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{safe_title} — Internal Liúbái Negative-Space Atlas</title>
<style>
  :root {{
    --bg: #090B10; --surface: #121723; --surface-2: #192031; --ink: #F5F7FA;
    --muted: #A6B4C8; --line: rgba(255,255,255,0.12); --accent: #3ED2B2;
    --ok: #34D399; --warn: #FBBF24; --fail: #FB7185;
    --sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
    --mono: "SF Mono", Menlo, Consolas, ui-monospace, monospace;
  }}
  * {{ box-sizing: border-box; }}
  body {{ margin: 0; background: var(--bg); color: var(--ink); font-family: var(--sans); }}
  .wrap {{ max-width: 1400px; margin: 0 auto; padding: 24px 28px 44px; }}
  header {{ display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; border-bottom: 1px solid var(--line); padding-bottom: 16px; margin-bottom: 18px; flex-wrap: wrap; }}
  .kicker {{ font-family: var(--mono); font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--accent); }}
  h1 {{ margin: 4px 0 0; font-size: 22px; }}
  .strip {{ display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }}
  .fbtn {{ background: var(--surface); border: 1px solid var(--line); color: var(--ink); border-radius: 8px; padding: 8px 12px; cursor: pointer; font-family: var(--mono); font-size: 12px; }}
  .fbtn.active {{ border-color: var(--accent); background: var(--surface-2); }}
  .grid {{ display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(320px, 1fr); gap: 18px; align-items: start; }}
  @media (max-width: 980px) {{ .grid {{ grid-template-columns: 1fr; }} }}
  .card {{ background: var(--surface); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }}
  .toolbar {{ display: flex; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--line); }}
  .mbtn {{ background: transparent; border: 1px solid var(--line); color: var(--muted); padding: 6px 12px; border-radius: 6px; cursor: pointer; font-family: var(--mono); font-size: 12px; }}
  .mbtn.active {{ background: var(--accent); color: #05201A; border-color: var(--accent); font-weight: 700; }}
  .stage {{ background: #05070B; aspect-ratio: 16/9; width: 100%; }}
  .stage img {{ width: 100%; height: 100%; object-fit: contain; display: block; }}
  .pad {{ padding: 16px; }}
  .pill {{ display: inline-block; padding: 2px 8px; border-radius: 999px; font-family: var(--mono); font-size: 11px; font-weight: 700; }}
  .PASS {{ background: rgba(52,211,153,0.16); color: var(--ok); }}
  .CROWDED, .FAIL {{ background: rgba(251,113,133,0.16); color: var(--fail); }}
  .BARREN, .WARN {{ background: rgba(251,191,36,0.16); color: var(--warn); }}
  table {{ width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 10px; }}
  td {{ padding: 7px 4px; border-bottom: 1px solid var(--line); }}
  td.num {{ font-family: var(--mono); text-align: right; }}
  ul {{ margin: 10px 0 0; padding-left: 18px; color: var(--muted); font-size: 13px; }}
  li {{ margin-bottom: 6px; }}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <div class="kicker">StorySmith Studio · Internal Backstage QA · Liúbái Negative-Space Gate</div>
      <h1>{safe_title}</h1>
    </div>
    <div id="hdr-summary" style="font-family:var(--mono);font-size:13px;color:var(--muted);"></div>
  </header>
  <div class="strip" id="strip"></div>
  <div class="grid">
    <section class="card">
      <div class="toolbar">
        <button class="mbtn active" data-mode="void">Liúbái Void Map</button>
        <button class="mbtn" data-mode="orig">Original Frame</button>
      </div>
      <div class="stage"><img id="stage-img" alt="Liúbái void diagnostic view" /></div>
    </section>
    <aside class="card pad">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong id="frame-name" style="font-family:var(--mono);font-size:13px;"></strong>
        <span id="frame-grade" class="pill"></span>
      </div>
      <table id="metrics-tbl"></table>
      <h3 style="font-family:var(--mono);font-size:11px;text-transform:uppercase;color:var(--muted);margin:14px 0 6px;">Spatial Guidance</h3>
      <ul id="hints-list"></ul>
    </aside>
  </div>
</div>
<script id="liubai-data" type="application/json">{data_json}</script>
<script>
(() => {{
  const DATA = JSON.parse(document.getElementById("liubai-data").textContent);
  let idx = 0, mode = "void";
  const s = DATA.summary;
  document.getElementById("hdr-summary").textContent =
    `${{s.verdict}} · ${{s.passCount}}/${{s.frameCount}} PASS · Mean Contiguous Void ${{(s.meanLargestContiguousVoidRatio*100).toFixed(1)}}% · Score ${{s.meanLiubaiScore}}/100`;
  const strip = document.getElementById("strip");
  DATA.frames.forEach((f, i) => {{
    const b = document.createElement("button");
    b.className = "fbtn" + (i === 0 ? " active" : "");
    b.textContent = `${{f.name}} [${{f.visualQuietGrade}}]`;
    b.onclick = () => {{ idx = i; render(); }};
    strip.appendChild(b);
  }});
  const mbtns = Array.from(document.querySelectorAll(".mbtn"));
  mbtns.forEach((b) => b.onclick = () => {{ mode = b.dataset.mode; render(); }});
  function render() {{
    const f = DATA.frames[idx];
    Array.from(strip.children).forEach((el, i) => el.classList.toggle("active", i === idx));
    mbtns.forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    document.getElementById("stage-img").src = f.images[mode] || f.images.void || "";
    document.getElementById("frame-name").textContent = f.name;
    const g = document.getElementById("frame-grade");
    g.textContent = `${{f.visualQuietGrade}} (${{f.liubaiScore}}/100)`;
    g.className = "pill " + f.visualQuietGrade;
    const rows = [
      ["Open Canvas Ratio", (f.openCanvasRatio * 100).toFixed(1) + "% (sweet 45-68%)"],
      ["Largest Contiguous Void", (f.largestContiguousVoidRatio * 100).toFixed(1) + "% (>=30%)"],
      ["Void Fragmentation", f.voidFragmentationIndex.toFixed(2) + " (0=unified)"],
      ["Asymmetric Tension", f.asymmetricTensionScore.toFixed(2) + " (0..1)"],
    ];
    const tbl = document.getElementById("metrics-tbl");
    tbl.textContent = "";
    rows.forEach(([k, val]) => {{
      const tr = document.createElement("tr");
      const td1 = document.createElement("td"); td1.textContent = k;
      const td2 = document.createElement("td"); td2.className = "num"; td2.textContent = val;
      tr.appendChild(td1); tr.appendChild(td2); tbl.appendChild(tr);
    }});
    const ul = document.getElementById("hints-list");
    ul.textContent = "";
    f.hints.forEach((h) => {{
      const li = document.createElement("li"); li.textContent = h; ul.appendChild(li);
    }});
  }}
  render();
}})();
</script>
</body>
</html>
"""


def strip_private(result: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in result.items() if not k.startswith("_")}


def analyze_image_file(
    path: Path,
    *,
    mask_out: Path | None = None,
    include_atlas_images: bool = False,
) -> dict[str, Any]:
    img = Image.open(path).convert("RGB")
    res = analyze_frame_array(np.asarray(img, dtype=np.uint8), source_name=str(path))
    void_img: Image.Image | None = None
    if mask_out is not None or include_atlas_images:
        void_img = render_void_mask_image(res)
    if mask_out is not None and void_img is not None:
        mask_out.parent.mkdir(parents=True, exist_ok=True)
        void_img.save(mask_out)
        res["maskOut"] = str(mask_out)

    clean = strip_private(res)
    if include_atlas_images and void_img is not None:
        clean["_atlas_images"] = {
            "orig": _encode_image_data_uri(img, max_w=960),
            "void": _encode_image_data_uri(void_img, max_w=960),
        }
    return clean


def summarize_results(frames: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(frames)
    pass_count = sum(1 for f in frames if f["visualQuietGrade"] == "PASS")
    crowded_count = sum(1 for f in frames if f["visualQuietGrade"] == "CROWDED")
    barren_count = sum(1 for f in frames if f["visualQuietGrade"] == "BARREN")
    warn_count = sum(1 for f in frames if f["verdict"] == "WARN")
    fail_count = sum(1 for f in frames if f["verdict"] == "FAIL")
    verdict = "FAIL" if fail_count > 0 else ("WARN" if warn_count > 0 else "PASS")

    return {
        "gate": "liubai",
        "verdict": verdict,
        "allPassed": fail_count == 0 and warn_count == 0,
        "frameCount": n,
        "passCount": pass_count,
        "warnCount": warn_count,
        "failCount": fail_count,
        "crowdedCount": crowded_count,
        "barrenCount": barren_count,
        "meanOpenCanvasRatio": round(float(np.mean([f["openCanvasRatio"] for f in frames])), 4) if n else 0.0,
        "meanLargestContiguousVoidRatio": round(
            float(np.mean([f["largestContiguousVoidRatio"] for f in frames])), 4
        )
        if n
        else 0.0,
        "meanAsymmetricTensionScore": round(
            float(np.mean([f["asymmetricTensionScore"] for f in frames])), 4
        )
        if n
        else 0.0,
        "meanLiubaiScore": round(float(np.mean([f["liubaiScore"] for f in frames])), 1) if n else 0.0,
    }


def format_terminal_summary(report: dict[str, Any], *, verbose: bool = False) -> str:
    """Progressive-disclosure summary: quiet 1-line pass, targeted diagnostics on fail/warn."""
    s = report["summary"]
    label = report.get("label") or "frames"
    lines: list[str] = []

    header = (
        f"[liubai-metric] {s['verdict']} ({s['passCount']}/{s['frameCount']} pass"
        + (f", {s['crowdedCount']} crowded" if s["crowdedCount"] else "")
        + (f", {s['barrenCount']} barren" if s["barrenCount"] else "")
        + f") · {label} | score {s['meanLiubaiScore']}/100 · "
        f"open {s['meanOpenCanvasRatio'] * 100:.1f}% · "
        f"void {s['meanLargestContiguousVoidRatio'] * 100:.1f}% · "
        f"asym {s['meanAsymmetricTensionScore']:.2f}"
    )
    lines.append(header)

    for f in report["frames"]:
        if not verbose and f["verdict"] == "PASS":
            continue
        name = Path(str(f.get("source") or f.get("id"))).name
        lines.append(
            f"  - {name}: {f['visualQuietGrade']} ({f['liubaiScore']}/100) | "
            f"open={f['openCanvasRatio'] * 100:.1f}% · "
            f"void={f['largestContiguousVoidRatio'] * 100:.1f}% · "
            f"frag={f['voidFragmentationIndex']:.2f} · "
            f"asym={f['asymmetricTensionScore']:.2f}"
        )
        for hint in f.get("hints", []):
            lines.append(f"      -> {hint}")

    compact_verdict = {
        "gate": s["gate"],
        "verdict": s["verdict"],
        "allPassed": s["allPassed"],
        "frameCount": s["frameCount"],
        "passCount": s["passCount"],
        "crowdedCount": s["crowdedCount"],
        "barrenCount": s["barrenCount"],
        "meanLargestContiguousVoidRatio": s["meanLargestContiguousVoidRatio"],
        "meanLiubaiScore": s["meanLiubaiScore"],
    }
    lines.append(json.dumps(compact_verdict))
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Deterministic Self-Test Suite (6 canonical composition archetypes)
# ---------------------------------------------------------------------------


def _make_synthetic_archetypes() -> dict[str, np.ndarray]:
    w, h = 960, 540
    archetypes: dict[str, np.ndarray] = {}

    # 1. Song-dynasty Liúbái: warm ink-wash gradient, asymmetric left-lower focal column +
    #    sculptural tonal anchor, leaving a unified ~58% contiguous breathing void on upper-right.
    yy, xx = np.meshgrid(np.linspace(0, 1, h), np.linspace(0, 1, w), indexing="ij")
    bg = np.stack(
        [
            242 - 14 * yy - 6 * xx,
            238 - 13 * yy - 5 * xx,
            228 - 12 * yy - 4 * xx,
        ],
        axis=-1,
    ).astype(np.uint8)
    img1 = Image.fromarray(bg, mode="RGB")
    d1 = ImageDraw.Draw(img1)
    d1.rectangle([(64, 96), (510, 162)], fill=(26, 28, 32))
    d1.rectangle([(64, 180), (460, 218)], fill=(45, 48, 54))
    d1.rectangle([(64, 236), (412, 266)], fill=(72, 76, 84))
    d1.rectangle([(64, 288), (560, 472)], fill=(38, 44, 52))
    d1.rectangle([(528, 96), (560, 128)], fill=(184, 56, 46))
    archetypes["song_liubai"] = np.asarray(img1, dtype=np.uint8)

    # 2. Horror Vacui Modern Dashboard: header bar, 4 heavy cards, footer bar
    img2 = Image.new("RGB", (w, h), (16, 20, 28))
    d2 = ImageDraw.Draw(img2)
    d2.rectangle([(0, 0), (w, 64)], fill=(32, 42, 60))
    d2.rectangle([(0, h - 52), (w, h)], fill=(30, 38, 54))
    for bx, by in [(24, 82), (492, 82), (24, 288), (492, 288)]:
        d2.rectangle(
            [(bx, by), (bx + 444, by + 184)],
            fill=(36, 46, 66),
            outline=(90, 120, 165),
            width=2,
        )
        for line in range(4):
            d2.rectangle(
                [(bx + 20, by + 24 + line * 36), (bx + 410, by + 44 + line * 36)],
                fill=(190, 205, 225),
            )
    archetypes["horror_vacui"] = np.asarray(img2, dtype=np.uint8)

    # 3. Fragmented Grid: >50% raw open canvas, yet shattered into narrow corridors by
    #    boxed card dividers so largestContiguousVoidRatio stays < 30% -> CROWDED.
    img3 = Image.new("RGB", (w, h), (20, 24, 30))
    d3 = ImageDraw.Draw(img3)
    for row in range(3):
        for col in range(4):
            x0 = 32 + col * 232
            y0 = 28 + row * 170
            d3.rectangle([(x0, y0), (x0 + 180, y0 + 124)], outline=(140, 165, 198), width=3)
            d3.rectangle([(x0 + 18, y0 + 18), (x0 + 128, y0 + 36)], fill=(120, 145, 178))
    archetypes["fragmented_grid"] = np.asarray(img3, dtype=np.uint8)

    # 4. Barren Void: nearly empty slide with one tiny isolated mark
    img4 = Image.new("RGB", (w, h), (15, 18, 24))
    d4 = ImageDraw.Draw(img4)
    d4.rectangle([(460, 260), (500, 280)], fill=(220, 225, 232))
    archetypes["barren_void"] = np.asarray(img4, dtype=np.uint8)

    # 5. Barren Thin-Text Slide: empty dark canvas with thin hairline typography and NO tonal anchor
    img5 = Image.new("RGB", (w, h), (16, 19, 25))
    d5 = ImageDraw.Draw(img5)
    # Thin single-line serif-like text strokes (~4px tall) floating in huge empty void (>86% open)
    for tx in range(210, 740, 26):
        d5.rectangle([(tx, 262), (tx + 12, 268)], fill=(230, 228, 222))
    archetypes["barren_thin_text"] = np.asarray(img5, dtype=np.uint8)

    # 6. Dead-Center Symmetric PowerPoint: decent open ratio (~58%) but rigid bilateral symmetry
    img6 = Image.new("RGB", (w, h), (242, 239, 233))
    d6 = ImageDraw.Draw(img6)
    d6.rectangle([(240, 140), (720, 400)], fill=(38, 44, 54))
    archetypes["centered_symmetry"] = np.asarray(img6, dtype=np.uint8)

    return archetypes


def run_self_test() -> int:
    archetypes = _make_synthetic_archetypes()
    raw_results = {name: analyze_frame_array(arr, name) for name, arr in archetypes.items()}
    results = {name: strip_private(r) for name, r in raw_results.items()}

    checks = [
        ("song_liubai passes visualQuietGrade", results["song_liubai"]["visualQuietGrade"] == "PASS"),
        (
            "song_liubai openCanvasRatio in [0.45, 0.68]",
            0.45 <= results["song_liubai"]["openCanvasRatio"] <= 0.68,
        ),
        (
            "song_liubai largestContiguousVoidRatio >= 0.45",
            results["song_liubai"]["largestContiguousVoidRatio"] >= 0.45,
        ),
        (
            "song_liubai beats centered_symmetry on asymmetricTensionScore",
            results["song_liubai"]["asymmetricTensionScore"]
            > results["centered_symmetry"]["asymmetricTensionScore"] + 0.30,
        ),
        ("horror_vacui graded CROWDED", results["horror_vacui"]["visualQuietGrade"] == "CROWDED"),
        (
            "fragmented_grid has >=45% open yet <30% contiguous void -> CROWDED",
            results["fragmented_grid"]["openCanvasRatio"] >= 0.45
            and results["fragmented_grid"]["largestContiguousVoidRatio"] < 0.30
            and results["fragmented_grid"]["visualQuietGrade"] == "CROWDED",
        ),
        (
            "barren_void graded BARREN with low score",
            results["barren_void"]["visualQuietGrade"] == "BARREN"
            and results["barren_void"]["liubaiScore"] < 15.0,
        ),
        (
            "barren_thin_text (no tonal focal anchor) graded BARREN",
            results["barren_thin_text"]["visualQuietGrade"] == "BARREN"
            and results["barren_thin_text"]["verdict"] == "FAIL",
        ),
    ]

    # Verify offline atlas HTML has 0 external URLs
    sample_void = render_void_mask_image(raw_results["song_liubai"], out_size=(480, 270))
    sample_report = {
        "label": "self-test",
        "summary": summarize_results([results["song_liubai"]]),
        "frames": [results["song_liubai"]],
    }
    atlas_html = render_liubai_atlas_html(
        sample_report,
        {"song_liubai": {"void": _encode_image_data_uri(sample_void, max_w=320)}},
    )
    checks.append(
        (
            "offline atlas HTML has zero external URLs",
            not re.search(r"https?://", atlas_html, re.IGNORECASE),
        )
    )

    failed = [lbl for lbl, ok in checks if not ok]
    for name, r in results.items():
        print(
            f"  {name:18s}  grade={r['visualQuietGrade']:7s}  "
            f"open={r['openCanvasRatio'] * 100:5.1f}%  "
            f"void={r['largestContiguousVoidRatio'] * 100:5.1f}%  "
            f"frag={r['voidFragmentationIndex']:.2f}  "
            f"asym={r['asymmetricTensionScore']:.2f}  "
            f"score={r['liubaiScore']:5.1f}"
        )

    if failed:
        print("FAILED CHECKS:", failed, file=sys.stderr)
        return 1

    print(f"liubai-metric.py --self-test PASSED ({len(checks)}/{len(checks)} assertions)")
    return 0


# ---------------------------------------------------------------------------
# CLI Entrypoint
# ---------------------------------------------------------------------------


def _collect_targets(args: argparse.Namespace) -> list[Path]:
    targets: list[Path] = []
    if args.frame:
        targets.append(args.frame)
    if args.frames:
        targets.extend(args.frames)
    if args.dir:
        for ext in ("*.png", "*.jpg", "*.jpeg", "*.webp"):
            targets.extend(sorted(args.dir.glob(ext)))
    if args.manifest:
        mp = args.manifest
        manifest = json.loads(mp.read_text(encoding="utf-8"))
        beats = manifest["beats"] if isinstance(manifest, dict) else manifest
        base_dir = args.frames_dir if args.frames_dir else mp.parent
        for beat in beats:
            fp = Path(beat["frame"])
            if not fp.is_absolute():
                cand = base_dir / fp
                fp = cand if cand.exists() else (mp.parent / fp)
            targets.append(fp)
    return targets


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="liubai-metric.py",
        description=(
            "Internal Liúbái (留白) Spatial Emptiness, Contiguous Breathing-Field "
            "& BARREN Guard QA Gate for StorySmith Studio. Prints a concise summary "
            "+ JSON verdict by default; writes visual void maps only when --atlas "
            "(or --mask-out/--mask-dir) is passed."
        ),
    )
    p.add_argument("--frame", type=Path, help="Analyze a single PNG/JPG/WEBP frame")
    p.add_argument("--frames", nargs="+", type=Path, help="Analyze multiple frame files")
    p.add_argument("--dir", type=Path, help="Analyze all PNG/JPG/WEBP images inside a directory")
    p.add_argument("--manifest", type=Path, help="Analyze frame paths from a beats manifest JSON")
    p.add_argument("--frames-dir", type=Path, help="Optional base dir for relative paths in --manifest")
    p.add_argument(
        "--atlas",
        type=Path,
        default=None,
        help="Opt-in: emit self-contained offline HTML Liúbái negative-space inspector (0 external URLs)",
    )
    p.add_argument(
        "--mask-out",
        type=Path,
        default=None,
        help="Opt-in: write Liúbái void-mask overlay PNG (single --frame)",
    )
    p.add_argument(
        "--mask-dir",
        type=Path,
        default=None,
        help="Opt-in: write Liúbái void-mask PNGs for batch runs",
    )
    p.add_argument(
        "--json",
        "--out-json",
        dest="json_out",
        nargs="?",
        const="-",
        default=None,
        help="Write full machine-readable JSON verdict to path (or '-' / flag alone for stdout)",
    )
    p.add_argument(
        "--verbose",
        action="store_true",
        help="Print per-frame metrics even for PASS frames",
    )
    p.add_argument(
        "--strict",
        action="store_true",
        help="Exit with status code 2 when any frame is CROWDED or BARREN",
    )
    p.add_argument(
        "--self-test",
        action="store_true",
        help="Run built-in deterministic verification suite",
    )
    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.self_test:
        return run_self_test()

    targets = _collect_targets(args)
    if not targets:
        parser.print_help()
        return 1

    include_atlas = bool(args.atlas)
    raw_reports: list[dict[str, Any]] = []
    for fp in targets:
        mask_path = None
        if args.mask_out and len(targets) == 1:
            mask_path = args.mask_out
        elif args.mask_dir:
            mask_path = args.mask_dir / f"{fp.stem}-liubai-mask.png"
        raw_reports.append(
            analyze_image_file(
                fp, mask_out=mask_path, include_atlas_images=include_atlas
            )
        )

    atlas_images_by_id: dict[str, dict[str, str]] = {}
    frames_out: list[dict[str, Any]] = []
    for r in raw_reports:
        imgs = r.pop("_atlas_images", None)
        if imgs is not None:
            atlas_images_by_id[str(r["id"])] = imgs
        frames_out.append(r)

    label_name = (
        args.manifest.stem
        if args.manifest
        else (args.dir.name if args.dir else targets[0].name)
    )
    report = {
        "gate": "liubai",
        "label": label_name,
        "summary": summarize_results(frames_out),
        "frames": frames_out,
    }

    if args.atlas:
        args.atlas.parent.mkdir(parents=True, exist_ok=True)
        args.atlas.write_text(
            render_liubai_atlas_html(report, atlas_images_by_id), encoding="utf-8"
        )

    if args.json_out == "-":
        print(json.dumps(report, indent=2))
    else:
        if args.json_out:
            out_p = Path(args.json_out)
            out_p.parent.mkdir(parents=True, exist_ok=True)
            out_p.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(format_terminal_summary(report, verbose=args.verbose))

    if args.strict and report["summary"]["failCount"] > 0:
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
