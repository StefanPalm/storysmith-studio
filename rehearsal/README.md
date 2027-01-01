# A rehearsal in two takes

Run [the preview build](../preview/README.md) or refresh an existing render with `node preview/package.mjs launch/calls/story.json build/calls`. Open build/calls/StorySmith.html in Chrome. The portable file works offline. A file preview pane may restrict microphone access, so use a browser tab.

1. Choose Rehearse and select **The question** in the scene strip. Read the reply once. Try Cue only.
2. Select **Record from here** and allow microphone access. The recorder starts at the beginning of that scene. Hold pauses the image while your voice continues. Next advances without ending the recording. Stop after the question.
3. Listen to the take. Try giving the room a breath after Nora’s third call. Record again from that scene. Switch between the two attempts. Decide which question you would rather answer.
4. Save the take you want to keep. Recordings stay in memory until deleted or the tab is closed. Saved recordings are local video files. Camera recording is optional. Keep the tab foregrounded while recording. A browser may suspend the recording if you switch away.

The player estimates quiet intervals from the microphone and compares scene durations. Background noise and leading or trailing silence can skew the results. The delivery suggestion comes from the story. For feedback on actual words, share a saved take with the story-rehearsal skill locally. Ask it to find a phrase worth keeping and one moment to try again. Review transcription errors before using wording in a draft.

Run `npm run test:rehearsal` after packaging. The test uses a simulated microphone with a known quiet interval, never the real microphone. Test recordings remain in the ignored build directory.

## Local Acoustic Rehearsal X-Ray

To compare one or two saved rehearsal recordings (WAV, MP4, WebM, M4A, or MP3) locally against `story.json` with zero cloud uploads, run:

```sh
npm run rehearsal:xray -- --story projects/NAME/story.json --take1 build/NAME/take1.webm --take2 build/NAME/take2.webm --out build/NAME/rehearsal-xray.html
```

`rehearsal/xray.py` decodes audio locally via `ffmpeg`, aligns beats even without transcript timestamps, measures pause-landing precision, speaking cadence, vocal energy range (dB), and voiced F0 pitch contrast (semitones), and generates an offline HTML report with one concrete, non-graded coaching prompt per take. Pass `--json [path]` to emit machine-readable metrics.

## Cognitive Load & Room-Physics Gate

To audit rendered presentation or film frames locally against first-800ms visual attention, dual-channel spoken-vs-written cognitive load, 15m bright-room projector glare, and Deuteranopia/Protanopia color-vision deficiency (CVD) with zero cloud uploads, run:

```sh
npm run rehearsal:physics -- --manifest build/NAME/physics-manifest.json
```

Or inspect a single frame:

```sh
npm run rehearsal:physics -- --frame build/NAME/frame-01.png --atlas build/NAME/atlas.html
```

- **Progressive disclosure by default:** Quiet one-line pass summary when all beats clear the physics gates. When a beat trips a gate (`focalHitRank` / `focal_dominance_margin` hijack or tie, Cognitive Load Index > 60, 15m projected WCAG < 2.2:1 or font < 22px, or chart series CVD ΔE < 18), only the failing beats and targeted repairs are printed.
- **Machine output & opt-in visual atlas:** Pass `--json build/NAME/physics.json` for structured metrics, `--atlas build/NAME/atlas.html` for a self-contained offline interactive HTML inspector (`Original | Saliency + Fixations | 15m Projector Glare | Deuteranopia CVD`), `--with-composition` to include the internal Silhouette Staging and Liúbái gates below in one pass, or `--self-test` to run the built-in deterministic physics verification suite.

## Internal Backstage Composition Gates (Silhouette Staging & Liúbái)

Two internal composition QA lenses audit rendered slides and film frames locally before anything is shown to an audience or user:

1. **Silhouette Staging (`rehearsal/silhouette-check.py`)** — strips color and content away to judge pure figure-ground geometry:
   ```sh
   npm run rehearsal:silhouette -- --dir build/NAME/frames
   ```
   Uses a 2.5% perimeter-ring ground fit and `rx=2, ry=1` kerning coalescing so adjacent letters stay unified while flagging visual clutter, merged/overlapping foreground blobs, edge-margin crowding, and low-luminance text trapped inside saturated fills.
2. **Liúbái Negative-Space Balance (`rehearsal/liubai-metric.py`)** — measures whether open space forms one unified breathing field (`largestContiguousVoidRatio`) rather than boxed-card slivers, while guarding against anchorless `BARREN` emptiness:
   ```sh
   npm run rehearsal:liubai -- --dir build/NAME/frames
   ```

- **Backstage progressive disclosure by default:** Both tools are **internal QA gates**, never shown to end-users by default. A default run prints only a concise `PASS`/`WARN`/`FAIL` summary plus a single-line machine-readable JSON verdict—writing zero image files.
- **Opt-in visual diagnostics only when requested:** Pure black-and-white silhouette plates (`--save-silhouettes build/NAME/silhouettes`), void masks (`--mask-dir build/NAME/voids`), and offline HTML comparison atlases (`--atlas build/NAME/atlas.html`) are written **only** when explicitly passed. Both tools also support `--json [path]` and `--self-test`.


