#!/usr/bin/env python3
"""100% Local Vision-Science, Attention Physics & Room-Optics Simulator for StorySmith.

Evaluates rendered 1080p presentation/story frames + beat metadata JSON locally
with zero cloud APIs or external network calls:
  1. First-800ms Visual Saliency & Fixation Scanpath:
     Hou & Zhang (2007) Spectral Residual + Itti-Koch (1998) multi-scale
     luminance, CIE a*/b* color-opponent, and edge-contrast conspicuity with
     Gaussian Inhibition-of-Return (IOR) for Top-3 fixations (~180ms, ~460ms,
     ~740ms), `focal_hit_rank`, and `focal_dominance_margin` (catches equal-box
     ties and secondary-card hijacks).
  2. Dual-Channel Split-Attention / Cognitive Load Index (CLI 0-100):
     Concurrent-listening reading time vs. spoken beat duration + lexical
     overlap / mismatch penalty (divergent split-attention vs. Mayer redundancy).
  3. 15m Bright-Room Projector Optics:
     Linear-light ambient veiling glare, lens vignette, chroma washout, and 15m
     acuity PSF blur measuring Optical MTF stroke survival and projected WCAG
     contrast floor per text block.
  4. Color-Vision Deficiency (CVD) Simulation (Deuteranopia & Protanopia):
     Exact D65 Hunt-Pointer-Estevez LMS Vienot/Brettel (1999) dichromacy
     projection + CIE76 Delta-E and luminance separation gate across chart series.

Progressive-disclosure output by default: quiet when all beats pass; surfaces
only tripped gates and targeted cognitive-load / optics / CVD repairs when a
beat fails. Pass `--json <path>` for machine output and `--atlas <path>` for an
optional self-contained offline interactive HTML visual inspector.

Run with:
  npm run rehearsal:physics -- --manifest build/NAME/physics-manifest.json
  npm run rehearsal:physics -- --frame build/NAME/frame-01.png --atlas build/NAME/atlas.html
  npm run rehearsal:physics -- --self-test
"""

from __future__ import annotations

import argparse
import base64
import html as html_lib
import importlib.util
import io
import json
import math
import re
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, maximum_filter, uniform_filter

# ---------------------------------------------------------------------------
# 1. Exact Colorimetry (sRGB <-> Linear RGB <-> CIE XYZ D65 <-> CIE Lab)
# ---------------------------------------------------------------------------

SRGB_TO_XYZ = np.array(
    [
        [0.4124564, 0.3575761, 0.1804375],
        [0.2126729, 0.7151522, 0.0721750],
        [0.0193339, 0.1191920, 0.9503041],
    ],
    dtype=np.float64,
)
XYZ_TO_SRGB = np.linalg.inv(SRGB_TO_XYZ)

# Hunt-Pointer-Estevez (D65 normalized) XYZ -> LMS
XYZ_TO_LMS = np.array(
    [
        [0.4002, 0.7076, -0.0808],
        [-0.2263, 1.1653, 0.0457],
        [0.0000, 0.0000, 0.9182],
    ],
    dtype=np.float64,
)
LMS_TO_XYZ = np.linalg.inv(XYZ_TO_LMS)
RGB_TO_LMS = XYZ_TO_LMS @ SRGB_TO_XYZ
LMS_TO_RGB = XYZ_TO_SRGB @ LMS_TO_XYZ

D65_WHITE_XYZ = np.array([0.95047, 1.00000, 1.08883], dtype=np.float64)


def srgb_to_linear(rgb: np.ndarray) -> np.ndarray:
    """Convert sRGB values in [0, 1] to linear light radiance in [0, 1]."""
    c = np.clip(rgb.astype(np.float64), 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def linear_to_srgb(lin: np.ndarray) -> np.ndarray:
    """Convert linear light radiance in [0, 1] back to sRGB in [0, 1]."""
    c = np.clip(lin.astype(np.float64), 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1.0 / 2.4) - 0.055)


def linear_rgb_to_luminance(lin: np.ndarray) -> np.ndarray:
    """WCAG 2.1 / BT.709 relative luminance Y from linear RGB."""
    return 0.2126729 * lin[..., 0] + 0.7151522 * lin[..., 1] + 0.0721750 * lin[..., 2]


def srgb_to_lab(rgb: np.ndarray) -> np.ndarray:
    """Convert sRGB [..., 3] in [0, 1] to CIE L*a*b* (D65)."""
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


def hex_to_srgb(hex_str: str) -> np.ndarray:
    """Parse #RRGGBB or #RGB to sRGB float64 [0, 1]."""
    h = hex_str.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(ch * 2 for ch in h)
    if len(h) != 6:
        raise ValueError(f"Invalid hex color: {hex_str}")
    return (
        np.array([int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)], dtype=np.float64)
        / 255.0
    )


def _build_vienot_matrix(kind: str) -> np.ndarray:
    """Derive exact Vienot, Brettel & Mollon (1999) dichromacy matrix in linear RGB.

    Projects the missing cone channel onto the plane spanned by D65 white (1,1,1)
    and primary blue (0,0,1) in Hunt-Pointer-Estevez LMS space, preserving exact
    achromatic white-point invariance and blue-yellow perception.
    """
    w_lms = RGB_TO_LMS @ np.array([1.0, 1.0, 1.0])
    b_lms = RGB_TO_LMS @ np.array([0.0, 0.0, 1.0])

    proj = np.eye(3, dtype=np.float64)
    if kind == "protanopia":
        A = np.array([[w_lms[1], w_lms[2]], [b_lms[1], b_lms[2]]], dtype=np.float64)
        rhs = np.array([w_lms[0], b_lms[0]], dtype=np.float64)
        a_p, b_p = np.linalg.solve(A, rhs)
        proj[0] = [0.0, a_p, b_p]
    elif kind == "deuteranopia":
        A = np.array([[w_lms[0], w_lms[2]], [b_lms[0], b_lms[2]]], dtype=np.float64)
        rhs = np.array([w_lms[1], b_lms[1]], dtype=np.float64)
        a_d, b_d = np.linalg.solve(A, rhs)
        proj[1] = [a_d, 0.0, b_d]
    else:
        raise ValueError(f"Unsupported CVD type: {kind}")

    return LMS_TO_RGB @ proj @ RGB_TO_LMS


CVD_MATRICES = {
    "deuteranopia": _build_vienot_matrix("deuteranopia"),
    "protanopia": _build_vienot_matrix("protanopia"),
}


# ---------------------------------------------------------------------------
# 2. Engine A: Visual Saliency & First-800ms IOR Fixation Scanpath
# ---------------------------------------------------------------------------


def _normalize_01(arr: np.ndarray) -> np.ndarray:
    mn = float(np.min(arr))
    mx = float(np.max(arr))
    if mx - mn < 1e-12:
        return np.zeros_like(arr, dtype=np.float64)
    return (arr - mn) / (mx - mn)


def _itti_koch_norm(feature_map: np.ndarray) -> np.ndarray:
    """Itti, Koch & Niebur (1998) N(.) operator.

    Promotes maps with isolated pop-out peaks and suppresses maps saturated with
    uniform competing peaks (e.g., dense bullet walls).
    """
    m = _normalize_01(feature_map)
    local_max = (m == maximum_filter(m, size=7)) & (m > 0.12)
    peaks = m[local_max]
    if len(peaks) <= 1:
        return m
    sorted_peaks = np.sort(peaks)
    mean_others = float(np.mean(sorted_peaks[:-1]))
    weight = (1.0 - mean_others) ** 2
    return m * max(0.08, weight)


def _spectral_residual_saliency(lum: np.ndarray) -> np.ndarray:
    """Hou & Zhang (CVPR 2007) Spectral Residual saliency on a 2D feature channel."""
    fft = np.fft.fft2(lum)
    amp = np.log(np.abs(fft) + 1e-8)
    phase = np.angle(fft)
    residual = amp - uniform_filter(amp, size=3, mode="wrap")
    recon = np.fft.ifft2(np.exp(residual + 1j * phase))
    sal = np.abs(recon) ** 2
    sal = gaussian_filter(sal, sigma=2.8)
    return _normalize_01(sal)


def compute_saliency_and_scanpath(
    rgb_u8: np.ndarray,
    focal_bbox: list[float] | None = None,
    work_w: int = 256,
    work_h: int = 144,
    num_fixations: int = 3,
) -> dict[str, Any]:
    """Compute bottom-up visual saliency map and Top-3 IOR fixations (~0-800ms)."""
    orig_h, orig_w = rgb_u8.shape[:2]
    small = (
        np.asarray(
            Image.fromarray(rgb_u8).resize((work_w, work_h), Image.Resampling.BILINEAR),
            dtype=np.float64,
        )
        / 255.0
    )

    lab = srgb_to_lab(small)
    L = lab[..., 0] / 100.0
    a_ch = lab[..., 1] / 128.0
    b_ch = lab[..., 2] / 128.0
    chroma = np.hypot(a_ch, b_ch)

    # Channel 1: Spectral Residual (Hou & Zhang 2007) on luminance & chroma
    s_sr = 0.72 * _spectral_residual_saliency(L) + 0.28 * _spectral_residual_saliency(chroma)
    s_sr = _itti_koch_norm(s_sr)

    # Channel 2: Multi-scale center-surround luminance contrast (Itti-Koch)
    lum_scales = [(1.2, 4.2), (2.6, 8.8), (5.2, 16.5)]
    c_lum = np.zeros_like(L)
    for sc, ss in lum_scales:
        dog = np.abs(gaussian_filter(L, sigma=sc) - gaussian_filter(L, sigma=ss))
        c_lum += _itti_koch_norm(dog)
    c_lum = _itti_koch_norm(c_lum)

    # Channel 3: Color-opponent center-surround + chroma pop-out (CIE a*, b*)
    c_col = np.zeros_like(L)
    for sc, ss in [(1.4, 5.2), (3.2, 11.0)]:
        dog_a = np.abs(gaussian_filter(a_ch, sigma=sc) - gaussian_filter(a_ch, sigma=ss))
        dog_b = np.abs(gaussian_filter(b_ch, sigma=sc) - gaussian_filter(b_ch, sigma=ss))
        c_col += _itti_koch_norm(np.hypot(dog_a, dog_b))
    bg_chroma = float(np.median(chroma))
    chroma_pop = np.maximum(0.0, chroma - bg_chroma)
    c_col = _itti_koch_norm(
        c_col + 0.9 * _itti_koch_norm(gaussian_filter(chroma_pop, sigma=1.6))
    )

    # Channel 4: Edge / structural contrast surprise
    gx = np.diff(L, axis=1, prepend=L[:, :1])
    gy = np.diff(L, axis=0, prepend=L[:1, :])
    grad = np.hypot(gx, gy)
    edge_contrast = np.abs(gaussian_filter(grad, sigma=1.6) - gaussian_filter(grad, sigma=7.5))
    c_edge = _itti_koch_norm(edge_contrast + 0.35 * gaussian_filter(grad, sigma=2.2))

    # Weighted fusion of 4 orthogonal bottom-up feature maps
    raw_sal = 0.28 * s_sr + 0.30 * c_lum + 0.24 * c_col + 0.18 * c_edge
    raw_sal = gaussian_filter(raw_sal, sigma=3.0)

    # Mild human center / upper-left reading-entry prior (Tatler 2007, ~14% modulation)
    yy, xx = np.mgrid[0:work_h, 0:work_w]
    xn = xx / max(1, work_w - 1)
    yn = yy / max(1, work_h - 1)
    center_prior = np.exp(-(((xn - 0.47) / 0.42) ** 2 + ((yn - 0.44) / 0.44) ** 2))
    sal = raw_sal * (0.86 + 0.14 * center_prior)
    sal = _normalize_01(sal)

    # Suppress tiny 2% outer viewport border artifacts (frame edge bleed)
    border_x = max(2, int(work_w * 0.02))
    border_y = max(2, int(work_h * 0.02))
    sal[:border_y, :] *= 0.25
    sal[-border_y:, :] *= 0.25
    sal[:, :border_x] *= 0.25
    sal[:, -border_x:] *= 0.25
    sal = _normalize_01(sal)

    # Shannon entropy of normalized saliency distribution (focus vs. scatter)
    p = sal.ravel()
    p_sum = float(np.sum(p))
    if p_sum > 1e-12:
        p = p / p_sum
        ent = -float(np.sum(p * np.log2(p + 1e-15)))
        max_ent = math.log2(len(p))
        saliency_entropy = round(ent / max_ent, 4)
    else:
        saliency_entropy = 1.0

    # Iterative Top-K Fixation Selection with Gaussian Inhibition-of-Return (IOR)
    fixation_times_ms = [180, 460, 740, 1020, 1300]
    ior_sigma_x = work_w * 0.088
    ior_sigma_y = work_h * 0.115
    work_sal = sal.copy()

    # Foveal tolerance radius (~2.4 deg at 15m -> ~3.4% of frame width)
    fovea_pad_x = orig_w * 0.034
    fovea_pad_y = orig_h * 0.042

    fixations = []
    focal_hit_rank: int | None = None
    first_fix_dist_px: float | None = None

    for k in range(num_fixations):
        flat_idx = int(np.argmax(work_sal))
        fy_s, fx_s = divmod(flat_idx, work_w)
        strength = float(sal[fy_s, fx_s])
        fx_px = (fx_s + 0.5) * (orig_w / work_w)
        fy_px = (fy_s + 0.5) * (orig_h / work_h)

        hits_focal = False
        if focal_bbox is not None:
            bx, by, bw, bh = focal_bbox
            if (
                (bx - fovea_pad_x) <= fx_px <= (bx + bw + fovea_pad_x)
                and (by - fovea_pad_y) <= fy_px <= (by + bh + fovea_pad_y)
            ):
                hits_focal = True
                if focal_hit_rank is None:
                    focal_hit_rank = k + 1
            if k == 0:
                dx = max(0.0, max(bx - fx_px, fx_px - (bx + bw)))
                dy = max(0.0, max(by - fy_px, fy_px - (by + bh)))
                first_fix_dist_px = round(math.hypot(dx, dy), 1)

        fixations.append(
            {
                "rank": k + 1,
                "time_ms": fixation_times_ms[k] if k < len(fixation_times_ms) else 180 + k * 280,
                "x": round(fx_px, 1),
                "y": round(fy_px, 1),
                "x_norm": round(fx_px / orig_w, 4),
                "y_norm": round(fy_px / orig_h, 4),
                "strength": round(strength, 3),
                "hits_focal": hits_focal,
            }
        )

        # Apply Inhibition-of-Return Gaussian suppression around fixated locus
        ior_mask = 1.0 - 0.92 * np.exp(
            -(((xx - fx_s) / ior_sigma_x) ** 2 + ((yy - fy_s) / ior_sigma_y) ** 2)
        )
        work_sal *= ior_mask

    # Focal target saliency ratio & dominance margin vs competing outside regions
    focal_saliency_ratio = None
    focal_mean_ratio = None
    focal_dominance_margin = None
    if focal_bbox is not None:
        bx, by, bw, bh = focal_bbox
        x0 = max(0, int(math.floor(bx / orig_w * work_w)))
        y0 = max(0, int(math.floor(by / orig_h * work_h)))
        x1 = min(work_w, max(x0 + 1, int(math.ceil((bx + bw) / orig_w * work_w))))
        y1 = min(work_h, max(y0 + 1, int(math.ceil((by + bh) / orig_h * work_h))))
        roi = sal[y0:y1, x0:x1]
        global_p99 = max(1e-6, float(np.percentile(sal, 99.2)))
        global_mean = max(1e-6, float(np.mean(sal)))
        max_inside = float(np.max(roi))
        focal_saliency_ratio = round(min(1.0, max_inside / global_p99), 3)
        focal_mean_ratio = round(float(np.mean(roi)) / global_mean, 2)

        # Mask out focal bbox (+ 3% exclusion halo) to measure strongest non-focal competitor
        pad_x = max(2, int(round(work_w * 0.03)))
        pad_y = max(2, int(round(work_h * 0.03)))
        outside = sal.copy()
        outside[
            max(0, y0 - pad_y) : min(work_h, y1 + pad_y),
            max(0, x0 - pad_x) : min(work_w, x1 + pad_x),
        ] = 0.0
        max_outside = float(np.max(outside))
        focal_dominance_margin = round(max_inside - max_outside, 3)

    if focal_bbox is None:
        status = "UNSCORED"
    elif (
        focal_hit_rank == 1
        and (focal_saliency_ratio or 0.0) >= 0.80
        and (focal_dominance_margin or 0.0) >= 0.06
    ):
        status = "PASS"
    elif (
        focal_hit_rank is None
        or focal_hit_rank >= 3
        or (focal_dominance_margin is not None and focal_dominance_margin < -0.05)
    ):
        status = "FAIL"
    else:
        status = "WARN"

    return {
        "saliency_map": sal,
        "fixations": fixations,
        "focal_hit_rank": focal_hit_rank,
        "focalHitRank": focal_hit_rank,
        "focal_hit_800ms": focal_hit_rank is not None and focal_hit_rank <= 3,
        "focal_saliency_ratio": focal_saliency_ratio,
        "focal_dominance_margin": focal_dominance_margin,
        "focal_concentration_vs_mean": focal_mean_ratio,
        "first_fixation_edge_distance_px": first_fix_dist_px,
        "saliency_entropy": saliency_entropy,
        "status": status,
    }


# ---------------------------------------------------------------------------
# 3. Engine B: Dual-Channel Split-Attention Physics
# ---------------------------------------------------------------------------

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
    "has", "have", "in", "into", "is", "it", "its", "of", "on", "or", "our",
    "that", "the", "their", "them", "they", "this", "to", "us", "was", "we",
    "were", "what", "when", "where", "which", "who", "why", "will", "with",
    "you", "your", "not", "no", "so", "if", "then", "than", "too", "very",
    "can", "could", "should", "would", "just", "only", "all", "every", "each",
}


def _content_tokens(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9%$+\-.]+", text.lower())
    return {w for w in words if len(w) >= 2 and w not in STOPWORDS}


def _word_count(text: str) -> int:
    return len(re.findall(r"[A-Za-z0-9%$+\-.]+", text or ""))


def compute_dual_channel_physics(beat: dict[str, Any]) -> dict[str, Any]:
    """Compute reading-time vs. beat-duration collision and verbal channel overlap."""
    spoken_text = str(beat.get("spoken_text") or beat.get("spoken") or "")
    spoken_words = int(beat.get("spoken_words") or _word_count(spoken_text))
    duration_s = float(beat.get("duration_s") or beat.get("duration") or max(3.0, spoken_words / 2.4))

    blocks = beat.get("on_screen_blocks") or []
    on_screen_texts = [str(b.get("text", "") or "") for b in blocks]
    block_word_counts = [_word_count(t) for t in on_screen_texts]
    total_on_screen_words = sum(block_word_counts)
    n_blocks = len([c for c in block_word_counts if c > 0])

    # Concurrent-listening reading model (Mayer & Moreno 2003 phonological loop interference):
    # - Holistic anchor labels / hero numbers (<= 6 words, non-prose): ~0.20s + 0.16s/word
    # - Concise headlines / chart legends (<= 10 words, non-prose): ~0.25s + 0.22s/word
    # - Continuous prose / bullet clauses (> 10 words or body/caption): ~158 WPM (0.38s/word)
    # - Saccade & visual search latency between separate text blocks: 0.22s per switch
    block_read_s = 0.0
    for b, wc in zip(blocks, block_word_counts):
        if wc <= 0:
            continue
        role = str(b.get("role", "label")).lower()
        if wc <= 6 and role in {"kicker", "hero", "label", "badge", "stat"}:
            block_read_s += 0.20 + wc * 0.16
        elif wc <= 10 and role in {"headline", "kicker", "label", "badge", "stat", "hero"}:
            block_read_s += 0.25 + wc * 0.22
        else:
            block_read_s += 0.35 + wc * 0.38

    saccade_overhead_s = 0.22 * max(0, n_blocks - 1)
    reading_time_s = round(block_read_s + saccade_overhead_s, 2)
    read_budget_ratio = round(reading_time_s / max(0.5, duration_s), 3)

    spoken_tokens = _content_tokens(spoken_text)
    screen_tokens = _content_tokens(" ".join(on_screen_texts))
    if spoken_tokens and screen_tokens:
        overlap_count = len(spoken_tokens & screen_tokens)
        jaccard = overlap_count / len(spoken_tokens | screen_tokens)
        screen_in_spoken = overlap_count / len(screen_tokens)
    else:
        jaccard = 0.0
        screen_in_spoken = 0.0

    spoken_wpm = round((spoken_words / max(0.5, duration_s)) * 60.0, 1)

    if total_on_screen_words <= 18 and read_budget_ratio <= 0.42:
        collision_type = "ANCHOR_SYNERGY"
        diagnosis = (
            f"Clean visual anchor ({total_on_screen_words} words, {reading_time_s:.1f}s read "
            f"in {duration_s:.1f}s beat): audience absorbs frame in one glance and stays with your voice."
        )
    elif total_on_screen_words >= 24 and screen_in_spoken >= 0.45:
        collision_type = "REDUNDANCY_COLLISION"
        diagnosis = (
            f"Mayer redundancy collision ({total_on_screen_words} on-screen words, "
            f"{int(screen_in_spoken * 100)}% lexical overlap with speech): viewers read ahead of your voice."
        )
    elif total_on_screen_words >= 20 and screen_in_spoken < 0.30:
        collision_type = "DIVERGENT_SPLIT_ATTENTION"
        diagnosis = (
            f"Severe split-attention collision ({total_on_screen_words} words, {reading_time_s:.1f}s read "
            f"vs {duration_s:.1f}s spoken, only {int(screen_in_spoken * 100)}% overlap): two competing verbal streams."
        )
    elif read_budget_ratio > 0.55:
        collision_type = "READING_BUDGET_OVERFLOW"
        diagnosis = (
            f"Reading time ({reading_time_s:.1f}s) consumes {int(read_budget_ratio * 100)}% of the "
            f"{duration_s:.1f}s beat; viewers cannot listen and parse {n_blocks} text blocks together."
        )
    else:
        collision_type = "MILD_LOAD"
        diagnosis = (
            f"Moderate verbal load ({total_on_screen_words} words across {n_blocks} blocks, "
            f"{int(read_budget_ratio * 100)}% of beat duration)."
        )

    # Composite Cognitive Load Index (0-100, <=35 CLEAR, 35-60 STRAINED, >60 COLLISION)
    budget_score = min(55.0, (read_budget_ratio / 0.85) * 55.0)
    word_excess_score = min(28.0, max(0.0, (total_on_screen_words - 16) / 38.0) * 28.0)
    block_score = min(12.0, max(0.0, (n_blocks - 3) / 6.0) * 12.0)
    channel_penalty = 0.0
    if collision_type == "DIVERGENT_SPLIT_ATTENTION":
        channel_penalty = 14.0
    elif collision_type == "REDUNDANCY_COLLISION":
        channel_penalty = 10.0
    elif collision_type == "READING_BUDGET_OVERFLOW":
        channel_penalty = 8.0

    cognitive_load_index = round(
        min(100.0, budget_score + word_excess_score + block_score + channel_penalty), 1
    )
    if cognitive_load_index <= 35.0:
        status = "CLEAR"
    elif cognitive_load_index <= 60.0:
        status = "STRAINED"
    else:
        status = "COLLISION"

    return {
        "spoken_words": spoken_words,
        "duration_s": round(duration_s, 2),
        "spoken_wpm": spoken_wpm,
        "on_screen_words": total_on_screen_words,
        "on_screen_blocks": n_blocks,
        "reading_time_s": reading_time_s,
        "read_budget_ratio": read_budget_ratio,
        "lexical_jaccard": round(jaccard, 3),
        "screen_in_spoken_overlap": round(screen_in_spoken, 3),
        "cognitive_load_index": cognitive_load_index,
        "collision_type": collision_type,
        "status": status,
        "diagnosis": diagnosis,
    }


# ---------------------------------------------------------------------------
# 4. Engine C: 15m Bright-Room Projector Optics Simulation
# ---------------------------------------------------------------------------


def simulate_projector_15m(
    rgb_u8: np.ndarray,
    ambient_veiling: float = 0.088,
    contrast_gain: float = 0.83,
    blur_sigma_px: float = 1.9,
    desat_amount: float = 0.18,
) -> np.ndarray:
    """Simulate a 1920x1080 frame on a bright boardroom projector viewed from 15m.

    Operates in physical linear light:
      1. sRGB -> linear radiance
      2. Slight lens optical hot-spot / corner brightness falloff (~10% at edges)
      3. Diffuse room ambient veiling glare (warm overhead lighting raising black floor)
      4. Projector chroma washout + highlight compression
      5. 15m angular acuity + slight projector misfocus Gaussian PSF blur
      6. Linear -> sRGB
    """
    lin = srgb_to_linear(rgb_u8.astype(np.float64) / 255.0)
    h, w = lin.shape[:2]

    yy, xx = np.mgrid[0:h, 0:w]
    r2 = ((xx / max(1, w - 1) - 0.5) * 1.6) ** 2 + ((yy / max(1, h - 1) - 0.5) * 1.6) ** 2
    vignette = (1.0 - 0.095 * np.clip(r2, 0.0, 1.2))[..., None]

    Y = linear_rgb_to_luminance(lin)[..., None]
    lin_desat = lin * (1.0 - desat_amount) + Y * desat_amount

    veiling = np.array([1.00, 0.99, 0.94], dtype=np.float64) * ambient_veiling
    proj_lin = np.clip(veiling + contrast_gain * vignette * lin_desat, 0.0, 1.0)

    proj_blur = np.stack(
        [gaussian_filter(proj_lin[..., c], sigma=blur_sigma_px) for c in range(3)],
        axis=-1,
    )
    proj_srgb = linear_to_srgb(proj_blur)
    return np.clip(np.round(proj_srgb * 255.0), 0, 255).astype(np.uint8)


def _region_contrast_and_mtf(
    orig_lum: np.ndarray,
    proj_lum: np.ndarray,
    bbox: list[float],
    contrast_gain: float = 0.83,
) -> dict[str, float]:
    """Measure WCAG relative luminance contrast and Optical MTF stroke modulation survival."""
    h, w = orig_lum.shape
    x0 = max(0, int(round(bbox[0])))
    y0 = max(0, int(round(bbox[1])))
    x1 = min(w, max(x0 + 4, int(round(bbox[0] + bbox[2]))))
    y1 = min(h, max(y0 + 4, int(round(bbox[1] + bbox[3]))))

    o_roi = orig_lum[y0:y1, x0:x1]
    p_roi = proj_lum[y0:y1, x0:x1]

    # 99.3rd/0.7th percentiles capture crisp text strokes against local background
    o_hi, o_lo = float(np.percentile(o_roi, 99.3)), float(np.percentile(o_roi, 0.7))
    p_hi, p_lo = float(np.percentile(p_roi, 99.3)), float(np.percentile(p_roi, 0.7))

    wcag_orig = (o_hi + 0.05) / (o_lo + 0.05)
    wcag_proj = (p_hi + 0.05) / (p_lo + 0.05)

    # Optical MTF (Modulation Transfer Function) stroke survival
    o_mod = max(1e-5, o_hi - o_lo)
    p_mod = max(0.0, p_hi - p_lo)
    mtf_retention = min(1.0, p_mod / max(1e-5, contrast_gain * o_mod))

    return {
        "wcag_original": round(wcag_orig, 2),
        "wcag_projector_15m": round(wcag_proj, 2),
        "mtf_retention": round(mtf_retention, 3),
    }


def evaluate_projector_legibility(
    orig_u8: np.ndarray,
    proj_u8: np.ndarray,
    beat: dict[str, Any],
) -> dict[str, Any]:
    """Audit legibility survival under 15m bright-room projector optics."""
    orig_lum = linear_rgb_to_luminance(srgb_to_linear(orig_u8.astype(np.float64) / 255.0))
    proj_lum = linear_rgb_to_luminance(srgb_to_linear(proj_u8.astype(np.float64) / 255.0))

    blocks = beat.get("on_screen_blocks") or []
    block_reports = []
    failing_blocks = []

    for idx, blk in enumerate(blocks):
        bbox = blk.get("bbox")
        if not bbox or len(bbox) != 4:
            continue
        font_px = float(blk.get("font_px") or 28.0)
        stats = _region_contrast_and_mtf(orig_lum, proj_lum, bbox)

        contrast_norm = min(1.0, max(0.0, (stats["wcag_projector_15m"] - 1.3) / 3.4))
        mtf_norm = min(1.0, max(0.0, (stats["mtf_retention"] - 0.25) / 0.65))
        size_norm = min(1.0, max(0.10, (font_px - 10.0) / 18.0))
        blk_score = round((0.48 * contrast_norm + 0.28 * mtf_norm + 0.24 * size_norm) * 100.0, 1)

        blk_status = "PASS"
        reasons = []
        if stats["wcag_projector_15m"] < 2.2:
            blk_status = "FAIL"
            reasons.append(f"projected contrast collapsed to {stats['wcag_projector_15m']:.2f}:1 (<2.2:1)")
        elif stats["wcag_projector_15m"] < 2.8:
            blk_status = "WARN"
            reasons.append(f"borderline projected contrast ({stats['wcag_projector_15m']:.2f}:1)")
        if font_px < 22.0:
            blk_status = "FAIL"
            reasons.append(f"font {int(font_px)}px below 15m legibility floor (24px)")
        if stats["mtf_retention"] < 0.50:
            if blk_status != "FAIL":
                blk_status = "WARN"
            reasons.append(f"strokes attenuate heavily at 15m ({int(stats['mtf_retention'] * 100)}% MTF)")

        rep = {
            "block_index": idx,
            "role": blk.get("role", "text"),
            "font_px": font_px,
            "text_preview": str(blk.get("text", ""))[:48],
            **stats,
            "legibility_score": blk_score,
            "status": blk_status,
            "reasons": reasons,
        }
        block_reports.append(rep)
        if blk_status == "FAIL":
            failing_blocks.append(rep)

    focal_bbox = beat.get("focal_bbox")
    focal_stats = _region_contrast_and_mtf(orig_lum, proj_lum, focal_bbox) if focal_bbox else None

    if block_reports:
        mean_score = float(np.mean([b["legibility_score"] for b in block_reports]))
        min_score = float(np.min([b["legibility_score"] for b in block_reports]))
        legibility_retention_score = round(0.55 * mean_score + 0.45 * min_score, 1)
        worst_proj_wcag = round(min(b["wcag_projector_15m"] for b in block_reports), 2)
        min_font_px = min(b["font_px"] for b in block_reports)
    else:
        # Frame-wide fallback when no text_blocks metadata was supplied
        h, w = orig_lum.shape
        frame_stats = _region_contrast_and_mtf(orig_lum, proj_lum, [0, 0, w, h])
        worst_proj_wcag = focal_stats["wcag_projector_15m"] if focal_stats else frame_stats["wcag_projector_15m"]
        mtf_val = focal_stats["mtf_retention"] if focal_stats else frame_stats["mtf_retention"]
        c_norm = min(1.0, max(0.0, (worst_proj_wcag - 1.3) / 3.4))
        m_norm = min(1.0, max(0.0, (mtf_val - 0.25) / 0.65))
        legibility_retention_score = round((0.60 * c_norm + 0.40 * m_norm) * 100.0, 1)
        min_font_px = None

    if failing_blocks or legibility_retention_score < 62.0 or worst_proj_wcag < 2.2:
        status = "FAIL"
    elif legibility_retention_score < 80.0:
        status = "WARN"
    else:
        status = "PASS"

    return {
        "legibility_retention_score": legibility_retention_score,
        "worst_block_wcag_projector_15m": worst_proj_wcag,
        "min_font_px": min_font_px,
        "focal_contrast": focal_stats,
        "failing_block_count": len(failing_blocks),
        "blocks": block_reports,
        "status": status,
    }


# ---------------------------------------------------------------------------
# 5. Engine D: CVD Simulation (Deuteranopia & Protanopia) + Distinguishability
# ---------------------------------------------------------------------------


def simulate_cvd(rgb_u8: np.ndarray, kind: str = "deuteranopia") -> np.ndarray:
    """Apply Vienot/Brettel (1999) dichromacy transform in linear light."""
    mat = CVD_MATRICES[kind]
    lin = srgb_to_linear(rgb_u8.astype(np.float64) / 255.0)
    proj = np.clip(lin @ mat.T, 0.0, 1.0)
    srgb = linear_to_srgb(proj)
    return np.clip(np.round(srgb * 255.0), 0, 255).astype(np.uint8)


def _simulate_cvd_color(srgb_vec: np.ndarray, kind: str) -> np.ndarray:
    mat = CVD_MATRICES[kind]
    lin = srgb_to_linear(srgb_vec)
    return linear_to_srgb(np.clip(mat @ lin, 0.0, 1.0))


def _delta_e76(srgb1: np.ndarray, srgb2: np.ndarray) -> float:
    lab1 = srgb_to_lab(srgb1[None, :])[0]
    lab2 = srgb_to_lab(srgb2[None, :])[0]
    return float(np.linalg.norm(lab1 - lab2))


def evaluate_cvd_accessibility(
    orig_u8: np.ndarray,
    deut_u8: np.ndarray,
    prot_u8: np.ndarray,
    beat: dict[str, Any],
) -> dict[str, Any]:
    """Audit chart series distinguishability under Deuteranopia & Protanopia."""
    series = beat.get("series_colors") or []
    pair_reports = []

    if len(series) >= 2:
        for i in range(len(series)):
            for j in range(i + 1, len(series)):
                c1 = hex_to_srgb(series[i]["hex"])
                c2 = hex_to_srgb(series[j]["hex"])
                c1_d, c2_d = (
                    _simulate_cvd_color(c1, "deuteranopia"),
                    _simulate_cvd_color(c2, "deuteranopia"),
                )
                c1_p, c2_p = (
                    _simulate_cvd_color(c1, "protanopia"),
                    _simulate_cvd_color(c2, "protanopia"),
                )

                de_norm = _delta_e76(c1, c2)
                de_deut = _delta_e76(c1_d, c2_d)
                de_prot = _delta_e76(c1_p, c2_p)

                y1_d = float(linear_rgb_to_luminance(srgb_to_linear(c1_d)))
                y2_d = float(linear_rgb_to_luminance(srgb_to_linear(c2_d)))
                y1_p = float(linear_rgb_to_luminance(srgb_to_linear(c1_p)))
                y2_p = float(linear_rgb_to_luminance(srgb_to_linear(c2_p)))
                lum_sep_deut = abs(y1_d - y2_d)
                lum_sep_prot = abs(y1_p - y2_p)

                has_secondary_encoding = bool(
                    series[i].get("pattern") != series[j].get("pattern")
                    and (series[i].get("pattern") or series[j].get("pattern"))
                )
                worst_de = min(de_deut, de_prot)
                worst_lum = min(lum_sep_deut, lum_sep_prot)

                if worst_de < 18.0 and not has_secondary_encoding:
                    p_status = "FAIL"
                elif worst_de < 26.0 and worst_lum < 0.12 and not has_secondary_encoding:
                    p_status = "WARN"
                else:
                    p_status = "PASS"

                pair_reports.append(
                    {
                        "pair": f"{series[i].get('label', i)} vs {series[j].get('label', j)}",
                        "hex_a": series[i]["hex"],
                        "hex_b": series[j]["hex"],
                        "delta_e_normal": round(de_norm, 1),
                        "delta_e_deuteranopia": round(de_deut, 1),
                        "delta_e_protanopia": round(de_prot, 1),
                        "min_cvd_delta_e": round(worst_de, 1),
                        "min_cvd_lum_sep": round(worst_lum, 3),
                        "redundant_pattern_encoding": has_secondary_encoding,
                        "status": p_status,
                    }
                )

    o_sm = (
        np.asarray(
            Image.fromarray(orig_u8).resize((256, 144), Image.Resampling.BILINEAR),
            dtype=np.float64,
        )
        / 255.0
    )
    d_sm = (
        np.asarray(
            Image.fromarray(deut_u8).resize((256, 144), Image.Resampling.BILINEAR),
            dtype=np.float64,
        )
        / 255.0
    )
    p_sm = (
        np.asarray(
            Image.fromarray(prot_u8).resize((256, 144), Image.Resampling.BILINEAR),
            dtype=np.float64,
        )
        / 255.0
    )

    o_lab = srgb_to_lab(o_sm)
    d_lab = srgb_to_lab(d_sm)
    p_lab = srgb_to_lab(p_sm)

    chroma_mask = np.hypot(o_lab[..., 1], o_lab[..., 2]) > 18.0
    if np.any(chroma_mask):
        shift_deut = float(np.mean(np.linalg.norm(o_lab[chroma_mask] - d_lab[chroma_mask], axis=-1)))
        shift_prot = float(np.mean(np.linalg.norm(o_lab[chroma_mask] - p_lab[chroma_mask], axis=-1)))
    else:
        shift_deut = 0.0
        shift_prot = 0.0

    if pair_reports:
        min_cvd_de = min(p["min_cvd_delta_e"] for p in pair_reports)
        min_cvd_lum = min(p["min_cvd_lum_sep"] for p in pair_reports)
        if any(p["status"] == "FAIL" for p in pair_reports):
            status = "FAIL"
        elif any(p["status"] == "WARN" for p in pair_reports):
            status = "WARN"
        else:
            status = "PASS"
    else:
        min_cvd_de = None
        min_cvd_lum = None
        status = "PASS"

    return {
        "series_pairs": pair_reports,
        "min_cvd_delta_e": min_cvd_de,
        "min_cvd_lum_sep": min_cvd_lum,
        "chromatic_pixel_shift_deut": round(shift_deut, 1),
        "chromatic_pixel_shift_prot": round(shift_prot, 1),
        "status": status,
    }


# ---------------------------------------------------------------------------
# 6. Visual Overlay Renderer (Saliency + Scanpath + Focal Target Box)
# ---------------------------------------------------------------------------


def _inferno_lut() -> np.ndarray:
    """256x3 perceptual Inferno-inspired colormap LUT."""
    stops = np.array(
        [
            [0.00, 10, 8, 28],
            [0.22, 66, 15, 110],
            [0.45, 158, 39, 98],
            [0.68, 226, 87, 46],
            [0.86, 250, 168, 26],
            [1.00, 252, 252, 180],
        ],
        dtype=np.float64,
    )
    xs = np.linspace(0.0, 1.0, 256)
    lut = np.zeros((256, 3), dtype=np.uint8)
    for c in range(3):
        lut[:, c] = np.clip(
            np.round(np.interp(xs, stops[:, 0], stops[:, c + 1])), 0, 255
        ).astype(np.uint8)
    return lut


INFERNO_LUT = _inferno_lut()


def _load_font(size: int, mono: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        [
            "/System/Library/Fonts/Menlo.ttc",
            "/System/Library/Fonts/SFNSMono.ttf",
            "/Library/Fonts/Courier New.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        ]
        if mono
        else [
            "/System/Library/Fonts/SFNS.ttf",
            "/System/Library/Fonts/Helvetica.ttc",
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def _draw_dashed_rect(
    draw: ImageDraw.ImageDraw,
    bbox: list[float],
    color: tuple[int, int, int, int],
    width: int = 4,
    dash: int = 18,
    gap: int = 10,
) -> None:
    x0, y0, w, h = bbox
    x1, y1 = x0 + w, y0 + h
    x = x0
    while x < x1:
        nx = min(x1, x + dash)
        draw.line([(x, y0), (nx, y0)], fill=color, width=width)
        draw.line([(x, y1), (nx, y1)], fill=color, width=width)
        x += dash + gap
    y = y0
    while y < y1:
        ny = min(y1, y + dash)
        draw.line([(x0, y), (x0, ny)], fill=color, width=width)
        draw.line([(x1, y), (x1, ny)], fill=color, width=width)
        y += dash + gap


def render_saliency_overlay(
    orig_u8: np.ndarray,
    att: dict[str, Any],
    focal_bbox: list[float] | None = None,
) -> np.ndarray:
    """Render saliency heat-map + intended focal bracket + Top-3 IOR scanpath overlay."""
    h, w = orig_u8.shape[:2]
    sal_small = att["saliency_map"]
    sal_u8 = np.clip(np.round(sal_small * 255.0), 0, 255).astype(np.uint8)
    sal_full = (
        np.asarray(
            Image.fromarray(sal_u8).resize((w, h), Image.Resampling.BICUBIC),
            dtype=np.float64,
        )
        / 255.0
    )

    idx = np.clip(np.round(sal_full * 255.0), 0, 255).astype(np.int32)
    heat_rgb = INFERNO_LUT[idx].astype(np.float64)
    alpha = np.clip(np.power(sal_full, 1.05) * 0.68, 0.0, 0.68)[..., None]
    base = orig_u8.astype(np.float64) * 0.88
    blended = np.clip(base * (1.0 - alpha) + heat_rgb * alpha, 0, 255).astype(np.uint8)

    img = Image.fromarray(blended, mode="RGB").convert("RGBA")
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    scale = max(0.55, min(1.0, w / 1920.0))
    font_mono = _load_font(max(13, int(round(22 * scale))), mono=True)
    font_num = _load_font(max(18, int(round(30 * scale))), mono=False)

    if focal_bbox is not None:
        _draw_dashed_rect(
            draw,
            focal_bbox,
            (56, 232, 200, 235),
            width=max(2, int(round(4 * scale))),
            dash=max(10, int(round(18 * scale))),
            gap=max(6, int(round(10 * scale))),
        )
        bx, by = focal_bbox[0], focal_bbox[1]
        tag_h = max(22, int(round(32 * scale)))
        tag_y = max(10, by - tag_h - 6)
        tag = "INTENDED FOCAL"
        tw = draw.textlength(tag, font=font_mono)
        draw.rounded_rectangle(
            [bx, tag_y, bx + tw + 18, tag_y + tag_h],
            radius=6,
            fill=(8, 18, 26, 220),
            outline=(56, 232, 200, 235),
            width=2,
        )
        draw.text((bx + 9, tag_y + 4), tag, fill=(140, 255, 232, 255), font=font_mono)

    fixs = att["fixations"]
    for i in range(len(fixs) - 1):
        p0 = (fixs[i]["x"], fixs[i]["y"])
        p1 = (fixs[i + 1]["x"], fixs[i + 1]["y"])
        draw.line([p0, p1], fill=(10, 12, 18, 190), width=max(4, int(round(8 * scale))))
        draw.line([p0, p1], fill=(255, 255, 255, 235), width=max(2, int(round(4 * scale))))

    radii = [int(round(r * scale)) for r in (44, 36, 30)]
    for i, f in enumerate(fixs):
        cx, cy = f["x"], f["y"]
        r = radii[i] if i < len(radii) else max(16, int(round(28 * scale)))
        hit = bool(f["hits_focal"])
        ring_col = (52, 211, 153, 255) if hit else (251, 113, 133, 255)
        fill_col = (10, 36, 28, 215) if hit else (48, 12, 20, 215)

        draw.ellipse(
            [cx - r - 4, cy - r - 4, cx + r + 4, cy + r + 4],
            outline=(0, 0, 0, 175),
            width=max(3, int(round(6 * scale))),
        )
        draw.ellipse(
            [cx - r, cy - r, cx + r, cy + r],
            fill=fill_col,
            outline=ring_col,
            width=max(3, int(round(5 * scale))),
        )

        label = str(f["rank"])
        bbox_t = draw.textbbox((0, 0), label, font=font_num)
        tw = bbox_t[2] - bbox_t[0]
        th = bbox_t[3] - bbox_t[1]
        draw.text((cx - tw / 2, cy - th / 2 - 3), label, fill=(255, 255, 255, 255), font=font_num)

        ts = f"{f['time_ms']}ms" + (" HIT" if hit else "")
        ts_w = draw.textlength(ts, font=font_mono)
        pill_h = max(22, int(round(30 * scale)))
        px = min(w - ts_w - 22, max(10, cx - ts_w / 2 - 8))
        py = min(h - pill_h - 8, cy + r + 8)
        draw.rounded_rectangle(
            [px, py, px + ts_w + 16, py + pill_h],
            radius=6,
            fill=(10, 13, 20, 225),
            outline=ring_col,
            width=2,
        )
        draw.text((px + 8, py + 3), ts, fill=(245, 248, 252, 255), font=font_mono)

    hit_rank = att["focal_hit_rank"]
    status = att["status"]
    if focal_bbox is None:
        pill_txt = "SALIENCY SCANPATH (NO FOCAL BBOX)"
        pill_border = (56, 189, 248, 255)
    elif hit_rank is not None:
        dom = att.get("focal_dominance_margin")
        dom_str = f" · dom {dom:+.2f}" if dom is not None else ""
        pill_txt = f"FOCAL HIT: FIX #{hit_rank} ({att['fixations'][hit_rank - 1]['time_ms']}ms){dom_str}"
        pill_border = (
            (52, 211, 153, 255)
            if status == "PASS"
            else ((251, 191, 36, 255) if status == "WARN" else (251, 113, 133, 255))
        )
    else:
        pill_txt = "FOCAL MISSED IN FIRST 800ms"
        pill_border = (251, 113, 133, 255)

    pw = draw.textlength(pill_txt, font=font_mono)
    pill_h = max(28, int(round(40 * scale)))
    px = max(12, w - pw - 40)
    py = 18
    draw.rounded_rectangle(
        [px, py, px + pw + 24, py + pill_h],
        radius=8,
        fill=(9, 12, 18, 235),
        outline=pill_border,
        width=2,
    )
    draw.text((px + 12, py + 6), pill_txt, fill=(250, 252, 255, 255), font=font_mono)

    out = Image.alpha_composite(img, overlay).convert("RGB")
    return np.asarray(out, dtype=np.uint8)


# ---------------------------------------------------------------------------
# 7. Actionable Repairs, Beat Runner & Deck Summary
# ---------------------------------------------------------------------------


def build_repairs(
    att: dict[str, Any],
    dual: dict[str, Any],
    proj: dict[str, Any],
    cvd: dict[str, Any],
) -> list[dict[str, str]]:
    """Generate crisp, actionable cognitive-load / optics / CVD repair hints for tripped gates."""
    repairs: list[dict[str, str]] = []

    if att["status"] == "FAIL":
        dom = att.get("focal_dominance_margin")
        if dom is not None and dom < -0.05 and att["focal_hit_rank"] in (1, 2):
            repairs.append(
                {
                    "gate": "attention",
                    "issue": (
                        f"Secondary-card hijack (focalHitRank={att['focal_hit_rank']}, "
                        f"focal_dominance_margin={dom:+.3f})"
                    ),
                    "repair": (
                        "Unbox or dim competing secondary cards/chrome so the primary focal "
                        "anchor owns Fixation #1 with dominance margin >= +0.06."
                    ),
                }
            )
        else:
            repairs.append(
                {
                    "gate": "attention",
                    "issue": (
                        f"First-800ms focal miss (focalHitRank={att['focal_hit_rank']}, "
                        f"focalSaliencyRatio={att['focal_saliency_ratio']}, "
                        f"dominanceMargin={att['focal_dominance_margin']})"
                    ),
                    "repair": (
                        "Reduce competing visual boxes/banners and isolate the intended focal "
                        "anchor with whitespace, larger type scale, or one signature accent."
                    ),
                }
            )
    elif att["status"] == "WARN":
        dom = att.get("focal_dominance_margin")
        if dom is not None and dom < 0.06:
            repairs.append(
                {
                    "gate": "attention",
                    "severity": "warn",
                    "issue": f"Equal-box visual tie (focal_dominance_margin={dom:+.3f} < +0.06)",
                    "repair": (
                        "Break the visual tie: demote neighbor cards to quiet typography or "
                        "lower contrast so the primary anchor clearly wins Fixation #1."
                    ),
                }
            )

    if dual["status"] == "COLLISION":
        ctype = dual["collision_type"]
        if ctype == "DIVERGENT_SPLIT_ATTENTION":
            hint = (
                "Cut on-screen text to <=18 anchor words aligned with spoken nouns so "
                "listeners are not decoding two competing verbal streams."
            )
        elif ctype == "REDUNDANCY_COLLISION":
            hint = (
                "Strip verbatim spoken prose from the frame; keep only the headline stat "
                "or visual diagram so the room listens instead of reading ahead."
            )
        else:
            hint = (
                "Shorten copy or split into two beats so reading time stays under 45% of "
                f"the {dual['duration_s']}s spoken beat."
            )
        repairs.append(
            {
                "gate": "cognitive_load",
                "issue": (
                    f"{ctype} (CLI={dual['cognitive_load_index']}/100, "
                    f"{dual['on_screen_words']}w -> {dual['reading_time_s']}s read vs "
                    f"{dual['duration_s']}s spoken)"
                ),
                "repair": hint,
            }
        )

    if proj["status"] == "FAIL":
        failed_blks = [b for b in proj.get("blocks", []) if b["status"] == "FAIL"]
        detail = ""
        if failed_blks:
            worst = min(failed_blks, key=lambda b: b["wcag_projector_15m"])
            detail = (
                f" worst block '{worst['text_preview']}' "
                f"({int(worst['font_px'])}px, {worst['wcag_projector_15m']}:1)"
            )
        repairs.append(
            {
                "gate": "projector_15m",
                "issue": (
                    f"15m bright-room projector fail (score={proj['legibility_retention_score']}/100, "
                    f"worstWCAG={proj['worst_block_wcag_projector_15m']}:1){detail}"
                ),
                "repair": (
                    "Raise small labels to >=24px, thicken strokes, and boost figure-ground "
                    "contrast so every block holds >=2.2:1 projected WCAG under 15m glare."
                ),
            }
        )

    if cvd["status"] == "FAIL":
        bad_pairs = [p for p in cvd.get("series_pairs", []) if p["status"] == "FAIL"]
        pair_txt = ", ".join(f"{p['pair']} (dE {p['min_cvd_delta_e']})" for p in bad_pairs[:3])
        repairs.append(
            {
                "gate": "cvd",
                "issue": f"CVD series collapse under Deuteranopia/Protanopia: {pair_txt}",
                "repair": (
                    "Replace red/green encodings with high-luminance-separated hues "
                    "(e.g. cobalt #1D4ED8 vs vermilion #EA580C), add dashed/marker patterns, "
                    "and label series directly at line endpoints."
                ),
            }
        )

    return repairs


def _encode_image_data_uri(rgb_u8: np.ndarray, max_w: int = 1280) -> str:
    """Encode an RGB uint8 array as a compact inline base64 data URI (WEBP with PNG fallback)."""
    im = Image.fromarray(rgb_u8, mode="RGB")
    if im.width > max_w:
        new_h = max(1, round(im.height * (max_w / im.width)))
        im = im.resize((max_w, new_h), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    try:
        im.save(buf, format="WEBP", quality=84, method=4)
        mime = "image/webp"
    except Exception:
        buf = io.BytesIO()
        im.save(buf, format="PNG", optimize=True)
        mime = "image/png"
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:{mime};base64,{b64}"


_COMPOSITION_MODULES: tuple[Any, Any] | None = None


def _load_composition_modules() -> tuple[Any, Any]:
    """Lazily load sibling internal Silhouette Staging & Liúbái QA modules."""
    global _COMPOSITION_MODULES
    if _COMPOSITION_MODULES is not None:
        return _COMPOSITION_MODULES

    here = Path(__file__).resolve().parent
    loaded = []
    for mod_name, filename in (
        ("storysmith_silhouette_check", "silhouette-check.py"),
        ("storysmith_liubai_metric", "liubai-metric.py"),
    ):
        fp = here / filename
        spec = importlib.util.spec_from_file_location(mod_name, fp)
        if spec is None or spec.loader is None:
            raise RuntimeError(f"Could not load composition module: {fp}")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        loaded.append(mod)

    _COMPOSITION_MODULES = (loaded[0], loaded[1])
    return _COMPOSITION_MODULES


def analyze_beat(
    frame_path: Path,
    beat: dict[str, Any],
    out_overlays_dir: Path | None = None,
    include_atlas_images: bool = False,
    with_composition: bool = False,
) -> dict[str, Any]:
    """Run all 4 local vision-science & optics engines (plus optional composition gates) on a beat frame."""
    if not frame_path.exists():
        raise FileNotFoundError(f"Rendered frame not found: {frame_path}")

    orig_u8 = np.asarray(Image.open(frame_path).convert("RGB"), dtype=np.uint8)
    focal_bbox = beat.get("focal_bbox")

    # 1. Saliency & Scanpath
    att = compute_saliency_and_scanpath(orig_u8, focal_bbox=focal_bbox)

    # 2. Dual-Channel Split-Attention Physics
    dual = compute_dual_channel_physics(beat)

    # 3. 15m Bright-Room Projector Optics
    proj_u8 = simulate_projector_15m(orig_u8)
    proj = evaluate_projector_legibility(orig_u8, proj_u8, beat)

    # 4. CVD Simulation (Deuteranopia & Protanopia)
    deut_u8 = simulate_cvd(orig_u8, "deuteranopia")
    prot_u8 = simulate_cvd(orig_u8, "protanopia")
    cvd = evaluate_cvd_accessibility(orig_u8, deut_u8, prot_u8, beat)

    sal_overlay: np.ndarray | None = None
    overlay_paths: dict[str, str] = {}
    if out_overlays_dir is not None or include_atlas_images:
        sal_overlay = render_saliency_overlay(orig_u8, att, focal_bbox=focal_bbox)

    if out_overlays_dir is not None and sal_overlay is not None:
        out_overlays_dir.mkdir(parents=True, exist_ok=True)
        bid = str(beat.get("id") or frame_path.stem)

        p_sal = out_overlays_dir / f"{bid}-saliency.png"
        p_proj = out_overlays_dir / f"{bid}-projector.png"
        p_deut = out_overlays_dir / f"{bid}-deuteranopia.png"
        p_prot = out_overlays_dir / f"{bid}-protanopia.png"

        Image.fromarray(sal_overlay).save(p_sal, optimize=True)
        Image.fromarray(proj_u8).save(p_proj, optimize=True)
        Image.fromarray(deut_u8).save(p_deut, optimize=True)
        Image.fromarray(prot_u8).save(p_prot, optimize=True)

        overlay_paths = {
            "saliency": str(p_sal),
            "projector_15m": str(p_proj),
            "deuteranopia": str(p_deut),
            "protanopia": str(p_prot),
        }

    repairs = build_repairs(att, dual, proj, cvd)

    composition_payload: dict[str, Any] | None = None
    if with_composition:
        sil_mod, liu_mod = _load_composition_modules()
        sil_metrics, _ = sil_mod.analyze_frame_array(orig_u8)
        liu_raw = liu_mod.analyze_frame_array(orig_u8, source_name=str(frame_path))
        liu_metrics = liu_mod.strip_private(liu_raw)
        composition_payload = {
            "silhouette": sil_metrics,
            "liubai": liu_metrics,
        }
        if sil_metrics["verdict"] == "FAIL":
            repairs.append(
                {
                    "gate": "silhouette",
                    "issue": (
                        f"Silhouette staging FAIL ({sil_metrics['stagingScore']}/100): "
                        + "; ".join(sil_metrics.get("issues", [])[:2])
                    ),
                    "repair": (
                        sil_metrics["repairs"][0]
                        if sil_metrics.get("repairs")
                        else "Simplify foreground silhouettes and restore clean figure-ground margins."
                    ),
                }
            )
        elif sil_metrics["verdict"] == "WARN":
            repairs.append(
                {
                    "gate": "silhouette",
                    "severity": "warn",
                    "issue": f"Silhouette staging WARN ({sil_metrics['stagingScore']}/100)",
                    "repair": (
                        sil_metrics["repairs"][0]
                        if sil_metrics.get("repairs")
                        else "Tighten focal mass hierarchy to clear the silhouette staging gate."
                    ),
                }
            )

        if liu_metrics["visualQuietGrade"] in ("CROWDED", "BARREN"):
            repairs.append(
                {
                    "gate": "liubai",
                    "issue": (
                        f"Liúbái spatial gate {liu_metrics['visualQuietGrade']} "
                        f"(void={liu_metrics['largestContiguousVoidRatio'] * 100:.1f}%, "
                        f"open={liu_metrics['openCanvasRatio'] * 100:.1f}%, "
                        f"score={liu_metrics['liubaiScore']}/100)"
                    ),
                    "repair": (
                        liu_metrics["hints"][0]
                        if liu_metrics.get("hints")
                        else "Rebalance negative space into one unified breathing field with a grounded anchor."
                    ),
                }
            )

    hard_repairs = [r for r in repairs if r.get("severity") != "warn"]

    failures: list[str] = [r["issue"] for r in hard_repairs]
    warnings: list[str] = []
    if att["status"] == "WARN":
        dom = att.get("focal_dominance_margin")
        if dom is not None and dom < 0.06:
            warnings.append(
                f"Equal-box tie risk (focal_dominance_margin={dom:+.3f} < +0.06)"
            )
        else:
            warnings.append("Focal target reached on Fixation #2 (~460ms) rather than #1")
    if dual["status"] == "STRAINED":
        warnings.append(f"Elevated dual-channel load (CLI={dual['cognitive_load_index']}/100)")
    if proj["status"] == "WARN":
        warnings.append(
            f"Borderline 15m projector legibility ({proj['legibility_retention_score']}/100)"
        )
    if cvd["status"] == "WARN":
        warnings.append(f"Borderline CVD series separation (min dE={cvd['min_cvd_delta_e']})")

    att_json = {k: v for k, v in att.items() if k != "saliency_map"}

    record: dict[str, Any] = {
        "id": beat.get("id", frame_path.stem),
        "index": beat.get("index"),
        "title": beat.get("title", ""),
        "spoken_text": str(beat.get("spoken_text") or beat.get("spoken") or ""),
        "frame_path": str(frame_path),
        "focal_bbox": focal_bbox,
        "attention": att_json,
        "dual_channel": dual,
        "projector_15m": proj,
        "cvd": cvd,
        "overlays": overlay_paths,
        "room_physics_pass": len(failures) == 0,
        "failures": failures,
        "warnings": warnings,
        "repairs": repairs,
    }

    if composition_payload is not None:
        record["composition"] = composition_payload

    if include_atlas_images and sal_overlay is not None:
        record["_atlas_images"] = {
            "orig": _encode_image_data_uri(orig_u8),
            "saliency": _encode_image_data_uri(sal_overlay),
            "projector": _encode_image_data_uri(proj_u8),
            "deuteranopia": _encode_image_data_uri(deut_u8),
            "protanopia": _encode_image_data_uri(prot_u8),
        }

    return record


def summarize_deck(results: list[dict[str, Any]]) -> dict[str, Any]:
    n = max(1, len(results))
    fix1_hits = sum(1 for r in results if r["attention"]["focal_hit_rank"] == 1)
    fix12_hits = sum(1 for r in results if r["attention"]["focal_hit_rank"] in (1, 2))
    scored_ratios = [
        r["attention"]["focal_saliency_ratio"]
        for r in results
        if r["attention"]["focal_saliency_ratio"] is not None
    ]
    mean_focal_ratio = round(float(np.mean(scored_ratios)), 3) if scored_ratios else None
    dom_margins = [
        r["attention"]["focal_dominance_margin"]
        for r in results
        if r["attention"]["focal_dominance_margin"] is not None
    ]
    min_dom_margin = round(min(dom_margins), 3) if dom_margins else None
    mean_cli = round(
        float(np.mean([r["dual_channel"]["cognitive_load_index"] for r in results])), 1
    )
    collisions = sum(1 for r in results if r["dual_channel"]["status"] == "COLLISION")
    mean_proj = round(
        float(np.mean([r["projector_15m"]["legibility_retention_score"] for r in results])), 1
    )
    proj_fails = sum(1 for r in results if r["projector_15m"]["status"] == "FAIL")
    cvd_fails = sum(1 for r in results if r["cvd"]["status"] == "FAIL")
    cvd_des = [
        r["cvd"]["min_cvd_delta_e"]
        for r in results
        if r["cvd"]["min_cvd_delta_e"] is not None
    ]
    min_cvd_de = round(min(cvd_des), 1) if cvd_des else None
    passing_beats = sum(1 for r in results if r["room_physics_pass"])

    summary: dict[str, Any] = {
        "beat_count": len(results),
        "passing_beats": passing_beats,
        "failing_beats": len(results) - passing_beats,
        "all_passed": passing_beats == len(results),
        "fixation_1_hit_rate": round(fix1_hits / n, 3),
        "fixation_1_or_2_hit_rate": round(fix12_hits / n, 3),
        "mean_focal_saliency_ratio": mean_focal_ratio,
        "min_focal_dominance_margin": min_dom_margin,
        "mean_cognitive_load_index": mean_cli,
        "split_attention_collisions": collisions,
        "mean_projector_15m_legibility": mean_proj,
        "projector_15m_failures": proj_fails,
        "cvd_failures": cvd_fails,
        "worst_cvd_delta_e": min_cvd_de,
    }

    comp_rows = [r["composition"] for r in results if "composition" in r]
    if comp_rows:
        summary["composition"] = {
            "silhouette_failures": sum(1 for c in comp_rows if c["silhouette"]["verdict"] == "FAIL"),
            "liubai_failures": sum(
                1 for c in comp_rows if c["liubai"]["visualQuietGrade"] in ("CROWDED", "BARREN")
            ),
            "mean_silhouette_score": round(
                float(np.mean([c["silhouette"]["stagingScore"] for c in comp_rows])), 1
            ),
            "mean_liubai_score": round(
                float(np.mean([c["liubai"]["liubaiScore"] for c in comp_rows])), 1
            ),
            "mean_contiguous_void_ratio": round(
                float(np.mean([c["liubai"]["largestContiguousVoidRatio"] for c in comp_rows])), 4
            ),
        }

    return summary


# ---------------------------------------------------------------------------
# 8. Self-Contained Offline Interactive HTML Attention Atlas (--atlas)
# ---------------------------------------------------------------------------


def render_attention_atlas_html(
    report: dict[str, Any],
    atlas_images_by_id: dict[str, dict[str, str]],
) -> str:
    """Build a 100% offline, self-contained HTML inspector with 0 external URLs.

    Modes: Original | Saliency + Fixations | 15m Projector Glare | Deuteranopia CVD
    (plus Protanopia CVD).
    """
    story_title = str(
        report.get("story_title") or report.get("title") or report.get("take") or "StorySmith Deck"
    )
    safe_title = html_lib.escape(story_title)

    beats_payload = []
    for idx, b in enumerate(report["beats"]):
        bid = str(b.get("id") or f"beat-{idx + 1:02d}")
        beats_payload.append(
            {
                "index": b.get("index") or (idx + 1),
                "id": bid,
                "title": b.get("title") or bid,
                "spoken_text": b.get("spoken_text", ""),
                "pass": bool(b["room_physics_pass"]),
                "attention": b["attention"],
                "dual_channel": b["dual_channel"],
                "projector_15m": {k: v for k, v in b["projector_15m"].items() if k != "blocks"},
                "cvd": b["cvd"],
                "failures": b["failures"],
                "warnings": b["warnings"],
                "repairs": b.get("repairs", []),
                "images": atlas_images_by_id.get(bid, {}),
            }
        )

    data_json = json.dumps(
        {
            "story_title": story_title,
            "summary": report["summary"],
            "beats": beats_payload,
        }
    ).replace("</", "<\\/")

    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{safe_title} — Attention Physics &amp; Room-Optics Atlas</title>
<style>
  :root {{
    --bg: #090B10;
    --surface: #121723;
    --surface-2: #192031;
    --ink: #F5F7FA;
    --muted: #A6B4C8;
    --faint: #6D7A91;
    --line: rgba(255, 255, 255, 0.11);
    --accent: #38BDF8;
    --ok: #34D399;
    --warn: #FBBF24;
    --fail: #FB7185;
    --font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Helvetica Neue", sans-serif;
    --font-mono: "SF Mono", Menlo, Consolas, ui-monospace, monospace;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    background: radial-gradient(1200px 640px at 14% 0%, rgba(56,189,248,0.10), transparent 60%), var(--bg);
    color: var(--ink);
    font-family: var(--font-sans);
    min-height: 100vh;
    line-height: 1.45;
  }}
  .wrap {{ max-width: 1460px; margin: 0 auto; padding: 24px 28px 48px; }}
  header {{
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px;
    border-bottom: 1px solid var(--line); padding-bottom: 18px; margin-bottom: 20px;
  }}
  .kicker {{
    font-family: var(--font-mono); font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase;
    color: var(--accent); margin-bottom: 6px;
  }}
  h1 {{ margin: 0; font-size: 25px; font-weight: 700; letter-spacing: -0.02em; }}
  .subtitle {{ margin: 4px 0 0; color: var(--muted); font-size: 14px; }}
  .summary-pills {{ display: flex; flex-wrap: wrap; gap: 10px; }}
  .sp {{
    background: var(--surface); border: 1px solid var(--line); border-radius: 10px;
    padding: 8px 14px; min-width: 136px;
  }}
  .sp-lbl {{ font-family: var(--font-mono); font-size: 11px; color: var(--muted); text-transform: uppercase; }}
  .sp-val {{ font-family: var(--font-mono); font-size: 16px; font-weight: 700; margin-top: 2px; }}
  .good {{ color: var(--ok); }}
  .bad {{ color: var(--fail); }}
  .mid {{ color: var(--warn); }}

  .beat-strip {{
    display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 10px; margin-bottom: 18px;
  }}
  .beat-btn {{
    appearance: none; background: var(--surface); border: 1px solid var(--line); color: var(--ink);
    border-radius: 10px; padding: 10px 12px; text-align: left; cursor: pointer;
    transition: border-color 140ms ease, background 140ms ease;
  }}
  .beat-btn:hover {{ border-color: rgba(56,189,248,0.45); }}
  .beat-btn.active {{
    background: var(--surface-2); border-color: var(--accent);
    box-shadow: 0 0 0 1px rgba(56,189,248,0.35);
  }}
  .beat-num {{ font-family: var(--font-mono); font-size: 11px; color: var(--muted); display: flex; justify-content: space-between; }}
  .beat-name {{ font-size: 13px; font-weight: 600; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}

  .main-grid {{ display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(340px, 1fr); gap: 20px; align-items: start; }}
  @media (max-width: 1040px) {{ .main-grid {{ grid-template-columns: 1fr; }} }}

  .stage-card {{
    background: var(--surface); border: 1px solid var(--line); border-radius: 14px; overflow: hidden;
  }}
  .toolbar {{
    display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 14px;
    border-bottom: 1px solid var(--line); background: rgba(255,255,255,0.02); align-items: center;
  }}
  .mode-btn {{
    appearance: none; border: 1px solid var(--line); background: transparent; color: var(--muted);
    font-family: var(--font-mono); font-size: 12px; font-weight: 600; padding: 7px 12px;
    border-radius: 8px; cursor: pointer; transition: all 120ms ease;
  }}
  .mode-btn:hover {{ color: var(--ink); border-color: rgba(255,255,255,0.28); }}
  .mode-btn.active {{ background: var(--accent); color: #04131E; border-color: var(--accent); }}

  .viewport {{
    position: relative; background: #05070B; aspect-ratio: 16 / 9; width: 100%; overflow: hidden;
  }}
  .viewport img {{ width: 100%; height: 100%; object-fit: contain; display: block; }}
  .caption-bar {{
    padding: 12px 16px; border-top: 1px solid var(--line); display: flex; justify-content: space-between;
    align-items: center; gap: 12px; font-size: 13px; color: var(--muted);
  }}
  .spoken-box {{
    padding: 12px 16px; border-top: 1px solid var(--line); background: rgba(56,189,248,0.04);
    font-size: 13px; color: var(--ink);
  }}
  .spoken-box strong {{ font-family: var(--font-mono); font-size: 11px; color: var(--accent); text-transform: uppercase; margin-right: 8px; }}

  .panel {{ display: flex; flex-direction: column; gap: 14px; }}
  .card {{
    background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 16px;
  }}
  .card h2 {{
    margin: 0 0 12px; font-family: var(--font-mono); font-size: 12px; letter-spacing: 0.06em;
    text-transform: uppercase; color: var(--muted); display: flex; justify-content: space-between; align-items: center;
  }}
  .pill {{
    display: inline-block; padding: 2px 8px; border-radius: 999px; font-family: var(--font-mono);
    font-size: 11px; font-weight: 700;
  }}
  .pill.pass {{ background: rgba(52,211,153,0.16); color: var(--ok); border: 1px solid rgba(52,211,153,0.4); }}
  .pill.warn {{ background: rgba(251,191,36,0.16); color: var(--warn); border: 1px solid rgba(251,191,36,0.4); }}
  .pill.fail {{ background: rgba(251,113,133,0.16); color: var(--fail); border: 1px solid rgba(251,113,133,0.4); }}

  .gauge-block {{ margin-bottom: 12px; }}
  .gauge-row {{ display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 5px; }}
  .gauge-track {{
    height: 10px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden;
  }}
  .gauge-fill {{ height: 100%; border-radius: 999px; transition: width 200ms ease; }}
  .diag-text {{ font-size: 12.5px; color: var(--muted); margin: 8px 0 0; }}

  .metric-table {{ width: 100%; border-collapse: collapse; font-size: 13px; }}
  .metric-table th, .metric-table td {{
    padding: 8px 6px; border-bottom: 1px solid var(--line); text-align: left;
  }}
  .metric-table th {{ font-family: var(--font-mono); font-size: 11px; color: var(--faint); text-transform: uppercase; }}
  .metric-table td.num {{ font-family: var(--font-mono); font-weight: 600; }}
  .repair-list {{ margin: 0; padding-left: 18px; font-size: 12.5px; color: var(--muted); }}
  .repair-list li {{ margin-bottom: 8px; }}
  .repair-list strong {{ color: var(--ink); }}
  .kbd-hint {{ font-family: var(--font-mono); font-size: 11px; color: var(--faint); margin-top: 10px; }}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <div class="kicker">StorySmith Studio · Local Attention Physics &amp; Room-Optics Simulator</div>
      <h1 id="story-title">{safe_title} — Attention Atlas</h1>
      <p class="subtitle">Inspect first-800ms saliency scanpaths, dual-channel cognitive load, 15m bright-room projector glare, and Vienot/Brettel CVD resilience offline.</p>
    </div>
    <div class="summary-pills" id="summary-pills"></div>
  </header>

  <nav class="beat-strip" id="beat-strip" aria-label="Story Beats"></nav>

  <main class="main-grid">
    <section class="stage-card">
      <div class="toolbar" id="mode-toolbar">
        <button class="mode-btn active" data-mode="orig">Original</button>
        <button class="mode-btn" data-mode="saliency">Saliency + Fixations</button>
        <button class="mode-btn" data-mode="projector">15m Projector Glare</button>
        <button class="mode-btn" data-mode="deuteranopia">Deuteranopia CVD</button>
        <button class="mode-btn" data-mode="protanopia">Protanopia CVD</button>
      </div>
      <div class="viewport">
        <img id="stage-img" alt="Rendered frame view" />
      </div>
      <div class="caption-bar">
        <span id="stage-caption"></span>
        <span id="stage-badge" class="pill pass"></span>
      </div>
      <div class="spoken-box" id="spoken-wrap">
        <strong>Spoken VO</strong><span id="spoken-text"></span>
      </div>
    </section>

    <aside class="panel">
      <div class="card">
        <h2>
          <span>Dual-Channel Cognitive Load</span>
          <span id="cli-pill" class="pill"></span>
        </h2>
        <div class="gauge-block">
          <div class="gauge-row"><span>Cognitive Load Index (0–100)</span><strong id="cli-val"></strong></div>
          <div class="gauge-track"><div id="cli-bar" class="gauge-fill"></div></div>
        </div>
        <div class="gauge-row" style="font-size:12px;color:var(--muted);">
          <span id="read-meta"></span>
          <span id="overlap-meta"></span>
        </div>
        <p class="diag-text" id="dual-diag"></p>
      </div>

      <div class="card">
        <h2>
          <span>4-Engine Room-Physics Scorecard</span>
          <span id="beat-pass-pill" class="pill"></span>
        </h2>
        <table class="metric-table">
          <thead>
            <tr><th>Physics Check</th><th>Measured</th><th>Gate</th></tr>
          </thead>
          <tbody id="score-tbody"></tbody>
        </table>
      </div>

      <div class="card">
        <h2><span>Tripped Gates &amp; Repairs</span><span class="pill" id="repair-count"></span></h2>
        <ul class="repair-list" id="repair-list"></ul>
        <div class="kbd-hint">Keys: 1–9 select beat · O Original · S Saliency · P 15m Projector · D Deuteranopia · T Protanopia</div>
      </div>
    </aside>
  </main>
</div>

<script id="atlas-data" type="application/json">{data_json}</script>
<script>
(() => {{
  const DATA = JSON.parse(document.getElementById("atlas-data").textContent);
  let activeBeat = 0;
  let activeMode = "orig";

  const s = DATA.summary;
  const pills = [
    ["Room-Physics Pass", `${{s.passing_beats}}/${{s.beat_count}}`, s.all_passed ? "good" : "bad"],
    ["Fix #1 Hit (180ms)", `${{Math.round(s.fixation_1_hit_rate * 100)}}%`, s.fixation_1_hit_rate >= 0.8 ? "good" : "mid"],
    ["Mean Cog. Load", `${{s.mean_cognitive_load_index}}/100`, s.mean_cognitive_load_index <= 45 ? "good" : (s.mean_cognitive_load_index <= 60 ? "mid" : "bad")],
    ["15m Projector", `${{s.mean_projector_15m_legibility}}/100`, s.projector_15m_failures === 0 ? "good" : "bad"],
  ];
  const spWrap = document.getElementById("summary-pills");
  pills.forEach(([lbl, val, cls]) => {{
    const div = document.createElement("div");
    div.className = "sp";
    const l = document.createElement("div");
    l.className = "sp-lbl";
    l.textContent = lbl;
    const v = document.createElement("div");
    v.className = "sp-val " + cls;
    v.textContent = val;
    div.appendChild(l);
    div.appendChild(v);
    spWrap.appendChild(div);
  }});

  const beatStrip = document.getElementById("beat-strip");
  DATA.beats.forEach((b, idx) => {{
    const btn = document.createElement("button");
    btn.className = "beat-btn" + (idx === 0 ? " active" : "");
    const top = document.createElement("div");
    top.className = "beat-num";
    const num = document.createElement("span");
    num.textContent = `BEAT ${{String(b.index).padStart(2, "0")}}`;
    const st = document.createElement("span");
    st.className = b.pass ? "good" : "bad";
    st.textContent = b.pass ? "PASS" : "FAIL";
    top.appendChild(num);
    top.appendChild(st);
    const name = document.createElement("div");
    name.className = "beat-name";
    name.textContent = b.title;
    btn.appendChild(top);
    btn.appendChild(name);
    btn.addEventListener("click", () => {{ activeBeat = idx; render(); }});
    beatStrip.appendChild(btn);
  }});

  const modeBtns = Array.from(document.querySelectorAll(".mode-btn"));
  modeBtns.forEach((btn) => {{
    btn.addEventListener("click", () => {{
      activeMode = btn.dataset.mode;
      render();
    }});
  }});

  window.addEventListener("keydown", (e) => {{
    if (e.key >= "1" && e.key <= "9") {{
      const i = Number(e.key) - 1;
      if (i < DATA.beats.length) {{ activeBeat = i; render(); }}
    }} else if (e.key === "ArrowRight") {{ activeBeat = (activeBeat + 1) % DATA.beats.length; render(); }}
    else if (e.key === "ArrowLeft") {{ activeBeat = (activeBeat + DATA.beats.length - 1) % DATA.beats.length; render(); }}
    else if (e.key.toLowerCase() === "o") {{ activeMode = "orig"; render(); }}
    else if (e.key.toLowerCase() === "s") {{ activeMode = "saliency"; render(); }}
    else if (e.key.toLowerCase() === "p") {{ activeMode = "projector"; render(); }}
    else if (e.key.toLowerCase() === "d") {{ activeMode = "deuteranopia"; render(); }}
    else if (e.key.toLowerCase() === "t") {{ activeMode = "protanopia"; render(); }}
  }});

  function statusCls(st) {{
    const u = String(st || "").toUpperCase();
    if (u === "PASS" || u === "CLEAR" || u === "UNSCORED") return "pass";
    if (u === "WARN" || u === "STRAINED") return "warn";
    return "fail";
  }}

  function gaugeColor(cli) {{
    if (cli <= 35) return "#34D399";
    if (cli <= 60) return "#FBBF24";
    return "#FB7185";
  }}

  function render() {{
    const b = DATA.beats[activeBeat];
    if (!b) return;
    Array.from(beatStrip.children).forEach((el, idx) => el.classList.toggle("active", idx === activeBeat));
    modeBtns.forEach((btn) => btn.classList.toggle("active", btn.dataset.mode === activeMode));

    const modeLabels = {{
      orig: "Original 1080p frame",
      saliency: "Spectral Residual + Itti-Koch Saliency & Top-3 IOR Fixations (0–800ms)",
      projector: "15m Bright-Room Projector Glare & Acuity Defocus",
      deuteranopia: "Vienot/Brettel Deuteranopia CVD Simulation",
      protanopia: "Vienot/Brettel Protanopia CVD Simulation",
    }};

    const imgSrc = b.images[activeMode] || b.images.orig || "";
    document.getElementById("stage-img").src = imgSrc;
    document.getElementById("stage-caption").textContent = `Beat ${{String(b.index).padStart(2, "0")}}: ${{b.title}} — ${{modeLabels[activeMode]}}`;

    const badge = document.getElementById("stage-badge");
    badge.textContent = b.pass ? "ROOM PHYSICS PASS" : "PHYSICS GATE TRIPPED";
    badge.className = "pill " + (b.pass ? "pass" : "fail");

    const spokenWrap = document.getElementById("spoken-wrap");
    if (b.spoken_text) {{
      spokenWrap.style.display = "";
      document.getElementById("spoken-text").textContent = b.spoken_text;
    }} else {{
      spokenWrap.style.display = "none";
    }}

    const d = b.dual_channel;
    document.getElementById("cli-val").textContent = `${{d.cognitive_load_index}}/100 (${{d.status}})`;
    const bar = document.getElementById("cli-bar");
    bar.style.width = `${{d.cognitive_load_index}}%`;
    bar.style.background = gaugeColor(d.cognitive_load_index);

    const cliPill = document.getElementById("cli-pill");
    cliPill.textContent = d.status;
    cliPill.className = "pill " + statusCls(d.status);

    document.getElementById("read-meta").textContent = `${{d.on_screen_words}}w (${{d.reading_time_s}}s read / ${{d.duration_s}}s beat)`;
    document.getElementById("overlap-meta").textContent = `Lexical overlap: ${{Math.round(d.screen_in_spoken_overlap * 100)}}%`;
    document.getElementById("dual-diag").textContent = d.diagnosis;

    const passPill = document.getElementById("beat-pass-pill");
    passPill.textContent = b.pass ? "PASS" : "FAIL";
    passPill.className = "pill " + (b.pass ? "pass" : "fail");

    const att = b.attention;
    const hitTxt = att.focal_hit_rank
      ? `Fix #${{att.focal_hit_rank}} (${{att.fixations[att.focal_hit_rank - 1].time_ms}}ms)`
      : (att.status === "UNSCORED" ? "Unscored" : "Missed (>800ms)");
    const domTxt = att.focal_dominance_margin !== null && att.focal_dominance_margin !== undefined
      ? (att.focal_dominance_margin >= 0 ? `+${{att.focal_dominance_margin}}` : `${{att.focal_dominance_margin}}`)
      : "—";
    const cvdTxt = b.cvd.min_cvd_delta_e !== null ? `min dE ${{b.cvd.min_cvd_delta_e}}` : "No series";

    const rows = [
      ["First-800ms Fixation", hitTxt, att.status],
      ["Focal Dominance Margin", domTxt, att.status],
      ["Dual-Channel CLI", `${{d.cognitive_load_index}}/100`, d.status],
      ["15m Projector Score", `${{b.projector_15m.legibility_retention_score}}/100`, b.projector_15m.status],
      ["Worst Block WCAG (15m)", `${{b.projector_15m.worst_block_wcag_projector_15m}}:1`, b.projector_15m.status],
      ["CVD Series Separation", cvdTxt, b.cvd.status],
    ];
    const tbody = document.getElementById("score-tbody");
    tbody.textContent = "";
    rows.forEach(([k, val, st]) => {{
      const tr = document.createElement("tr");
      const td1 = document.createElement("td");
      td1.textContent = k;
      const td2 = document.createElement("td");
      td2.className = "num";
      td2.textContent = val;
      const td3 = document.createElement("td");
      const p = document.createElement("span");
      p.className = "pill " + statusCls(st);
      p.textContent = st;
      td3.appendChild(p);
      tr.appendChild(td1);
      tr.appendChild(td2);
      tr.appendChild(td3);
      tbody.appendChild(tr);
    }});

    const rl = document.getElementById("repair-list");
    rl.textContent = "";
    const rc = document.getElementById("repair-count");
    const repairs = b.repairs || [];
    if (repairs.length === 0) {{
      rc.textContent = "ALL CLEAR";
      rc.className = "pill pass";
      const li = document.createElement("li");
      li.textContent = "All four room-physics gates passed — no repairs needed.";
      rl.appendChild(li);
    }} else {{
      const hardCount = b.failures.length;
      rc.textContent = hardCount > 0 ? `${{hardCount}} TRIPPED` : `${{repairs.length}} WARN`;
      rc.className = "pill " + (hardCount > 0 ? "fail" : "warn");
      repairs.forEach((r) => {{
        const li = document.createElement("li");
        const st = document.createElement("strong");
        st.textContent = `[${{r.gate}}] ${{r.issue}}: `;
        li.appendChild(st);
        li.appendChild(document.createTextNode(r.repair));
        rl.appendChild(li);
      }});
    }}
  }}

  render();
}})();
</script>
</body>
</html>
"""


# ---------------------------------------------------------------------------
# 9. Deterministic Built-In Self-Tests (--self-test)
# ---------------------------------------------------------------------------


def run_self_test() -> int:
    """Verify mathematical invariants of all 4 local physics engines and offline atlas."""
    print("Running rehearsal/eye-physics.py self-tests...")

    # Test 1A: Saliency locks onto isolated bright pop-out anchor as Fixation #1 with positive dominance
    canvas = np.full((540, 960, 3), 18, dtype=np.uint8)
    canvas[180:320, 620:800] = [255, 110, 40]
    att = compute_saliency_and_scanpath(canvas, focal_bbox=[620, 180, 180, 140])
    assert att["focal_hit_rank"] == 1, f"Expected Fixation #1 hit, got {att['focal_hit_rank']}"
    assert att["focal_dominance_margin"] is not None and att["focal_dominance_margin"] >= 0.25, (
        f"Expected strong dominance margin, got {att['focal_dominance_margin']}"
    )
    assert att["status"] == "PASS", f"Expected PASS, got {att['status']}"
    f1, f2 = att["fixations"][0], att["fixations"][1]
    dist_12 = math.hypot(f1["x"] - f2["x"], f1["y"] - f2["y"])
    assert dist_12 > 60.0, f"IOR failed to separate fixations #1 and #2: dist={dist_12:.1f}"

    # Test 1B: Equal-box visual tie & secondary-card hijack caught by focal_dominance_margin
    tie_canvas = np.full((540, 960, 3), 18, dtype=np.uint8)
    # Two identical bright cards symmetrically positioned around center
    tie_canvas[180:340, 140:340] = [245, 245, 245]
    tie_canvas[180:340, 620:820] = [245, 245, 245]
    att_tie = compute_saliency_and_scanpath(tie_canvas, focal_bbox=[140, 180, 200, 160])
    assert att_tie["focal_dominance_margin"] is not None and att_tie["focal_dominance_margin"] < 0.06, (
        f"Expected equal-box tie to fail dominance margin (<0.06), got {att_tie['focal_dominance_margin']}"
    )
    assert att_tie["status"] in ("WARN", "FAIL"), f"Expected equal-box tie WARN/FAIL, got {att_tie['status']}"

    hijack_canvas = np.full((540, 960, 3), 18, dtype=np.uint8)
    hijack_canvas[180:320, 120:300] = [70, 74, 82]  # weak muted focal box
    hijack_canvas[160:350, 560:840] = [255, 130, 30]  # bright competing secondary card
    att_hijack = compute_saliency_and_scanpath(hijack_canvas, focal_bbox=[120, 180, 180, 140])
    assert att_hijack["focal_dominance_margin"] is not None and att_hijack["focal_dominance_margin"] < -0.05, (
        f"Expected negative dominance margin on secondary-card hijack, got {att_hijack['focal_dominance_margin']}"
    )
    assert att_hijack["status"] == "FAIL", f"Expected secondary-card hijack FAIL, got {att_hijack['status']}"

    # Test 2: Dual-channel physics catches divergent split-attention & Mayer redundancy vs clean anchor
    dense_beat = {
        "spoken_text": "Teams migrate forty services first and celebrate early velocity while hidden data gravity piles up.",
        "duration_s": 8.0,
        "on_screen_blocks": [
            {"role": "headline", "text": "Enterprise Cloud Migration Phase 2 Operational Governance Checklist"},
            {
                "role": "body",
                "text": "Verify egress peering, IAM role federation, cross-region replication, Terraform state locks, FinOps chargeback tags, and database failover runbooks across all business units.",
            },
            {
                "role": "body",
                "text": "Audit legacy middleware dependencies, mainframe batch windows, compliance logging pipelines, and vendor SLA escalation paths before cutover.",
            },
        ],
    }
    clean_beat = {
        "spoken_text": "Teams migrate forty services first and celebrate early velocity while hidden data gravity piles up.",
        "duration_s": 8.0,
        "on_screen_blocks": [
            {"role": "hero", "text": "40 services moved"},
            {"role": "label", "text": "Month 1-5 velocity"},
        ],
    }
    d_dense = compute_dual_channel_physics(dense_beat)
    d_clean = compute_dual_channel_physics(clean_beat)
    assert d_dense["status"] == "COLLISION", f"Expected COLLISION, got {d_dense}"
    assert d_dense["collision_type"] == "DIVERGENT_SPLIT_ATTENTION", f"Unexpected collision type: {d_dense}"
    assert d_clean["status"] == "CLEAR", f"Expected CLEAR, got {d_clean}"

    # Test 3: 15m Projector optics lifts black floor, compresses contrast, and separates bold vs faint text
    high_c = np.full((360, 640, 3), 10, dtype=np.uint8)
    high_c[80:220, 60:300] = 245  # bold high-contrast block
    high_c[240:310, 360:580] = 44  # faint low-contrast block
    proj = simulate_projector_15m(high_c)
    assert int(proj[10, 10, 0]) > 80, f"Expected lifted black floor from glare, got {proj[10, 10]}"
    assert float(np.max(proj) - np.min(proj)) < float(np.max(high_c) - np.min(high_c))
    proj_eval = evaluate_projector_legibility(
        high_c,
        proj,
        {
            "on_screen_blocks": [
                {"role": "hero", "text": "Bold Headline", "font_px": 56, "bbox": [40, 60, 280, 180]},
                {"role": "caption", "text": "Faint footnote", "font_px": 15, "bbox": [340, 225, 260, 100]},
            ]
        },
    )
    assert proj_eval["status"] == "FAIL", f"Expected faint 15px block to fail 15m optics, got {proj_eval}"
    assert proj_eval["blocks"][0]["status"] == "PASS", f"Expected bold block to pass, got {proj_eval['blocks'][0]}"
    assert proj_eval["blocks"][1]["status"] == "FAIL", f"Expected faint block to fail, got {proj_eval['blocks'][1]}"

    # Test 4: Vienot CVD white-point invariance & red-vs-green collapse detection
    for kind, mat in CVD_MATRICES.items():
        white_out = mat @ np.array([1.0, 1.0, 1.0])
        assert np.allclose(white_out, [1.0, 1.0, 1.0], atol=1e-6), f"{kind} broke white point: {white_out}"
        blue_out = mat @ np.array([0.0, 0.0, 1.0])
        assert np.allclose(blue_out, [0.0, 0.0, 1.0], atol=1e-6), f"{kind} broke blue anchor: {blue_out}"

    red_green_beat = {
        "series_colors": [
            {"label": "Blocked", "hex": "#C83E2B"},
            {"label": "On track", "hex": "#2F8A3B"},
        ]
    }
    deut_c = simulate_cvd(canvas, "deuteranopia")
    prot_c = simulate_cvd(canvas, "protanopia")
    cvd_bad = evaluate_cvd_accessibility(canvas, deut_c, prot_c, red_green_beat)
    assert cvd_bad["status"] == "FAIL", f"Expected red-vs-green CVD FAIL, got {cvd_bad}"

    safe_beat = {
        "series_colors": [
            {"label": "Blocked", "hex": "#D9480F", "pattern": "solid"},
            {"label": "On track", "hex": "#0B7285", "pattern": "dashed"},
        ]
    }
    cvd_good = evaluate_cvd_accessibility(canvas, deut_c, prot_c, safe_beat)
    assert cvd_good["status"] == "PASS", f"Expected CVD-safe pair PASS, got {cvd_good}"

    # Test 5: Self-contained offline HTML atlas contains 0 external URLs & all 4 primary lenses
    sal_ov = render_saliency_overlay(canvas, att, focal_bbox=[620, 180, 180, 140])
    synthetic_beat = {
        "id": "beat-01",
        "index": 1,
        "title": "Synthetic anchor",
        "spoken_text": clean_beat["spoken_text"],
        "frame_path": "synthetic.png",
        "focal_bbox": [620, 180, 180, 140],
        "attention": {k: v for k, v in att.items() if k != "saliency_map"},
        "dual_channel": d_clean,
        "projector_15m": evaluate_projector_legibility(canvas, simulate_projector_15m(canvas), {}),
        "cvd": cvd_good,
        "overlays": {},
        "room_physics_pass": True,
        "failures": [],
        "warnings": [],
        "repairs": [],
    }
    synthetic_report = {
        "story_title": "Self-Test Synthetic Deck",
        "summary": summarize_deck([synthetic_beat]),
        "beats": [synthetic_beat],
    }
    atlas_html = render_attention_atlas_html(
        synthetic_report,
        {
            "beat-01": {
                "orig": _encode_image_data_uri(canvas, max_w=480),
                "saliency": _encode_image_data_uri(sal_ov, max_w=480),
                "projector": _encode_image_data_uri(simulate_projector_15m(canvas), max_w=480),
                "deuteranopia": _encode_image_data_uri(deut_c, max_w=480),
                "protanopia": _encode_image_data_uri(prot_c, max_w=480),
            }
        },
    )
    assert not re.search(r"https?://", atlas_html, re.IGNORECASE), "Atlas HTML must have 0 external URLs"
    for label in ("Original", "Saliency + Fixations", "15m Projector Glare", "Deuteranopia CVD"):
        assert label in atlas_html, f"Atlas HTML missing lens label: {label}"

    print("All 5 vision-science, room-optics & offline atlas self-tests PASSED.")
    return 0


# ---------------------------------------------------------------------------
# 10. Progressive-Disclosure Terminal Reporter & CLI Entrypoint
# ---------------------------------------------------------------------------


def format_terminal_summary(report: dict[str, Any], verbose: bool = False) -> str:
    """Progressive-disclosure terminal summary: quiet on pass, targeted repairs on fail."""
    s = report["summary"]
    label = report.get("story_title") or report.get("take") or report.get("title") or "deck"
    lines: list[str] = []

    comp_suffix = ""
    if s.get("composition"):
        cs = s["composition"]
        comp_suffix = (
            f" · Sil {cs['mean_silhouette_score']}/100 ({cs['silhouette_failures']} fails) · "
            f"Liúbái {cs['mean_liubai_score']}/100 (void {cs['mean_contiguous_void_ratio'] * 100:.1f}%, "
            f"{cs['liubai_failures']} fails)"
        )

    if s["all_passed"] and not verbose:
        lines.append(
            f"[eye-physics] PASS ({s['passing_beats']}/{s['beat_count']} beats) · {label} | "
            f"Fix#1 {int(round(s['fixation_1_hit_rate'] * 100))}% · "
            f"CLI {s['mean_cognitive_load_index']}/100 · "
            f"15m Proj {s['mean_projector_15m_legibility']}/100 · "
            f"CVD fails 0{comp_suffix}"
        )
        warn_beats = [b for b in report["beats"] if b.get("warnings")]
        for b in warn_beats:
            lines.append(f"  warn {b['id']}: {'; '.join(b['warnings'])}")
        return "\n".join(lines)

    status_tag = "PASS" if s["all_passed"] else f"FAIL ({s['failing_beats']}/{s['beat_count']} tripped)"
    lines.append(
        f"[eye-physics] {status_tag} · {label} | "
        f"Fix#1 {int(round(s['fixation_1_hit_rate'] * 100))}% · "
        f"CLI {s['mean_cognitive_load_index']}/100 ({s['split_attention_collisions']} collisions) · "
        f"15m Proj {s['mean_projector_15m_legibility']}/100 ({s['projector_15m_failures']} fails) · "
        f"CVD fails {s['cvd_failures']}{comp_suffix}"
    )

    for r in report["beats"]:
        if not verbose and r["room_physics_pass"]:
            continue
        tag = "PASS" if r["room_physics_pass"] else "FAIL"
        dom = r["attention"].get("focal_dominance_margin")
        dom_str = f", dom={dom:+.2f}" if dom is not None else ""
        lines.append(
            f"  - {r['id']}: {tag} | Fix={r['attention']['focal_hit_rank']}{dom_str} | "
            f"CLI={r['dual_channel']['cognitive_load_index']} ({r['dual_channel']['status']}) | "
            f"Proj15m={r['projector_15m']['legibility_retention_score']} "
            f"(worst {r['projector_15m']['worst_block_wcag_projector_15m']}:1) | "
            f"CVD={r['cvd']['status']} (min dE={r['cvd']['min_cvd_delta_e']})"
        )
        for rep in r.get("repairs", []):
            if rep.get("severity") == "warn" and not verbose:
                continue
            lines.append(f"      [{rep['gate']}] {rep['issue']}")
            lines.append(f"        -> Repair: {rep['repair']}")

    return "\n".join(lines)


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="eye-physics.py",
        description=(
            "100% local vision-science saliency, dual-channel split-attention, "
            "15m bright-room projector optics, and Vienot/Brettel CVD simulator."
        ),
    )
    p.add_argument(
        "--manifest",
        type=str,
        help="Path to beats manifest JSON (list of beats or object with 'beats' + frame paths)",
    )
    p.add_argument(
        "--frames-dir",
        type=str,
        help="Optional directory to resolve relative frame filenames in --manifest",
    )
    p.add_argument(
        "--frame",
        type=str,
        help="Analyze a single PNG/JPG/WEBP frame (optional --meta JSON for beat metadata)",
    )
    p.add_argument(
        "--meta",
        type=str,
        help="Optional single-beat metadata JSON for --frame",
    )
    p.add_argument(
        "--json",
        "--out-json",
        dest="out_json",
        type=str,
        help="Write machine-readable physics report JSON to this path",
    )
    p.add_argument(
        "--atlas",
        type=str,
        help="Emit optional self-contained offline interactive HTML inspector (0 external URLs)",
    )
    p.add_argument(
        "--out-overlays",
        type=str,
        help="Optional directory to write standalone saliency, 15m projector, and CVD PNG overlays",
    )
    p.add_argument(
        "--with-composition",
        action="store_true",
        help="Also run internal Silhouette Staging and Liúbái negative-space composition gates per beat",
    )
    p.add_argument(
        "--verbose",
        action="store_true",
        help="Print per-beat metrics even for passing beats",
    )
    p.add_argument(
        "--strict",
        action="store_true",
        help="Exit with status code 2 when any beat trips a room-physics gate",
    )
    p.add_argument(
        "--self-test",
        action="store_true",
        help="Run built-in deterministic physics verification tests and exit",
    )
    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    if args.self_test:
        return run_self_test()

    if not args.manifest and not args.frame:
        parser.print_help()
        return 1

    out_overlays = Path(args.out_overlays) if args.out_overlays else None
    include_atlas = bool(args.atlas)
    raw_results: list[dict[str, Any]] = []

    if args.frame:
        beat = (
            json.loads(Path(args.meta).read_text(encoding="utf-8"))
            if args.meta
            else {"id": Path(args.frame).stem}
        )
        raw_results.append(
            analyze_beat(
                Path(args.frame),
                beat,
                out_overlays,
                include_atlas_images=include_atlas,
                with_composition=args.with_composition,
            )
        )
        meta_header = {
            "take": beat.get("take", "single"),
            "story_title": beat.get("title", Path(args.frame).stem),
        }
    else:
        manifest_path = Path(args.manifest)
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        beats = manifest["beats"] if isinstance(manifest, dict) else manifest
        base_dir = Path(args.frames_dir) if args.frames_dir else manifest_path.parent
        meta_header = {
            "take": manifest.get("take", manifest_path.stem)
            if isinstance(manifest, dict)
            else manifest_path.stem,
            "story_title": manifest.get("story_title", "") if isinstance(manifest, dict) else "",
            "look": manifest.get("look", "") if isinstance(manifest, dict) else "",
        }
        for idx, beat in enumerate(beats):
            if "index" not in beat:
                beat = {**beat, "index": idx + 1}
            fp = Path(beat["frame"])
            if not fp.is_absolute():
                candidate = base_dir / fp
                fp = candidate if candidate.exists() else (manifest_path.parent / fp)
            raw_results.append(
                analyze_beat(
                    fp,
                    beat,
                    out_overlays,
                    include_atlas_images=include_atlas,
                    with_composition=args.with_composition,
                )
            )

    atlas_images_by_id: dict[str, dict[str, str]] = {}
    results: list[dict[str, Any]] = []
    for r in raw_results:
        imgs = r.pop("_atlas_images", None)
        if imgs is not None:
            atlas_images_by_id[str(r["id"])] = imgs
        results.append(r)

    report = {
        **meta_header,
        "summary": summarize_deck(results),
        "beats": results,
    }

    if args.out_json:
        out_p = Path(args.out_json)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(report, indent=2), encoding="utf-8")

    if args.atlas:
        atlas_p = Path(args.atlas)
        atlas_p.parent.mkdir(parents=True, exist_ok=True)
        atlas_html = render_attention_atlas_html(report, atlas_images_by_id)
        atlas_p.write_text(atlas_html, encoding="utf-8")

    print(format_terminal_summary(report, verbose=args.verbose))

    if args.strict and not report["summary"]["all_passed"]:
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
