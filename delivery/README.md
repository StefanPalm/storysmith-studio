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
