# Story project v1

Use JSON. All strings below carry meaningful content. Use stable short IDs without spaces. Empty arrays are valid for sources, open issues and dependencies. Keep a source locator specific enough for a later reader to check. For supplied material this may be a file and section. Include the relevant statement and its limits in evidence. Never publish private sources.

    {
      "version": 1,
      "approved": false,
      "title": "...",
      "audience": "...",
      "before": "...",
      "after": "...",
      "resistance": "...",
      "success": "...",
      "targetSeconds": 180,
      "choice": "route-id",
      "routes": [{"id":"route-id","opening":"...","turn":"...","close":"...","tradeoff":"..."}],
      "reason": "...",
      "sources": [{"id":"s1","locator":"...","evidence":"...","limit":"..."}],
      "open": [],
      "beats": [{"id":"b1","chapter":"...","spoken":"...","cue":"...","visual":"...","delivery":"...","effect":"...","dependsOn":[],"sources":["s1"],"pause":2}]
    }

Develop the chosen route into beats. Use a short memory cue, an actionable delivery suggestion, a visual direction and the intended effect. Include only real prerequisites in dependsOn. Pause is deliberate silence in seconds. Use open for unresolved issues and identify assumptions inline. Never mark approved without an explicit decision.

Run node scripts/check.mjs /absolute/path/story.json /absolute/path/rehearse.md /absolute/path/talk.md from the story-architecture skill. The optional output paths create a rehearsal copy and a speech-only copy. Omit both to check without writing. Add `--causality` (or run `npm run check:causality`) to audit beat-to-beat causal propulsion across `western`, `kishotenketsu`, and `kishotenketsu-decisive` spines; optional top-level `"spineMode"` (`"western" | "kishotenketsu" | "kishotenketsu-decisive"`) and per-beat `"phase"` (`"ki" | "sho" | "ten" | "ketsu"`) are fully additive and backwards-compatible. Existing files are protected. Use a new directory for revisions. Estimate timing at 135 words per minute plus pauses for English. For other speaking rates supply WPM in the environment. Verify by rehearsal, especially for languages without space-delimited words.

## Optional alternative lines

A beat can offer the speaker one to three other ways to say it. Two is usually right, and only for beats where the choice matters. The playback shows them beside the picture with `spoken` as the recommended line.

```json
"options": [
  { "label": "Gentler on the team", "spoken": "We were quick every time. Nora still spent all afternoon." },
  { "label": "More direct", "spoken": "Under three minutes for us. All afternoon for Nora." }
]
```

Label each line by what it changes for the listener, in plain words. Every line must be supported by the beat’s sources, make sense between its neighbours and suit the same picture. Avoid near-copies. The checker rejects empty or repeated lines. It cannot tell whether an alternative is true or worth hearing.

## Optional comparison for the recorded story

When one decision is worth showing, the coach can include this top-level field in the story. Omit it when there is no helpful alternative. The speaker supplies nothing.

```json
"why": {
  "question": "When should we name Nora?",
  "original": {
    "beat": "call0",
    "reason": "The green ticks let the team see three quick answers before they meet one caller."
  },
  "alternative": {
    "beat": "call1",
    "line": "On Tuesday, Nora called us three times.",
    "reason": "If everyone already knows repeat calls are a problem, lead with the phone to get to Nora sooner."
  },
  "limit": "One fictional customer cannot tell us how often this happens."
}
```

Both beat IDs must exist. The player takes the original words from the first referenced beat and shows a still from each named scene. Choose scenes whose closing frames support the comparison. The alternative is illustrative and never applied automatically. Use plain text safe for sharing. Review these fields against the audience, intended decision, order, words and rendered pictures before packaging. Rebuild or remove the comparison if those change. Revised drafts and the playback remove it when spoken words change.
