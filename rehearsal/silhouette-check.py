#!/usr/bin/env python3
"""Internal Disney Silhouette Staging QA Gate for StorySmith Studio.

100% local, zero-cloud computer-vision composition check that strips away color,
typography details, and copy so composition problems stand out immediately in
pure 2-value black-and-white silhouette space:
  - 2.5% perimeter-ring canvas ground detection + 2D quadratic surface fit
    (robust to gradients, glows, and dark/light Look Kits; resists >50% card takeover)
  - rx=2, ry=1 kerning coalescing at 320x180 so letters in a word/line stay unified
    while gutters between competing cards remain distinct
  - Clutter & fragmentation audit (inkCoveragePct, largestConnectedHeroRatio,
    fragmentationCount, edgeMarginBreath)
  - Merged / overlapping foreground blob detection (catches colliding shapes/cards
    fused into a sprawling tangled silhouette)
  - Trapped low-luminance text inside saturated fills (catches dark labels embedded
    inside crimson/cobalt fills that merge into solid ink and fail on projectors)

Progressive disclosure by default:
  - Backstage internal QA tool; prints a concise pass/warn/fail summary + compact
    machine-readable JSON verdict to stdout.
  - Pure B&W silhouette diagnostic plates and the offline HTML inspector are ONLY
    written when explicitly requested via `--save-silhouettes` or `--atlas`.

Run with:
  npm run rehearsal:silhouette -- --frame build/NAME/frame-01.png
  npm run rehearsal:silhouette -- --dir build/NAME/frames --json build/NAME/silhouette.json
  npm run rehearsal:silhouette -- --frame build/NAME/frame-01.png --save-silhouettes build/NAME/plates --atlas build/NAME/silhouette-atlas.html
  npm run rehearsal:silhouette -- --self-test
"""

from __future__ import annotations

import argparse
import base64
import html as html_lib
import io
import json
import re
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_closing, binary_erosion, binary_fill_holes, label

# Calibrated Silhouette Staging thresholds (16:9 presentation & story frames)
THRESHOLDS = {
    "ink_min_pct": 10.0,
    "ink_sweet_min_pct": 12.0,
    "ink_sweet_max_pct": 34.0,
    "ink_max_pct": 40.0,
    "hero_ratio_pass": 0.36,
    "hero_ratio_warn": 0.28,
    "frag_pass_max": 8,
    "frag_warn_max": 12,
    "edge_breath_pass": 0.96,
    "edge_breath_warn": 0.90,
    "max_single_blob_canvas_pct": 36.0,
    "overlap_bbox_cov_pct": 50.0,
    "overlap_solidity_floor": 0.44,
    "trapped_text_wcag_floor": 4.5,
}

# Pure 2-value black-and-white Silhouette Plate palette
PLATE_INK_RGB = (0, 0, 0)
PLATE_CANVAS_RGB = (255, 255, 255)


def _srgb_u8_to_luminance(rgb_u8: np.ndarray) -> np.ndarray:
    """Compute WCAG 2.1 / BT.709 relative luminance Y from uint8 sRGB."""
    c = np.clip(rgb_u8.astype(np.float64) / 255.0, 0.0, 1.0)
    lin = np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))
    return 0.2126729 * lin[..., 0] + 0.7151522 * lin[..., 1] + 0.0721750 * lin[..., 2]


def _wcag_ratio(l1: float, l2: float) -> float:
    hi = max(l1, l2)
    lo = min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def _fit_background_surface(rgb: np.ndarray) -> tuple[np.ndarray, float]:
    """Estimate smooth 2D quadratic background canvas field robust to gradients & glows.

    Anchors the dominant canvas color mode on the outer 2.5% perimeter ring so heavy
    multi-box card templates (>50% filled cards) cannot hijack background detection,
    then fits a degree-2 polynomial surface across matching canvas pixels via least squares.
    """
    h, w, _ = rgb.shape
    flat = rgb.reshape(-1, 3)

    bh = max(3, int(round(h * 0.025)))
    bw = max(3, int(round(w * 0.025)))
    border_mask = np.zeros((h, w), dtype=bool)
    border_mask[:bh, :] = True
    border_mask[-bh:, :] = True
    border_mask[:, :bw] = True
    border_mask[:, -bw:] = True
    border_px = rgb[border_mask]

    qb = (border_px // 16).astype(np.int32)
    keys_b = qb[:, 0] * 256 + qb[:, 1] * 16 + qb[:, 2]
    mode_key = int(np.argmax(np.bincount(keys_b, minlength=4096)))
    mode_rgb = np.array(
        [
            (mode_key // 256) * 16 + 8,
            ((mode_key // 16) % 16) * 16 + 8,
            (mode_key % 16) * 16 + 8,
        ],
        dtype=np.float64,
    )

    dist_mode = np.linalg.norm(flat.astype(np.float64) - mode_rgb, axis=1)
    bg_seed = dist_mode < 22.0
    if int(np.sum(bg_seed)) < int(0.08 * len(flat)):
        bg_seed = border_mask.reshape(-1)

    ys = np.linspace(-1.0, 1.0, h, dtype=np.float64)
    xs = np.linspace(-1.0, 1.0, w, dtype=np.float64)
    xx, yy = np.meshgrid(xs, ys)
    X_all = np.column_stack(
        [
            np.ones(h * w, dtype=np.float64),
            xx.ravel(),
            yy.ravel(),
            (xx * xx).ravel(),
            (xx * yy).ravel(),
            (yy * yy).ravel(),
        ]
    )

    idx = np.flatnonzero(bg_seed)
    step = max(1, len(idx) // 4000)
    idx_sub = idx[::step]
    X_sub = X_all[idx_sub]
    Y_sub = flat[idx_sub].astype(np.float64)
    coeffs, _, _, _ = np.linalg.lstsq(X_sub, Y_sub, rcond=None)
    bg_field = np.clip((X_all @ coeffs).reshape(h, w, 3), 0.0, 255.0)

    residuals = np.linalg.norm(
        flat[idx_sub].astype(np.float64) - (X_sub @ coeffs), axis=1
    )
    bg_noise_std = float(np.median(residuals) * 1.4826)
    return bg_field, bg_noise_std


def _dilate_binary(mask: np.ndarray, rx: int, ry: int) -> np.ndarray:
    """Fast separable rectangular binary dilation using NumPy prefix sums."""
    h, w = mask.shape
    out = mask.astype(np.int32)
    if rx > 0:
        pad_x = np.pad(out, ((0, 0), (rx, rx)), mode="constant", constant_values=0)
        cs = np.cumsum(np.pad(pad_x, ((0, 0), (1, 0)), mode="constant"), axis=1)
        out = ((cs[:, 2 * rx + 1 :] - cs[:, :w]) > 0).astype(np.int32)
    if ry > 0:
        pad_y = np.pad(out, ((ry, ry), (0, 0)), mode="constant", constant_values=0)
        cs = np.cumsum(np.pad(pad_y, ((1, 0), (0, 0)), mode="constant"), axis=0)
        out = ((cs[2 * ry + 1 :, :] - cs[:h, :]) > 0).astype(np.int32)
    return out.astype(bool)


def _connected_components_8(mask: np.ndarray) -> tuple[np.ndarray, list[dict[str, Any]]]:
    """8-connected component labeling with bounding boxes and centroids."""
    structure = np.ones((3, 3), dtype=np.int32)
    labels, num = label(mask, structure=structure)
    components: list[dict[str, Any]] = []
    if num == 0:
        return labels, components

    counts = np.bincount(labels.ravel())
    for cid in range(1, num + 1):
        area = int(counts[cid])
        if area <= 0:
            continue
        ys, xs = np.nonzero(labels == cid)
        components.append(
            {
                "id": cid,
                "area": area,
                "bbox": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())],
                "centroid": [round(float(xs.mean()), 1), round(float(ys.mean()), 1)],
            }
        )
    components.sort(key=lambda c: c["area"], reverse=True)
    return labels, components


def _detect_trapped_low_luminance_text(
    small_rgb: np.ndarray,
    clean_mask: np.ndarray,
) -> dict[str, Any]:
    """Detect low-luminance text/labels trapped inside saturated foreground fills.

    Catches dark text placed on saturated mid/dark fills (e.g. charcoal ink on
    crimson or cobalt) that merges into solid ink on a silhouette plate and loses
    legibility on projectors, while passing crisp white text on saturated fills
    and dark text on very bright fills.
    """
    h, w, _ = small_rgb.shape
    total_px = h * w
    rgb_f = small_rgb.astype(np.float64)
    cmax = np.max(rgb_f, axis=-1)
    cmin = np.min(rgb_f, axis=-1)
    chroma = cmax - cmin
    sat = chroma / np.maximum(1.0, cmax)

    sat_mask = clean_mask & (chroma >= 52.0) & (sat >= 0.35)
    if int(np.sum(sat_mask)) < int(total_px * 0.004):
        return {
            "trappedTextDetected": False,
            "trappedRegionCount": 0,
            "worstInternalWcag": None,
            "regions": [],
        }

    # Close thin text cutouts inside saturated bars/cards so interior strokes are inspected
    filled_sat = binary_fill_holes(binary_closing(sat_mask, structure=np.ones((7, 7), dtype=bool)))
    sat_labels, num_regions = label(filled_sat, structure=np.ones((3, 3), dtype=np.int32))
    lum_map = _srgb_u8_to_luminance(small_rgb)
    min_region_px = max(250, int(total_px * 0.004))

    trapped_regions: list[dict[str, Any]] = []
    worst_wcag: float | None = None

    for rid in range(1, num_regions + 1):
        reg = sat_labels == rid
        if int(np.sum(reg)) < min_region_px:
            continue

        interior = binary_erosion(reg, structure=np.ones((5, 5), dtype=bool))
        interior_px = int(np.sum(interior))
        if interior_px < 120:
            continue

        sat_interior = interior & sat_mask
        if int(np.sum(sat_interior)) < 80:
            continue

        fill_rgb = np.median(rgb_f[sat_interior], axis=0)
        fill_lum = float(_srgb_u8_to_luminance(fill_rgb[None, :])[0])

        # Internal non-fill strokes (text, numbers, icons) inside the saturated region
        dist_from_fill = np.linalg.norm(rgb_f - fill_rgb, axis=-1)
        internal_strokes = interior & (dist_from_fill >= 40.0)
        stroke_px = int(np.sum(internal_strokes))
        if stroke_px < 16 or (stroke_px / max(1, interior_px)) < 0.004:
            continue

        stroke_lums = lum_map[internal_strokes]
        # Focus on darker internal strokes when dark text is present inside a saturated fill
        dark_strokes = stroke_lums[stroke_lums < fill_lum]
        if len(dark_strokes) >= max(12, int(stroke_px * 0.35)):
            rep_stroke_lum = float(np.percentile(dark_strokes, 25))
            is_low_lum = rep_stroke_lum < 0.22
        else:
            rep_stroke_lum = float(np.median(stroke_lums))
            is_low_lum = rep_stroke_lum < 0.22

        wcag = _wcag_ratio(fill_lum, rep_stroke_lum)
        if worst_wcag is None or wcag < worst_wcag:
            worst_wcag = wcag

        merged_in_silhouette_pct = float(np.mean(clean_mask[internal_strokes])) * 100.0
        # Flag dark/low-luminance text trapped on mid/dark saturated fills
        if is_low_lum and wcag < THRESHOLDS["trapped_text_wcag_floor"]:
            ys, xs = np.nonzero(reg)
            trapped_regions.append(
                {
                    "bbox": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())],
                    "fillHex": "#{:02X}{:02X}{:02X}".format(
                        int(round(fill_rgb[0])),
                        int(round(fill_rgb[1])),
                        int(round(fill_rgb[2])),
                    ),
                    "fillLuminance": round(fill_lum, 3),
                    "strokeLuminance": round(rep_stroke_lum, 3),
                    "internalWcag": round(wcag, 2),
                    "mergedInSilhouettePct": round(merged_in_silhouette_pct, 1),
                }
            )

    return {
        "trappedTextDetected": len(trapped_regions) > 0,
        "trappedRegionCount": len(trapped_regions),
        "worstInternalWcag": round(worst_wcag, 2) if worst_wcag is not None else None,
        "regions": trapped_regions,
    }


def analyze_frame_array(
    rgb_u8: np.ndarray,
    *,
    work_w: int = 640,
    work_h: int = 360,
    threshold: float | None = None,
) -> tuple[dict[str, Any], np.ndarray]:
    """Run Disney Silhouette Staging analysis on an RGB uint8 frame array.

    Returns (metrics_dict, silhouette_mask_bool_at_work_res).
    """
    pil_small = (
        Image.fromarray(rgb_u8)
        .convert("RGB")
        .resize((work_w, work_h), Image.Resampling.BILINEAR)
    )
    small = np.asarray(pil_small, dtype=np.uint8)

    bg_field, bg_noise_std = _fit_background_surface(small)
    diff = small.astype(np.float64) - bg_field
    dist = np.sqrt(
        1.05 * diff[..., 0] ** 2 + 1.15 * diff[..., 1] ** 2 + 0.95 * diff[..., 2] ** 2
    )

    eff_thresh = (
        float(threshold)
        if threshold is not None
        else max(16.5, min(28.0, 4.2 * bg_noise_std + 11.0))
    )
    raw_mask = dist >= eff_thresh

    padded = np.pad(raw_mask.astype(np.int32), 1, mode="constant")
    nbrs = (
        padded[:-2, :-2]
        + padded[:-2, 1:-1]
        + padded[:-2, 2:]
        + padded[1:-1, :-2]
        + padded[1:-1, 2:]
        + padded[2:, :-2]
        + padded[2:, 1:-1]
        + padded[2:, 2:]
    )
    clean_mask = raw_mask & (nbrs >= 2)

    total_px = work_w * work_h
    ink_px = int(np.sum(clean_mask))
    ink_coverage_pct = (ink_px / total_px) * 100.0

    # Outer safe-margin breath (4.5% horizontal, 7.5% vertical)
    mx = max(4, int(round(work_w * 0.045)))
    my = max(4, int(round(work_h * 0.075)))
    margin_mask = np.zeros((work_h, work_w), dtype=bool)
    margin_mask[:my, :] = True
    margin_mask[-my:, :] = True
    margin_mask[:, :mx] = True
    margin_mask[:, -mx:] = True
    margin_total = int(np.sum(margin_mask))
    margin_ink = int(np.sum(clean_mask & margin_mask))
    edge_margin_breath = 1.0 - (margin_ink / max(1, margin_total))

    # Perceptual mass grouping on 320x180 coarse mask with tight rx=2, ry=1 kerning coalescing
    coarse_h, coarse_w = work_h // 2, work_w // 2
    coarse_mask = clean_mask.reshape(coarse_h, 2, coarse_w, 2).any(axis=(1, 3))
    grouped_mask = _dilate_binary(coarse_mask, rx=2, ry=1)
    labels, components = _connected_components_8(grouped_mask)

    coarse_total = coarse_h * coarse_w
    min_mass_px = max(14, int(coarse_total * 0.0012))
    significant: list[dict[str, Any]] = []
    total_sig_ink = 0
    for comp in components:
        cid = comp["id"]
        true_ink = int(np.sum(coarse_mask & (labels == cid)))
        if true_ink >= min_mass_px:
            x0, y0, x1, y1 = comp["bbox"]
            bbox_area = max(1, (x1 - x0 + 1) * (y1 - y0 + 1))
            significant.append(
                {
                    **comp,
                    "inkPx": true_ink,
                    "canvasPct": (true_ink / coarse_total) * 100.0,
                    "bboxCoveragePct": (bbox_area / coarse_total) * 100.0,
                    "bboxSpanX": (x1 - x0 + 1) / coarse_w,
                    "bboxSpanY": (y1 - y0 + 1) / coarse_h,
                    "solidity": true_ink / bbox_area,
                }
            )
            total_sig_ink += true_ink

    significant.sort(key=lambda c: c["inkPx"], reverse=True)
    fragmentation_count = len(significant)
    largest_hero_ratio = (
        (significant[0]["inkPx"] / max(1, total_sig_ink)) if significant else 0.0
    )

    # Merged / overlapping foreground blob detection
    if significant:
        hero = significant[0]
        largest_blob_canvas_pct = hero["canvasPct"]
        hero_bbox_cov_pct = hero["bboxCoveragePct"]
        hero_solidity = hero["solidity"]
        hero_span_x = hero["bboxSpanX"]
        hero_span_y = hero["bboxSpanY"]
        merged_overlap_detected = bool(
            largest_blob_canvas_pct > THRESHOLDS["max_single_blob_canvas_pct"]
            or (
                hero_bbox_cov_pct >= THRESHOLDS["overlap_bbox_cov_pct"]
                and hero_solidity < THRESHOLDS["overlap_solidity_floor"]
                and largest_blob_canvas_pct >= 14.0
            )
            or (
                hero_span_x >= 0.84
                and hero_span_y >= 0.72
                and hero_solidity < 0.55
            )
        )
    else:
        largest_blob_canvas_pct = 0.0
        hero_bbox_cov_pct = 0.0
        hero_solidity = 0.0
        merged_overlap_detected = False

    # Trapped low-luminance text inside saturated fills
    trapped = _detect_trapped_low_luminance_text(small, clean_mask)

    # Visual balance centroid
    if ink_px > 0:
        iy, ix = np.nonzero(clean_mask)
        cx_norm = float(np.mean(ix) / work_w)
        cy_norm = float(np.mean(iy) / work_h)
        balance_offset = float(np.hypot(cx_norm - 0.5, cy_norm - 0.5))
    else:
        cx_norm, cy_norm, balance_offset = 0.5, 0.5, 0.0

    # Score, Issues & Repairs
    issues: list[str] = []
    repairs: list[str] = []
    score = 100.0

    if ink_coverage_pct < THRESHOLDS["ink_min_pct"]:
        issues.append(
            f"Under-inked silhouette ({ink_coverage_pct:.1f}% < {THRESHOLDS['ink_min_pct']:.0f}%): frame feels sparse/weak."
        )
        repairs.append(
            "Strengthen the primary focal visual mass so silhouette ink reaches the 12-34% executive sweet spot."
        )
        score -= 22.0
    elif ink_coverage_pct > THRESHOLDS["ink_max_pct"]:
        issues.append(
            f"Over-inked silhouette ({ink_coverage_pct:.1f}% > {THRESHOLDS['ink_max_pct']:.0f}%): heavy boxes/chrome choke negative space."
        )
        repairs.append(
            "Remove filled card containers, nav chrome, or secondary boxes so foreground ink drops below 34%."
        )
        score -= min(35.0, (ink_coverage_pct - THRESHOLDS["ink_sweet_max_pct"]) * 1.6)
    elif ink_coverage_pct > THRESHOLDS["ink_sweet_max_pct"]:
        issues.append(
            f"Ink mass slightly above sweet spot ({ink_coverage_pct:.1f}% vs 12-34%)."
        )
        repairs.append("Trim secondary chrome or borders to bring ink coverage into 12-34%.")
        score -= (ink_coverage_pct - THRESHOLDS["ink_sweet_max_pct"]) * 1.4

    if largest_hero_ratio < THRESHOLDS["hero_ratio_warn"]:
        issues.append(
            f"No clear visual protagonist (largestConnectedHeroRatio={largest_hero_ratio:.2f} < {THRESHOLDS['hero_ratio_warn']:.2f}): competing equal-weight blocks."
        )
        repairs.append(
            "Promote one hero element and demote competing tiles to quiet typography so one silhouette owns >=36% of total ink."
        )
        score -= 32.0
    elif largest_hero_ratio < THRESHOLDS["hero_ratio_pass"]:
        issues.append(
            f"Borderline focal hierarchy (largestConnectedHeroRatio={largest_hero_ratio:.2f} < {THRESHOLDS['hero_ratio_pass']:.2f})."
        )
        repairs.append("Increase scale/mass separation between the focal hero and supporting annotations.")
        score -= 14.0

    if fragmentation_count > THRESHOLDS["frag_warn_max"]:
        issues.append(
            f"High silhouette fragmentation ({fragmentation_count} competing masses > {THRESHOLDS['frag_warn_max']}): cluttered layout."
        )
        repairs.append(
            "Consolidate detached badges, pills, and cards into <=8 clear visual groups."
        )
        score -= min(30.0, (fragmentation_count - THRESHOLDS["frag_pass_max"]) * 3.5)
    elif fragmentation_count > THRESHOLDS["frag_pass_max"]:
        issues.append(
            f"Moderate fragmentation ({fragmentation_count} masses; target <= {THRESHOLDS['frag_pass_max']})."
        )
        repairs.append("Group related labels closer to their data anchor to cut detached islands.")
        score -= (fragmentation_count - THRESHOLDS["frag_pass_max"]) * 3.0

    if edge_margin_breath < THRESHOLDS["edge_breath_warn"]:
        issues.append(
            f"Cramped frame edges (edgeMarginBreath={edge_margin_breath * 100:.1f}% < 90%): ink invades perimeter safe margin."
        )
        repairs.append(
            "Strip perimeter bars/footers and pull elements inside generous outer air margins (>=96% clear)."
        )
        score -= 22.0
    elif edge_margin_breath < THRESHOLDS["edge_breath_pass"]:
        issues.append(
            f"Tight outer margin (edgeMarginBreath={edge_margin_breath * 100:.1f}% < 96%)."
        )
        repairs.append("Add outer padding so no label or card touches the outer 5% frame margin.")
        score -= 10.0

    if merged_overlap_detected:
        issues.append(
            f"Merged/overlapping foreground silhouette (largestBlob={largest_blob_canvas_pct:.1f}% canvas, "
            f"bbox={hero_bbox_cov_pct:.1f}%, solidity={hero_solidity:.2f}): colliding elements fuse into one unreadable mass."
        )
        repairs.append(
            "Separate overlapping cards, callouts, or chart layers with clean whitespace gutters so each silhouette reads cleanly."
        )
        score -= 34.0

    if trapped["trappedTextDetected"]:
        worst = trapped["worstInternalWcag"]
        issues.append(
            f"Low-luminance text trapped inside saturated fill ({trapped['trappedRegionCount']} region(s), "
            f"worst internal WCAG={worst}:1 < {THRESHOLDS['trapped_text_wcag_floor']}:1): label merges into silhouette ink."
        )
        repairs.append(
            "Switch internal text on saturated fills to crisp high-luminance white (#FFFFFF) or move the label onto clean canvas ground."
        )
        score -= 20.0

    staging_score = round(max(0.0, min(100.0, score)), 1)
    if (
        largest_hero_ratio < THRESHOLDS["hero_ratio_warn"]
        or fragmentation_count > THRESHOLDS["frag_warn_max"]
        or ink_coverage_pct > THRESHOLDS["ink_max_pct"]
        or edge_margin_breath < THRESHOLDS["edge_breath_warn"]
        or merged_overlap_detected
        or trapped["trappedTextDetected"]
        or staging_score < 68.0
    ):
        verdict = "FAIL"
    elif len(issues) > 0 or staging_score < 84.0:
        verdict = "WARN"
    else:
        verdict = "PASS"

    metrics = {
        "inkCoveragePct": round(ink_coverage_pct, 2),
        "largestConnectedHeroRatio": round(largest_hero_ratio, 3),
        "fragmentationCount": int(fragmentation_count),
        "edgeMarginBreath": round(edge_margin_breath, 4),
        "edgeMarginBreathPct": round(edge_margin_breath * 100.0, 2),
        "largestBlobCanvasPct": round(largest_blob_canvas_pct, 2),
        "heroBboxCoveragePct": round(hero_bbox_cov_pct, 2),
        "heroSolidity": round(hero_solidity, 3),
        "mergedOverlapDetected": merged_overlap_detected,
        "trappedTextDetected": trapped["trappedTextDetected"],
        "trappedText": trapped,
        "centroidNorm": [round(cx_norm, 3), round(cy_norm, 3)],
        "balanceOffset": round(balance_offset, 3),
        "effectiveThreshold": round(eff_thresh, 2),
        "stagingScore": staging_score,
        "verdict": verdict,
        "issues": issues,
        "repairs": repairs,
        "topMassesPct": [
            round((c["inkPx"] / max(1, total_sig_ink)) * 100.0, 1)
            for c in significant[:5]
        ],
    }
    return metrics, clean_mask


def render_silhouette_plate(
    mask: np.ndarray,
    *,
    out_size: tuple[int, int] | None = None,
    invert: bool = False,
) -> Image.Image:
    """Convert binary silhouette mask into a pure 2-value B&W Silhouette Plate."""
    h, w = mask.shape
    plate = np.zeros((h, w, 3), dtype=np.uint8)
    fg = PLATE_CANVAS_RGB if invert else PLATE_INK_RGB
    bg = PLATE_INK_RGB if invert else PLATE_CANVAS_RGB
    plate[~mask] = bg
    plate[mask] = fg
    img = Image.fromarray(plate, mode="RGB")
    if out_size is not None and out_size != (w, h):
        img = img.resize(out_size, Image.Resampling.NEAREST)
    return img


def _encode_image_data_uri(img: Image.Image, max_w: int = 1280) -> str:
    im = img.convert("RGB")
    if im.width > max_w:
        new_h = max(1, round(im.height * (max_w / im.width)))
        im = im.resize((max_w, new_h), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def render_silhouette_atlas_html(
    report: dict[str, Any],
    atlas_images_by_id: dict[str, dict[str, str]],
) -> str:
    """Emit an opt-in 100% offline HTML inspector (0 external URLs) for internal QA."""
    safe_title = html_lib.escape(str(report.get("label") or "StorySmith Silhouette Staging"))
    frames_payload = []
    for idx, f in enumerate(report["frames"]):
        fid = str(f.get("id") or f"frame-{idx + 1:02d}")
        frames_payload.append(
            {
                "index": idx + 1,
                "id": fid,
                "name": Path(str(f.get("frame") or fid)).name,
                "verdict": f["verdict"],
                "stagingScore": f["stagingScore"],
                "inkCoveragePct": f["inkCoveragePct"],
                "largestConnectedHeroRatio": f["largestConnectedHeroRatio"],
                "fragmentationCount": f["fragmentationCount"],
                "edgeMarginBreathPct": f["edgeMarginBreathPct"],
                "mergedOverlapDetected": f["mergedOverlapDetected"],
                "trappedTextDetected": f["trappedTextDetected"],
                "issues": f["issues"],
                "repairs": f["repairs"],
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
<title>{safe_title} — Internal Silhouette Staging Atlas</title>
<style>
  :root {{
    --bg: #090B10; --surface: #121723; --surface-2: #192031; --ink: #F5F7FA;
    --muted: #A6B4C8; --line: rgba(255,255,255,0.12); --accent: #38BDF8;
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
  .mbtn.active {{ background: var(--accent); color: #04131E; border-color: var(--accent); font-weight: 700; }}
  .stage {{ background: #05070B; aspect-ratio: 16/9; width: 100%; }}
  .stage img {{ width: 100%; height: 100%; object-fit: contain; display: block; }}
  .pad {{ padding: 16px; }}
  .pill {{ display: inline-block; padding: 2px 8px; border-radius: 999px; font-family: var(--mono); font-size: 11px; font-weight: 700; }}
  .PASS {{ background: rgba(52,211,153,0.16); color: var(--ok); }}
  .WARN {{ background: rgba(251,191,36,0.16); color: var(--warn); }}
  .FAIL {{ background: rgba(251,113,133,0.16); color: var(--fail); }}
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
      <div class="kicker">StorySmith Studio · Internal Backstage QA · Silhouette Staging</div>
      <h1>{safe_title}</h1>
    </div>
    <div id="hdr-summary" style="font-family:var(--mono);font-size:13px;color:var(--muted);"></div>
  </header>
  <div class="strip" id="strip"></div>
  <div class="grid">
    <section class="card">
      <div class="toolbar">
        <button class="mbtn active" data-mode="plate">Pure B&amp;W Silhouette</button>
        <button class="mbtn" data-mode="orig">Original Frame</button>
      </div>
      <div class="stage"><img id="stage-img" alt="Silhouette diagnostic view" /></div>
    </section>
    <aside class="card pad">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong id="frame-name" style="font-family:var(--mono);font-size:13px;"></strong>
        <span id="frame-verdict" class="pill"></span>
      </div>
      <table id="metrics-tbl"></table>
      <h3 style="font-family:var(--mono);font-size:11px;text-transform:uppercase;color:var(--muted);margin:14px 0 6px;">Diagnostics &amp; Repairs</h3>
      <ul id="issues-list"></ul>
    </aside>
  </div>
</div>
<script id="sil-data" type="application/json">{data_json}</script>
<script>
(() => {{
  const DATA = JSON.parse(document.getElementById("sil-data").textContent);
  let idx = 0, mode = "plate";
  const s = DATA.summary;
  document.getElementById("hdr-summary").textContent =
    `${{s.verdict}} · ${{s.passCount}}/${{s.frameCount}} PASS · Mean Score ${{s.meanStagingScore}}/100`;
  const strip = document.getElementById("strip");
  DATA.frames.forEach((f, i) => {{
    const b = document.createElement("button");
    b.className = "fbtn" + (i === 0 ? " active" : "");
    b.textContent = `${{f.name}} [${{f.verdict}}]`;
    b.onclick = () => {{ idx = i; render(); }};
    strip.appendChild(b);
  }});
  const mbtns = Array.from(document.querySelectorAll(".mbtn"));
  mbtns.forEach((b) => b.onclick = () => {{ mode = b.dataset.mode; render(); }});
  function render() {{
    const f = DATA.frames[idx];
    Array.from(strip.children).forEach((el, i) => el.classList.toggle("active", i === idx));
    mbtns.forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    document.getElementById("stage-img").src = f.images[mode] || f.images.plate || "";
    document.getElementById("frame-name").textContent = f.name;
    const v = document.getElementById("frame-verdict");
    v.textContent = `${{f.verdict}} (${{f.stagingScore}}/100)`;
    v.className = "pill " + f.verdict;
    const rows = [
      ["Ink Coverage", f.inkCoveragePct + "% (sweet 12-34%)"],
      ["Hero Protagonist Ratio", f.largestConnectedHeroRatio + " (>=0.36)"],
      ["Fragmentation Islands", f.fragmentationCount + " (<=8 clean)"],
      ["Edge Margin Breath", f.edgeMarginBreathPct + "% (>=96%)"],
      ["Merged Overlap Risk", f.mergedOverlapDetected ? "DETECTED" : "Clear"],
      ["Trapped Low-Lum Text", f.trappedTextDetected ? "DETECTED" : "Clear"],
    ];
    const tbl = document.getElementById("metrics-tbl");
    tbl.textContent = "";
    rows.forEach(([k, val]) => {{
      const tr = document.createElement("tr");
      const td1 = document.createElement("td"); td1.textContent = k;
      const td2 = document.createElement("td"); td2.className = "num"; td2.textContent = val;
      tr.appendChild(td1); tr.appendChild(td2); tbl.appendChild(tr);
    }});
    const ul = document.getElementById("issues-list");
    ul.textContent = "";
    if (!f.issues.length) {{
      const li = document.createElement("li"); li.textContent = "Clean silhouette staging — no repairs needed."; ul.appendChild(li);
    }} else {{
      f.issues.forEach((iss, i) => {{
        const li = document.createElement("li");
        li.textContent = iss + (f.repairs[i] ? " -> " + f.repairs[i] : "");
        ul.appendChild(li);
      }});
    }}
  }}
  render();
}})();
</script>
</body>
</html>
"""


def analyze_frame_file(
    frame_path: str | Path,
    *,
    plate_path: str | Path | None = None,
    threshold: float | None = None,
    include_atlas_images: bool = False,
) -> dict[str, Any]:
    path = Path(frame_path)
    img = Image.open(path).convert("RGB")
    arr = np.asarray(img, dtype=np.uint8)
    metrics, mask = analyze_frame_array(arr, threshold=threshold)
    metrics["id"] = path.stem
    metrics["frame"] = str(path)
    metrics["resolution"] = [img.width, img.height]

    plate_img: Image.Image | None = None
    if plate_path is not None or include_atlas_images:
        plate_img = render_silhouette_plate(mask, out_size=(img.width, img.height))

    if plate_path is not None and plate_img is not None:
        out_p = Path(plate_path)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        plate_img.save(out_p)
        metrics["plate"] = str(out_p)

    if include_atlas_images and plate_img is not None:
        metrics["_atlas_images"] = {
            "orig": _encode_image_data_uri(img, max_w=960),
            "plate": _encode_image_data_uri(plate_img, max_w=960),
        }
    return metrics


def summarize_results(frames: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(frames)
    pass_count = sum(1 for f in frames if f["verdict"] == "PASS")
    warn_count = sum(1 for f in frames if f["verdict"] == "WARN")
    fail_count = sum(1 for f in frames if f["verdict"] == "FAIL")
    verdict = "FAIL" if fail_count > 0 else ("WARN" if warn_count > 0 else "PASS")
    mean_score = round(float(np.mean([f["stagingScore"] for f in frames])), 1) if n else 0.0
    mean_ink = round(float(np.mean([f["inkCoveragePct"] for f in frames])), 2) if n else 0.0
    mean_hero = round(float(np.mean([f["largestConnectedHeroRatio"] for f in frames])), 3) if n else 0.0
    max_frags = max((f["fragmentationCount"] for f in frames), default=0)
    min_edge = round(min((f["edgeMarginBreathPct"] for f in frames), default=100.0), 1)
    overlap_count = sum(1 for f in frames if f["mergedOverlapDetected"])
    trapped_count = sum(1 for f in frames if f["trappedTextDetected"])

    return {
        "gate": "silhouette",
        "verdict": verdict,
        "allPassed": fail_count == 0 and warn_count == 0,
        "frameCount": n,
        "passCount": pass_count,
        "warnCount": warn_count,
        "failCount": fail_count,
        "meanStagingScore": mean_score,
        "meanInkCoveragePct": mean_ink,
        "meanHeroRatio": mean_hero,
        "maxFragmentationCount": max_frags,
        "minEdgeMarginBreathPct": min_edge,
        "mergedOverlapCount": overlap_count,
        "trappedTextCount": trapped_count,
    }


def format_terminal_summary(report: dict[str, Any], *, verbose: bool = False) -> str:
    """Progressive-disclosure summary: quiet 1-line pass, targeted diagnostics on warn/fail."""
    s = report["summary"]
    label = report.get("label") or "frames"
    lines: list[str] = []

    header = (
        f"[silhouette-check] {s['verdict']} ({s['passCount']}/{s['frameCount']} pass"
        + (f", {s['warnCount']} warn" if s["warnCount"] else "")
        + (f", {s['failCount']} fail" if s["failCount"] else "")
        + f") · {label} | score {s['meanStagingScore']}/100 · "
        f"ink {s['meanInkCoveragePct']}% · hero {s['meanHeroRatio']} · "
        f"maxFrags {s['maxFragmentationCount']} · minEdge {s['minEdgeMarginBreathPct']}%"
    )
    lines.append(header)

    for f in report["frames"]:
        if not verbose and f["verdict"] == "PASS":
            continue
        name = Path(str(f.get("frame") or f.get("id"))).name
        flags = []
        if f["mergedOverlapDetected"]:
            flags.append("OVERLAP")
        if f["trappedTextDetected"]:
            flags.append("TRAPPED_TEXT")
        flag_str = f" [{','.join(flags)}]" if flags else ""
        lines.append(
            f"  - {name}: {f['verdict']} ({f['stagingScore']}/100){flag_str} | "
            f"ink={f['inkCoveragePct']}% · hero={f['largestConnectedHeroRatio']} · "
            f"frags={f['fragmentationCount']} · edge={f['edgeMarginBreathPct']}%"
        )
        for idx, issue in enumerate(f.get("issues", [])):
            lines.append(f"      ! {issue}")
            if idx < len(f.get("repairs", [])):
                lines.append(f"        -> {f['repairs'][idx]}")

    compact_verdict = {
        "gate": s["gate"],
        "verdict": s["verdict"],
        "allPassed": s["allPassed"],
        "frameCount": s["frameCount"],
        "passCount": s["passCount"],
        "warnCount": s["warnCount"],
        "failCount": s["failCount"],
        "meanStagingScore": s["meanStagingScore"],
        "mergedOverlapCount": s["mergedOverlapCount"],
        "trappedTextCount": s["trappedTextCount"],
    }
    lines.append(json.dumps(compact_verdict))
    return "\n".join(lines)


def _make_synthetic_test_frames() -> dict[str, np.ndarray]:
    """Generate synthetic 1920x1080 frames covering clean, cluttered, overlapping, and trapped-text cases."""
    W, H = 1920, 1080
    frames: dict[str, np.ndarray] = {}

    # 1. Cluttered 6-card multi-box template (FAIL: over-inked, fragmented, low hero ratio, edge crowding)
    cluttered = Image.new("RGB", (W, H), (10, 13, 20))
    dc = ImageDraw.Draw(cluttered)
    dc.rectangle([16, 14, W - 16, 78], fill=(28, 36, 52), outline=(90, 110, 145), width=2)
    dc.rectangle([16, H - 62, W - 16, H - 14], fill=(28, 36, 52), outline=(90, 110, 145), width=2)
    for row in range(2):
        for col in range(3):
            x0 = 44 + col * 622
            y0 = 112 + row * 452
            x1 = x0 + 572
            y1 = y0 + 372
            dc.rectangle([x0, y0, x1, y1], fill=(24, 32, 48), outline=(120, 138, 168), width=3)
            dc.rectangle([x0 + 24, y0 + 28, x0 + 240, y0 + 58], fill=(210, 220, 238))
            dc.rectangle([x1 - 140, y0 + 28, x1 - 24, y0 + 62], fill=(56, 189, 248))
            for b in range(4):
                by = y0 + 104 + b * 60
                bw = 180 + ((row * 3 + col + b) % 4) * 75
                dc.rectangle([x0 + 36, by, x0 + 36 + bw, by + 32], fill=(140, 160, 195))
    for i in range(6):
        cx = 90 + i * 305
        dc.rectangle([cx, 512, cx + 110, 534], fill=(251, 113, 133))
    frames["cluttered_template"] = np.asarray(cluttered, dtype=np.uint8)

    # 2. Clean Disney Silhouette-Staged Focal Frame (PASS)
    staged = Image.new("RGB", (W, H), (10, 13, 20))
    ds = ImageDraw.Draw(staged)
    ds.rectangle([96, 108, 360, 130], fill=(176, 188, 208))
    ds.rectangle([96, 154, 1160, 212], fill=(245, 247, 250))
    ds.rectangle([380, 350, 590, 396], fill=(64, 76, 98))
    ds.rectangle([380, 442, 650, 488], fill=(64, 76, 98))
    ds.rectangle([380, 534, 1460, 652], fill=(220, 56, 76))
    # Crisp white internal label inside saturated crimson hero bar -> must NOT trigger trapped text
    for lx in range(440, 700, 34):
        ds.rectangle([lx, 568, lx + 18, 618], fill=(255, 255, 255))
    ds.rectangle([1476, 548, 1790, 640], fill=(245, 247, 250))
    ds.rectangle([380, 706, 520, 752], fill=(64, 76, 98))
    ds.rectangle([96, 890, 880, 922], fill=(176, 188, 208))
    frames["staged_silhouette"] = np.asarray(staged, dtype=np.uint8)

    # 3. Overlapping / Merged Foreground Blobs (FAIL: moderate ~24% ink, yet colliding shapes fuse into a sprawling tangled silhouette)
    overlap = Image.new("RGB", (W, H), (10, 13, 20))
    do = ImageDraw.Draw(overlap)
    # Chain of overlapping diagonal cards/bars/annotations spanning across the stage
    do.rectangle([120, 120, 680, 270], fill=(42, 56, 82))
    do.rectangle([580, 220, 1180, 390], fill=(56, 78, 112))
    do.rectangle([1080, 350, 1760, 520], fill=(74, 96, 130))
    do.rectangle([820, 360, 960, 740], fill=(235, 110, 90))
    do.rectangle([320, 700, 1340, 890], fill=(48, 66, 94))
    frames["overlapping_blobs"] = np.asarray(overlap, dtype=np.uint8)

    # 4. Trapped Low-Luminance Text Inside Saturated Fill (FAIL: dark text inside crimson bar)
    trapped = Image.new("RGB", (W, H), (10, 13, 20))
    dt = ImageDraw.Draw(trapped)
    dt.rectangle([96, 108, 360, 130], fill=(176, 188, 208))
    dt.rectangle([96, 154, 1160, 212], fill=(245, 247, 250))
    dt.rectangle([380, 350, 590, 396], fill=(64, 76, 98))
    dt.rectangle([380, 520, 1480, 668], fill=(204, 46, 66))
    # Dark charcoal glyph strokes trapped inside saturated crimson fill (low WCAG ~3.0:1)
    for lx in range(440, 980, 34):
        dt.rectangle([lx, 558, lx + 18, 630], fill=(32, 36, 46))
    dt.rectangle([96, 890, 880, 922], fill=(176, 188, 208))
    frames["trapped_low_lum_text"] = np.asarray(trapped, dtype=np.uint8)

    return frames


def run_self_test() -> int:
    frames = _make_synthetic_test_frames()
    m_clut, _ = analyze_frame_array(frames["cluttered_template"])
    m_stag, stag_mask = analyze_frame_array(frames["staged_silhouette"])
    m_over, _ = analyze_frame_array(frames["overlapping_blobs"])
    m_trap, _ = analyze_frame_array(frames["trapped_low_lum_text"])

    assert m_clut["verdict"] == "FAIL", f"Expected cluttered template to FAIL, got {m_clut}"
    assert m_stag["verdict"] == "PASS", f"Expected staged silhouette to PASS, got {m_stag}"
    assert not m_stag["mergedOverlapDetected"], f"Staged frame must not flag overlap: {m_stag}"
    assert not m_stag["trappedTextDetected"], f"White text on crimson must not flag trapped text: {m_stag}"
    assert m_stag["largestConnectedHeroRatio"] > m_clut["largestConnectedHeroRatio"], (
        "Staged frame must have higher hero protagonist ratio than cluttered template"
    )
    assert m_stag["edgeMarginBreath"] > m_clut["edgeMarginBreath"], (
        "Staged frame must have cleaner edge margin breath than cluttered template"
    )
    assert (
        THRESHOLDS["ink_sweet_min_pct"]
        <= m_stag["inkCoveragePct"]
        <= THRESHOLDS["ink_sweet_max_pct"]
    ), f"Staged ink coverage {m_stag['inkCoveragePct']}% outside sweet spot"

    assert m_over["verdict"] == "FAIL", f"Expected overlapping blobs frame to FAIL, got {m_over}"
    assert m_over["mergedOverlapDetected"] is True, (
        f"Expected overlapping blobs frame to set mergedOverlapDetected=True, got {m_over}"
    )

    assert m_trap["verdict"] == "FAIL", f"Expected trapped low-luminance text frame to FAIL, got {m_trap}"
    assert m_trap["trappedTextDetected"] is True, (
        f"Expected dark text on saturated crimson to set trappedTextDetected=True, got {m_trap}"
    )

    # Verify pure 2-value B&W plate output and offline atlas HTML contains 0 external URLs
    plate = render_silhouette_plate(stag_mask)
    unique_colors = set(map(tuple, np.unique(np.asarray(plate).reshape(-1, 3), axis=0)))
    assert unique_colors.issubset({PLATE_INK_RGB, PLATE_CANVAS_RGB}), (
        f"Silhouette plate must be pure B&W, got colors {unique_colors}"
    )

    sample_report = {
        "label": "self-test",
        "summary": summarize_results([m_stag]),
        "frames": [{**m_stag, "id": "staged", "frame": "staged.png"}],
    }
    atlas_html = render_silhouette_atlas_html(
        sample_report,
        {"staged": {"plate": _encode_image_data_uri(plate, max_w=320)}},
    )
    assert not re.search(r"https?://", atlas_html, re.IGNORECASE), (
        "Silhouette atlas HTML must contain zero external URLs"
    )

    print(
        json.dumps(
            {
                "selfTest": "PASS",
                "checksPassed": 4,
                "clutteredTemplate": m_clut,
                "stagedSilhouette": m_stag,
                "overlappingBlobs": m_over,
                "trappedLowLumText": m_trap,
            },
            indent=2,
        )
    )
    return 0


def _collect_targets(args: argparse.Namespace) -> list[Path]:
    targets: list[Path] = []
    if args.frame:
        targets.append(Path(args.frame))
    if args.frames:
        targets.extend(Path(f) for f in args.frames)
    if args.dir:
        d = Path(args.dir)
        for ext in ("*.png", "*.jpg", "*.jpeg", "*.webp"):
            targets.extend(sorted(d.glob(ext)))
    if args.manifest:
        mp = Path(args.manifest)
        manifest = json.loads(mp.read_text(encoding="utf-8"))
        beats = manifest["beats"] if isinstance(manifest, dict) else manifest
        base_dir = Path(args.frames_dir) if args.frames_dir else mp.parent
        for beat in beats:
            fp = Path(beat["frame"])
            if not fp.is_absolute():
                cand = base_dir / fp
                fp = cand if cand.exists() else (mp.parent / fp)
            targets.append(fp)
    return targets


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="silhouette-check.py",
        description=(
            "Internal Disney 2-Value Silhouette Staging QA Gate for StorySmith Studio. "
            "Prints a concise pass/warn/fail summary + JSON verdict by default; "
            "writes pure B&W diagnostic plates only when --save-silhouettes or --atlas is passed."
        ),
    )
    p.add_argument("--frame", type=str, help="Analyze a single PNG/JPG/WEBP frame")
    p.add_argument("--frames", nargs="+", help="Analyze multiple frame files")
    p.add_argument("--dir", type=str, help="Analyze all PNG/JPG/WEBP frames in a directory")
    p.add_argument("--manifest", type=str, help="Analyze frame paths from a beats manifest JSON")
    p.add_argument("--frames-dir", type=str, help="Optional base dir for relative paths in --manifest")
    p.add_argument(
        "--save-silhouettes",
        "--plates-dir",
        dest="save_silhouettes",
        type=str,
        default=None,
        help="Opt-in: write pure B&W silhouette diagnostic PNG plate(s) to this file or directory",
    )
    p.add_argument(
        "--plate",
        type=str,
        default=None,
        help="Opt-in alias: write single pure B&W silhouette PNG plate (single --frame)",
    )
    p.add_argument(
        "--atlas",
        type=str,
        default=None,
        help="Opt-in: emit self-contained offline HTML silhouette inspector (0 external URLs)",
    )
    p.add_argument(
        "--threshold",
        type=float,
        default=None,
        help="Override adaptive foreground RGB distance threshold",
    )
    p.add_argument(
        "--json",
        "--out-json",
        dest="out_json",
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
        help="Exit with status code 2 when any frame returns FAIL",
    )
    p.add_argument(
        "--self-test",
        action="store_true",
        help="Run built-in verification (clean, cluttered, overlapping, trapped-text)",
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
    save_target = Path(args.save_silhouettes) if args.save_silhouettes else None
    single_plate = Path(args.plate) if args.plate else None

    raw_frames: list[dict[str, Any]] = []
    for t in targets:
        plate_out: Path | None = None
        if single_plate is not None and len(targets) == 1:
            plate_out = single_plate
        elif save_target is not None:
            if len(targets) == 1 and save_target.suffix.lower() == ".png":
                plate_out = save_target
            else:
                plate_out = save_target / f"{t.stem}-silhouette.png"

        raw_frames.append(
            analyze_frame_file(
                t,
                plate_path=plate_out,
                threshold=args.threshold,
                include_atlas_images=include_atlas,
            )
        )

    atlas_images_by_id: dict[str, dict[str, str]] = {}
    frames_out: list[dict[str, Any]] = []
    for f in raw_frames:
        imgs = f.pop("_atlas_images", None)
        if imgs is not None:
            atlas_images_by_id[str(f["id"])] = imgs
        frames_out.append(f)

    label_name = (
        Path(args.manifest).stem
        if args.manifest
        else (Path(args.dir).name if args.dir else targets[0].name)
    )
    report = {
        "gate": "silhouette",
        "label": label_name,
        "summary": summarize_results(frames_out),
        "frames": frames_out,
    }

    if args.atlas:
        atlas_p = Path(args.atlas)
        atlas_p.parent.mkdir(parents=True, exist_ok=True)
        atlas_p.write_text(
            render_silhouette_atlas_html(report, atlas_images_by_id), encoding="utf-8"
        )

    if args.out_json == "-":
        print(json.dumps(report, indent=2))
    else:
        if args.out_json:
            out_j = Path(args.out_json)
            out_j.parent.mkdir(parents=True, exist_ok=True)
            out_j.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(format_terminal_summary(report, verbose=args.verbose))

    if args.strict and report["summary"]["failCount"] > 0:
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
