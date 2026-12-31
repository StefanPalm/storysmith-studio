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
