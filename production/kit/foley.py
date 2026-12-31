"""The sound department. Everything is synthesised here: no samples, no services.

    import sys; sys.path.insert(0, 'production/kit'); from foley import *
    m = Mix(34.5)                                   # seconds
    m.put(3.14, step_wood(1.), .4, pan=.2)          # time, sound, gain, pan -1..1, rv = send to the room
    m.bed(room_tone(m.dur), [(0, .5), (20, .1)])    # a long bed with a level curve
    m.put(5.0, piano('A4', 2.0, vel=.5), .5, bus='mus')
    m.voice('track.wav')                            # everything else dips while somebody speaks
    m.write('out.wav', room=(.5, .35), hits=[3.14]) # room = (size in seconds, wet) ; hits are checked for a transient on the cue
    m.write('out.wav', linear_loudnorm=True)        # optional two-pass linear loudnorm (preserves quiet-breath hush)

Run with: uv run --with numpy,scipy python score.py. A sound is a mono array at 48 kHz, peaking near 1. Layer two or three for anything that matters.
Leave air before the sound that matters: Mix.hush(a, b, depth) pulls every bed down, so the next thing you hear has power.
CLI loudnorm pass (stdlib + ffmpeg, no numpy required):
    python3 production/kit/foley.py --linear-loudnorm --in mix.wav --out master.wav --target-lufs -16 --target-tp -1.5 --lra 7"""

import argparse
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

try:
    import numpy as np
    from scipy.signal import butter, sosfilt, fftconvolve, resample_poly
    from scipy.io import wavfile

    HAS_DSP_DEPS = True
except ImportError:
    np = None
    butter = sosfilt = fftconvolve = resample_poly = wavfile = None
    HAS_DSP_DEPS = False

SR = 48000
rng = np.random.default_rng(23) if HAS_DSP_DEPS else None
TAU = 2 * math.pi

DEFAULT_LINEAR_LOUDNORM_LUFS = -16.0
DEFAULT_LINEAR_LOUDNORM_TP = -1.5
DEFAULT_LINEAR_LOUDNORM_LRA = 7.0


def _require_dsp_deps():
    if not HAS_DSP_DEPS:
        raise ImportError(
            "foley.py synthesis requires numpy and scipy. Run via: uv run --with numpy,scipy python <script>"
        )


# ---------- filters, time, envelopes ----------
def bp(x, lo, hi, o=2):
    return sosfilt(butter(o, [lo, min(hi, 23000)], "band", fs=SR, output="sos"), x)


def lp(x, f, o=2):
    return sosfilt(butter(o, f, "low", fs=SR, output="sos"), x)


def hp(x, f, o=2):
    return sosfilt(butter(o, f, "high", fs=SR, output="sos"), x)


def tt(d):
    return np.arange(int(d * SR)) / SR


def noise(d):
    return rng.standard_normal(int(d * SR))


def env(d, a, r):
    t = tt(d)
    return np.minimum(1, t / a) * np.minimum(1, np.maximum(0, d - t) / r)


def curve(t, pts):
    return np.interp(t, [p[0] for p in pts], [p[1] for p in pts])


def wander(d, f=3, depth=1.0):
    x = lp(noise(d + 0.5), f)[int(0.5 * SR) :]
    x = x / (np.abs(x).max() + 1e-9)
    return (1 + depth * x[: int(d * SR)]) / (1 + depth)


def norm(x, p=1.0):
    return x * p / (np.abs(x).max() + 1e-9)


def modes(d, fs, decs, amps, det=0.0):  # a struck object: a handful of ringing partials
    t = tt(d)
    return sum(
        a * np.sin(TAU * f * (1 + det * rng.normal()) * t + rng.uniform(0, 6)) * np.exp(-t / k)
        for f, k, a in zip(fs, decs, amps)
    ) * np.minimum(1, t / 0.0004)


def grains(
    d, rate, make, shape=None
):  # many little contacts: rate per second, make() -> sound, shape(u) -> loudness
    n = int(d * SR)
    out = np.zeros(n + SR)
    t = 0.0
    while t < d:
        g = make()
        i = int(t * SR)
        g = g[:SR]
        out[i : i + len(g)] += g * (shape(t / d) if shape else 1)
        t += rng.exponential(1 / rate)
    return out[: n + SR // 4]


# ---------- bodies ----------
def cloth(d):
    t = tt(d)
    g = lp(np.abs(noise(d)), 22) ** 2
    return bp(noise(d), 700, 4200) * np.sin(np.pi * t / d) * g / g.max()


def breath(d, f=1300, q=0.5, a=0.12):  # a = when it peaks: early for a sigh, late for a gasp
    t = tt(d)
    e = (
        np.minimum(1, t / a)
        * np.exp(-np.maximum(0, t - a) / (d * 0.38))
        * np.minimum(1, (d - t) / 0.05)
    )
    n = noise(d)
    return (bp(n, f * (1 - q), f * (1 + q)) + 0.4 * bp(n, 2600, 6000) + 0.5 * bp(n, 300, 700)) * e


def fingertip(v=1.0):
    return (
        modes(0.16, [178, 292, 455, 760], [0.032, 0.022, 0.014, 0.007], [1, 0.6, 0.35, 0.2], 0.04)
        * 0.8
        * v
        + lp(noise(0.16), 2600) * np.exp(-tt(0.16) / 0.004) * 0.45 * v
    )


def heart(v=1.0):
    x = np.zeros(int(0.5 * SR))
    a, b = lp(thump(52), 160), lp(thump(46, 0.7), 150)
    x[: len(a)] += a
    i = int(0.19 * SR)
    x[i : i + len(b)] += b
    return x * v


# ---------- feet ----------
def step_wood(v=1.0, f=1.0):
    return (
        modes(
            0.3,
            np.array([95, 190, 330, 560, 910]) * f,
            [0.05, 0.05, 0.035, 0.02, 0.01],
            [0.8, 1, 0.7, 0.4, 0.2],
            0.03,
        )
        * v
        * 0.7
        + lp(noise(0.3), 2200) * np.exp(-tt(0.3) / 0.006) * 0.4 * v
    )


def step_tile(v=1.0, f=1.0):
    return (
        modes(
            0.18,
            np.array([140, 420, 1150, 2300]) * f,
            [0.03, 0.014, 0.008, 0.004],
            [0.9, 0.5, 0.3, 0.15],
            0.04,
        )
        * v
        * 0.7
        + bp(noise(0.18), 900, 5200) * np.exp(-tt(0.18) / 0.007) * 0.5 * v
    )


def step_wet(v=1.0):
    d = 0.3
    return (
        lp(noise(d), 300) * 4 * np.exp(-tt(d) / 0.02) * v
        + bp(noise(d), 1200, 7000) * np.exp(-(((tt(d) - 0.035) / 0.035) ** 2)) * 0.5 * v
    )


def step_snow(v=1.0):
    d = 0.38
    g = grains(
        d,
        260,
        lambda: (
            bp(rng.standard_normal(300), 700, 5200)
            * np.exp(-np.arange(300) / 60)
            * rng.exponential(0.5)
        ),
        lambda u: np.sin(np.pi * min(1, u + 0.08)),
    )[: int(d * SR)]
    return (g + lp(noise(d), 220) * 1.6 * np.exp(-tt(d) / 0.05)) * v


# ---------- objects ----------
def wood(v=1.0, f=1.0):
    return (
        modes(
            0.3,
            np.array([190, 330, 560, 910]) * f,
            [0.05, 0.035, 0.02, 0.01],
            [1, 0.7, 0.4, 0.2],
            0.02,
        )
        * v
        + lp(noise(0.3), 2200) * np.exp(-tt(0.3) / 0.006) * 0.4 * v
    )


def thump(f=120, v=1.0):
    return (
        modes(0.22, [f, f * 1.9, f * 3.1], [0.045, 0.02, 0.010], [1, 0.4, 0.2], 0.03) * v
        + lp(noise(0.22), 900) * np.exp(-tt(0.22) / 0.008) * 0.7 * v
    )


def glass(v=1.0, f=1.0):
    return (
        modes(
            0.7,
            np.array([1480, 2890, 4650, 6900]) * f,
            [0.16, 0.10, 0.05, 0.03],
            [1, 0.6, 0.35, 0.2],
            0.01,
        )
        * v
        * 0.6
        + hp(noise(0.7), 3000) * np.exp(-tt(0.7) / 0.002) * 0.3 * v
    )


def china(v=1.0, f=1.0):
    return (
        modes(
            0.5,
            np.array([820, 1730, 2640, 4100]) * f,
            [0.10, 0.06, 0.04, 0.02],
            [1, 0.7, 0.5, 0.25],
            0.01,
        )
        * v
        * 0.6
        + bp(noise(0.5), 1500, 7000) * np.exp(-tt(0.5) / 0.003) * 0.35 * v
    )


def metal(v=1.0, f=1.0):
    return (
        modes(
            0.9,
            np.array([620, 1390, 2270, 3510, 5240]) * f,
            [0.22, 0.16, 0.12, 0.07, 0.04],
            [1, 0.8, 0.6, 0.4, 0.2],
            0.01,
        )
        * v
        * 0.5
    )


def switch(on=True, v=1.0):
    a = lambda f, d: (
        bp(noise(0.05), f, f * 3) * np.exp(-tt(0.05) / d)
        + modes(0.05, [f * 1.1, f * 2.3], [0.006, 0.003], [0.8, 0.5])
    )
    s = np.zeros(int(0.09 * SR))
    x, y = a(1500 if on else 1250, 0.0025), a(2300 if on else 1900, 0.0035)
    s[: len(x)] += x * 0.5
    i = int((0.016 if on else 0.021) * SR)
    s[i : i + len(y)] += y
    return s * v


def slide_wood(
    d, shape=lambda u: 1.0, f=1.0
):  # stick-slip: tiny knocks whose rate and pitch follow the speed, through a hollow wooden box. shape(u) = speed 0..1
    n = int(d * SR)
    x = np.zeros(n + 4800)
    t = 0.0
    while t < d:
        s = max(0.02, shape(t / d))
        i = int(t * SR)
        L = 700
        x[i : i + L] += (
            rng.standard_normal(L)
            * np.exp(-np.arange(L) / rng.uniform(30, 120))
            * rng.exponential(0.6)
            * s**0.8
        )
        t += rng.exponential(1 / (40 + 170 * s))
    sp = np.array([shape(u) for u in np.linspace(0, 1, 200)])
    e = np.interp(np.arange(n + 4800) / n, np.linspace(0, 1, 200), sp)
    hiss = rng.standard_normal(n + 4800) * e**1.3
    y = (
        1.1 * bp(x, 150 * f, 420 * f)
        + 0.9 * bp(x, 500 * f, 900 * f)
        + 0.35 * bp(x, 1200, 3400)
        + 0.30 * bp(hiss, 300 * f, 1400 * f)
        + 0.10 * bp(hiss, 2000, 6000)
    )
    return norm(y)


def scrape_ice(d, shape=lambda u: np.sin(np.pi * u) ** 0.7):
    u = tt(d) / d
    e = np.array([shape(q) for q in np.linspace(0, 1, 200)])
    e = np.interp(u, np.linspace(0, 1, 200), e)
    n = noise(d)
    j = lp(np.abs(noise(d)), 60)
    j = j / j.max()
    return norm(
        (bp(n, 1800, 7500) * 0.9 + bp(n, 600, 1300) * 0.7 + bp(n, 2900, 3300, 1) * 0.8)
        * e
        * (0.35 + 0.65 * j)
    )


def paper(d, dens=90, bright=1.0):
    return norm(
        bp(
            grains(
                d,
                dens,
                lambda: (
                    lambda L: (
                        rng.standard_normal(L)
                        * np.exp(-np.arange(L) / (L * 0.25))
                        * rng.exponential(0.6)
                    )
                )(int(rng.uniform(40, 420))),
                lambda u: np.sin(np.pi * min(1, u + 0.02)) ** 0.6,
            )[: int(d * SR)],
            380,
            9000 * bright,
        )
    )


def blind(d):
    u = tt(d) / d
    r = grains(
        d,
        95,
        lambda: (
            modes(0.03, [900, 2100, 3900], [0.005, 0.003, 0.002], [1, 0.8, 0.5], 0.1)
            * rng.uniform(0.3, 1)
        ),
    )[: int(d * SR)]
    return norm(r * 0.7 + bp(noise(d), 500, 5000) * 0.25 * np.sin(np.pi * u) ** 0.5) * np.minimum(
        1, u * 12
    )


def whoosh(d, lo, hi, pk=0.5):
    n = noise(d)
    t = tt(d) / d
    e = np.where(t < pk, t / pk, (1 - t) / (1 - pk)) ** 1.8
    a, b = bp(n, lo, lo * 2.2), bp(n, hi * 0.5, hi)
    return norm((a * (1 - e) + b * e) * e)


def drop(v=1.0):  # one water drop: a click and a rising bubble
    d = 0.09
    t = tt(d)
    f = rng.uniform(700, 1900)
    return (
        np.sin(TAU * (f * t + f * 3.0 * t * t)) * np.exp(-t / 0.012) * 0.6
        + hp(noise(d), 3500) * np.exp(-t / 0.0015) * 0.5
    ) * v


def drum_drop(v=1.0):
    return (
        modes(0.07, [rng.uniform(260, 420), rng.uniform(600, 900)], [0.014, 0.007], [1, 0.5]) * v
        + bp(noise(0.07), 900, 6000) * np.exp(-tt(0.07) / 0.003) * 0.6 * v
    )  # rain on a stretched umbrella


# ---------- places (long beds, mono; use two different calls for left and right) ----------
def room_tone(d):
    return norm(lp(noise(d), 150) * 1.0 + bp(noise(d), 150, 600) * 0.10, 0.5)


def fire(d):
    return norm(
        lp(np.abs(lp(noise(d), 9)) * noise(d), 420) * 0.9
        + 0.55
        * bp(
            grains(
                d,
                7,
                lambda: (
                    rng.standard_normal(220)
                    * np.exp(-np.arange(220) / rng.uniform(10, 50))
                    * rng.exponential(0.7)
                ),
            )[: int(d * SR)],
            700,
            6000,
        ),
        0.8,
    )


def birds(d, dens=0.8, lo=2600, hi=5200):
    def chirp():
        k = rng.integers(2, 6)
        f = rng.uniform(lo, hi)
        out = np.zeros(int(0.9 * SR))
        p = 0
        up = rng.choice([-1, 1])
        for _ in range(k):
            L = rng.uniform(0.04, 0.10)
            t = tt(L)
            g = (
                np.sin(TAU * (f * t + up * f * rng.uniform(0.5, 2.2) * t * t))
                * np.sin(np.pi * t / L) ** 1.5
            )
            out[p : p + len(g)] += g
            p += int((L + rng.uniform(0.03, 0.07)) * SR)
        return out * rng.exponential(0.5)

    return norm(grains(d, dens, chirp)[: int(d * SR)])


def wind(d, lo=120, hi=700):
    return norm(bp(noise(d), lo, hi) * lp(np.abs(noise(d)), 0.8, 1) * 30 + lp(noise(d), lo) * 0.3)


def rain(d, dens=90):
    return norm(
        bp(noise(d), 900, 9000) * 0.30 * wander(d, 1.5, 0.25)
        + lp(noise(d), 500) * 0.12
        + 1.0 * grains(d, dens, lambda: drop(rng.exponential(0.45)))[: int(d * SR)]
    )


def engine(
    d, rpm, load=lambda u: 1.0
):  # an old diesel: rpm(u) firing pulses through a big soft body
    u = np.linspace(0, 1, 400)
    f = np.interp(np.linspace(0, 1, int(d * SR)), u, [rpm(q) / 60 * 3 for q in u])
    ph = np.cumsum(f) / SR
    L = np.interp(np.linspace(0, 1, int(d * SR)), u, [load(q) for q in u])
    p = np.exp(-((ph % 1) * 6)) * (1 + 0.25 * np.sin(TAU * ph / 6))
    return norm(
        (lp(p - p.mean(), 160) * 1.2 + bp(p * noise(d), 200, 900) * 0.45 + lp(noise(d), 90) * 0.3)
        * L
    )


def air_brake(d=0.9):
    t = tt(d)
    return norm(
        hp(noise(d), 2200) * np.minimum(1, t / 0.02) * np.exp(-t / 0.22)
        + 0.3 * bp(noise(d), 700, 1500) * np.exp(-t / 0.12)
    )


# ---------- instruments ----------
NAMES = {
    n: i for i, n in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])
}
NAMES.update({"Db": 1, "Eb": 3, "Gb": 6, "Ab": 8, "Bb": 10})


def hz(n):
    return (
        n
        if not isinstance(n, str)
        else 440 * 2 ** ((NAMES[n[:-1]] + 12 * (int(n[-1]) + 1) - 69) / 12)
    )


_body = None


def piano(n, d, vel=0.5, felt=0.7, tail=0.18, ring=False):
    """A small old upright. Stiff strings (stretched partials), two or three strings a hair apart, a fast and a slow decay, the hammer's felt and the key's wood.
    d = how long the key is held ; ring=True = pedal down, let it die by itself ; felt 0..1 = soft."""
    global _body
    f0 = hz(n)
    L = 6.0 if ring else d + 0.9
    t = tt(L)
    B = 0.00035 * (f0 / 261) ** 1.1 + 0.00012
    cut = (900 + 3600 * vel) * (1.25 - 0.75 * felt) * (f0 / 261) ** 0.28
    x = np.zeros(len(t))
    T0 = 5.2 * (261 / f0) ** 0.55
    for k in range(1, 26):
        f = k * f0 * np.sqrt(1 + B * k * k)
        if f > 9500:
            break
        a = abs(np.sin(np.pi * k * 0.12)) / k**0.7 * np.exp(-f / cut) * (1 + 0.12 * rng.normal())
        dk = T0 / (1 + (f / 1500) ** 1.15)
        for j, c in enumerate([-0.35, 0.1, 0.42] if f0 > 180 else [-0.2, 0.25]):
            x += (
                a
                * (np.exp(-t / (dk * 0.16)) * 0.75 + np.exp(-t / (dk * 0.62)) * 0.36)
                * np.sin(TAU * f * 2 ** (c * 1.6 / 1200) * t + 0.4 * j)
            )
    x *= 1 - np.exp(-t / (0.0012 + 0.0035 * felt))
    x /= 3.2
    if not ring:
        x *= np.where(t < d, 1, np.exp(-np.maximum(0, t - d) / (tail * 0.4)))
    kn = min(len(t), int(0.25 * SR))
    q = tt(0.25)[:kn]
    x[:kn] += (
        modes(0.25, [88, 176, 310, 520], [0.035, 0.025, 0.015, 0.008], [1, 0.6, 0.4, 0.2], 0.05)[
            :kn
        ]
        * 0.10
        + bp(noise(0.25), 250, 1800)[:kn] * np.exp(-q / 0.009) * 0.12
    ) * (0.4 + vel)
    if _body is None:
        r = np.random.default_rng(5)
        q = tt(0.12)
        _body = np.zeros(len(q))
        _body[0] = 1
        _body += sum(
            r.uniform(0.004, 0.010)
            * np.sin(TAU * f * q + r.uniform(0, 6))
            * np.exp(-q / r.uniform(0.012, 0.035))
            for f in r.uniform(80, 1900, 26)
        )
    return hp(fftconvolve(x, _body)[: len(x)], 130, 1) * (0.35 + 0.9 * vel)


def dead_key(v=1.0):
    x = (
        modes(
            0.3,
            [92, 184, 327, 540, 880],
            [0.045, 0.03, 0.018, 0.010, 0.006],
            [1, 0.8, 0.5, 0.3, 0.15],
            0.03,
        )
        * 0.7
    )
    return (
        x + bp(noise(0.3), 300, 2400) * np.exp(-tt(0.3) / 0.008) * 0.5
    ) * v  # the key goes down; no string answers


def hum(notes, breathy=0.10, vib=0.35, size=1.0, wob=0.0):
    """A closed-mouth hum. notes = [(name, start, dur), ...] sung on one breath, sliding between them. size > 1 = larger, darker head (use low notes for a man). wob = an old voice's unsteadiness."""
    T = round((notes[-1][1] + notes[-1][2] + 0.15) * 1000) / 1000
    t = tt(T)
    f = np.zeros(len(t))
    s = np.array([12 * np.log2(hz(n) / 440) for n, _, _ in notes])
    on = [a for _, a, _ in notes]
    p = np.full(len(t), s[0] - 1.1 * 0)
    for i in range(1, len(s)):
        p = p + (s[i] - s[i - 1]) / (1 + np.exp(-(t - on[i]) / 0.022))
    p = p - 0.9 * np.exp(-t / 0.06)
    last = np.zeros(len(t))
    for a in on:
        last = np.where(t >= a, t - a, last)
    j = lp(rng.standard_normal(len(t) + SR), 7)[SR:]
    j /= np.abs(j).max()
    p = (
        p
        + vib
        * 0.55
        * np.sin(TAU * np.cumsum(np.full(len(t), 5.1) + 0.5 * j) / SR)
        * np.clip((last - 0.28) / 0.5, 0, 1)
        + j * (0.10 + wob * 0.35)
    )
    f = 440 * 2 ** (p / 12)
    ph = np.cumsum(f) / SR
    amp = np.zeros(len(t))
    for _, a, d in notes:
        amp = np.maximum(
            amp,
            np.minimum(1, np.maximum(0, t - a + 0.02) / 0.09)
            * np.minimum(1, np.maximum(0, a + d + 0.02 - t) / 0.14),
        )
    amp = lp(amp, 14, 1) * (1 + 0.10 * j + wob * 0.12 * np.sin(TAU * 4.3 * t))
    fm = lambda q: (
        1.0 / (1 + ((q - 270 / size) / (170 / size)) ** 2)
        + 0.16 / (1 + ((q - 1020 / size) / 160) ** 2)
        + 0.07 / (1 + ((q - 2250 / size) / 260) ** 2)
        + 0.02
    )
    x = np.zeros(len(t))
    for k in range(1, 22):
        fk = f * k
        x += np.where(fk < 5200, 1 / k**1.05 * fm(fk), 0) * np.sin(TAU * ph * k + 0.3 * k * k)
    br = (
        bp(rng.standard_normal(len(t)), 500, 2600)
        * (0.5 + 0.5 * np.maximum(0, np.sin(TAU * ph)))
        * breathy
    )
    return norm((x + br * np.abs(x).max()) * amp)


def strings(n, d, a=0.9, r=1.2, bright=1500):  # a quiet section: many players, never quite together
    f0 = hz(n)
    t = tt(d + r)
    x = np.zeros(len(t))
    for _ in range(7):
        f = f0 * 2 ** (rng.normal() * 6 / 1200)
        ph = (
            np.cumsum(
                f * (1 + 0.0028 * np.sin(TAU * rng.uniform(4.6, 5.8) * t + rng.uniform(0, 6)))
            )
            / SR
            + rng.uniform()
        )
        x += sum(
            np.sin(TAU * ph * k) / k * np.exp(-f0 * k / bright)
            for k in range(1, 14)
            if f0 * k < 7000
        )
    x = x / 7 + bp(noise(d + r), 1500, 5000)[: len(t)] * 0.006
    return (
        x * np.minimum(1, t / a) ** 1.4 * np.minimum(1, np.maximum(0, d + r - t) / r) ** 1.3 * 0.5
    )


def pluck(n, d=2.5, soft=0.5):  # nylon string, or a kalimba when high
    f0 = hz(n)
    t = tt(d)
    return (
        sum(
            np.sin(TAU * f0 * k * (1 + 0.0002 * k * k) * t)
            * np.exp(-t * (1.1 + 0.9 * k))
            * abs(np.sin(np.pi * k * 0.22))
            / k
            * np.exp(-f0 * k / (4200 * (1.2 - soft)))
            for k in range(1, 14)
            if f0 * k < 12000
        )
        * (1 - np.exp(-t / 0.0015))
        + bp(noise(d), 700, 3000) * np.exp(-t / 0.004) * 0.06
    )


def bell(n, d=3.0):
    f0 = hz(n)
    t = tt(d)
    return (
        sum(
            a * np.sin(TAU * f0 * r * t) * np.exp(-t / (k * d / 3))
            for r, a, k in [
                (1, 1, 0.9),
                (2.0, 0.35, 0.5),
                (3.01, 0.22, 0.25),
                (5.4, 0.12, 0.10),
                (8.9, 0.05, 0.04),
            ]
        )
        * (1 - np.exp(-t / 0.0012))
        * 0.6
    )


# ---------- the desk ----------
def make_ir(size=0.5, bright=5000, pre=0.012, seed=3):
    r = np.random.default_rng(seed)
    n = int((size * 1.6 + pre) * SR)
    t = np.arange(n) / SR
    out = []
    for ch in (0, 1):
        x = np.zeros(n)
        for lo, hi, k in [(120, 500, 1.15), (500, 1800, 1.0), (1800, bright, 0.62)]:
            x += bp(r.standard_normal(n), lo, hi) * np.exp(-t / (size * k / 3.2))
        x[: int(pre * SR)] = 0
        x /= np.sqrt((x**2).sum())
        for _ in range(7):
            i = int((pre * 0.5 + r.uniform(0, 0.045) * min(1, size * 2)) * SR)
            x[i] += r.uniform(0.10, 0.28) * r.choice([-1, 1])
        out.append(x / np.sqrt((x**2).sum()))
    return np.stack(out, 1)


class Mix:
    def __init__(s, dur, seed=23):
        _require_dsp_deps()
        global rng
        rng = np.random.default_rng(seed)
        s.dur = dur
        s.N = int(round(dur * SR))
        z = lambda: np.zeros((s.N + 4 * SR, 2))
        s.b = {k: z() for k in ("fx", "bed", "mus")}
        s.w = {k: z() for k in ("fx", "bed", "mus")}
        s.v = None
        s.vs = []
        s.h = []

    def put(s, t, x, g=1.0, pan=0.0, rv=0.25, bus="fx"):
        i = int(round(t * SR))
        x = np.asarray(x)
        if i < 0:
            x = x[-i:]
            i = 0
        a = (pan + 1) * np.pi / 4
        y = np.stack([x * np.cos(a), x * np.sin(a)], 1) * g * 1.2 if x.ndim == 1 else x * g
        D = s.b[bus]
        j = min(len(D), i + len(y))
        if j > i:
            D[i:j] += y[: j - i]
            s.w[bus][i:j] += y[: j - i] * rv

    def bed(
        s, x, lev=1.0, pan=0.0, rv=0.0, t=0.0, bus="bed"
    ):  # lev: a number, or [(second, level), ...] in film time
        if isinstance(lev, (int, float)):
            s.put(t, x, lev, pan, rv, bus)
        else:
            s.put(t, x * curve(t + np.arange(len(x)) / SR, lev), 1.0, pan, rv, bus)

    def cut(
        s, t, buses=("mus",), fade=0.06
    ):  # stop everything ringing across a cut (time has passed)
        i = int(t * SR)
        n = int(fade * SR)
        w = np.ones(s.N + 4 * SR)[:, None]
        w[i - n : i, 0] = np.linspace(1, 0, n)
        w[i:] = 0
        for b in buses:
            s.b[b] *= w
            s.w[b] *= w

    def hush(s, a, b, depth=0.1, fade=0.25, back=0.6, buses=("bed",)):
        s.h.append((a, b, depth, fade, back, buses))

    def voice(s, path, gain=1.0, t=0.0, duck=0.45, rv=0.0):
        r, x = wavfile.read(path)
        x = x.astype(float) / (
            32768 if x.dtype == np.int16 else 1 if x.dtype.kind == "f" else 2**31
        )
        x = x.mean(1) if x.ndim > 1 else x
        g = np.gcd(r, SR)
        x = resample_poly(x, SR // g, r // g)
        v = np.zeros(s.N + 4 * SR)
        i = int(t * SR)
        n = min(len(v) - i, len(x))
        v[i : i + n] = x[:n]
        act = np.sqrt(lp(v**2, 8, 1).clip(0))
        lv = np.sqrt((v[np.abs(v) > 0.02] ** 2).mean()) if (np.abs(v) > 0.02).any() else 1
        v *= gain * 0.115 / lv
        s.v = v
        s.vrv = rv
        k = np.clip(act / (lv * 0.4), 0, 1)
        k = np.maximum.accumulate(k) * 0 + k
        rel = np.exp(-1 / (0.35 * SR / 64))
        e = k[::64].copy()
        for q in range(1, len(e)):
            e[q] = max(e[q], e[q - 1] * rel)
        s.duck = 1 - duck * np.interp(np.arange(len(v)), np.arange(len(e)) * 64, e)

    def write(
        s,
        path,
        room=(0.45, 0.35),
        hits=(),
        lufs=-17.0,
        level=0.12,
        hits_tol=(-0.015, 0.030),
        hit_stems=("fx", "mus"),
        linear_loudnorm=False,
        target_lufs=None,
        target_tp=DEFAULT_LINEAR_LOUDNORM_TP,
        target_lra=DEFAULT_LINEAR_LOUDNORM_LRA,
    ):
        """room=(seconds, wet) ; level = how much quiet passages are lifted (0 = leave silence alone) ; lufs = rough final loudness ; hit_stems = stems inspected for cue transients ; linear_loudnorm = optional two-pass linear EBU R128 mastering (preserves quiet-breath hush)"""
        T = np.arange(s.N + 4 * SR) / SR
        ir = make_ir(room[0])
        out = np.zeros((s.N + 4 * SR, 2))
        stems = {}
        for k in s.b:
            x = (
                s.b[k]
                + np.stack([fftconvolve(s.w[k][:, c], ir[:, c])[: len(T)] for c in (0, 1)], 1)
                * room[1]
                * 3
            )
            for a, b, d, f, bk, bs in s.h:
                if k in bs:
                    x = x * np.interp(T, [a - f, a, b, b + bk], [1, d, d, 1])[:, None]
            if s.v is not None and k != "fx":
                x = x * s.duck[:, None]
            elif s.v is not None:
                x = x * (1 - (1 - s.duck) * 0.5)[:, None]
            stems[k] = x
            out += x
        out = np.stack([hp(out[:, c], 38) for c in (0, 1)], 1)
        if level:
            r = np.sqrt(lp((out**2).mean(1), 4, 1).clip(1e-9))
            out *= np.minimum(2.0, (0.08 / r) ** level)[:, None]
        if s.v is not None:
            out += s.v[:, None] * 0.7071 * 1.2
        out = out[: s.N]
        blk = np.array(
            [np.sqrt((out[i : i + 19200] ** 2).mean()) for i in range(0, s.N - 19200, 4800)]
        )
        g = blk[blk > blk.max() * 0.1]
        out *= 10 ** ((lufs - 20 * np.log10(np.sqrt((g**2).mean()) + 1e-9)) / 20)
        G = 10 ** ((lufs - 20 * np.log10(np.sqrt((g**2).mean()) + 1e-9)) / 20)
        L = lambda x: " ".join(
            f"{10 * np.log10((x[i * SR : (i + 1) * SR] ** 2).mean() * G * G + 1e-7):4.0f}"
            for i in range(int(s.dur))
        )
        print("second", " ".join(f"{i:4d}" for i in range(int(s.dur))))
        [print(f"{k:6s}", L(stems[k])) for k in stems]
        print(
            "voice ", L(s.v * 0.85)
        ) if s.v is not None else None  # who is on top, second by second (dB)
        out = np.where(
            np.abs(out) > 0.6,
            np.sign(out) * (0.6 + 0.32 * np.tanh((np.abs(out) - 0.6) / 0.32)),
            out,
        )
        f = np.ones(s.N)
        a = int(0.05 * SR)
        f[:a] = np.linspace(0, 1, a)
        b = int(0.4 * SR)
        f[-b:] = np.linspace(1, 0, b) ** 1.4
        out *= f[:, None]
        wavfile.write(path, SR, (out * 32767).astype(np.int16))
        e = (out**2).mean(1)
        print("peak", np.abs(out).max().round(3))
        print(
            "mix   ",
            " ".join(
                f"{10 * np.log10(e[i * SR : (i + 1) * SR].mean() + 1e-7):4.0f}"
                for i in range(int(s.dur))
            ),
        )
        if len(hits):
            active_stems = tuple(
                (hit_stems,) if isinstance(hit_stems, str) else hit_stems
            )
            valid_stems = [k for k in active_stems if k in stems]
            if not valid_stems:
                valid_stems = ["fx"]
            w = 96
            win = np.ones(w) / w

            def _env(arr):
                sig = np.abs(hp(arr.mean(1), 60))
                return np.sqrt(np.convolve(sig**2, win, "same"))

            stem_envs = {k: _env(stems[k]) for k in stems}
            combined_env = (
                _env(sum(stems[k] for k in valid_stems))
                if len(valid_stems) > 1
                else stem_envs[valid_stems[0]]
            )
            ok = 0
            for cue in hits:
                if isinstance(cue, (tuple, list)) and len(cue) == 2 and isinstance(cue[0], str):
                    target_stems = [cue[0]] if cue[0] in stem_envs else valid_stems
                    c = float(cue[1])
                    envs = [stem_envs[k] for k in target_stems]
                else:
                    c = float(cue)
                    envs = [stem_envs[k] for k in valid_stems]
                    if len(valid_stems) > 1:
                        envs.append(combined_env)
                i = int(c * SR)
                good = False
                best_ratio = 0.0
                for en in envs:
                    lo_slice = en[max(0, i - int(0.06 * SR)) : max(1, i - int(0.016 * SR))]
                    hi_start = max(0, i + int(hits_tol[0] * SR))
                    hi_end = min(len(en), max(hi_start + 1, i + int(hits_tol[1] * SR)))
                    hi_slice = en[hi_start:hi_end]
                    lo = (lo_slice.mean() if len(lo_slice) else 0.0) + 1e-6
                    hi = hi_slice.max() if len(hi_slice) else 0.0
                    ratio = hi / lo
                    if ratio > best_ratio:
                        best_ratio = ratio
                    if hi > 1.8 * lo and hi > 1e-4:
                        good = True
                        break
                ok += good
                None if good else print(
                    f"  no clear hit at {c:.3f} s ({20 * np.log10(max(best_ratio, 1e-6)):.1f} dB)"
                )
            print(f"hits on cue: {ok}/{len(hits)}")
        if linear_loudnorm:
            ln_target = float(lufs if target_lufs is None else target_lufs)
            ln_res = apply_linear_loudnorm(
                path,
                path,
                target_lufs=ln_target,
                target_tp=float(target_tp),
                target_lra=float(target_lra),
                sample_rate=SR,
            )
            p2 = ln_res.get("pass2") or {}
            print(
                f"linear loudnorm ({ln_res['mode']}): "
                f"I={p2.get('output_i', '?')} LUFS, "
                f"TP={p2.get('output_tp', '?')} dBTP, "
                f"LRA={p2.get('output_lra', '?')} LU"
            )
        return stems


# ---------- two-pass linear loudnorm (Lab 12: preserves QUIET_BREATH dynamics) ----------
def _is_finite_stat(value):
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError):
        return False


def parse_loudnorm_stats(stderr_text):
    """Extract the final ffmpeg loudnorm JSON statistics block from stderr."""
    matches = re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", stderr_text or "", flags=re.DOTALL)
    if not matches:
        return None
    try:
        return json.loads(matches[-1])
    except json.JSONDecodeError:
        return None


def measure_loudnorm(
    wav_path,
    target_lufs=DEFAULT_LINEAR_LOUDNORM_LUFS,
    target_tp=DEFAULT_LINEAR_LOUDNORM_TP,
    target_lra=DEFAULT_LINEAR_LOUDNORM_LRA,
    ffmpeg_bin="ffmpeg",
):
    """Run Pass 1 of EBU R128 two-pass loudnorm measurement without altering the audio."""
    src = Path(wav_path)
    if not src.exists():
        raise FileNotFoundError(f"Audio file not found: {src}")
    if shutil.which(ffmpeg_bin) is None:
        raise FileNotFoundError(f"ffmpeg binary not found on PATH: {ffmpeg_bin}")

    af = (
        f"loudnorm=I={float(target_lufs):.2f}"
        f":TP={float(target_tp):.2f}"
        f":LRA={float(target_lra):.2f}"
        f":print_format=json"
    )
    proc = subprocess.run(
        [ffmpeg_bin, "-hide_banner", "-nostats", "-i", str(src), "-af", af, "-f", "null", "-"],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg loudnorm Pass 1 failed ({proc.returncode}): {proc.stderr[-500:]}")

    stats = parse_loudnorm_stats(proc.stderr)
    if not stats:
        raise RuntimeError("ffmpeg loudnorm Pass 1 did not emit parseable JSON statistics.")

    required = ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset")
    linear_ready = all(_is_finite_stat(stats.get(k)) for k in required)
    return {
        "src": str(src),
        "targets": {
            "I": float(target_lufs),
            "TP": float(target_tp),
            "LRA": float(target_lra),
        },
        "stats": stats,
        "linear_ready": linear_ready,
    }


def apply_linear_loudnorm(
    src_wav,
    dst_wav=None,
    target_lufs=DEFAULT_LINEAR_LOUDNORM_LUFS,
    target_tp=DEFAULT_LINEAR_LOUDNORM_TP,
    target_lra=DEFAULT_LINEAR_LOUDNORM_LRA,
    sample_rate=SR,
    ffmpeg_bin="ffmpeg",
):
    """Apply two-pass linear EBU R128 loudnorm so quiet-breath passages keep their hush.

    Single-pass dynamic loudnorm pumps quiet breath windows back up toward target loudness.
    Two-pass linear=true uses Pass 1 measurements to apply a constant gain + true-peak ceiling,
    preserving deliberate dynamic contrast (LRA=7 default, -16 LUFS, -1.5 dBTP).
    """
    src = Path(src_wav)
    dst = Path(dst_wav) if dst_wav is not None else src
    dst.parent.mkdir(parents=True, exist_ok=True)

    pass1 = measure_loudnorm(
        src,
        target_lufs=target_lufs,
        target_tp=target_tp,
        target_lra=target_lra,
        ffmpeg_bin=ffmpeg_bin,
    )
    st = pass1["stats"]

    if pass1["linear_ready"]:
        mode = "two-pass-linear"
        af = (
            f"loudnorm=I={float(target_lufs):.2f}"
            f":TP={float(target_tp):.2f}"
            f":LRA={float(target_lra):.2f}"
            f":measured_I={float(st['input_i']):.2f}"
            f":measured_LRA={float(st['input_lra']):.2f}"
            f":measured_TP={float(st['input_tp']):.2f}"
            f":measured_thresh={float(st['input_thresh']):.2f}"
            f":offset={float(st['target_offset']):.2f}"
            f":linear=true:print_format=json"
        )
    else:
        mode = "single-pass-fallback"
        af = (
            f"loudnorm=I={float(target_lufs):.2f}"
            f":TP={float(target_tp):.2f}"
            f":LRA={float(target_lra):.2f}"
            f":print_format=json"
        )

    tmp_fd, tmp_name = tempfile.mkstemp(prefix=".foley-loudnorm-", suffix=dst.suffix or ".wav", dir=str(dst.parent))
    os.close(tmp_fd)
    tmp_path = Path(tmp_name)
    try:
        proc = subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-hide_banner",
                "-nostats",
                "-i",
                str(src),
                "-af",
                af,
                "-ar",
                str(int(sample_rate)),
                str(tmp_path),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(
                f"ffmpeg loudnorm Pass 2 failed ({proc.returncode}): {proc.stderr[-500:]}"
            )
        os.replace(tmp_path, dst)
        pass2_stats = parse_loudnorm_stats(proc.stderr) or {}
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass

    return {
        "mode": mode,
        "src": str(src),
        "dst": str(dst),
        "targets": {
            "I": float(target_lufs),
            "TP": float(target_tp),
            "LRA": float(target_lra),
        },
        "pass1": st,
        "pass2": pass2_stats,
    }


def build_arg_parser():
    parser = argparse.ArgumentParser(
        prog="foley.py",
        description=(
            "StorySmith Studio foley & mastering toolkit. Use --linear-loudnorm to run "
            "two-pass linear EBU R128 loudness normalization (preserving QUIET_BREATH dynamics)."
        ),
    )
    parser.add_argument("--in", dest="input_wav", help="Input WAV/audio path")
    parser.add_argument("--out", dest="output_wav", help="Output WAV/audio path (defaults to in-place on --in)")
    parser.add_argument(
        "--linear-loudnorm",
        action="store_true",
        help="Run two-pass linear EBU R128 loudnorm (preserves quiet-breath dynamic hush)",
    )
    parser.add_argument(
        "--measure-only",
        action="store_true",
        help="Measure Pass 1 EBU R128 loudness stats without writing audio",
    )
    parser.add_argument(
        "--target-lufs",
        type=float,
        default=DEFAULT_LINEAR_LOUDNORM_LUFS,
        help=f"Target integrated loudness in LUFS (default: {DEFAULT_LINEAR_LOUDNORM_LUFS})",
    )
    parser.add_argument(
        "--target-tp",
        type=float,
        default=DEFAULT_LINEAR_LOUDNORM_TP,
        help=f"Target true peak ceiling in dBTP (default: {DEFAULT_LINEAR_LOUDNORM_TP})",
    )
    parser.add_argument(
        "--lra",
        type=float,
        default=DEFAULT_LINEAR_LOUDNORM_LRA,
        help=f"Target loudness range in LU (default: {DEFAULT_LINEAR_LOUDNORM_LRA})",
    )
    parser.add_argument(
        "--sample-rate",
        type=int,
        default=SR,
        help=f"Output sample rate in Hz (default: {SR})",
    )
    parser.add_argument("--json", action="store_true", help="Print JSON result to stdout")
    return parser


def main(argv=None):
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    if not args.linear_loudnorm and not args.measure_only:
        parser.print_help()
        return 0
    if not args.input_wav:
        parser.error("--in <path> is required with --linear-loudnorm or --measure-only")

    if args.measure_only:
        res = measure_loudnorm(
            args.input_wav,
            target_lufs=args.target_lufs,
            target_tp=args.target_tp,
            target_lra=args.lra,
        )
        if args.json:
            print(json.dumps(res, indent=2))
        else:
            st = res["stats"]
            print(
                f"Measured {res['src']}: I={st.get('input_i')} LUFS, "
                f"TP={st.get('input_tp')} dBTP, LRA={st.get('input_lra')} LU "
                f"(linear_ready={res['linear_ready']})"
            )
        return 0

    res = apply_linear_loudnorm(
        args.input_wav,
        dst_wav=args.output_wav or args.input_wav,
        target_lufs=args.target_lufs,
        target_tp=args.target_tp,
        target_lra=args.lra,
        sample_rate=args.sample_rate,
    )
    if args.json:
        print(json.dumps(res, indent=2))
    else:
        p1 = res["pass1"]
        p2 = res["pass2"]
        print(
            f"[{res['mode']}] {res['src']} -> {res['dst']} | "
            f"in: I={p1.get('input_i')} LUFS TP={p1.get('input_tp')} dBTP LRA={p1.get('input_lra')} LU -> "
            f"out: I={p2.get('output_i')} LUFS TP={p2.get('output_tp')} dBTP LRA={p2.get('output_lra')} LU "
            f"({p2.get('normalization_type', 'linear')})"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
