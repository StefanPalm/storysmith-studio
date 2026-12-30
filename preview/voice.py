"""Local scratch narration. Only changed sentences need inference."""
import hashlib
import json
import os
import re
import sys
from pathlib import Path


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


def synthesize_story(source, dest):
    import kokoro_onnx
    import numpy as np
    import soundfile as sf

    source, dest = Path(source), Path(dest)
    root = Path(os.getenv("KOKORO_DIR", Path.home() / ".cache/hyperframes/tts"))
    model = None
    voice = os.getenv("STORY_VOICE", "af_heart")
    story = json.loads(source.read_text())
    speed = float(story.get("previewSpeed", 0.78))
    gap = float(story.get("previewGap", 0.4))
    if not (0.5 <= speed <= 1.5 and 0 <= gap <= 2):
        raise ValueError("Check previewSpeed and previewGap")
    rate = 24000
    cache = Path(os.getenv("VOICE_CACHE", dest.parent / "voice-cache"))
    cache.mkdir(parents=True, exist_ok=True)
    timing = []
    with sf.SoundFile(dest / "track.wav", "w", rate, 1) as out:
        for beat in story["beats"]:
            start = out.tell()
            marks = []
            sentence_spans = []
            out.write(np.zeros(8400))
            sentences = split_sentences(beat["spoken"])
            for sentence in sentences:
                digest = hashlib.sha256(
                    f"v3:{speed}:{voice}:{sentence}".encode()
                ).hexdigest()
                clip = cache / f"{digest}.wav"
                if not clip.exists():
                    if model is None:
                        model = kokoro_onnx.Kokoro(
                            str(root / "models/kokoro-v1.0.onnx"),
                            str(root / "voices/voices-v1.0.bin"),
                        )
                    samples, sr = model.create(
                        sentence, voice=voice, speed=speed, lang="en-us"
                    )
                    assert sr == rate
                    sf.write(clip, samples, rate)
                samples, sr = sf.read(clip)
                clip_start = out.tell()
                dur = len(samples) / rate
                marks.append(
                    dict(
                        text=sentence,
                        at=(clip_start - start) / rate,
                        duration=dur,
                    )
                )
                abs_start = clip_start / rate
                sentence_spans.append(
                    dict(
                        text=sentence,
                        start=round(abs_start, 4),
                        end=round(abs_start + dur, 4),
                        duration=round(dur, 4),
                    )
                )
                out.write(samples)
                out.write(np.zeros(round(rate * gap)))
            out.write(np.zeros(round(rate * beat["pause"])))
            out.write(np.zeros(-out.tell() % 2000))
            beat_start = start / rate
            beat_seconds = (out.tell() - start) / rate
            if not sentence_spans and sentences:
                sentence_spans = proportional_sentences(
                    sentences, beat_start, beat_seconds, gap=gap
                )
            timing.append(
                dict(
                    start=beat_start,
                    seconds=beat_seconds,
                    lines=marks,
                    sentences=sentence_spans,
                )
            )
            print(beat["id"], timing[-1]["seconds"], flush=True)
    (dest / "timing.json").write_text(json.dumps(timing))
    return timing


if __name__ == "__main__":
    synthesize_story(*sys.argv[1:3])
