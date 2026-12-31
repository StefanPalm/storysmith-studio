---
name: story-production
description: Produce a finished narrated film or high-resolution visual set from a chosen StorySmith story, with animated characters, light, voice and sound made in code and reviewed by fresh critics. Use for explicit production requests including animation, rendering and film assembly. Keep exploration, previews and practice in the coaching workflow.
---

# Produce the chosen story

Use the approved revision or the version explicitly chosen for production. Identify the words, intended audience change, timing constraints and deliverable. A working title is not a request for a title card. Preserve the editable story and rehearsal player. Write production assets separately. Do not select private rehearsal recordings without the speaker's direction.

Read production/README.md in the StorySmith checkout. Validate the project with story-architecture. Make a beat-to-shot plan keyed by the original beat IDs. Keep this internal unless asked. When a real choice belongs to the speaker, show two or three finished options and recommend one. Do not send a list of questions.

## Two production modes

Never ship one hybrid format as both a live speaker deck and a standalone video. Infer the mode from the speaker’s room and intent without an intake form:

- **Live Presentation Mode** (human speaker in the room): 3–10 minutes, speaker-paced visuals that wait for the human voice, editable `.pptx` plus Presenter View rehearsal notes (`rehearse.md`), and optional rehearsal voice only.
- **Short Film Mode** (standalone async video): 60–90 seconds (~130–180 spoken words), **zero slide chrome** (no slide numbers, eyebrows, bullet lists or KPI boxes), one continuous visual world using **varied cinema shot scales** (`MACRO_WORLD`, `HERO_STAT`, `DATA_PROOF`, `HUMAN_ARTIFACT`, `TENSION_CONTRAST`, `QUIET_BREATH` with `>= 18px` micro-labels), **Walter Murch J/L-cut cinema pacing** (`npm run cinema:cut` + `npm run cinema:lint -- --strict` + `--cinema-plan` in `render-canvas.mjs` + automatic `.vtt` sidecar captions) instead of rigid `0ms` slide crossfades, 12–20 timed visual morphs per minute synced to `timing.json`, deliberate `QUIET_BREATH` troughs before the central reveal and at the close, voice-ducked synthesized sound design mastered with **two-pass linear `loudnorm`** (`production/kit/foley.py --linear-loudnorm`, `LRA=7`, `-16.0 LUFS`), and a mandatory blind-critic 12-frame contact-sheet pass plus at least one repair round before final delivery.

## Make the picture

For an animated film, read production/kit/README.md and start from the kit, never from an empty scene. If the playback had a storyboard, its look, people, places and framings are your starting point. Keep that look, whatever technique it takes. production/little-step is a complete example. Copy its structure, not its story, room or people. Another technique, such as Blender or drawn scenes, is fine when it serves the story better or the speaker asks for it. If the checkout or its tools are missing, say what is needed before you begin.

In Short Film Mode, keep one continuous visual world with zero slide chrome, vary framing across the 6 cinema shot scales (`MACRO_WORLD`, `HERO_STAT`, `DATA_PROOF`, `HUMAN_ARTIFACT`, `TENSION_CONTRAST`, `QUIET_BREATH`, keeping every micro-label `>= 18px`), compile clause-anchored J/L-cuts and automatic WebVTT captions with `npm run cinema:cut -- --plan <plan.json> --timing <timing.json> --out build/NAME/timeline.json --vtt build/NAME/film.vtt`, pass `npm run cinema:lint -- --plan build/NAME/timeline.json --strict`, and pass `--cinema-plan build/NAME/timeline.json` into `render-canvas.mjs` so `window.__CINEMA_TIMELINE__` drives visual boundaries and beat-matched micro-transitions (`clean_cut`, `camera_push_through`, `darkness_breath`, `match_dissolve`). Choreograph 12–20 visual morphs per minute against exact voice timestamps (`timing.json`), leaving deliberate `QUIET_BREATH` troughs before the central reveal and at the close so picture and sound carry weight.

### Data-driven stories (`story-charts.js` & `--data` guard)

When the story turns on structured telemetry, financial series, or comparative metrics, build from `production/kit/story-charts.js` (served at `/kit/story-charts.js`) paired with `production/kit/look-kit.js` (`obsidian`, `editorial`, `swiss`, `studio`) rather than static dashboard slides:

- Choose the choreography primitive that matches the rhetorical turn: `morphBars` (average-vs-tail rank reorder), `slopeShift` (before→after divergence with dual-band scale break), `zoomOutlier` (distribution-to-single-case anatomy), `annotatedTimeline` (timing-synced milestone curve), or `counterfactualSplit` (actual vs. unpatched projection band).
- Keep one canonical `data.json` feeding both visual primitives and spoken narration, and gate every draft before voice synthesis or rendering with:
  `node skills/story-architecture/scripts/check.mjs projects/NAME/story.json --data projects/NAME/data.json --mode short-film --coherence --strict`
  This recomputes derived rollups and verifies every spoken numeric claim against `data.json` with strict unit compatibility and rounding tolerances.

Work in this order: words and voice timing, a rough version of every shot, staging, acting, light, sound, critics, final render. Look at the whole film at every step. Do not polish a shot whose staging is still wrong.

- Let the audience decide before showing the reveal.
- Show a consequential object when the speaker first names it. Hold back the detail that changes its meaning until the reveal. Check both moments against the soundtrack.
- Check the first and last image together for a meaningful callback.
- Give every movement a cause and every look a reason. Eyes lead, the head follows, the body comes last.

When a GPU job is appropriate, use a unique session, send only necessary trusted scene files and stop your own session after transfer. Never forward a project environment file. Verify the resulting files and assignment status.

## Make the sound

Use the speaker's chosen voice. For external narration send only authorized spoken text and voice direction. Keep takes by beat. In Short Film Mode, synthesize narration first to produce `timing.json`, then re-time shots, reveals and sound cues to actual speech after any narration change.

`preview/voice.py` supports optional multi-voice casting (`story.cast`, per-beat or per-segment `voice` and `speed` overrides, `--list-voices` to inspect local `voices-v1.0.bin` offline) and automatic `-18.5 dBFS` active-RMS level matching across voices so contrasting registers sit naturally together.

Build room tone, contact sounds, J/L sonic bridges and music in code with `production/kit/foley.py`, or compile a broadcast-clean `-16.0 LUFS` voice-ducked stereo master directly from `timing.json` with `production/kit/score-presets.py` across the 4 Look-Kit-matched sonic themes (`obsidian`, `editorial`, `swiss`, `studio`) using either a compact `cues.json` or auto-inferred cues from `story.json`. In Short Film Mode, finish with two-pass linear EBU R128 loudness (`Mix.write(..., linear_loudnorm=True)` or `python3 production/kit/foley.py --linear-loudnorm`, `LRA=7`, `-16.0 LUFS`, `-1.5 dBTP`) so `QUIET_BREATH` `hush()` troughs stay genuinely quiet rather than pumped up by dynamic normalization. A touch is heard when it is seen. Duck music and atmosphere cleanly under speech, drop into deliberate silence (`hush()`) before the central reveal and let the sound carry the pauses and closing breath.

## Let fresh critics see it

Run two critic rounds as standard for animated character films (add a third for work that really matters to the speaker). For Short Film Mode, run at least one mandatory blind-critic 12-frame contact-sheet pass plus one full repair round before final delivery.

1. Render the whole film to a new folder with `--strips` (or a 12-frame contact sheet for Short Film Mode). Give a new agent only production/kit/critic.md, that folder or contact sheet, story.json, timing.json and the film's path for closer looks. Use a critic who has not seen the film, the code or earlier reviews.
2. Read the first impression before the faults. Make the one change that would lift it most, even when no single fault asks for it. Repair every blocker and visible fault without damaging what the critic said works. Leave the approved words alone. Take a problem in the words back to the speaker.
3. Look at every repair yourself. Run `--check` and `--jumps` where applicable, and inspect decoded frames from the final encoded file. Keep a copy of the cut.
4. Repeat with a different critic when running multiple rounds.

Stop when the planned rounds are done, not when a critic approves. Repair and check the last round's faults too, then report any that remain. If you cannot start a separate agent, use the same brief yourself and call it a self-review, not an independent one. If the critic would run on an outside service, get the speaker's permission before sending private material.

Critics see still frames. Never say that they, or you, watched the motion or heard the sound. Check motion with `--jumps`, and sound with the mix report and the exported file. Tell the speaker which moments deserve their own eyes and ears.

## Deliver

Inspect the exported audio, cut points, text, compression, pixel format and ending. Document missing checks and distinguish stills with editorial moves from character animation. For Short Film Mode, deliver the mastered 1080p film, its 12-frame critic contact sheet and editable source assets, with any remaining limitations.

For Live Presentation Mode, choose speaker-paced image changes a human presenter can comfortably cue. Keep the words and pauses in `rehearse.md` and Presenter View speaker notes. Preserve editable `.pptx` and meeting details. Read delivery/README.md for the offline player and slide plan. Check the first cue, reveal, closing callback and any revised notes in the export. Offer rehearsal voice or any narrated film separately. Never silently replace the approved narration.

For an **Audio-Only Story Cut** (zero-Chrome podcast/briefing deliverable), run `npm run deliver:audio -- projects/NAME/story.json --out build/NAME/NAME.mp3 --look obsidian` (or `.m4a`). This orchestrates `preview/voice.py` → `production/kit/score-presets.py` (`-16.0 LUFS`) → `ffmpeg` with embedded `FFMETADATA1` chapter markers and a companion show-notes & transcript Markdown file preserving every `sources[].limit` caveat.
