"""Local scratch & multi-voice narration. Only changed sentences need inference.

Supports:
  - Backwards-compatible CLI: preview/voice.py <story.json> <dest_dir>
  - Local voice catalog inspection without network: preview/voice.py --list-voices
  - Per-beat / per-segment voice, lang, speed, and speaker overrides in story.json
  - Automatic -18.5 dBFS active-RMS level matching across voices (fixes 7.7 dB Kokoro spread)
"""
import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path

SAMPLE_RATE = 24000
TARGET_ACTIVE_RMS_DBFS = -18.5

PREFIX_META = {
    "af": ("en-us", "American English", "Female"),
    "am": ("en-us", "American English", "Male"),
    "bf": ("en-gb", "British English", "Female"),
    "bm": ("en-gb", "British English", "Male"),
    "ef": ("es", "Spanish", "Female"),
    "em": ("es", "Spanish", "Male"),
    "ff": ("fr-fr", "French", "Female"),
    "hf": ("hi", "Hindi", "Female"),
    "hm": ("hi", "Hindi", "Male"),
    "if": ("it", "Italian", "Female"),
    "im": ("it", "Italian", "Male"),
    "jf": ("ja", "Japanese", "Female"),
    "jm": ("ja", "Japanese", "Male"),
    "pf": ("pt-br", "Portuguese (BR)", "Female"),
    "pm": ("pt-br", "Portuguese (BR)", "Male"),
    "zf": ("cmn", "Mandarin", "Female"),
    "zm": ("cmn", "Mandarin", "Male"),
}

VOICE_NOTES = {
    "bm_fable": "recommended narrator (warm baritone, expressive contour)",
    "bf_lily": "recommended narrator (clear British mezzo, expressive contour)",
    "af_heart": "default balanced American mezzo",
    "bf_emma": "crisp executive/quote contrast (airy British mezzo)",
    "am_onyx": "grounded turning-point witness (deep bass-baritone)",
    "am_fenrir": "energetic crisp American tenor",
    "af_nicole": "slow whisper outlier (~45% slower than typical voices)",
}


def kokoro_root():
    return Path(os.getenv("KOKORO_DIR", Path.home() / ".cache/hyperframes/tts"))


def infer_lang(voice_id, explicit_lang=None):
    if explicit_lang:
        return explicit_lang
    prefix = str(voice_id or "").split("_", 1)[0]
    return PREFIX_META.get(prefix, ("en-us", "Unknown", "Unknown"))[0]


def split_sentences(text):
    normalized = " ".join(str(text).split())
    if not normalized:
        return []
    return [part for part in re.split(r"(?<=[.!?])\s+", normalized) if part]


def proportional_sentences(sentences, start_sec, total_sec, gap=0.0):
    """Fallback sentence spans when narration is synthesized in a single pass."""
    items = list(sentences)
    if not items:
        return []
    total_gap = max(0.0, gap) * max(0, len(items) - 1)
    speech_budget = max(0.0, float(total_sec) - total_gap)
    weights = [max(1, len(re.sub(r"\s+", "", s))) for s in items]
    weight_sum = sum(weights)
    cursor = float(start_sec)
    spans = []
    for text, weight in zip(items, weights):
        dur = speech_budget * (weight / weight_sum) if weight_sum else 0.0
        end = cursor + dur
        spans.append(
            dict(
                text=text,
                start=round(cursor, 4),
                end=round(end, 4),
                duration=round(dur, 4),
            )
        )
        cursor = end + max(0.0, gap)
    return spans


def match_active_rms(samples, target_dbfs=TARGET_ACTIVE_RMS_DBFS):
    """Level-match active speech across Kokoro voices to target_dbfs without clipping."""
    import numpy as np

    x = np.asarray(samples, dtype=np.float64)
    active = x[np.abs(x) > 0.018]
    if len(active) < 200:
        return x
    cur_rms = float(np.sqrt(np.mean(active**2)))
    if cur_rms < 1e-6:
        return x
    target_rms = 10.0 ** (float(target_dbfs) / 20.0)
    gain = float(np.clip(target_rms / cur_rms, 0.55, 1.85))
    y = x * gain
    peak = float(np.max(np.abs(y)))
    if peak > 0.92:
        y = y * (0.92 / peak)
    return y


def trim_silence(samples, sr=SAMPLE_RATE, pad_sec=0.035):
    """Trim excessive leading/trailing TTS silence so beat pauses stay accurate."""
    import numpy as np

    x = np.asarray(samples, dtype=np.float64)
    idx = np.where(np.abs(x) > 0.008)[0]
    if len(idx) == 0:
        return x
    pad = int(pad_sec * sr)
    lo = max(0, int(idx[0]) - pad)
    hi = min(len(x), int(idx[-1]) + pad)
    y = x[lo:hi].copy()
    fade = min(int(0.01 * sr), len(y) // 4)
    if fade > 1:
        y[:fade] *= np.linspace(0.0, 1.0, fade)
        y[-fade:] *= np.linspace(1.0, 0.0, fade)
    return y


def list_local_voices(voices_path=None):
    """Read-only inspection of local Kokoro voices-v1.0.bin without network access."""
    import numpy as np

    path = Path(voices_path) if voices_path else kokoro_root() / "voices/voices-v1.0.bin"
    if not path.exists():
        raise FileNotFoundError(
            f"Kokoro voices bundle not found at {path}. "
            "Set KOKORO_DIR or install local Kokoro voices to inspect available casts."
        )
    bundle = np.load(path, allow_pickle=False)
    entries = []
    counts = {}
    for vid in sorted(bundle.files):
        prefix = vid.split("_", 1)[0]
        lang, accent, gender = PREFIX_META.get(prefix, ("unknown", "Unknown", "Unknown"))
        counts[prefix] = counts.get(prefix, 0) + 1
        arr = bundle[vid]
        entry = {
            "id": vid,
            "prefix": prefix,
            "lang": lang,
            "accent": accent,
            "gender": gender,
            "english": lang in ("en-us", "en-gb"),
            "shape": list(arr.shape),
        }
        if vid in VOICE_NOTES:
            entry["note"] = VOICE_NOTES[vid]
        entries.append(entry)
    return {
        "bundle_path": str(path),
        "total_voices": len(entries),
        "english_voices_count": sum(1 for e in entries if e["english"]),
        "counts_by_prefix": counts,
        "voices": entries,
    }


def resolve_beat_segments(beat, story, default_voice, default_speed, default_gap):
    """Resolve a beat into sentence-level synthesis segments honoring cast/beat/segment overrides."""
    cast = story.get("cast", {}) if isinstance(story.get("cast"), dict) else {}

    def _validate(sp, gp, beat_id):
        if not (0.5 <= sp <= 1.5 and 0 <= gp <= 2):
            raise ValueError(
                f"Check speed ({sp}) and gap ({gp}) on beat '{beat_id}' "
                "(speed must be 0.5..1.5, gap must be 0..2)"
            )

    if isinstance(beat.get("segments"), list) and beat["segments"]:
        resolved = []
        for seg in beat["segments"]:
            speaker = seg.get("speaker", beat.get("speaker"))
            role = cast.get(speaker, {}) if speaker else {}
            voice = seg.get("voice", role.get("voice", beat.get("voice", default_voice)))
            lang = infer_lang(voice, seg.get("lang", role.get("lang", beat.get("lang"))))
            speed = float(seg.get("speed", beat.get("speed", role.get("speed", default_speed))))
            gap = float(seg.get("gap", beat.get("gap", role.get("gap", default_gap))))
            _validate(speed, gap, beat.get("id", "?"))
            for sentence in split_sentences(seg.get("text", "")):
                resolved.append(
                    dict(
                        text=sentence,
                        voice=voice,
                        lang=lang,
                        speaker=speaker,
                        speed=speed,
                        gap=gap,
                    )
                )
        return resolved

    speaker = beat.get("speaker")
    role = cast.get(speaker, {}) if speaker else {}
    voice = beat.get("voice", role.get("voice", default_voice))
    lang = infer_lang(voice, beat.get("lang", role.get("lang")))
    speed = float(beat.get("speed", role.get("speed", default_speed)))
    gap = float(beat.get("gap", role.get("gap", default_gap)))
    _validate(speed, gap, beat.get("id", "?"))
    return [
        dict(
            text=sentence,
            voice=voice,
            lang=lang,
            speaker=speaker,
            speed=speed,
            gap=gap,
        )
        for sentence in split_sentences(beat["spoken"])
    ]


def synthesize_story(
    source,
    dest,
    voice_override=None,
    speed_override=None,
    normalize_rms=True,
    target_dbfs=TARGET_ACTIVE_RMS_DBFS,
):
    import kokoro_onnx
    import numpy as np
    import soundfile as sf

    source, dest = Path(source), Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    root = kokoro_root()
    model = None
    story = json.loads(source.read_text())
    default_voice = voice_override or story.get("defaultVoice") or os.getenv("STORY_VOICE", "af_heart")
    default_speed = float(
        speed_override if speed_override is not None else story.get("previewSpeed", 0.78)
    )
    default_gap = float(story.get("previewGap", 0.4))
    if not (0.5 <= default_speed <= 1.5 and 0 <= default_gap <= 2):
        raise ValueError("Check previewSpeed and previewGap")

    beat_segments = [
        resolve_beat_segments(beat, story, default_voice, default_speed, default_gap)
        for beat in story["beats"]
    ]
    used_voices = {seg["voice"] for segs in beat_segments for seg in segs}
    has_cast = bool(story.get("cast")) or len(used_voices) > 1 or any(
        beat.get("voice") or beat.get("speaker") or beat.get("segments")
        for beat in story["beats"]
    )

    rate = SAMPLE_RATE
    cache = Path(os.getenv("VOICE_CACHE", dest.parent / "voice-cache"))
    cache.mkdir(parents=True, exist_ok=True)
    timing = []

    with sf.SoundFile(dest / "track.wav", "w", rate, 1, subtype="PCM_16") as out:
        for beat, segments in zip(story["beats"], beat_segments):
            start = out.tell()
            marks = []
            sentence_spans = []
            out.write(np.zeros(8400, dtype=np.float32))
            for seg in segments:
                sentence = seg["text"]
                voice = voice_override or seg["voice"]
                lang = infer_lang(voice, None if voice_override else seg["lang"])
                speed = float(speed_override if speed_override is not None else seg["speed"])
                gap = float(seg["gap"])

                digest = hashlib.sha256(
                    f"v4:{speed:.3f}:{lang}:{voice}:{sentence}".encode()
                ).hexdigest()
                clip = cache / f"{digest}.wav"
                if not clip.exists():
                    if model is None:
                        model = kokoro_onnx.Kokoro(
                            str(root / "models/kokoro-v1.0.onnx"),
                            str(root / "voices/voices-v1.0.bin"),
                        )
                    samples, sr = model.create(
                        sentence, voice=voice, speed=speed, lang=lang
                    )
                    assert sr == rate
                    sf.write(clip, samples, rate)
                raw, sr = sf.read(clip)
                assert sr == rate
                samples = raw
                if normalize_rms:
                    samples = trim_silence(match_active_rms(raw, target_dbfs=target_dbfs), rate)
                clip_start = out.tell()
                dur = len(samples) / rate
                mark = dict(
                    text=sentence,
                    at=(clip_start - start) / rate,
                    duration=dur,
                )
                abs_start = clip_start / rate
                span = dict(
                    text=sentence,
                    start=round(abs_start, 4),
                    end=round(abs_start + dur, 4),
                    duration=round(dur, 4),
                )
                if has_cast:
                    mark["voice"] = voice
                    span["voice"] = voice
                    if seg.get("speaker"):
                        mark["speaker"] = seg["speaker"]
                        span["speaker"] = seg["speaker"]
                    if abs(speed - default_speed) > 1e-4:
                        mark["speed"] = round(speed, 3)
                        span["speed"] = round(speed, 3)
                marks.append(mark)
                sentence_spans.append(span)
                out.write(np.asarray(samples, dtype=np.float32))
                out.write(np.zeros(round(rate * gap), dtype=np.float32))

            pause_sec = max(0.0, float(beat.get("pause", 0.0)))
            out.write(np.zeros(round(rate * pause_sec), dtype=np.float32))
            out.write(np.zeros(-out.tell() % 2000, dtype=np.float32))
            beat_start = start / rate
            beat_seconds = (out.tell() - start) / rate
            sentences = split_sentences(beat["spoken"])
            if not sentence_spans and sentences:
                sentence_spans = proportional_sentences(
                    sentences, beat_start, beat_seconds, gap=default_gap
                )
            beat_entry = dict(
                id=beat["id"],
                start=beat_start,
                seconds=beat_seconds,
                lines=marks,
                sentences=sentence_spans,
            )
            if has_cast and segments:
                beat_entry["voice"] = voice_override or segments[0]["voice"]
                if segments[0].get("speaker"):
                    beat_entry["speaker"] = segments[0]["speaker"]
                beat_entry["speed"] = round(
                    float(speed_override if speed_override is not None else segments[0]["speed"]),
                    3,
                )
            timing.append(beat_entry)
            print(beat["id"], timing[-1]["seconds"], flush=True)
    (dest / "timing.json").write_text(json.dumps(timing, indent=2) + "\n")
    return timing


def _build_parser():
    parser = argparse.ArgumentParser(
        description="Local StorySmith narration synthesizer with optional multi-voice casting and -18.5 dBFS active-RMS matching."
    )
    parser.add_argument("source", nargs="?", help="Path to story.json")
    parser.add_argument("dest", nargs="?", help="Output directory for track.wav and timing.json")
    parser.add_argument(
        "--list-voices",
        action="store_true",
        help="Inspect local Kokoro voices-v1.0.bin without network access and exit",
    )
    parser.add_argument(
        "--english-only",
        action="store_true",
        help="Filter --list-voices output to English voices (en-us / en-gb)",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print --list-voices output as JSON",
    )
    parser.add_argument(
        "--voice",
        default=None,
        help="Override voice ID for all beats (e.g. bm_fable, bf_lily, af_heart)",
    )
    parser.add_argument(
        "--speed",
        type=float,
        default=None,
        help="Override speaking speed for all beats (0.5..1.5)",
    )
    parser.add_argument(
        "--no-rms-match",
        action="store_true",
        help="Disable -18.5 dBFS active-RMS loudness matching across clips",
    )
    return parser


def main(argv=None):
    parser = _build_parser()
    args = parser.parse_args(argv)
    if args.list_voices:
        try:
            info = list_local_voices()
        except FileNotFoundError as exc:
            print(str(exc), file=sys.stderr)
            return 1
        voices = (
            [v for v in info["voices"] if v["english"]]
            if args.english_only
            else info["voices"]
        )
        if args.json:
            out = dict(info, voices=voices)
            print(json.dumps(out, indent=2))
            return 0
        print(
            f"Kokoro voices bundle: {info['bundle_path']} "
            f"({info['total_voices']} total, {info['english_voices_count']} English)"
        )
        for v in voices:
            note = f"  — {v['note']}" if v.get("note") else ""
            print(f"  {v['id']:14s}  {v['lang']:5s}  {v['accent']:18s}  {v['gender']:6s}{note}")
        return 0

    if not args.source or not args.dest:
        parser.error("source and dest are required unless --list-voices is passed")
    synthesize_story(
        args.source,
        args.dest,
        voice_override=args.voice,
        speed_override=args.speed,
        normalize_rms=not args.no_rms_match,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

