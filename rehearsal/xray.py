#!/usr/bin/env python3
"""100% Local Python/DSP Acoustic Rehearsal X-Ray for StorySmith.

Analyzes one or two local rehearsal takes (WAV, MP4, WebM, M4A, MP3 via ffmpeg)
against story.json — with or without timing.json:
  - Beat-by-beat speaking-rate WPM & syllable-nucleus envelope cadence
  - Vocal energy (dB dynamic range) & octave-safe voiced F0 pitch contour (semitones)
  - Pause-landing precision against planned story.json pauses
  - Offline Look-Kit-styled HTML report with synchronized SVG waveforms, energy/F0
    ribbons, pause markers, embedded audio players, and 1 concrete "one thing you
    can hear" coaching prompt per take (strictly zero numeric grades, zero emotion claims).

Run with:
  uv run --with numpy,scipy python rehearsal/xray.py \\
    --story projects/NAME/story.json \\
    --take1 build/NAME/take1.webm \\
    --take2 build/NAME/take2.webm \\
    --out build/NAME/rehearsal-xray.html
"""

from __future__ import annotations

import argparse
import base64
import html as html_lib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, find_peaks, medfilt, resample_poly, sosfiltfilt

ANALYSIS_SR = 24000


def load_audio_mono(path: str | Path, target_sr: int = ANALYSIS_SR) -> tuple[np.ndarray, int]:
    """Load WAV directly or decode MP4/WebM/M4A/MP3 locally via ffmpeg into float64 mono."""
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(f"Audio file not found: {p}")

    if p.suffix.lower() == ".wav":
        sr, data = wavfile.read(p)
        if data.dtype == np.int16:
            x = data.astype(np.float64) / 32768.0
        elif data.dtype == np.int32:
            x = data.astype(np.float64) / 2147483648.0
        else:
            x = data.astype(np.float64)
        if x.ndim > 1:
            x = x.mean(axis=1)
        if sr != target_sr:
            g = np.gcd(sr, target_sr)
            x = resample_poly(x, target_sr // g, sr // g)
        return x, target_sr

    with tempfile.TemporaryDirectory() as td:
        tmp_wav = Path(td) / "decoded.wav"
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(p),
                "-vn",
                "-ac",
                "1",
                "-ar",
                str(target_sr),
                "-c:a",
                "pcm_s16le",
                str(tmp_wav),
            ],
            check=True,
        )
        sr, data = wavfile.read(tmp_wav)
        return data.astype(np.float64) / 32768.0, sr


def extract_acoustic_tracks(x: np.ndarray, sr: int = ANALYSIS_SR) -> dict:
    """Compute 20ms framewise RMS energy, octave-safe voiced F0, VAD, and syllable peaks."""
    dur = len(x) / sr
    hop = int(0.020 * sr)  # 20 ms = 50 Hz frame rate
    win = int(0.040 * sr)  # 40 ms window
    n_frames = max(1, (len(x) - win) // hop + 1)
    times = (np.arange(n_frames) * hop + win / 2) / sr

    rms = np.zeros(n_frames, dtype=np.float64)
    f0 = np.full(n_frames, np.nan, dtype=np.float64)

    fmin, fmax = 65.0, 380.0
    min_lag = int(sr / fmax)
    max_lag = int(sr / fmin)
    hann = np.hanning(win)
    nfft = 1 << (2 * win - 1).bit_length()

    for i in range(n_frames):
        seg = x[i * hop : i * hop + win]
        seg = seg - np.mean(seg)
        rms[i] = float(np.sqrt(np.mean(seg**2)))

    p90 = float(np.percentile(rms, 90)) if len(rms) else 0.0
    p10 = float(np.percentile(rms, 10)) if len(rms) else 0.0
    speech_thresh = max(0.0045, p10 + 0.065 * max(0.0, p90 - p10))

    # Hangover-smoothed VAD (80ms hangover + bridge internal micro-gaps <= 180ms)
    raw_active = rms >= speech_thresh
    active = raw_active.copy()
    hang = 4
    c = 0
    for i in range(n_frames):
        if raw_active[i]:
            c = hang
            active[i] = True
        elif c > 0:
            c -= 1
            active[i] = True
    i = 0
    while i < n_frames:
        if not active[i]:
            j = i
            while j < n_frames and not active[j]:
                j += 1
            if i > 0 and j < n_frames and (j - i) <= 9:
                active[i:j] = True
            i = j
        else:
            i += 1

    # Octave-safe autocorrelation F0 tracker (earliest local peak >= 88% global max)
    for i in range(n_frames):
        if not active[i] or rms[i] < speech_thresh * 1.35:
            continue
        seg = x[i * hop : i * hop + win]
        seg = (seg - np.mean(seg)) * hann
        spec = np.fft.rfft(seg, n=nfft)
        ac = np.fft.irfft(spec * np.conj(spec), n=nfft)[: max_lag + 1]
        if ac[0] <= 1e-12:
            continue
        ac /= ac[0]
        region = ac[min_lag : max_lag + 1]
        g_idx = int(np.argmax(region))
        g_peak = float(region[g_idx])
        if g_peak >= 0.45:
            pks, _ = find_peaks(region, height=max(0.42, g_peak * 0.88))
            idx = int(pks[0]) if len(pks) else g_idx
            lag = float(min_lag + idx)
            if 0 < idx < len(region) - 1:
                y0, y1, y2 = region[idx - 1], region[idx], region[idx + 1]
                denom = y0 - 2 * y1 + y2
                if abs(denom) > 1e-12:
                    lag += 0.5 * (y0 - y2) / denom
            f0[i] = sr / lag

    voiced = ~np.isnan(f0)
    if np.sum(voiced) >= 7:
        rough_med = float(np.median(f0[voiced]))
        f0[(voiced) & ((f0 < rough_med * 0.55) | (f0 > rough_med * 1.85))] = np.nan
        voiced = ~np.isnan(f0)
        if np.sum(voiced) >= 7:
            f0[voiced] = medfilt(f0[voiced], kernel_size=5)

    f0_valid = f0[~np.isnan(f0)]
    f0_median = float(np.median(f0_valid)) if len(f0_valid) else 130.0
    f0_st = np.where(~np.isnan(f0), 12.0 * np.log2(np.maximum(1.0, f0) / f0_median), np.nan)
    rms_db = 20.0 * np.log10(np.maximum(rms, 1e-6))

    # Syllable-nucleus envelope detector (300-3500 Hz bandpass -> rectified -> 10 Hz LPF -> peaks)
    if len(x) >= 64:
        sos_bp = butter(2, [300.0, 3500.0], btype="band", fs=sr, output="sos")
        band = sosfiltfilt(sos_bp, x)
        env = np.abs(band)
        sos_lp = butter(2, 10.0, btype="low", fs=sr, output="sos")
        syl_env = np.maximum(0.0, sosfiltfilt(sos_lp, env))
        step_100 = max(1, sr // 100)
        syl_100 = syl_env[::step_100]
        syl_thresh = max(0.008, float(np.percentile(syl_100, 88)) * 0.20)
        peaks, _ = find_peaks(syl_100, height=syl_thresh, distance=12, prominence=syl_thresh * 0.35)
        syllable_times = peaks / 100.0
    else:
        syllable_times = np.array([], dtype=np.float64)

    pauses = []
    i = 0
    while i < n_frames:
        if not active[i]:
            j = i
            while j < n_frames and not active[j]:
                j += 1
            t0 = float(times[i])
            t1 = float(times[min(j, n_frames - 1)])
            if j == n_frames:
                t1 = float(dur)
            if t1 - t0 >= 0.22:
                pauses.append(
                    {"start": round(t0, 3), "end": round(t1, 3), "duration": round(t1 - t0, 3)}
                )
            i = j
        else:
            i += 1

    return {
        "duration": float(dur),
        "times": times,
        "rms": rms,
        "rms_db": rms_db,
        "active": active,
        "f0_hz": f0,
        "f0_st": f0_st,
        "f0_median_hz": f0_median,
        "syllable_times": syllable_times,
        "pauses": pauses,
        "speech_thresh": speech_thresh,
    }


def align_beats_to_audio(story: dict, ac: dict, timing: list[dict] | None = None) -> list[dict]:
    """Map story.json beats to [start, end] intervals in the take.

    Uses exact timing.json when provided; otherwise performs blind acoustic alignment
    by snapping proportional word+pause expectations to detected silence valleys.
    """
    beats = story["beats"]
    dur = ac["duration"]

    if timing and len(timing) == len(beats):
        return [
            {
                "id": b["id"],
                "chapter": b.get("chapter", b["id"]),
                "start": float(tm["start"]),
                "end": float(tm["start"] + tm["seconds"]),
            }
            for b, tm in zip(beats, timing)
        ]

    active_idx = np.where(ac["active"])[0]
    if len(active_idx) == 0:
        step = dur / max(1, len(beats))
        return [
            {
                "id": b["id"],
                "chapter": b.get("chapter", b["id"]),
                "start": i * step,
                "end": (i + 1) * step,
            }
            for i, b in enumerate(beats)
        ]

    speech_start = max(0.0, float(ac["times"][active_idx[0]]) - 0.1)
    words = [max(1, len(b["spoken"].split())) for b in beats]
    pauses_plan = [float(b.get("pause", 0.0)) for b in beats]
    weights = [w / 2.5 + 0.65 * p for w, p in zip(words, pauses_plan)]
    total_w = sum(weights)

    internal_pauses = [
        p for p in ac["pauses"] if p["start"] > speech_start + 0.6 and p["end"] < dur - 0.3
    ]
    boundaries = [0.0]
    cum = 0.0
    for idx in range(len(beats) - 1):
        cum += weights[idx]
        expected = speech_start + (dur - speech_start) * (cum / total_w)
        candidates = [
            p
            for p in internal_pauses
            if abs(p["end"] - expected) <= 2.6 and p["end"] > boundaries[-1] + 1.0
        ]
        if candidates:
            best = max(candidates, key=lambda p: p["duration"] - 0.25 * abs(p["end"] - expected))
            boundaries.append(float(best["end"]))
        else:
            boundaries.append(float(expected))
    boundaries.append(float(dur))

    return [
        {
            "id": b["id"],
            "chapter": b.get("chapter", b["id"]),
            "start": round(boundaries[i], 3),
            "end": round(boundaries[i + 1], 3),
        }
        for i, b in enumerate(beats)
    ]


def _pick_turn_beat(beat_reports: list[dict]) -> dict:
    for br in beat_reports:
        haystack = f"{br['id']} {br['chapter']}".lower()
        if any(tok in haystack for tok in ("turn", "reveal", "pivot", "twist")):
            return br
    return beat_reports[len(beat_reports) // 2]


def fmt_ts(sec: float) -> str:
    sec = max(0.0, float(sec))
    m = int(sec // 60)
    r = sec - m * 60
    return f"{m}:{r:04.1f}"


def generate_coaching_cue(summary: dict, beats: list[dict]) -> dict:
    """Follow skills/story-rehearsal/SKILL.md: lead with 1 strength to keep, offer 1 concrete
    'one thing you can hear' experiment with timestamp + replay range, zero numeric grades."""
    landed = [b for b in beats if b["planned_pause_sec"] >= 1.2 and b["pause_status"] == "landed"]
    if landed:
        best = max(landed, key=lambda b: b["observed_pause_sec"])
        is_last = best["id"] == beats[-1]["id"]
        after_effect = (
            "so the final line has room to land."
            if is_last
            else "so the next line enters on fresh air."
        )
        strength = (
            f"Keep the stillness after “{best['chapter']}” around {fmt_ts(best['end'] - best['observed_pause_sec'])} — "
            f"you held {best['observed_pause_sec']:.1f}s of clean quiet {after_effect}"
        )
    else:
        steadies = sorted(beats, key=lambda b: abs(b["wpm"] - 148.0))
        b0 = steadies[0]
        strength = (
            f"Keep the clear forward momentum in “{b0['chapter']}” ({fmt_ts(b0['start'])}–{fmt_ts(b0['end'])}) — "
            f"the consonants stay crisp and intelligible even at brisk pace."
        )

    swallowed = [b for b in beats if b["planned_pause_sec"] >= 1.2 and b["pause_status"] != "landed"]
    if swallowed:
        target = swallowed[0]
        pause_at = max(target["start"], target["end"] - target["observed_pause_sec"])
        replay_a = max(0.0, pause_at - 2.5)
        replay_b = min(summary["duration_sec"], target["end"] + 2.5)
        cue = (
            f"At {fmt_ts(pause_at)}, the planned {target['planned_pause_sec']:.1f}s pause after “{target['chapter']}” "
            f"compressed to {target['observed_pause_sec']:.1f}s. Replay {fmt_ts(replay_a)}–{fmt_ts(replay_b)}, "
            f"then try one pass where you silently count two full beats before starting the next line."
        )
        focus = "Pause landing"
    elif summary["turn_pace_shift_wpm"] > -10.0:
        tb = _pick_turn_beat(beats)
        replay_a = max(0.0, tb["start"] - 1.5)
        replay_b = min(summary["duration_sec"], tb["end"] + 1.0)
        cue = (
            f"Your pace through “{tb['chapter']}” ({fmt_ts(tb['start'])}–{fmt_ts(tb['end'])}) stayed nearly identical "
            f"to the setup ({tb['wpm']:.0f} WPM). Replay {fmt_ts(replay_a)}–{fmt_ts(replay_b)} and try slowing down "
            f"only on the final three words so the turn feels distinct from the backstory."
        )
        focus = "Turn contrast"
    else:
        cb = beats[-1]
        replay_a = max(0.0, cb["start"] - 1.0)
        replay_b = summary["duration_sec"]
        cue = (
            f"Both key pauses and the turn slowdown already land cleanly. Replay the final beat "
            f"({fmt_ts(replay_a)}–{fmt_ts(replay_b)}) once from cues alone—without looking at the script—to check "
            f"whether the closing pause feels natural in your own breath."
        )
        focus = "Off-script lock"

    return {
        "strength": strength,
        "focus": focus,
        "cue": cue,
        "replay_range": [round(replay_a, 2), round(replay_b, 2)],
    }


def analyze_take(
    audio_path: str | Path,
    story_path: str | Path,
    label: str = "Take 1",
    timing_path: str | Path | None = None,
) -> dict:
    """Compute complete acoustic rehearsal X-Ray metrics for one take."""
    story = json.loads(Path(story_path).read_text())
    timing = (
        json.loads(Path(timing_path).read_text())
        if timing_path and Path(timing_path).exists()
        else None
    )

    x, sr = load_audio_mono(audio_path, ANALYSIS_SR)
    ac = extract_acoustic_tracks(x, sr)
    spans = align_beats_to_audio(story, ac, timing)

    times = ac["times"]
    active = ac["active"]
    rms_db = ac["rms_db"]
    f0_st = ac["f0_st"]
    syl_times = ac["syllable_times"]

    beat_reports = []
    for b, sp in zip(story["beats"], spans):
        a, z = sp["start"], sp["end"]
        mask = (times >= a) & (times < z)
        act_mask = mask & active
        speech_sec = float(np.sum(act_mask) * 0.020)
        total_sec = max(0.01, z - a)
        word_count = len(b["spoken"].split())

        articulation_wpm = (word_count / max(0.4, speech_sec)) * 60.0
        beat_syls = syl_times[(syl_times >= a) & (syl_times < z)]
        syl_rate = len(beat_syls) / max(0.4, speech_sec)
        est_wpm_from_syl = syl_rate * 60.0 / 1.45

        act_indices = np.where(act_mask)[0]
        if len(act_indices):
            last_speech_t = float(times[act_indices[-1]])
            observed_tail_pause = max(0.0, z - last_speech_t)
        else:
            observed_tail_pause = total_sec

        planned_pause = float(b.get("pause", 0.0))
        pause_ratio = observed_tail_pause / planned_pause if planned_pause >= 0.4 else 1.0
        if planned_pause >= 1.2:
            if pause_ratio >= 0.72:
                pause_status = "landed"
            elif pause_ratio >= 0.42:
                pause_status = "clipped"
            else:
                pause_status = "swallowed"
        else:
            pause_status = "landed" if pause_ratio >= 0.55 else "clipped"

        e_vals = rms_db[act_mask]
        e_med = float(np.median(e_vals)) if len(e_vals) else -50.0
        e_range_db = (
            float(np.percentile(e_vals, 90) - np.percentile(e_vals, 10))
            if len(e_vals) >= 5
            else 0.0
        )

        p_vals = f0_st[act_mask & ~np.isnan(f0_st)]
        f0_med_st = float(np.median(p_vals)) if len(p_vals) else 0.0
        f0_iqr_st = (
            float(np.percentile(p_vals, 75) - np.percentile(p_vals, 25))
            if len(p_vals) >= 5
            else 0.0
        )
        f0_span_st = (
            float(np.percentile(p_vals, 90) - np.percentile(p_vals, 10))
            if len(p_vals) >= 5
            else 0.0
        )

        beat_reports.append(
            {
                "id": b["id"],
                "chapter": b.get("chapter", b["id"]),
                "start": round(a, 3),
                "end": round(z, 3),
                "duration_sec": round(total_sec, 3),
                "speech_sec": round(speech_sec, 3),
                "word_count": word_count,
                "wpm": round(articulation_wpm, 1),
                "syllables_detected": int(len(beat_syls)),
                "syllables_per_sec": round(syl_rate, 2),
                "est_wpm_syllable": round(est_wpm_from_syl, 1),
                "planned_pause_sec": round(planned_pause, 2),
                "observed_pause_sec": round(observed_tail_pause, 2),
                "pause_ratio": round(pause_ratio, 2),
                "pause_status": pause_status,
                "energy_median_db": round(e_med, 2),
                "energy_range_db": round(e_range_db, 2),
                "f0_median_st": round(f0_med_st, 2),
                "f0_iqr_st": round(f0_iqr_st, 2),
                "f0_span_st": round(f0_span_st, 2),
                "spoken_excerpt": b["spoken"][:72] + ("…" if len(b["spoken"]) > 72 else ""),
            }
        )

    all_act = active
    all_e = rms_db[all_act]
    all_f0_st = f0_st[all_act & ~np.isnan(f0_st)]
    wpms = np.array([br["wpm"] for br in beat_reports], dtype=np.float64)
    total_words = sum(br["word_count"] for br in beat_reports)
    total_speech_sec = sum(br["speech_sec"] for br in beat_reports)
    overall_wpm = (total_words / max(0.5, total_speech_sec)) * 60.0
    delivery_wpm = (total_words / max(0.5, ac["duration"])) * 60.0

    key_pauses = [br for br in beat_reports if br["planned_pause_sec"] >= 1.2]
    landed_key = sum(1 for br in key_pauses if br["pause_status"] == "landed")
    pause_landing_ratio = (
        float(np.mean([min(1.2, br["pause_ratio"]) for br in key_pauses]))
        if key_pauses
        else 1.0
    )

    turn_beat = _pick_turn_beat(beat_reports)
    other_beats = [br for br in beat_reports if br["id"] != turn_beat["id"]]
    mean_other_wpm = float(np.mean([br["wpm"] for br in other_beats])) if other_beats else overall_wpm
    mean_other_e = float(np.mean([br["energy_median_db"] for br in other_beats])) if other_beats else -20.0
    mean_other_f0 = float(np.mean([br["f0_median_st"] for br in other_beats])) if other_beats else 0.0
    beat_f0_meds = [br["f0_median_st"] for br in beat_reports]
    beat_f0_span_st = float(max(beat_f0_meds) - min(beat_f0_meds)) if beat_f0_meds else 0.0
    turn_pace_shift_wpm = turn_beat["wpm"] - mean_other_wpm
    turn_energy_lift_db = turn_beat["energy_median_db"] - mean_other_e
    turn_f0_shift_st = turn_beat["f0_median_st"] - mean_other_f0

    n_vis = 180
    edges = np.linspace(0, len(times), n_vis + 1).astype(int)
    vis_wave, vis_db, vis_f0 = [], [], []
    for k in range(n_vis):
        i0, i1 = edges[k], max(edges[k] + 1, edges[k + 1])
        seg_rms = ac["rms"][i0:i1]
        seg_db = rms_db[i0:i1]
        seg_f0 = f0_st[i0:i1]
        vis_wave.append(round(float(min(1.0, np.max(seg_rms) * 3.4)), 3) if len(seg_rms) else 0.0)
        vis_db.append(round(float(np.median(seg_db)), 1) if len(seg_db) else -60.0)
        valid_f = seg_f0[~np.isnan(seg_f0)]
        vis_f0.append(round(float(np.median(valid_f)), 2) if len(valid_f) else None)

    summary = {
        "label": label,
        "audio_path": str(audio_path),
        "alignment": "timing.json" if timing else "blind-acoustic",
        "duration_sec": round(ac["duration"], 2),
        "speech_sec": round(total_speech_sec, 2),
        "quiet_share_pct": round(100.0 * (1.0 - total_speech_sec / max(0.1, ac["duration"])), 1),
        "articulation_wpm": round(overall_wpm, 1),
        "delivery_wpm": round(delivery_wpm, 1),
        "mean_syllables_per_sec": round(len(syl_times) / max(0.5, total_speech_sec), 2),
        "cadence_std_wpm": round(float(np.std(wpms)), 1),
        "cadence_cv": round(float(np.std(wpms) / max(1.0, np.mean(wpms))), 3),
        "energy_p90_p10_db": round(
            float(np.percentile(all_e, 90) - np.percentile(all_e, 10)) if len(all_e) >= 10 else 0.0,
            2,
        ),
        "f0_median_hz": round(ac["f0_median_hz"], 1),
        "f0_iqr_st": round(
            float(np.percentile(all_f0_st, 75) - np.percentile(all_f0_st, 25))
            if len(all_f0_st) >= 10
            else 0.0,
            2,
        ),
        "f0_p90_p10_st": round(
            float(np.percentile(all_f0_st, 90) - np.percentile(all_f0_st, 10))
            if len(all_f0_st) >= 10
            else 0.0,
            2,
        ),
        "beat_f0_span_st": round(beat_f0_span_st, 2),
        "turn_f0_shift_st": round(turn_f0_shift_st, 2),
        "key_pauses_total": len(key_pauses),
        "key_pauses_landed": landed_key,
        "pause_landing_ratio": round(pause_landing_ratio, 2),
        "turn_pace_shift_wpm": round(turn_pace_shift_wpm, 1),
        "turn_energy_lift_db": round(turn_energy_lift_db, 2),
    }

    coaching = generate_coaching_cue(summary, beat_reports)
    return {
        "summary": summary,
        "beats": beat_reports,
        "coaching": coaching,
        "visual": {
            "bins": n_vis,
            "wave": vis_wave,
            "db": vis_db,
            "f0_st": vis_f0,
            "pauses": ac["pauses"],
        },
    }


def encode_mp3_uri(audio_path: Path, bitrate: str = "72k") -> str | None:
    try:
        with tempfile.TemporaryDirectory() as td:
            mp3 = Path(td) / "t.mp3"
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-i",
                    str(audio_path),
                    "-vn",
                    "-ac",
                    "1",
                    "-ar",
                    "24000",
                    "-b:a",
                    bitrate,
                    str(mp3),
                ],
                check=True,
            )
            return "data:audio/mpeg;base64," + base64.b64encode(mp3.read_bytes()).decode("ascii")
    except (FileNotFoundError, subprocess.CalledProcessError):
        return None


def build_xray_html(
    story: dict,
    take1: dict,
    out_html: Path,
    take2: dict | None = None,
    embed_audio: bool = True,
) -> None:
    """Render a self-contained offline Look-Kit-styled HTML X-Ray report for 1 or 2 takes."""
    uri1 = encode_mp3_uri(Path(take1["summary"]["audio_path"])) if embed_audio else None
    uri2 = (
        encode_mp3_uri(Path(take2["summary"]["audio_path"]))
        if (embed_audio and take2 is not None)
        else None
    )

    s1 = take1["summary"]
    if take2 is not None:
        s2 = take2["summary"]
        comparison_note = (
            f"{s1['label']} runs {s1['duration_sec']:.1f}s ({s1['articulation_wpm']:.0f} WPM while speaking) with "
            f"{s1['key_pauses_landed']}/{s1['key_pauses_total']} key pauses landed. "
            f"{s2['label']} runs {s2['duration_sec']:.1f}s ({s2['articulation_wpm']:.0f} WPM), lands "
            f"{s2['key_pauses_landed']}/{s2['key_pauses_total']} planned pauses, shifts {s2['turn_pace_shift_wpm']:+.0f} WPM on the turn, "
            f"and spans {s2['energy_p90_p10_db']:.1f} dB energy · {s2['f0_p90_p10_st']:.1f} st pitch "
            f"(vs. {s1['energy_p90_p10_db']:.1f} dB · {s1['f0_p90_p10_st']:.1f} st)."
        )
        takes_payload = [
            {**take1, "audioUri": uri1, "accent": "#FB7185", "tag": "TAKE 1"},
            {**take2, "audioUri": uri2, "accent": "#34D399", "tag": "TAKE 2"},
        ]
        heading = f"Take Comparison — “{html_lib.escape(story.get('title', 'Rehearsal'))}”"
    else:
        comparison_note = (
            f"{s1['label']} runs {s1['duration_sec']:.1f}s ({s1['articulation_wpm']:.0f} WPM while speaking, "
            f"{s1['quiet_share_pct']:.1f}% room air) with {s1['key_pauses_landed']}/{s1['key_pauses_total']} planned key pauses landed, "
            f"{s1['energy_p90_p10_db']:.1f} dB active energy span, and {s1['f0_p90_p10_st']:.1f} st voiced pitch span."
        )
        takes_payload = [{**take1, "audioUri": uri1, "accent": "#38BDF8", "tag": "SINGLE TAKE"}]
        heading = f"Single-Take X-Ray — “{html_lib.escape(story.get('title', 'Rehearsal'))}”"

    payload = {
        "storyTitle": story.get("title", "Rehearsal"),
        "comparison": comparison_note,
        "takes": takes_payload,
    }
    safe_json = json.dumps(payload).replace("<", "\\u003c")
    title_escaped = html_lib.escape(story.get("title", "Rehearsal"))

    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Acoustic Rehearsal X-Ray — {title_escaped}</title>
<style>
  :root {{
    --bg: #090B10;
    --surface: #121723;
    --surface-2: #182032;
    --ink: #F5F7FA;
    --muted: #9AA8C0;
    --faint: #64748B;
    --line: rgba(255,255,255,0.10);
    --cyan: #38BDF8;
    --ok: #34D399;
    --amber: #FBBF24;
    --coral: #FB7185;
    --mono: 'SF Mono', 'JetBrains Mono', Menlo, ui-monospace, monospace;
    --sans: 'SF Pro Display', 'Inter', 'Helvetica Neue', -apple-system, sans-serif;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0; padding: 28px 24px 64px;
    background: radial-gradient(1200px 640px at 80% 0%, rgba(56,189,248,0.08), transparent 60%), #090B10;
    color: var(--ink);
    font-family: var(--sans);
    line-height: 1.5;
  }}
  .wrap {{ max-width: 1180px; margin: 0 auto; }}
  header {{ border-bottom: 1px solid var(--line); padding-bottom: 18px; margin-bottom: 22px; }}
  .kicker {{
    font-family: var(--mono); font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase;
    color: var(--cyan); margin-bottom: 6px;
  }}
  h1 {{ margin: 0; font-size: 30px; letter-spacing: -0.025em; }}
  .philosophy {{ margin: 8px 0 0; color: var(--muted); font-size: 14.5px; max-width: 820px; }}
  .tradeoff {{
    background: var(--surface); border: 1px solid var(--line); border-left: 3px solid var(--cyan);
    border-radius: 10px; padding: 14px 18px; margin-bottom: 22px; font-size: 14.5px; color: #DCE5F2;
  }}
  .take-grid {{ display: grid; grid-template-columns: 1fr; gap: 22px; margin-bottom: 28px; }}
  .take-card {{ background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 20px 22px; }}
  .take-head {{
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px;
    margin-bottom: 14px;
  }}
  .take-tag {{ font-family: var(--mono); font-size: 12px; letter-spacing: 0.1em; text-transform: uppercase; }}
  .take-name {{ font-size: 21px; font-weight: 650; }}
  .controls {{ display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }}
  button {{
    font-family: var(--sans); cursor: pointer; border: 1px solid var(--line); border-radius: 8px;
    background: var(--surface-2); color: var(--ink); padding: 8px 14px; font-size: 13.5px; font-weight: 600;
  }}
  button:hover {{ background: #232F49; }}
  button.play-btn {{ background: var(--take-accent, var(--cyan)); color: #05131E; border-color: transparent; min-width: 96px; }}
  .tc {{
    font-family: var(--mono); font-size: 13px; padding: 7px 11px; border-radius: 8px;
    background: rgba(0,0,0,0.35); border: 1px solid var(--line); font-variant-numeric: tabular-nums;
  }}
  .stat-row {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px; }}
  .stat {{ background: rgba(6, 9, 15, 0.65); border: 1px solid var(--line); border-radius: 9px; padding: 10px 12px; }}
  .stat-k {{ font-family: var(--mono); font-size: 11px; color: var(--muted); text-transform: uppercase; }}
  .stat-v {{ font-family: var(--mono); font-size: 18px; font-weight: 650; margin-top: 2px; }}
  .stat-s {{ font-size: 11.5px; color: var(--faint); }}
  .xray-box {{
    background: #06080E; border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px;
    cursor: pointer; user-select: none; margin-bottom: 14px;
  }}
  .xray-box svg {{ display: block; width: 100%; height: 224px; }}
  .legend {{
    display: flex; flex-wrap: wrap; gap: 14px; font-family: var(--mono); font-size: 11px; color: var(--muted);
    margin-top: 6px;
  }}
  .dot {{ display: inline-block; width: 8px; height: 8px; border-radius: 99px; margin-right: 5px; vertical-align: middle; }}
  .coach {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 12px; margin-top: 12px; }}
  .coach-box {{ background: rgba(255,255,255,0.03); border: 1px solid var(--line); border-radius: 10px; padding: 13px 15px; font-size: 14px; }}
  .coach-label {{ font-family: var(--mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 5px; }}
  .panel {{ background: var(--surface); border: 1px solid var(--line); border-radius: 14px; padding: 18px 20px; }}
  .panel h2 {{ margin: 0 0 12px; font-size: 18px; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 13px; }}
  th, td {{ text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--line); font-variant-numeric: tabular-nums; }}
  th {{ font-family: var(--mono); font-size: 11px; color: var(--muted); text-transform: uppercase; }}
  .pill-ok {{ color: var(--ok); font-family: var(--mono); font-weight: 600; }}
  .pill-warn {{ color: var(--amber); font-family: var(--mono); font-weight: 600; }}
  .pill-miss {{ color: var(--coral); font-family: var(--mono); font-weight: 600; }}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="kicker">StorySmith · 100% Local Python/DSP Acoustic Rehearsal X-Ray</div>
    <h1>{heading}</h1>
    <p class="philosophy">
      Physical acoustic evidence only (speaking cadence, RMS energy range, voiced F0 pitch contour, and pause landing) —
      <strong>no numeric grades and no claimed emotion detection</strong>. One specific strength to keep, and one thing to try and hear for yourself.
    </p>
  </header>

  <div class="tradeoff" id="tradeoff"></div>
  <section class="take-grid" id="takeGrid"></section>

  <section class="panel">
    <h2>Beat-by-Beat Acoustic Breakdown</h2>
    <div style="overflow-x:auto;">
      <table id="beatTable"></table>
    </div>
  </section>
</div>

<script>
const DATA = {safe_json};
document.getElementById("tradeoff").textContent = DATA.comparison;

const players = [];
function esc(str) {{
  return String(str ?? "").replace(/[&<>"]/g, c => ({{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}}[c]));
}}
function fmt(s) {{
  const m = Math.floor(s / 60);
  const r = (s - m * 60).toFixed(1).padStart(4, "0");
  return `${{m}}:${{r}}`;
}}
function statusClass(st) {{
  if (st === "landed") return "pill-ok";
  if (st === "clipped") return "pill-warn";
  return "pill-miss";
}}

function renderXraySvg(take, curSec = 0) {{
  const dur = take.summary.duration_sec || 1;
  const prog = Math.max(0, Math.min(1, curSec / dur));
  const vis = take.visual;
  const n = vis.bins;
  const step = 1000 / n;
  let svg = "";

  svg += `<text x="6" y="13" font-family="SF Mono, monospace" font-size="9.5" fill="#64748B">WAVEFORM &amp; PAUSE LANDING</text>`;
  svg += `<text x="6" y="114" font-family="SF Mono, monospace" font-size="9.5" fill="#64748B">VOCAL ENERGY (dB)</text>`;
  svg += `<text x="6" y="168" font-family="SF Mono, monospace" font-size="9.5" fill="#64748B">F0 PITCH CONTOUR (SEMITONES VS. MEDIAN)</text>`;

  for (const b of take.beats) {{
    const x0 = (b.start / dur) * 1000;
    const x1 = (b.end / dur) * 1000;
    svg += `<line x1="${{x0.toFixed(1)}}" y1="16" x2="${{x0.toFixed(1)}}" y2="216" stroke="rgba(255,255,255,0.09)" stroke-dasharray="3 3"/>`;
    svg += `<text x="${{(x0 + 4).toFixed(1)}}" y="28" font-family="SF Mono, monospace" font-size="9.5" fill="#CBD5E1">${{esc(b.chapter)}} (${{b.wpm}} wpm)</text>`;

    if (b.planned_pause_sec >= 1.2) {{
      const px0 = ((b.end - Math.max(0.25, b.observed_pause_sec)) / dur) * 1000;
      const pw = Math.max(4, x1 - px0);
      const col = b.pause_status === "landed" ? "rgba(52,211,153,0.22)" : "rgba(251,113,133,0.26)";
      const strokeCol = b.pause_status === "landed" ? "#34D399" : "#FB7185";
      svg += `<rect x="${{px0.toFixed(1)}}" y="32" width="${{pw.toFixed(1)}}" height="64" fill="${{col}}" stroke="${{strokeCol}}" stroke-width="1"/>`;
      svg += `<text x="${{(px0 + pw / 2).toFixed(1)}}" y="92" text-anchor="middle" font-family="SF Mono, monospace" font-size="9" fill="${{strokeCol}}">${{b.observed_pause_sec.toFixed(1)}}s/${{b.planned_pause_sec.toFixed(1)}}s</text>`;
    }}
  }}

  for (let i = 0; i < n; i++) {{
    const x = i * step;
    const h = Math.max(2, vis.wave[i] * 56);
    const y = 64 - h / 2;
    const played = (i / n) <= prog;
    svg += `<rect x="${{x.toFixed(1)}}" y="${{y.toFixed(1)}}" width="${{Math.max(1.8, step * 0.72).toFixed(1)}}" height="${{h.toFixed(1)}}" rx="1" fill="${{played ? take.accent : "rgba(255,255,255,0.24)"}}"/>`;
  }}

  const ePts = [];
  for (let i = 0; i < n; i++) {{
    const x = (i + 0.5) * step;
    const dbNorm = Math.max(0, Math.min(1, (vis.db[i] + 48) / 38));
    const y = 152 - dbNorm * 32;
    ePts.push(`${{x.toFixed(1)}},${{y.toFixed(1)}}`);
  }}
  svg += `<polyline fill="none" stroke="#38BDF8" stroke-width="1.8" points="${{ePts.join(" ")}}"/>`;

  svg += `<line x1="0" y1="194" x2="1000" y2="194" stroke="rgba(255,255,255,0.12)"/>`;
  let run = [];
  const flushRun = () => {{
    if (run.length >= 2) {{
      svg += `<polyline fill="none" stroke="#FBBF24" stroke-width="2" points="${{run.join(" ")}}"/>`;
    }} else if (run.length === 1) {{
      const [cx, cy] = run[0].split(",");
      svg += `<circle cx="${{cx}}" cy="${{cy}}" r="1.8" fill="#FBBF24"/>`;
    }}
    run = [];
  }};
  for (let i = 0; i < n; i++) {{
    const st = vis.f0_st[i];
    if (st === null || st === undefined) {{ flushRun(); continue; }}
    const x = (i + 0.5) * step;
    const clamped = Math.max(-8, Math.min(8, st));
    const y = 194 - (clamped / 8) * 18;
    run.push(`${{x.toFixed(1)}},${{y.toFixed(1)}}`);
  }}
  flushRun();

  const ph = prog * 1000;
  svg += `<line x1="${{ph.toFixed(1)}}" y1="0" x2="${{ph.toFixed(1)}}" y2="220" stroke="#FFFFFF" stroke-width="1.8"/>`;
  return svg;
}}

const grid = document.getElementById("takeGrid");
DATA.takes.forEach((take, idx) => {{
  const audio = take.audioUri ? new Audio(take.audioUri) : null;
  if (audio) audio.preload = "auto";
  let stopAt = null;

  const card = document.createElement("div");
  card.className = "take-card";
  card.style.setProperty("--take-accent", take.accent);
  const s = take.summary;
  const c = take.coaching;

  card.innerHTML = `
    <div class="take-head">
      <div>
        <div class="take-tag" style="color:${{take.accent}}">${{esc(take.tag)}} · ${{esc(s.alignment)}}</div>
        <div class="take-name">${{esc(s.label)}} · ${{s.duration_sec.toFixed(1)}}s</div>
      </div>
      ${{audio ? `<div class="controls">
        <button class="play-btn" id="play-${{idx}}">Play</button>
        <button id="replay-${{idx}}">Replay Focus (${{fmt(c.replay_range[0])}}–${{fmt(c.replay_range[1])}})</button>
        <span class="tc" id="tc-${{idx}}">0:00.0 / ${{fmt(s.duration_sec)}}</span>
      </div>` : ""}}
    </div>

    <div class="stat-row">
      <div class="stat">
        <div class="stat-k">Speaking Cadence</div>
        <div class="stat-v">${{s.articulation_wpm.toFixed(0)}} WPM</div>
        <div class="stat-s">${{s.mean_syllables_per_sec.toFixed(2)}} syll/s · CV ${{s.cadence_cv.toFixed(2)}}</div>
      </div>
      <div class="stat">
        <div class="stat-k">Key Pauses Landed</div>
        <div class="stat-v" style="color:${{s.key_pauses_landed === s.key_pauses_total ? 'var(--ok)' : 'var(--coral)'}}">${{s.key_pauses_landed}} / ${{s.key_pauses_total}}</div>
        <div class="stat-s">Quiet share ${{s.quiet_share_pct.toFixed(1)}}% · ratio ${{s.pause_landing_ratio.toFixed(2)}}x</div>
      </div>
      <div class="stat">
        <div class="stat-k">Energy Dynamics</div>
        <div class="stat-v">${{s.energy_p90_p10_db.toFixed(1)}} dB</div>
        <div class="stat-s">Active P90–P10 · turn ${{s.turn_energy_lift_db >= 0 ? '+' : ''}}${{s.turn_energy_lift_db.toFixed(1)}} dB</div>
      </div>
      <div class="stat">
        <div class="stat-k">F0 Pitch Contour</div>
        <div class="stat-v">${{s.f0_p90_p10_st.toFixed(1)}} st</div>
        <div class="stat-s">Beat span ${{s.beat_f0_span_st.toFixed(1)}} st · turn ${{s.turn_f0_shift_st >= 0 ? '+' : ''}}${{s.turn_f0_shift_st.toFixed(1)}} st</div>
      </div>
      <div class="stat">
        <div class="stat-k">Turn Pace Shift</div>
        <div class="stat-v">${{s.turn_pace_shift_wpm >= 0 ? '+' : ''}}${{s.turn_pace_shift_wpm.toFixed(0)}} WPM</div>
        <div class="stat-s">Turn beat vs. setup beats</div>
      </div>
    </div>

    <div class="xray-box" id="box-${{idx}}" title="Click anywhere to seek">
      <svg id="svg-${{idx}}" viewBox="0 0 1000 224" preserveAspectRatio="none"></svg>
      <div class="legend">
        <span><span class="dot" style="background:${{take.accent}}"></span>Waveform</span>
        <span><span class="dot" style="background:#38BDF8"></span>Energy (dB)</span>
        <span><span class="dot" style="background:#FBBF24"></span>Voiced F0 (semitones)</span>
        <span><span class="dot" style="background:#34D399"></span>Pause Landed</span>
        <span><span class="dot" style="background:#FB7185"></span>Pause Swallowed</span>
      </div>
    </div>

    <div class="coach">
      <div class="coach-box">
        <div class="coach-label" style="color:var(--ok)">Keep this</div>
        <div>${{esc(c.strength)}}</div>
      </div>
      <div class="coach-box">
        <div class="coach-label" style="color:var(--amber)">Try one thing · ${{esc(c.focus)}}</div>
        <div>${{esc(c.cue)}}</div>
      </div>
    </div>
  `;
  grid.appendChild(card);

  const svgEl = card.querySelector(`#svg-${{idx}}`);
  if (!audio) {{
    svgEl.innerHTML = renderXraySvg(take, 0);
    return;
  }}

  const tcEl = card.querySelector(`#tc-${{idx}}`);
  const playEl = card.querySelector(`#play-${{idx}}`);
  const replayEl = card.querySelector(`#replay-${{idx}}`);
  const boxEl = card.querySelector(`#box-${{idx}}`);

  const redraw = () => {{
    svgEl.innerHTML = renderXraySvg(take, audio.currentTime || 0);
    tcEl.textContent = `${{fmt(audio.currentTime || 0)}} / ${{fmt(s.duration_sec)}}`;
    playEl.textContent = audio.paused ? "Play" : "Pause";
  }};

  const pauseOthers = () => players.forEach((p, j) => {{ if (j !== idx) p.audio.pause(); }});
  playEl.onclick = () => {{
    stopAt = null;
    if (audio.paused) {{ pauseOthers(); audio.play().catch(() => {{}}); }}
    else {{ audio.pause(); }}
    redraw();
  }};
  replayEl.onclick = () => {{
    pauseOthers();
    audio.currentTime = c.replay_range[0];
    stopAt = c.replay_range[1];
    audio.play().catch(() => {{}});
    redraw();
  }};
  boxEl.onclick = (e) => {{
    stopAt = null;
    const r = boxEl.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    audio.currentTime = u * s.duration_sec;
    redraw();
  }};
  audio.addEventListener("ended", () => {{ stopAt = null; redraw(); }});
  players.push({{
    audio,
    redraw,
    checkStop: () => {{ if (stopAt !== null && audio.currentTime >= stopAt) {{ audio.pause(); stopAt = null; redraw(); }} }}
  }});
  redraw();
}});

setInterval(() => {{
  players.forEach(p => {{ if (!p.audio.paused) {{ p.checkStop(); p.redraw(); }} }});
}}, 65);

const tbl = document.getElementById("beatTable");
const t1 = DATA.takes[0].beats;
if (DATA.takes.length === 2) {{
  const t2 = DATA.takes[1].beats;
  tbl.innerHTML = `
    <thead>
      <tr>
        <th>Beat</th>
        <th>Planned Pause</th>
        <th>T1 Cadence</th>
        <th>T2 Cadence</th>
        <th>T1 Pause</th>
        <th>T2 Pause</th>
        <th>T1 Energy / F0</th>
        <th>T2 Energy / F0</th>
      </tr>
    </thead>
    <tbody>
      ${{t1.map((b1, i) => {{
        const b2 = t2[i];
        return `<tr>
          <td><strong>${{esc(b1.chapter)}}</strong></td>
          <td>${{b1.planned_pause_sec.toFixed(1)}}s</td>
          <td>${{b1.wpm.toFixed(0)}} wpm (${{b1.syllables_per_sec.toFixed(1)}}/s)</td>
          <td>${{b2.wpm.toFixed(0)}} wpm (${{b2.syllables_per_sec.toFixed(1)}}/s)</td>
          <td class="${{statusClass(b1.pause_status)}}">${{b1.observed_pause_sec.toFixed(2)}}s (${{b1.pause_status}})</td>
          <td class="${{statusClass(b2.pause_status)}}">${{b2.observed_pause_sec.toFixed(2)}}s (${{b2.pause_status}})</td>
          <td>${{b1.energy_range_db.toFixed(1)}} dB · ${{b1.f0_span_st.toFixed(1)}} st</td>
          <td>${{b2.energy_range_db.toFixed(1)}} dB · ${{b2.f0_span_st.toFixed(1)}} st</td>
        </tr>`;
      }}).join("")}}
    </tbody>
  `;
}} else {{
  tbl.innerHTML = `
    <thead>
      <tr>
        <th>Beat</th>
        <th>Span</th>
        <th>Planned Pause</th>
        <th>Observed Pause</th>
        <th>Cadence</th>
        <th>Energy Span</th>
        <th>F0 Pitch Span</th>
      </tr>
    </thead>
    <tbody>
      ${{t1.map(b1 => `<tr>
        <td><strong>${{esc(b1.chapter)}}</strong></td>
        <td>${{fmt(b1.start)}}–${{fmt(b1.end)}}</td>
        <td>${{b1.planned_pause_sec.toFixed(1)}}s</td>
        <td class="${{statusClass(b1.pause_status)}}">${{b1.observed_pause_sec.toFixed(2)}}s (${{b1.pause_status}})</td>
        <td>${{b1.wpm.toFixed(0)}} wpm (${{b1.syllables_per_sec.toFixed(1)}}/s)</td>
        <td>${{b1.energy_range_db.toFixed(1)}} dB</td>
        <td>${{b1.f0_span_st.toFixed(1)}} st</td>
      </tr>`).join("")}}
    </tbody>
  `;
}}
</script>
</body>
</html>
"""
    out_html.parent.mkdir(parents=True, exist_ok=True)
    out_html.write_text(html)
    print(f"Wrote {out_html} ({out_html.stat().st_size / 1024:.1f} KB)")


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="StorySmith 100% Local Acoustic Rehearsal X-Ray (WAV/MP4/WebM vs. story.json)"
    )
    parser.add_argument("--story", required=True, help="Path to story.json")
    parser.add_argument("--take1", required=True, help="Path to rehearsal Take 1 (WAV/MP4/WebM/M4A/MP3)")
    parser.add_argument("--take2", default=None, help="Optional path to rehearsal Take 2 for side-by-side comparison")
    parser.add_argument("--label1", default="Take 1", help="Display label for Take 1")
    parser.add_argument("--label2", default="Take 2", help="Display label for Take 2")
    parser.add_argument("--timing1", default=None, help="Optional timing.json for Take 1 (omit for blind alignment)")
    parser.add_argument("--timing2", default=None, help="Optional timing.json for Take 2 (omit for blind alignment)")
    parser.add_argument("--out", default=None, help="Output offline HTML report path (e.g. build/NAME/xray.html)")
    parser.add_argument(
        "--json",
        nargs="?",
        const="-",
        default=None,
        dest="json_out",
        help="Write metrics JSON to a file path, or print JSON to stdout when passed without a path",
    )
    parser.add_argument(
        "--no-embed-audio",
        action="store_true",
        help="Skip embedding base64 MP3 audio players in the HTML report",
    )
    return parser


def main(argv=None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    story = json.loads(Path(args.story).read_text())
    r1 = analyze_take(args.take1, args.story, label=args.label1, timing_path=args.timing1)
    r2 = (
        analyze_take(args.take2, args.story, label=args.label2, timing_path=args.timing2)
        if args.take2
        else None
    )

    if args.out:
        build_xray_html(
            story,
            r1,
            Path(args.out),
            take2=r2,
            embed_audio=not args.no_embed_audio,
        )

    payload = {"take1": r1, "take2": r2} if r2 is not None else {"take1": r1}
    if args.json_out == "-":
        print(json.dumps(payload, indent=2))
    elif args.json_out:
        out_j = Path(args.json_out)
        out_j.parent.mkdir(parents=True, exist_ok=True)
        out_j.write_text(json.dumps(payload, indent=2) + "\n")

    if args.json_out != "-":
        for r in [r for r in (r1, r2) if r is not None]:
            s = r["summary"]
            print(
                f"  {s['label']:24s} | {s['duration_sec']:5.1f}s | {s['articulation_wpm']:5.1f} WPM "
                f"({s['mean_syllables_per_sec']:.2f} syl/s) | KeyPauses={s['key_pauses_landed']}/{s['key_pauses_total']} "
                f"({s['pause_landing_ratio']:.2f}x) | E_span={s['energy_p90_p10_db']:4.1f} dB | "
                f"F0_span={s['f0_p90_p10_st']:4.1f} st | TurnShift={s['turn_pace_shift_wpm']:+5.1f} WPM"
            )
            print(f"    Keep: {r['coaching']['strength']}")
            print(f"    Try : {r['coaching']['cue']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
