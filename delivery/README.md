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
