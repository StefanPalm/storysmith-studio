# The film kit

Start here when making an animated film. For the playback, start with [the storyboard](storyboard.md), which can have any look. For 3D, do not begin from a blank scene. Everything is code: pictures, acting, voice timing, music and sound effects. It runs on your own computer and needs no paid service.

You need Node 20 or later, `npm install`, `npx playwright install chromium`, ffmpeg, and [uv](https://docs.astral.sh/uv/) for the sound. [Preview setup](../../preview/README.md) covers the local voice.

| File                   | What it gives you                                                                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kit.js`               | The three.js scene, soft-clay materials and textures (clay, knit, wood, crust), rounded boxes, tapered tubes, hands with fingers, the `Kid` puppet, timing with `M(t, v0, [[start, dur, to, ease]])`                                                          |
| `cast.js`              | `keeper` (old man, moustache, spectacles), `child`, `mother`, `master`, `apron`, `bag`. Recast with colours, hats, hair and skin. Feet at the origin, facing +z. Adults are about 2.8 tall, children about 2                                                  |
| `people.js`            | `person(...)`: believable grown-ups with their own face, hair, glasses, clothes and `jacket`. Six ready `LOOKS` to recast from                                                                                                                                |
| `poses.js`             | `sit`, `stand`, `hand`, `handAt` (a hand at a point in the room), `cup` (fingers round a mug)                                                                                                                                                                 |
| `board.js`             | `board(shots, { people })`: one finished still per cut in 3D. See [the 3D film look](look-3d.md)                                                                                                                                                              |
| `draw.mjs`             | The same for any other look: a web page draws each cut. See [the storyboard](storyboard.md)                                                                                                                                                                   |
| `look-kit-spec.md`     | The 6-law anti-cliché contract, Audience-to-Look routing table (`obsidian`, `editorial`, `swiss`, `studio`) and legibility standards for non-character business, tech and strategy talks                                                                       |
| `look-kit.js`          | Offline ES module served at `/kit/look-kit.js` by `draw.mjs` and `render-canvas.mjs` (`LOOKS`, `applyLook`, `stageShell`, `grainSVG`, `gridSVG`, `drawCanvasAtmosphere`)                                                                                  |
| `story-charts.js`      | Zero-dependency offline Canvas2D Cinematic Data Choreography engine served at `/kit/story-charts.js` (`morphBars`, `slopeShift`, `zoomOutlier`, `annotatedTimeline`, `counterfactualSplit`), consuming `look-kit.js` tokens across all 4 looks with ≥24px/≥28px legibility floors and Semantic Color Lock |
| `stage-3d.js`          | Offline Hybrid 3D Motion Stage served at `/kit/stage-3d.js` (`STAGE_LOOKS`, `resolveStageLook`, `dolly`, `orbit`, `craneUp`, `rackFocusCut`, `evaluateCameraRail`, `projectToCanvas2D`, `createHybridStage`) unifying Look-Kit-synced Three.js worlds with offscreen `preserveDrawingBuffer: true` WebGL → Canvas2D HUD compositing |
| `limbs.js`, `hands.js` | Real elbows, knees and fingers. `people.js` brings them along. `inHand` places a thing in a hand                                                                                                                                                              |
| `acting.js`            | `base` pose, `attend` (eyes first, the head follows in a small dip, a blink hides the turn), `walk`, `reach` (a hand at a point in the world), `plant` (feet that stay put), `hop`, `place`                                                                   |
| `stage.js`             | `film({ frames, shots, act, light, grade })`. Every frame averages many samples over the lens, the shutter and the lights, so focus, motion and shadows are soft. Hair and cloth settle afresh at each cut (`lagFrom`). `haze` makes light visible in the air |
| `foley.py`             | Synthesised steps, wood, cloth, breath, glass, rain, ice, piano, hum, strings and rooms. `Mix` ducks under the voice, prints what is loudest each second, checks cue transients, supports two-pass linear EBU R128 `loudnorm` (`--linear-loudnorm`, `LRA=7`, `-16 LUFS`), and applies `--ma-windows` soft harmonic room-tone decay (`-42..-36 dBFS`, never hard digital mute) while auto-enforcing `--linear-loudnorm` |
| `shot-grammar.mjs`     | Zero-dependency 6-scale Shot-Scale Grammar & Monotony Linter (`npm run cinema:lint`): audits `MACRO_WORLD`/`HERO_STAT`/`DATA_PROOF`/`HUMAN_ARTIFACT`/`TENSION_CONTRAST`/`QUIET_BREATH` variety, missing breaths, flat motion variance, `0ms` A/V cut lock, uniform transitions, and `<18px` micro-label legibility, emitting a Pacing Heartbeat report + `0–100` health score |
| `johakyu-pacing.mjs`   | Zero-dependency Jo-Ha-Kyū (序破急) Pacing & Selective "Signal-in-the-Void" *Ma* (間) Compiler (`npm run cinema:pacing`): builds calm Kokoro-calibrated (`0.78–0.88`) Jo → Ha → Kyū macro tempo curves with natural sentence gaps (`>= 0.26s`), non-zero inter-beat pauses (`>= 0.35s`), breath/quiet beat deceleration, rushed-narration guardrails (`> 0.92` speed / `< 0.22s` gap / `> 165` WPM), `1–2` Ma turning-point budget (`--ma-budget`), `>= 3`-run anti-monotony checks, visual (`1.3–1.6s` + micro-drift) and audio-only (`0.9–1.2s`) Ma ceilings, and `-42..-36 dBFS` room-tone decay + `--linear-loudnorm` cues |
| `cinema-cut.mjs`       | Zero-dependency Walter Murch J/L-Cut Timeline Compiler (`npm run cinema:cut`): snaps J-cut audio leads (`+0.6s..+1.1s`) and L-cut visual lingers (`-0.6s..-1.0s`) to narrative word/clause anchors, supports optional `--pacing johakyu` (`--ma-budget`) for Jo-Ha-Kyū macro rhythm & selective Ma turning points, emits beat-matched micro-transitions, sonic bridge cues, automatic WebVTT sidecar captions (`.vtt`), and an optional offline interactive NLE pacing heartbeat HTML visualizer (`--heartbeat`) |
| `render.mjs`           | Contact sheets, stills, storyboards, two checks and the finished picture. Run it without arguments for help                                                                                                                                                   |
| `render-canvas.mjs`    | Deterministic 1920×1080 Canvas2D / HTML short-film renderer (`window.renderFrame(t)`) with optional `--cinema-plan` (`window.__CINEMA_TIMELINE__`) injection, `yuv420p` TV-range H.264 encoding, optional stereo AAC audio muxing, and a Canvas-composited 12-frame blind-critic contact sheet (no `ffmpeg` `drawtext` required) |
| `critic.md`            | The brief for a first-time viewer. See [the critic](#the-critic). `critic-board.md` is the one for a character or 3D storyboard; `critic-graphic.md` is the blind graphic-design rubric for non-character business, tech and strategy talks                   |

The worked example is [The Little Step](../little-step/README.md): `film.js` (shots and acting), `set.js` (the place) and `score.py` (sound). Copy its shape, not its story, room or people. The cast is a starting point too: change it until it belongs to this speaker's story.

## Working order

1. Take the approved words and time them to the real voice. Shots follow speech, never the other way round.
2. Block out the film with simple shapes and look at all of it: `--sheet all.jpg`.
3. Fix the staging before any detail. Then acting, light and sound.
4. Run `--check` and `--jumps`. Look at `--strips` yourself.
5. Two rounds with the critic.
6. Render with `--out`, add the sound and check the finished file.

Put drafts and renders in `build/`.

## Staging

1. The set has a job. Each prop is there because somebody uses it, or because it hides or reveals something.
2. Put people on a line with a clear gap to the camera. Nothing covers a face, a hand or the object the line is about.
3. Three depths in every wide shot: something close and soft, the action, something beyond. Pull focus when attention moves.
4. Show the cause, then the effect. Somebody pushes the thing that moves, and the weight arrives before the movement.
5. End on an image that answers the first one. Repeat a framing with one thing changed.
6. The film should make sense on mute, and again with the picture off.

## Acting

1. Eyes, then head, then body. Never all at once. A blink on the turn.
2. Before a gesture, a small move the other way. After it, a settle.
3. Nothing is ever frozen: breath, a shift of weight, a slow drift. Nothing wobbles for no reason either.
4. Give a look time. Half a second to notice, half a second to understand, then act.
5. People look at each other, the thing or the way out. Almost never at the lens.
6. Keep eyes modest. White all round the iris means startled. In a sideways look `K.cheat` keeps the iris where the camera can see it. Set it to 0 to turn that off.

## Light and lens

1. One strong direction (sun, window, lamp) and a cooler or warmer answer from the other side.
2. Real openings in real walls. Keep each soft light's `dist` inside the room. Check wall joints for leaks.
3. A camera has its height for a reason: whose eyes are these? 32–42 degrees, a slow drift, no wandering.

## Sound

1. Everything that touches makes a sound at the moment it touches. Give `Mix` the cue and read its report.
2. The room is never silent. A change of place or time is heard as well as seen.
3. The voice wins. Music stays under it and speaks in the pauses.
4. A small tune can carry the callback: play it once early, and answer it at the end.
5. Leave the moment before the reveal nearly empty.

## Faults to look for

- **Bodies.** Knees through a skirt or an apron (`legs: { knee: 0.08 }` keeps them in). Hands that hover above what they hold. Feet that slide. Legs without a body above a counter.
- **Framing.** Heads cut off. A prop in front of a face or in front of the very thing we were meant to see. A figure crossing a face: raise the camera. Empty walls behind a close-up.
- **Continuity.** Props that jump at a cut. Footsteps that no longer match the sound: change a stride and the step times in the score must move with it. A face turned to the wall while the voice talks about it. Two people raising their hands to the same height at the same moment.
- **Hair.** A bald patch behind a fringe or at the nape. A fringe floating off the forehead: start it behind the crown and add temple locks. Scalloped shadows on a cheek: set `castShadow = false` on those locks.
- **Finish.** Bright dashes on distant edges. A black slab under a rounded shoe.

## The critic

You stop seeing your own film quickly. Give it to an agent that has seen neither the film nor the code.

```sh
node production/kit/render.mjs <film.js> --strips build/my-film/round-1
```

Send the critic [critic.md](critic.md), that folder, `story.json` and `timing.json`, plus the path to `film.js` only so it can render a closer look. Leave out your intentions and what earlier critics said.

1. Start with the first impression. The one change that would lift it most comes before any small fault. Then repair every `BLOCKER` and `VISIBLE` fault.
2. Look at each repair yourself. A repair can break something else.
3. Run `--check` and `--jumps` again and keep a copy of this cut.
4. Start the next round with a **new** critic and a new folder.

Two rounds are standard. Add a third for work that really matters. Stop when the rounds are used up, not when a critic says `DONE`: a hard critic may never say it. In a nine-round trial, visible faults fell from 15 to 7 to 4 in the first three rounds. After that the count went up and down without settling.

The critic sees still frames. It cannot judge motion or hear sound. `--jumps` finds parts that teleport and the `Mix` report shows what lands on its cue, but only a person watching and listening can say how it feels.

## Short Film Mode (`render-canvas.mjs` + Cinema Cut)

For a standalone 60–90 second async short film drawn in Canvas2D or self-contained HTML (zero slide chrome, one continuous visual world, 12–20 timed visual morphs per minute), use varied shot scales, Walter Murch J/L-cut cinema pacing, and two-pass linear `loudnorm` by default:

1. **Validate the script preset:** `node skills/story-architecture/scripts/check.mjs projects/NAME/story.json --mode short-film` enforces the `<= 185` spoken word ceiling, at least one deliberate pause (`>= 0.8s`), and zero slide-chrome tokens in visual directions.
2. **Synthesize narration first:** `preview/voice.py` writes `track.wav` and `timing.json` including film-absolute sentence boundaries (`sentences: [{ text, start, end, duration }]`).
3. **Compile & lint the Cinema Cut timeline:** Assign varied shot scales (`MACRO_WORLD`, `HERO_STAT`, `DATA_PROOF`, `HUMAN_ARTIFACT`, `TENSION_CONTRAST`, `QUIET_BREATH`) with `>= 18px` micro-labels, compile word/clause-anchored J/L-cuts (`+0.6s..+1.1s` voice leads, `-0.6s..-1.0s` visual lingers), beat-matched micro-transitions, sonic bridges, and an automatic WebVTT sidecar (`.vtt`), then gate pacing before rendering:

```sh
npm run cinema:cut -- --plan projects/NAME/story.json --timing build/NAME/timing.json \
  --out build/NAME/timeline.json --vtt build/NAME/film.vtt --heartbeat build/NAME/heartbeat.html
npm run cinema:lint -- --plan build/NAME/timeline.json --strict
```

4. **Score and master with two-pass linear `loudnorm`:** Build atmosphere, tactile hits, J/L sonic bridges, and tonal cues in `foley.py` / `score-presets.py`. Use `m.voice('track.wav', duck=0.58)` (in the `0.55–0.65` range so speech stays unmistakably forward), carve `QUIET_BREATH` drops with `m.hush(start, end, depth=0.1)`, and finish with two-pass linear EBU R128 loudness (`m.write('mix.wav', linear_loudnorm=True)` or `python3 production/kit/foley.py --linear-loudnorm --in mix.wav --out master.wav --lra 7`) so `QUIET_BREATH` troughs stay hushed while hitting `-16.0 LUFS` / `-1.5 dBTP`.
5. **Render the contact sheet and film:**

```sh
npm run render:canvas -- projects/NAME/film.html \
  --cinema-plan build/NAME/timeline.json --fps 30 --audio build/NAME/master.wav \
  --out build/NAME/film.mp4 --sheet build/NAME/critic-sheet.jpg
```

`render-canvas.mjs` injects the compiled J/L-cut boundaries into `window.__CINEMA_TIMELINE__`, pipes frames to `ffmpeg` with `-vf format=yuv420p -color_range tv -crf 20` (avoiding `yuvj420p` bloat and ensuring QuickTime/browser compatibility), and composites the 12-frame contact sheet with crisp timestamp badges directly in HTML Canvas so it never depends on `ffmpeg` having `libfreetype`/`drawtext`. Run at least one blind-critic pass on `--sheet` and one repair round before final delivery.

## Jo-Ha-Kyū Pacing & Selective "Signal-in-the-Void" *Ma* (`johakyu-pacing.mjs`)

For narrative keynotes, post-incident reflections, and conceptual reveals that benefit from macro breathing room rather than uniform beat-to-beat pacing, compile a **Jo-Ha-Kyū (序破急)** envelope with selective **Ma (間)** silence:

- **Three-phase calm narrator rhythm (Kokoro `0.78–0.88` band, never `> 0.90` by default):** **Jo** (unhurried orientation, ~25–30% share, speed `0.78–0.82`, sentence gap `0.38–0.45s`, beat pause `0.55–0.75s`) → **Ha** (gently lifted forward momentum, ~45–50% share, speed `0.83–0.88`, sentence gap `0.28–0.36s`, beat pause `0.35–0.50s`; `role: "breath"` / `"quiet"` / `"dialogue"` / `"pivot"` beats decelerate back into the calm `0.79–0.82` range with `>= 0.38s` gaps and `>= 0.45s` pauses) → **Kyū** (grounded convergence, speed `0.78–0.83`, sentence gap `0.35–0.45s`, earned Ma stillness, and quiet synthesis).
- **Rushed-narration guardrail (`--strict`):** Flags any beat whose speech speed exceeds `0.92`, whose sentence gap drops below `0.22s`, whose inter-beat pause is `0s` in `johakyu` mode, or whose measured timing-file speaking rate exceeds `165` WPM.
- **Selective "Signal-in-the-Void" budget (`--ma-budget`, default `2`, cap `1–2`):** Reserve dedicated Ma void/silence beats for **1–2 earned turning points** per story (e.g., the core reveal or pivotal signal). Overusing Ma across `> 2` beats is flagged and capped so empty space stays memorable rather than repetitive.
- **Anti-monotony variety checker:** Flags runs of `>= 3` consecutive beats sharing the same spatial template, density tier, or pacing pattern so Jo → Ha → Kyū breathes visually and the Signal-in-the-Void beat lands with contrast.
- **Silence-engineering guardrails:**
  - **Visual Ma ceiling:** `1.3–1.6s` — always paired with living visual micro-drift metadata (`scaleDeltaPerSec`, `driftPxPerSec`, `minLumaMadPerStep`) so viewers never suspect playback froze.
  - **Audio-only Ma ceiling:** `0.9–1.2s` — pass `--medium audio-only` (or `deliver-audio.mjs --pacing johakyu`) for podcast / eyes-off-screen rooms.
  - **No hard digital mute (`-120 dBFS` cliff):** Maintain a soft harmonic / room-tone decay floor (`-42` to `-36 dBFS`) and enforce two-pass `--linear-loudnorm` so dynamic AGC never pumps silence up.

```sh
npm run cinema:pacing -- --self-test
npm run cinema:pacing -- --plan projects/NAME/story.json --out build/NAME/johakyu.json --strict
npm run cinema:cut -- --plan projects/NAME/story.json --pacing johakyu --ma-budget 2 --out build/NAME/timeline.json
python3 production/kit/foley.py --ma-windows build/NAME/timeline.json --in build/NAME/mix.wav --out build/NAME/master.wav
```

## Cinematic Data Choreography (`story-charts.js`)

For data-driven stories and metrics narratives, import `/kit/look-kit.js` and `/kit/story-charts.js` in `film.html` instead of drawing ad-hoc dashboard charts:

- **Five deterministic primitives** keyed to normalized progress `progress ∈ [0, 1]` (synced to `timing.json` sentence cues):
  - `morphBars(ctx, look, data, { progress })` — ranked horizontal bar transition and reorder with spotlighted outlier.
  - `slopeShift(ctx, look, data, { progress })` — before→after dual-band slopegraph with an explicit scale break so healthy peer trends remain legible alongside extreme outliers.
  - `zoomOutlier(ctx, look, data, { progress })` — full scatter cloud smoothly zooming into one explanatory trace with proportional breakdown and stalled-worker queue.
  - `annotatedTimeline(ctx, look, data, { progress, milestoneMarks })` — continuous milestone curve with timing-synced callout pulses and vertical leader stems.
  - `counterfactualSplit(ctx, look, data, { progress })` — historical trajectory splitting into an unpatched projection band vs. verified actual line.
- **Built-in editorial guardrails:** consumes all four Look Kit families (`obsidian`, `editorial`, `swiss`, `studio`), enforces the `1/3`-scale legibility floor (`>= 24px` mono metadata, `>= 28px` data labels, `>= 68px` display), locks semantic colors across every frame, and eliminates boxed legends, interior gridlines, and rainbow palettes.
- **Single-source numeric binding:** bind both `story.json` and `film.html` to one canonical `data.json`, and run `node skills/story-architecture/scripts/check.mjs projects/NAME/story.json --data projects/NAME/data.json --mode short-film --coherence --strict` before voice synthesis or rendering so spoken numbers, rounding tolerances, units, and derived dataset rollups cannot drift.

## Hybrid 3D Motion Stage (`stage-3d.js`)

For architectural cutaways, spatial systems, and camera-choreographed short films that pair 3D depth with crisp 2D motion typography, import `/kit/stage-3d.js` (see [the 3D film look](look-3d.md#hybrid-3d-motion-stage-stage-3djs)):

- **Look-Kit-synced 3D worlds:** supports both primary aesthetic poles (`obsidian` dark glass & amber rim light; `studio` sunlit ceramic/vellum maquette with soft shadows) plus `editorial`, `swiss`, and custom `look-kit.js` palettes via `resolveStageLook`.
- **Deterministic camera rail & 3D-to-2D projection:** drive every camera move purely from time `t` with `dolly`, `orbit`, `craneUp`, `rackFocusCut`, and `evaluateCameraRail`, and anchor sharp Canvas2D callouts onto 3D geometry with `projectToCanvas2D` and `clampCanvasAnchor`.
- **Offscreen WebGL → Canvas2D HUD compositing:** `createHybridStage` configures `THREE.WebGLRenderer` with `preserveDrawingBuffer: true` on an offscreen canvas and blits synchronously onto `window.RENDER_CANVAS` before drawing 2D typography—working seamlessly with `npm run render:canvas -- --sheets-only` (verify cutaways and callouts first) and `--capture fast` for final encoding.


