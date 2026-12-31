#!/usr/bin/env python3
"""Declarative Look-Kit-Matched Sonic Score Engine on top of production/kit/foley.py.

Reads timing.json + either a compact declarative cues.json OR auto-inferred cues from
story.json, and renders a broadcast-clean, voice-ducked, -16.0 LUFS stereo WAV score in
any of the 4 StorySmith Look-Kit sonic themes:
  - obsidian  : Dark architectural resonance, low strings drone, crisp glass accents
  - editorial : Intimate felt upright piano room, archival paper air, warm low strings
  - swiss     : Dry minimalist percussive grid, surgical clicks, geometric plucks
  - studio    : Sunlit airy kalimba/marimba plucks, warm daylight strings pad

Run with:
  uv run --with numpy,scipy python production/kit/score-presets.py \\
    --timing build/NAME/timing.json \\
    --voice build/NAME/track.wav \\
    --story projects/NAME/story.json \\
    --theme obsidian \\
    --out build/NAME/master.wav
"""

import argparse
import json
import math
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.io import wavfile

KIT_DIR = Path(__file__).resolve().parent
if str(KIT_DIR) not in sys.path:
    sys.path.insert(0, str(KIT_DIR))
import foley as F  # noqa: E402

THEMES = ("obsidian", "editorial", "swiss", "studio")


def _normalize_timing(timing: list[dict], story: dict | None = None) -> list[dict]:
    """Ensure every timing entry has an id, start, seconds, and sentences list."""
    story_beats = story.get("beats", []) if isinstance(story, dict) else []
    normalized = []
    cursor = 0.0
    for idx, entry in enumerate(timing):
        sb = story_beats[idx] if idx < len(story_beats) else {}
        beat_id = entry.get("id") or sb.get("id") or f"beat-{idx}"
        start = float(entry.get("start", cursor))
        seconds = float(entry.get("seconds", 0.0))
        sentences = entry.get("sentences")
        if not sentences and entry.get("lines"):
            sentences = [
                {
                    "text": ln.get("text", ""),
                    "start": round(start + float(ln.get("at", 0.0)), 4),
                    "end": round(start + float(ln.get("at", 0.0)) + float(ln.get("duration", 0.0)), 4),
                    "duration": round(float(ln.get("duration", 0.0)), 4),
                }
                for ln in entry["lines"]
            ]
        normalized.append(
            {
                **entry,
                "id": beat_id,
                "start": start,
                "seconds": seconds,
                "sentences": sentences or [],
                "speaker": entry.get("speaker") or sb.get("speaker") or "",
                "voice": entry.get("voice") or sb.get("voice") or "",
                "pause": float(entry.get("pause", sb.get("pause", 0.0))),
            }
        )
        cursor = start + seconds
    return normalized


def infer_cues(
    timing: list[dict],
    story: dict | None = None,
    theme: str | None = None,
) -> dict:
    """Auto-infer declarative sonic cues from story.json + timing.json when cues.json is omitted."""
    norm = _normalize_timing(timing, story)
    beats = story.get("beats", []) if isinstance(story, dict) else []
    n = len(norm)
    if n == 0:
        raise ValueError("Cannot infer cues from empty timing.json")

    # 1. Pick turn beat: explicit id/chapter match, else beat after longest interior pause, else midpoint
    turn_idx = None
    for idx, item in enumerate(norm):
        sb = beats[idx] if idx < len(beats) else {}
        haystack = f"{item['id']} {sb.get('chapter', '')} {sb.get('cue', '')}".lower()
        if any(tok in haystack for tok in ("turn", "reveal", "pivot", "twist")):
            turn_idx = idx
            break
    if turn_idx is None and n >= 2:
        interior_pauses = [
            (float(norm[i].get("pause", 0.0)), i + 1)
            for i in range(n - 1)
            if float(norm[i].get("pause", 0.0)) >= 0.8
        ]
        if interior_pauses:
            # Prefer longest pause in the first ~75% of the story
            best = max(interior_pauses, key=lambda pair: (pair[0], -abs(pair[1] - n * 0.55)))
            turn_idx = best[1]
    if turn_idx is None:
        turn_idx = min(n - 1, max(1, n // 2)) if n > 1 else 0

    turn_beat = norm[turn_idx]
    prev_pause = float(norm[turn_idx - 1].get("pause", 1.2)) if turn_idx > 0 else 0.8
    lead_sec = float(np.clip(prev_pause if prev_pause >= 0.5 else 1.1, 0.65, 1.8))

    turn_sents = turn_beat.get("sentences", [])
    accent_idx = max(0, len(turn_sents) - 1) if turn_sents else 0

    # 2. Tension ramp leads up to the beat preceding the turn
    ramp_from = norm[max(0, turn_idx - 2)]["id"] if turn_idx >= 1 else norm[0]["id"]
    ramp_to = norm[max(0, turn_idx - 1)]["id"] if turn_idx >= 1 else norm[0]["id"]

    # 3. Speaker/voice shifts across consecutive beats
    shifts = []
    prev_sig = None
    for idx, item in enumerate(norm):
        sig = (item.get("speaker") or "", item.get("voice") or "")
        if idx > 0 and any(sig) and sig != prev_sig:
            shifts.append(item["id"])
        prev_sig = sig

    # 4. Evidence pulse on beat between turn and close (if any)
    evidence_pulse = None
    if turn_idx + 1 < n - 1:
        evidence_pulse = {"beat": norm[turn_idx + 1]["id"], "intervalSec": 1.15}

    # 5. Resolve chord on final beat
    close_beat = norm[-1]
    close_sents = close_beat.get("sentences", [])
    resolve_idx = max(0, len(close_sents) - 1) if close_sents else 0

    chosen_theme = theme or (story.get("look") if isinstance(story, dict) else None) or "obsidian"
    if chosen_theme not in BUILDERS:
        chosen_theme = "obsidian"

    cues = {
        "theme": chosen_theme,
        "duck": 0.58,
        "targetLufs": -16.0,
        "openingBeat": norm[0]["id"],
        "tensionRamp": {"fromBeat": ramp_from, "toBeat": ramp_to},
        "hushBefore": {"beat": turn_beat["id"], "leadSec": round(lead_sec, 2), "depth": 0.08},
        "turnMoment": {
            "beat": turn_beat["id"],
            "sentenceIndex": 0,
            "accentSentenceIndex": accent_idx,
        },
        "speakerShifts": shifts,
        "resolveChord": {
            "beat": close_beat["id"],
            "sentenceIndex": resolve_idx,
            "offsetSec": 0.12,
        },
    }
    if evidence_pulse:
        cues["evidencePulse"] = evidence_pulse
    return cues


def resolve_timeline(timing: list[dict], cues: dict, story: dict | None = None) -> dict:
    """Resolve semantic beat/sentence cues against timing.json into exact seconds."""
    norm = _normalize_timing(timing, story)
    by_id = {b["id"]: b for b in norm}
    dur = float(sum(b["seconds"] for b in norm))
    if dur <= 0.1:
        raise ValueError("Total narration duration must be > 0.1s")

    def beat_span(beat_id: str) -> tuple[float, float]:
        b = by_id[beat_id]
        return float(b["start"]), float(b["start"] + b["seconds"])

    def sentence_time(beat_id: str, idx: int = 0) -> tuple[float, float]:
        b = by_id[beat_id]
        sents = b.get("sentences", [])
        if sents:
            clamped = max(0, min(idx, len(sents) - 1))
            return float(sents[clamped]["start"]), float(sents[clamped]["end"])
        return float(b["start"]), float(b["start"] + b["seconds"])

    t_ramp = cues.get("tensionRamp", {})
    ramp_start = (
        beat_span(t_ramp["fromBeat"])[0]
        if "fromBeat" in t_ramp and t_ramp["fromBeat"] in by_id
        else dur * 0.2
    )
    ramp_end = (
        beat_span(t_ramp["toBeat"])[1]
        if "toBeat" in t_ramp and t_ramp["toBeat"] in by_id
        else dur * 0.5
    )

    hush_cfg = cues.get("hushBefore", {})
    if "beat" in hush_cfg and hush_cfg["beat"] in by_id:
        hb = by_id[hush_cfg["beat"]]
        first_speech = hb["sentences"][0]["start"] if hb.get("sentences") else hb["start"]
        lead = float(hush_cfg.get("leadSec", 1.5))
        hush_end = max(0.55, min(dur - 0.3, float(first_speech) - 0.04))
        hush_start = max(0.2, hush_end - max(0.35, lead))
        hush_depth = float(hush_cfg.get("depth", 0.08))
    else:
        hush_start = max(0.2, dur * 0.42)
        hush_end = max(hush_start + 0.35, min(dur - 0.3, dur * 0.46))
        hush_depth = 0.08

    turn_cfg = cues.get("turnMoment", {})
    if "beat" in turn_cfg and turn_cfg["beat"] in by_id:
        turn_start, _ = sentence_time(turn_cfg["beat"], int(turn_cfg.get("sentenceIndex", 0)))
        accent_idx = int(turn_cfg.get("accentSentenceIndex", 0))
        turn_accent, _ = sentence_time(turn_cfg["beat"], accent_idx)
    else:
        turn_start = min(dur - 0.5, hush_end + 0.05)
        turn_accent = min(dur - 0.3, turn_start + min(3.5, dur * 0.12))

    shift_times = []
    for i, bid in enumerate(cues.get("speakerShifts", [])):
        if bid in by_id:
            t0, _ = beat_span(bid)
            sp = by_id[bid].get("speaker", "")
            pan = 0.38 if i % 2 == 0 else -0.38
            shift_times.append({"beat": bid, "speaker": sp, "time": t0, "pan": pan})

    ev_cfg = cues.get("evidencePulse")
    if isinstance(ev_cfg, dict) and ev_cfg.get("beat") in by_id:
        ev_start, ev_end = beat_span(ev_cfg["beat"])
        ev_interval = max(0.45, float(ev_cfg.get("intervalSec", 1.2)))
    elif ev_cfg is None:
        ev_start, ev_end, ev_interval = 0.0, 0.0, 1.2
    else:
        ev_start, ev_end, ev_interval = dur * 0.6, dur * 0.82, 1.2

    res_cfg = cues.get("resolveChord", {})
    if "beat" in res_cfg and res_cfg["beat"] in by_id:
        r_start, _ = sentence_time(res_cfg["beat"], int(res_cfg.get("sentenceIndex", 0)))
        resolve_at = max(0.0, min(dur - min(2.4, dur * 0.25), r_start + float(res_cfg.get("offsetSec", 0.1))))
        close_end = beat_span(res_cfg["beat"])[1]
    else:
        resolve_at, close_end = max(0.0, dur - min(5.0, dur * 0.2)), dur

    return {
        "dur": dur,
        "ramp_start": ramp_start,
        "ramp_end": ramp_end,
        "hush_start": hush_start,
        "hush_end": hush_end,
        "hush_depth": hush_depth,
        "turn_start": turn_start,
        "turn_accent": turn_accent,
        "shifts": shift_times,
        "ev_start": ev_start,
        "ev_end": ev_end,
        "ev_interval": ev_interval,
        "resolve_at": resolve_at,
        "close_end": close_end,
    }


def _soft_pad(note: str, dur: float, bright: float = 1100.0, attack: float = 1.6, release: float = 1.8):
    d = max(0.5, float(dur))
    a = min(attack, d * 0.45)
    r = min(release, max(0.35, d * 0.5))
    return F.strings(note, d, a=a, r=r, bright=bright)


def build_obsidian(m: F.Mix, tl: dict) -> tuple[tuple[float, float], list]:
    """Obsidian Keynote: dark resonant drone, subtle sub-pulse, icy glass accents."""
    dur = tl["dur"]
    hits = []

    m.bed(
        F.room_tone(dur),
        [(0, 0.24), (tl["hush_start"], 0.28), (tl["hush_end"], 0.12), (dur, 0.18)],
        pan=-0.55,
    )
    m.bed(
        F.room_tone(dur),
        [(0, 0.24), (tl["hush_start"], 0.28), (tl["hush_end"], 0.12), (dur, 0.18)],
        pan=0.55,
    )

    pre_hush = max(0.6, tl["hush_start"] - 0.1)
    m.put(0.0, _soft_pad("D2", pre_hush, bright=780, attack=1.8, release=0.9), 0.18, pan=-0.22, rv=0.45, bus="bed")
    if pre_hush > 0.8:
        m.put(0.2, _soft_pad("A2", pre_hush - 0.2, bright=920, attack=2.2, release=0.9), 0.13, pan=0.22, rv=0.45, bus="bed")

    ramp_dur = tl["hush_start"] - tl["ramp_start"] - 0.3
    if ramp_dur >= 0.8:
        m.put(
            tl["ramp_start"],
            _soft_pad("E3", ramp_dur, bright=1150, attack=ramp_dur * 0.65, release=0.45),
            0.12,
            pan=0.0,
            rv=0.5,
            bus="mus",
        )

    for sh in tl["shifts"]:
        t = max(0.05, sh["time"] - 0.08)
        m.put(t, F.whoosh(0.55, 180, 950, pk=0.45), 0.075, pan=sh["pan"], rv=0.35, bus="fx")
        m.put(sh["time"], F.glass(0.35, f=0.65 if sh["pan"] < 0 else 0.92), 0.055, pan=sh["pan"], rv=0.4, bus="fx")
        hits.append(("fx", sh["time"]))

    m.put(tl["turn_start"], F.thump(64, 0.85), 0.24, pan=0.0, rv=0.35, bus="fx")
    m.put(tl["turn_start"] + 0.04, F.piano("D2", 3.6, vel=0.38, felt=0.82, ring=True), 0.22, pan=-0.15, rv=0.45, bus="mus")
    tail_pad = max(0.8, dur - tl["turn_start"] - 2.0)
    m.put(tl["turn_start"] + 0.08, _soft_pad("D2", tail_pad, bright=840, attack=1.4, release=2.2), 0.17, pan=0.0, rv=0.4, bus="bed")
    m.put(tl["turn_accent"], F.bell("A4", 3.2), 0.11, pan=0.18, rv=0.55, bus="mus")
    m.put(tl["turn_accent"], F.glass(0.28, f=1.15), 0.055, pan=0.18, rv=0.35, bus="fx")
    hits.extend([("fx", tl["turn_start"]), ("mus", tl["turn_accent"])])

    if tl["ev_end"] - tl["ev_start"] > 1.2:
        t = tl["ev_start"] + 0.35
        step = 0
        while t < tl["ev_end"] - 0.8:
            note = ["D3", "A2", "F3", "E3"][step % 4]
            m.put(t, F.pluck(note, 1.8, soft=0.72), 0.095, pan=-0.25 if step % 2 == 0 else 0.25, rv=0.38, bus="mus")
            if step % 2 == 0:
                m.put(t, F.thump(72, 0.45), 0.08, pan=0.0, rv=0.2, bus="fx")
            t += tl["ev_interval"]
            step += 1

    ra = tl["resolve_at"]
    m.put(ra, F.piano("D3", 4.5, vel=0.36, felt=0.82, ring=True), 0.20, pan=-0.2, rv=0.5, bus="mus")
    m.put(ra + 0.12, F.piano("A3", 4.5, vel=0.32, felt=0.84, ring=True), 0.17, pan=0.2, rv=0.5, bus="mus")
    m.put(ra + 0.35, F.piano("E4", 4.2, vel=0.26, felt=0.88, ring=True), 0.14, pan=0.1, rv=0.55, bus="mus")
    m.put(ra + 0.55, _soft_pad("F#3", max(1.0, dur - ra - 1.2), bright=1100, attack=1.2, release=1.8), 0.12, pan=0.0, rv=0.5, bus="bed")
    return (0.72, 0.34), hits


def build_editorial(m: F.Mix, tl: dict) -> tuple[tuple[float, float], list]:
    """Editorial Poster: warm upright felt piano room, archival paper air, human intimacy."""
    dur = tl["dur"]
    hits = []

    m.bed(F.room_tone(dur), 0.20, pan=-0.45)
    m.bed(F.room_tone(dur), 0.20, pan=0.45)

    if tl["hush_start"] > 0.6:
        m.put(0.18, F.piano("C3", 2.8, vel=0.30, felt=0.88, ring=True), 0.22, pan=-0.18, rv=0.35, bus="mus")
    if tl["hush_start"] > 2.6:
        m.put(2.10, F.piano("G3", 2.4, vel=0.26, felt=0.90, ring=True), 0.18, pan=0.12, rv=0.35, bus="mus")
    if tl["hush_start"] > 5.0:
        m.put(4.50, F.piano("D4", 2.4, vel=0.24, felt=0.90, ring=True), 0.16, pan=0.22, rv=0.38, bus="mus")

    t_dur = tl["hush_start"] - tl["ramp_start"] - 0.25
    if t_dur >= 0.8:
        m.put(tl["ramp_start"], _soft_pad("A2", t_dur, bright=900, attack=1.6, release=0.5), 0.14, pan=-0.12, rv=0.32, bus="bed")
        t = tl["ramp_start"] + 0.4
        notes = ["A3", "E3", "G3", "D3"]
        k = 0
        while t < tl["hush_start"] - 0.6:
            m.put(t, F.piano(notes[k % len(notes)], 1.6, vel=0.22, felt=0.92), 0.15, pan=-0.15 if k % 2 == 0 else 0.15, rv=0.32, bus="mus")
            t += 2.1
            k += 1

    for sh in tl["shifts"]:
        m.put(sh["time"], F.paper(0.36, dens=80, bright=0.80), 0.08, pan=sh["pan"], rv=0.22, bus="fx")
        m.put(sh["time"], F.fingertip(0.28), 0.05, pan=sh["pan"], rv=0.18, bus="fx")
        hits.append(("fx", sh["time"]))

    m.put(max(0.0, tl["turn_start"] - 0.02), F.dead_key(0.55), 0.16, pan=-0.1, rv=0.25, bus="fx")
    m.put(tl["turn_start"] + 0.03, F.piano("F2", 4.0, vel=0.40, felt=0.84, ring=True), 0.24, pan=-0.12, rv=0.36, bus="mus")
    m.put(tl["turn_accent"], F.piano("C4", 3.2, vel=0.28, felt=0.86, ring=True), 0.18, pan=0.18, rv=0.40, bus="mus")
    m.put(tl["turn_accent"], F.dead_key(0.32), 0.08, pan=0.18, rv=0.25, bus="fx")
    hits.extend([("fx", tl["turn_start"]), ("mus", tl["turn_accent"])])

    if tl["ev_end"] - tl["ev_start"] > 1.2:
        m.put(tl["ev_start"], _soft_pad("C3", tl["ev_end"] - tl["ev_start"], bright=960, attack=1.4, release=1.4), 0.12, pan=0.1, rv=0.35, bus="bed")
        for idx, note in enumerate(["G2", "A2", "F2", "G2"]):
            pt = tl["ev_start"] + 0.4 + idx * 3.1
            if pt < tl["ev_end"] - 0.6:
                m.put(pt, F.piano(note, 2.5, vel=0.26, felt=0.88, ring=True), 0.18, pan=-0.15 if idx % 2 == 0 else 0.15, rv=0.34, bus="mus")

    ra = tl["resolve_at"]
    m.put(ra, F.piano("C3", 5.0, vel=0.34, felt=0.86, ring=True), 0.22, pan=-0.20, rv=0.40, bus="mus")
    m.put(ra + 0.22, F.piano("G3", 4.8, vel=0.30, felt=0.88, ring=True), 0.19, pan=0.0, rv=0.40, bus="mus")
    m.put(ra + 0.55, F.piano("E4", 4.5, vel=0.26, felt=0.88, ring=True), 0.16, pan=0.20, rv=0.42, bus="mus")
    m.put(ra + 1.05, F.piano("C4", 4.0, vel=0.24, felt=0.90, ring=True), 0.15, pan=0.08, rv=0.45, bus="mus")
    return (0.42, 0.28), hits


def build_swiss(m: F.Mix, tl: dict) -> tuple[tuple[float, float], list]:
    """Kinetic Swiss: tight architectural pulse, crisp tactile ticks, geometric precision."""
    dur = tl["dur"]
    hits = []

    m.bed(F.room_tone(dur), 0.13, pan=-0.3)
    m.bed(F.room_tone(dur), 0.13, pan=0.3)

    t = 0.25
    beat_n = 0
    while t < dur - 1.2:
        in_hush = tl["hush_start"] - 0.15 <= t <= tl["hush_end"] + 0.05
        if not in_hush:
            is_accent = beat_n % 4 == 0
            pan = -0.22 if beat_n % 2 == 0 else 0.22
            if is_accent:
                m.put(t, F.wood(0.45, f=1.35 if t < tl["turn_start"] else 1.10), 0.11, pan=pan, rv=0.18, bus="bed")
            else:
                m.put(t, F.fingertip(0.32), 0.075, pan=pan, rv=0.12, bus="bed")
            if beat_n % 8 == 0 and t < tl["resolve_at"]:
                note = "E3" if t < tl["turn_start"] else "B2"
                m.put(t, F.pluck(note, 1.3, soft=0.28), 0.13, pan=0.0, rv=0.22, bus="mus")
        step = 0.625 if t < tl["ramp_start"] or t >= tl["turn_start"] else 0.50
        t += step
        beat_n += 1

    for i, sh in enumerate(tl["shifts"]):
        m.put(sh["time"], F.switch(on=(i % 2 == 0), v=0.65), 0.13, pan=sh["pan"], rv=0.15, bus="fx")
        hits.append(("fx", sh["time"]))

    m.put(tl["turn_start"], F.thump(96, 0.78), 0.22, pan=0.0, rv=0.16, bus="fx")
    m.put(tl["turn_start"] + 0.02, F.pluck("E3", 2.2, soft=0.22), 0.18, pan=-0.2, rv=0.22, bus="mus")
    m.put(tl["turn_accent"], F.metal(0.30, f=1.45), 0.09, pan=0.25, rv=0.28, bus="fx")
    hits.extend([("fx", tl["turn_start"]), ("fx", tl["turn_accent"])])

    if tl["ev_end"] - tl["ev_start"] > 1.2:
        t = tl["ev_start"] + 0.25
        seq = ["E4", "B3", "F#4", "B3"]
        k = 0
        while t < tl["ev_end"] - 0.6:
            m.put(t, F.pluck(seq[k % 4], 1.1, soft=0.30), 0.11, pan=0.28 if k % 2 == 0 else -0.28, rv=0.20, bus="mus")
            t += tl["ev_interval"]
            k += 1

    ra = tl["resolve_at"]
    m.put(ra, F.pluck("E3", 3.4, soft=0.35), 0.18, pan=-0.25, rv=0.26, bus="mus")
    m.put(ra + 0.10, F.pluck("B3", 3.4, soft=0.35), 0.16, pan=0.25, rv=0.26, bus="mus")
    m.put(ra + 0.30, F.bell("E5", 2.8), 0.075, pan=0.0, rv=0.35, bus="mus")
    return (0.24, 0.18), hits


def build_studio(m: F.Mix, tl: dict) -> tuple[tuple[float, float], list]:
    """Warm Studio Light: sunlit Scandinavian daylight pad, airy kalimba/marimba plucks."""
    dur = tl["dur"]
    hits = []

    m.bed(F.room_tone(dur), 0.18, pan=-0.5)
    m.bed(F.room_tone(dur), 0.18, pan=0.5)

    pre_hush = max(0.6, tl["hush_start"] - 0.2)
    m.put(0.0, _soft_pad("G3", pre_hush, bright=1850, attack=1.6, release=0.8), 0.13, pan=-0.25, rv=0.42, bus="bed")
    if pre_hush > 0.8:
        m.put(0.3, _soft_pad("D4", pre_hush - 0.3, bright=2050, attack=2.0, release=0.8), 0.095, pan=0.25, rv=0.42, bus="bed")

    t = 0.45
    kalimba = ["G4", "A4", "D5", "B4", "G4", "E4"]
    k = 0
    while t < tl["hush_start"] - 0.5:
        pan = -0.35 + 0.70 * ((k % 3) / 2.0)
        m.put(t, F.pluck(kalimba[k % len(kalimba)], 2.0, soft=0.78), 0.11, pan=pan, rv=0.38, bus="mus")
        t += 1.55
        k += 1

    for sh in tl["shifts"]:
        m.put(max(0.05, sh["time"] - 0.18), F.breath(0.45, f=1150, q=0.45, a=0.14), 0.06, pan=sh["pan"], rv=0.25, bus="fx")
        m.put(sh["time"], F.wood(0.32, f=0.85), 0.085, pan=sh["pan"], rv=0.30, bus="fx")
        hits.append(("fx", sh["time"]))

    m.put(tl["turn_start"], F.wood(0.65, f=0.68), 0.18, pan=0.0, rv=0.32, bus="fx")
    m.put(tl["turn_start"] + 0.04, F.piano("G2", 3.8, vel=0.35, felt=0.90, ring=True), 0.21, pan=-0.12, rv=0.38, bus="mus")
    m.put(tl["turn_accent"], F.bell("D5", 2.8), 0.085, pan=0.20, rv=0.45, bus="mus")
    m.put(tl["turn_accent"], F.wood(0.30, f=1.25), 0.07, pan=0.20, rv=0.30, bus="fx")
    hits.extend([("fx", tl["turn_start"]), ("mus", tl["turn_accent"])])

    if tl["ev_end"] - tl["ev_start"] > 1.2:
        ev_dur = max(1.0, tl["close_end"] - tl["ev_start"] - 1.5)
        m.put(tl["ev_start"], _soft_pad("G3", ev_dur, bright=1700, attack=1.6, release=2.0), 0.12, pan=0.0, rv=0.42, bus="bed")
        t = tl["ev_start"] + 0.45
        ev_notes = ["D4", "G4", "A4", "B4"]
        k = 0
        while t < tl["ev_end"] - 0.5:
            m.put(t, F.pluck(ev_notes[k % 4], 1.9, soft=0.76), 0.10, pan=-0.30 if k % 2 == 0 else 0.30, rv=0.36, bus="mus")
            t += tl["ev_interval"]
            k += 1

    ra = tl["resolve_at"]
    m.put(ra, F.piano("G3", 4.6, vel=0.30, felt=0.88, ring=True), 0.19, pan=-0.22, rv=0.44, bus="mus")
    m.put(ra + 0.16, F.pluck("D4", 3.8, soft=0.80), 0.15, pan=0.18, rv=0.45, bus="mus")
    m.put(ra + 0.34, F.pluck("A4", 3.8, soft=0.80), 0.14, pan=-0.12, rv=0.48, bus="mus")
    m.put(ra + 0.52, F.pluck("B4", 3.8, soft=0.80), 0.13, pan=0.25, rv=0.48, bus="mus")
    return (0.55, 0.30), hits


BUILDERS = {
    "obsidian": build_obsidian,
    "editorial": build_editorial,
    "swiss": build_swiss,
    "studio": build_studio,
}


def measure_loudnorm(wav_path: Path, target_lufs: float = -16.0, target_tp: float = -1.5) -> dict:
    """Measure exact EBU R128 integrated LUFS, True Peak, and LRA via ffmpeg loudnorm."""
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-i",
        str(wav_path),
        "-af",
        f"loudnorm=I={target_lufs}:TP={target_tp}:LRA=11:print_format=json",
        "-f",
        "null",
        "-",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=True)
    m = re.search(r"\{\s*\"input_i\".*?\}", proc.stderr, re.DOTALL)
    if not m:
        raise RuntimeError(f"Could not parse loudnorm JSON from ffmpeg stderr:\n{proc.stderr[-500:]}")
    return json.loads(m.group(0))


def _safe_float(val, fallback: float) -> float:
    try:
        f = float(val)
        return f if math.isfinite(f) else fallback
    except (TypeError, ValueError):
        return fallback


def normalize_to_lufs(src_wav: Path, dst_wav: Path, target_lufs: float = -16.0, target_tp: float = -1.5) -> dict:
    """Two-pass broadcast EBU R128 loudnorm normalization to target LUFS & True Peak."""
    m1 = measure_loudnorm(src_wav, target_lufs, target_tp)
    pre_i = _safe_float(m1.get("input_i"), target_lufs)
    if not math.isfinite(_safe_float(m1.get("input_i"), float("nan"))):
        # Very short clips (<3s) may report -inf integrated loudness; run single-pass loudnorm cleanly.
        af = f"loudnorm=I={target_lufs}:TP={target_tp}:LRA=11"
    else:
        af = (
            f"loudnorm=I={target_lufs}:TP={target_tp}:LRA=11:linear=true:"
            f"measured_I={m1['input_i']}:measured_LRA={m1['input_lra']}:"
            f"measured_TP={m1['input_tp']}:measured_thresh={m1['input_thresh']}:"
            f"offset={m1['target_offset']}:print_format=json"
        )
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-i",
        str(src_wav),
        "-af",
        af,
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        str(dst_wav),
    ]
    subprocess.run(cmd, capture_output=True, text=True, check=True)
    m2 = measure_loudnorm(dst_wav, target_lufs, target_tp)
    return {
        "pre_lufs": pre_i,
        "pre_tp_dbtp": _safe_float(m1.get("input_tp"), -1.5),
        "post_lufs": _safe_float(m2.get("input_i"), target_lufs),
        "post_tp_dbtp": _safe_float(m2.get("input_tp"), target_tp),
        "post_lra_lu": _safe_float(m2.get("input_lra"), 0.0),
    }


def analyze_mix_dynamics(mix_wav: Path, voice_wav: Path, tl: dict) -> dict:
    """Measure peak amplitude, clipping count, hush drop (dB), and voice-vs-pause contrast."""
    sr, x = wavfile.read(mix_wav)
    x = x.astype(np.float64) / 32768.0
    mono = x.mean(axis=1) if x.ndim > 1 else x
    peak = float(np.max(np.abs(x)))
    clipped = int(np.sum(np.abs(x) >= 0.999))

    def win_rms_db(a: float, b: float) -> float:
        i0 = max(0, int(a * sr))
        i1 = min(len(mono), int(b * sr))
        if i1 <= i0:
            return -60.0
        rms = float(np.sqrt(np.mean(mono[i0:i1] ** 2)))
        return float(20.0 * np.log10(rms + 1e-9))

    pre_hush_db = win_rms_db(max(0.0, tl["hush_start"] - 2.0), max(0.05, tl["hush_start"] - 0.15))
    hush_mid_a = tl["hush_start"] + min(0.30, max(0.05, (tl["hush_end"] - tl["hush_start"]) * 0.25))
    hush_mid_b = max(hush_mid_a + 0.15, tl["hush_end"] - 0.10)
    hush_db = win_rms_db(hush_mid_a, hush_mid_b)

    vr, v = wavfile.read(voice_wav)
    v = v.astype(np.float64) / (32768.0 if v.dtype == np.int16 else 1.0)
    if v.ndim > 1:
        v = v.mean(axis=1)
    n = len(mono)
    v_idx = np.minimum(len(v) - 1, (np.arange(n) * (vr / sr)).astype(int))
    v_env = np.abs(v[v_idx])
    speech_mask = v_env > 0.025
    pause_mask = ~speech_mask
    speech_db = (
        float(20.0 * np.log10(np.sqrt(np.mean(mono[speech_mask] ** 2)) + 1e-9))
        if speech_mask.any()
        else -60.0
    )
    pause_db = (
        float(20.0 * np.log10(np.sqrt(np.mean(mono[pause_mask] ** 2)) + 1e-9))
        if pause_mask.any()
        else -60.0
    )

    return {
        "duration_sec": round(len(mono) / sr, 3),
        "sample_rate": sr,
        "peak_linear": round(peak, 4),
        "peak_dbfs": round(float(20.0 * np.log10(peak + 1e-9)), 2),
        "clipped_samples": clipped,
        "speech_rms_dbfs": round(speech_db, 2),
        "pause_rms_dbfs": round(pause_db, 2),
        "speech_over_pause_db": round(speech_db - pause_db, 2),
        "pre_hush_rms_dbfs": round(pre_hush_db, 2),
        "hush_window_rms_dbfs": round(hush_db, 2),
        "hush_drop_db": round(pre_hush_db - hush_db, 2),
    }


def render_score(
    timing_path: str | Path,
    voice_path: str | Path,
    out_path: str | Path,
    cues_path: str | Path | None = None,
    story_path: str | Path | None = None,
    theme: str | None = None,
    seed: int = 23,
) -> dict:
    timing = json.loads(Path(timing_path).read_text())
    story = json.loads(Path(story_path).read_text()) if story_path else None
    if cues_path:
        cues = json.loads(Path(cues_path).read_text())
    else:
        cues = infer_cues(timing, story=story, theme=theme)

    chosen = theme or cues.get("theme", "obsidian")
    if chosen not in BUILDERS:
        raise ValueError(f"Unknown theme '{chosen}'. Valid: {', '.join(THEMES)}")

    duck = float(cues.get("duck", 0.58))
    target_lufs = float(cues.get("targetLufs", -16.0))
    tl = resolve_timeline(timing, cues, story=story)

    m = F.Mix(tl["dur"], seed=seed)
    room, hits = BUILDERS[chosen](m, tl)

    m.hush(
        tl["hush_start"],
        tl["hush_end"],
        depth=tl["hush_depth"],
        fade=0.28,
        back=0.55,
        buses=("bed", "mus"),
    )
    m.voice(str(voice_path), gain=1.0, duck=duck)

    out_wav = Path(out_path)
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        raw_wav = Path(td) / "raw.wav"
        m.write(
            str(raw_wav),
            room=room,
            hits=hits,
            lufs=target_lufs,
            level=0.08,
            hit_stems=("fx", "mus"),
        )
        loud = normalize_to_lufs(raw_wav, out_wav, target_lufs=target_lufs, target_tp=-1.5)

    dyn = analyze_mix_dynamics(out_wav, Path(voice_path), tl)
    return {
        "theme": chosen,
        "duck": duck,
        "target_lufs": target_lufs,
        "cues_inferred": cues_path is None,
        "out_wav": str(out_wav),
        "timeline": {
            "dur": round(tl["dur"], 3),
            "hush_window": [round(tl["hush_start"], 3), round(tl["hush_end"], 3)],
            "turn_start": round(tl["turn_start"], 3),
            "turn_accent": round(tl["turn_accent"], 3),
            "resolve_at": round(tl["resolve_at"], 3),
        },
        "loudness": loud,
        "dynamics": dyn,
    }


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Declarative Look-Kit-Matched Sonic Score Engine (-16.0 LUFS voice-ducked stereo WAV)"
    )
    parser.add_argument("--timing", required=True, help="Path to timing.json")
    parser.add_argument("--voice", required=True, help="Path to narration track.wav")
    parser.add_argument(
        "--cues",
        default=None,
        help="Optional declarative cues.json (auto-inferred from --story/timing when omitted)",
    )
    parser.add_argument(
        "--story",
        default=None,
        help="Optional story.json used to auto-infer cues when --cues is omitted",
    )
    parser.add_argument("--theme", choices=list(THEMES) + ["all"], default=None)
    parser.add_argument("--out", required=True, help="Output WAV path (or output directory when --theme all)")
    parser.add_argument("--metrics-out", default=None, help="Optional JSON metrics report path")
    args = parser.parse_args(argv)

    results = []
    if args.theme == "all":
        out_dir = Path(args.out)
        out_dir.mkdir(parents=True, exist_ok=True)
        for th in THEMES:
            print(f"\n=== Rendering theme: {th} ===", flush=True)
            res = render_score(
                args.timing,
                args.voice,
                out_dir / f"mix-{th}.wav",
                cues_path=args.cues,
                story_path=args.story,
                theme=th,
            )
            results.append(res)
    else:
        res = render_score(
            args.timing,
            args.voice,
            args.out,
            cues_path=args.cues,
            story_path=args.story,
            theme=args.theme,
        )
        results.append(res)

    print("\n=== Broadcast Loudness & Ducking Summary ===")
    for r in results:
        L = r["loudness"]
        D = r["dynamics"]
        print(
            f"  {r['theme']:10s} | I={L['post_lufs']:6.2f} LUFS  TP={L['post_tp_dbtp']:6.2f} dBTP  "
            f"LRA={L['post_lra_lu']:4.1f} LU  | Speech/Pause=+{D['speech_over_pause_db']:4.1f} dB  "
            f"HushDrop=-{D['hush_drop_db']:4.1f} dB  Clips={D['clipped_samples']}"
        )

    if args.metrics_out:
        Path(args.metrics_out).write_text(json.dumps(results, indent=2) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
