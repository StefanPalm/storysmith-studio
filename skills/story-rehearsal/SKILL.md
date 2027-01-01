---
name: story-rehearsal
description: Coach a speaker through practice or review a saved rehearsal recording with timestamped feedback. Use to compare takes, practice a tricky transition or move from a script to speaking cues. For initial story design use storysmith.
---

# Rehearsal coach

Help the speaker try one thing they can hear for themselves. Keep guidance in the speaker’s language and preserve the way they speak. Avoid ratings and filler-word counts as measures of quality.

## Practice without a recording

Start from the current story, their edited words and the audience change. Pick one moment with a real consequence. Invite a first pass in their own words, a second from a cue and a third without prompts. Keep the exercise optional. Let an experienced speaker go straight to the reveal or closing line. For a beginner, suggest a short achievable first attempt. If a standalone preview exists, link it directly. Identify the scene and explain how to save a take before closing the tab.

## When given a take

Use only recordings supplied for review. Keep processing local unless the speaker explicitly asks for another service. A saved MP4 or WebM contains microphone audio and the rehearsal visuals. No camera footage is expected.

If a transcript is missing, run the bundled script from this skill directory with Node, ffmpeg, ffprobe and whisper-cli installed. Supply a fresh output path under the user's private project or ignored build directory. The script refuses to overwrite a file.

    node scripts/transcribe.mjs "/absolute/path/take.mp4" "/absolute/path/take.json"

Default English model location is ~/.cache/hyperframes/whisper/models/ggml-small.en.bin. For another language set WHISPER_MODEL to a compatible local multilingual model and STORY_LANGUAGE to its language code. If unavailable, use supplied text, accessible media or timings and state which evidence was missing. Do not silently upload. Check names, numbers and pivotal phrases against the audio when possible. Whisper segment times are approximate. Listen before claiming something about pace, inflection or silence. Avoid attributing an intention or an audience reaction to an acoustic signal.

For local acoustic analysis of one or two saved rehearsal takes (WAV, MP4, WebM, M4A, or MP3) without cloud uploads, run:

    npm run rehearsal:xray -- --story projects/NAME/story.json --take1 build/NAME/take1.webm --take2 build/NAME/take2.webm --out build/NAME/xray.html

`rehearsal/xray.py` measures physical acoustics only—pause-landing precision against `story.json`, beat-by-beat speaking-rate cadence, vocal energy span (dB), and octave-safe voiced F0 pitch contrast (semitones), even under blind alignment without transcript timestamps—and renders an offline Look-Kit HTML comparison report with one strength to keep and one concrete, timestamped experiment per take (no numeric grades and no claimed emotion detection).

For local visual-attention, cognitive-load, and room-optics verification of rendered presentation or film frames alongside acoustic rehearsal (100% offline, zero cloud uploads), run:

    npm run rehearsal:physics -- --manifest build/NAME/physics-manifest.json

`rehearsal/eye-physics.py` uses progressive disclosure by default—staying quiet on pass and surfacing only tripped gates and targeted repairs when a beat fails first-800ms focal attention (`focalHitRank` / `focal_dominance_margin`), Dual-Channel Cognitive Load Index (`CLI > 60`), 15m bright-room projector glare (`projected WCAG < 2.2:1` or `< 22px` font), or Deuteranopia/Protanopia CVD separation (`ΔE < 18`). Pass `--atlas build/NAME/atlas.html` only when the speaker wants to visually inspect saliency, projector glare, and CVD side by side.

For **internal backstage composition QA** before delivering slides or frames to a speaker, you can also run the two composition gates standalone or together via `--with-composition`:

    npm run rehearsal:silhouette -- --dir build/NAME/frames
    npm run rehearsal:liubai -- --dir build/NAME/frames
    npm run rehearsal:physics -- --manifest build/NAME/physics-manifest.json --with-composition

- **Silhouette Staging (`rehearsal/silhouette-check.py`)** catches visual clutter, merged/overlapping foreground blobs, edge crowding, and low-luminance text trapped inside saturated fills by collapsing the frame to pure figure-ground geometry (2.5% perimeter ground fit + `rx=2, ry=1` kerning coalescing).
- **Liúbái Negative-Space (`rehearsal/liubai-metric.py`)** separates true unified breathing space (`largestContiguousVoidRatio`) from fragmented boxed-card clutter and flags anchorless `BARREN` slides (thin text with no tonal focal mass).
- **Keep diagnostic plates backstage:** Both scripts print a concise summary + machine-readable JSON verdict by default and write zero visual files. Never show pure-B&W silhouette plates (`--save-silhouettes`) or void atlases (`--atlas`) to the speaker unless they explicitly ask to inspect them—translate tripped gates into plain staging edits instead.

## Give feedback

Lead with one specific strength the speaker should keep. Cite a short excerpt and its timestamp. Find the smallest useful change in a single moment. Tie it to the desired audience effect. Offer a concrete experiment and a small range to replay. Example: “At 0:09 the driver changes everything. Try leaving one breath before you ask for another vote.” If evidence is insufficient, say so and offer a practice prompt instead.

Compare like moments across takes even if the speaker changed the words. Identify a meaningful difference and explain the trade-off. Never presume the faster take wins. Preserve off-script discoveries as suggestions for the next draft. Do not replace the original or approve the story. Keep takes, transcripts and personal observations out of shared skill files.
