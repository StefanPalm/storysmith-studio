# Deliver a talk

Open [Three calls](../demo/Three-calls.html) locally in Chrome. Choose **Rehearse the story**, edit a line, then select **Deliver**. The PowerPoint contains a cover and four illustrations with your words in the speaker notes. The film keeps its original narration. Record a take to use your own voice. Save recordings before closing the tab.

For a new project adapt the [slide plan](../launch/calls/slides.json) and [packaging example](../launch/studio.mjs). Each beat maps to a list of frame names. Add a spoken cue phrase for each image change after the first. When edits remove a cue, review the chapter’s first slide for the full text.

Run `node preview/package.mjs projects/NAME/story.json build/NAME projects/NAME/slides.json` after preparing the film, matching chapters.json and frames/NAME.png images. The resulting build/NAME/StorySmith.html embeds the story, notes and assets. Inspect it before sharing.

## Direct 16:9 PowerPoint export

To build an editable 16:9 `.pptx` directly from `story.json` plus `visuals.js` or `board/board.json` (without rendering a film or installing voice tools first), run:

```sh
npm run deliver:pptx -- projects/NAME/story.json
```

This validates the story, captures settled 1920×1080 keyframes in Chrome, applies a matching StorySmith look (`--look obsidian|editorial|swiss|studio`), and writes `build/NAME/NAME.pptx` with an editable cover, full Presenter View speaker notes (script, delivery timing, sources, and alternative lines), and a closing Questions & Backup Sources slide. Pass `--pure-bleed` to omit beat chrome, `--no-appendix` to skip the closing slide, `--jpeg` for smaller email-sized decks, or `--at b1=6.5` to pin a specific frame timestamp.

## Broadcast audio-only story cut

To deliver a standalone, zero-Chrome stereo audio cut (`.mp3` or `.m4a`) straight from `story.json`, run:

```sh
npm run deliver:audio -- projects/NAME/story.json --out build/NAME/NAME.mp3 --look obsidian
```

This validates the story, synthesizes RMS-matched narration (`-18.5 dBFS`, including optional multi-voice casting via `preview/voice.py`), compiles a look-matched `-16.0 LUFS` voice-ducked stereo score (`production/kit/score-presets.py` with `obsidian`, `editorial`, `swiss`, or `studio`, auto-inferring cues if `--cues` is omitted), encodes 192 kbps stereo `.mp3` or `.m4a` via `ffmpeg` with embedded `FFMETADATA1` chapter markers, and writes a companion show-notes & transcript Markdown file (`--notes`) including chapter timestamps and `sources[].limit` caveats.

## Live Presenter Stage Deck (Room 6)

To compile any `story.json` into a zero-dependency, offline Live Presenter Stage HTML deck with theater controls, bounded What-If sensitivity modeling, Q&A Battle Cards, and a breath-marked teleprompter, run:

```sh
npm run deliver:live -- projects/NAME/story.json --look obsidian --verify
npm run deliver:live -- projects/NAME/story.json --theme build/NAME/theme.json --strict
```

Keyboard & clickable stage controls:
- `←` / `→` or `1`–`9`: navigate story beats
- `B`: Blackout / Room-Focus screen
- `W`: Bounded What-If Sensitivity Drawer (`Verified Baseline` vs. `In-Bounds Modeled` vs. `Extrapolated — Outside Pilot Bounds` with Epistemic Precision Degradation, `Reset to Verified`, and automated kill-switch alerts; gracefully indicates when no interactive levers are configured)
- `Q`: Instant Q&A Battle Card overlay (`<=45`-word spoken counters, persona filter)
- `P`: Presenter Teleprompter & Pace HUD (inline split pane + dual-window popout with breath markers and elapsed vs. target pace)

Supports all 4 built-in Look-Kits (`obsidian`, `editorial`, `swiss`, `studio`) as well as custom themes forged via `npm run forge:theme`, while preserving every `coreContract` locked fact and `sources[].limit` caveat for `checkArtifactContract --strict`.

## Multi-room transmutation ("One Spine, Six Rooms")

Compile one canonical `story.json` into room-native formats while verifying zero numeric drift and zero dropped `sources[].limit` caveats via `checkArtifactContract`:

- **Room 1 — Executive Decision Brief HTML (`npm run deliver:brief`):** Zero-CDN, Look-Kit-styled (default `swiss`) 90-second brief preserving locked facts and every `sources[].limit` caveat.
- **Room 2 — Live Team Presentation (`npm run deliver:pptx`):** Editable 16:9 `.pptx` with Presenter View speaker notes.
- **Room 3 — Short Motion Films 16:9 & 9:16 (`npm run render:canvas`):** Deterministic H.264 MP4 renders from a shared adaptive `film.html`.
- **Room 4 — Scrollytelling Web Essay (`npm run deliver:scrolly`):** Optional zero-CDN offline web-essay room scrubbing `window.renderFrame(t)` with a `16:9` / `9:16` stage toggle and preserved caveats.
- **Room 5 — Broadcast Audio-Only Cut (`npm run deliver:audio`):** Zero-Chrome `-16.0 LUFS` `.mp3`/`.m4a` with chapters and show notes.
- **Room 6 — Live Presenter Stage Deck (`npm run deliver:live`):** Zero-CDN offline presenter deck with `B` Blackout, `W` Bounded What-If Sensitivity Drawer, `Q` Q&A Battle Cards, and `P` Presenter Teleprompter & Pace HUD.

Run any subset of rooms from one CLI command:

```sh
npm run transmute -- projects/NAME/story.json --rooms brief,live --out build/NAME/rooms --verify
npm run transmute -- projects/NAME/story.json --rooms brief,pptx,film16x9,film9x16,scrolly,audio,live --out build/NAME/rooms --verify
```
