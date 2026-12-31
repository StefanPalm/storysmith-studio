# StorySmith Architecture Learnings (ADR)

**Status:** Accepted  
**Scope:** Coaching skills (`skills/`), visual look kit & film renderer (`production/kit/`), validation (`skills/story-architecture/scripts/`), preflight tooling (`scripts/`), narration timing (`preview/`), and delivery (`delivery/`).

This document records *why* StorySmith’s core coaching, visual, verification, and production pipelines are structured the way they are, distilled from controlled multi-document, blind-critic, coherence, and short-film trials. Preserve these invariants when evolving the repository.

---

## 1. Spine Triage & Concept Budgeting (Skill Coaching)

- **Observation:** In multi-document overload tests, giving every attached file or stakeholder thread a cameo paragraph produced talks that felt thorough on paper yet failed to move a live room. Listeners retained almost nothing when a short talk introduced more than two new concepts per spoken minute.
- **Decision:** Enforce a private pre-route spine triage in `skills/storysmith/SKILL.md` and `skills/story-architecture/SKILL.md`: **one audience shift, one turning point, ~2 new concepts per spoken minute (5–6 max in a 3-minute talk), and at most one closing question or decision**. Pair the draft with a brief **What was left out & candidate split talks** sidecar so dropped threads stay visible and swappable in one line without inflating the primary talk.
- **Preserve:** Never turn triage into an intake questionnaire; recommend the highest-leverage spine first and acknowledge any deferred urgent human or safety concern in a single clause.

## 2. Modern Look Kit, Audience-to-Look Router & Blind Graphic Critic

- **Observation:** In blind-critic trials across unseen business, product, and technical decks, defaulting every talk to one dark keynote theme—or allowing corporate slide chrome (bullet lists, header banners, slide counters, dim micro-labels, rainbow quadrants)—consistently degraded legibility at contact-sheet scale and eroded room fit.
- **Decision:** Ship four offline, zero-CDN looks in `production/kit/look-kit.js` (`obsidian`, `editorial`, `swiss`, `studio`) governed by `production/kit/look-kit-spec.md` and audited by `production/kit/critic-graphic.md`:
  - Route the recommended look to the room and message rather than defaulting to one dark template.
  - Enforce the **Six Anti-Cliché Laws**: one visual thesis per frame, 1/3-scale legibility floor (`≥ 22px` mono metadata, `≥ 20px` SVG container padding), 60–30–10 palette restraint with **Cross-Frame Semantic Color Lock**, optical depth over drop-shadow boxes, anti-template layout cadence, and spoken-vs-visual lock.
  - Separate blind review rubrics: `critic-graphic.md` for non-character business/tech storyboards, `critic-board.md` / `critic.md` for 3D and character films.
- **Preserve:** Keep `look-kit.js` 100% offline with zero network fonts or CDN links; keep semantic color assignments locked across frames.

## 3. Pre-Render Coherence & Fact-Guard Linting

- **Observation:** Across an 8-defect coherence benchmark, silent cross-modal contradictions routinely slipped past manual review: spoken vs. visual numeric drift, cardinality mismatches (saying “one question” while drawing two cards), verbatim spoken sentences pasted onto slides, premature reveals that spoiled a later beat, and broken `lineAt()` animation triggers when a speaker selected an alternative `option`.
- **Decision:** Build a zero-dependency deterministic linter (`skills/story-architecture/scripts/check-coherence.mjs`) wired into `check.mjs --coherence` (with `--strict` and `--json` modes) so structural and cross-modal defects fail fast *before* expensive media rendering.
- **Preserve:** Keep `check.mjs` default behavior backwards-compatible and zero-dependency so `npm run test:stories` runs without `npm ci`.

## 4. Tiered Preflight Doctor & Unified Editable PPTX Delivery

- **Observation:** Contributors and presenters hit avoidable cold-start failures when optional media dependencies (Chrome, `ffmpeg`, `uv`, local Kokoro TTS) were partially installed, or when getting an editable slide deck required running the full video preview pipeline first.
- **Decision:**
  - Add a zero-dependency preflight probe (`scripts/storysmith-doctor.mjs`, `npm run doctor`) that reports concrete Tier 1–3 capability readiness with `--json` and `--require-tier` gating.
  - Add a direct look-aware 16:9 PowerPoint exporter (`delivery/deliver-pptx.mjs`, `npm run deliver:pptx`) that reads `story.json` plus `visuals.js` or `board.json`, applies a StorySmith look, captures settled keyframes, and writes editable slides with full Presenter View speaker notes.
- **Preserve:** Never require local TTS or video rendering just to validate a story, check environment readiness, or export an editable presenter deck.

## 5. Live Presentation Mode vs. Short Film Mode

- **Observation:** Comparing a 77-second continuous motion film against a 3-minute narrated slide-video confirmed that one hybrid format fails both rooms. Live speakers need calm, speaker-paced visuals that wait for human timing and Q&A; standalone async viewers disengage quickly from static slide chrome and unpaced narration.
- **Decision:** Formally split production into two modes across the skills, validator, audio pipeline, and renderer:
  - **Live Presentation Mode (3–10 min):** Speaker-paced visuals, editable `.pptx`, and Presenter View rehearsal notes (`rehearse.md`).
  - **Short Film Mode (60–90 s):** Enforced via `check.mjs --mode short-film` (`≤ 185` spoken words, deliberate silent breath `pause ≥ 0.8s` before a turn or close, zero slide-chrome tokens); narration synthesized first in `preview/voice.py` with backwards-compatible film-absolute `sentences` timestamps (`[{ text, start, end, duration }]`); sound scored in `production/kit/foley.py` with voice ducking (`duck=0.55–0.65`) and pre-reveal `m.hush()`; deterministic 1080p rendering via `production/kit/render-canvas.mjs` (`npm run render:canvas`) piping raw frames to `ffmpeg` (`-vf format=yuv420p -color_range tv -crf 20`, avoiding `yuvj420p` bloat and player incompatibilities) plus a Canvas-composited 12-frame blind-critic contact sheet that never depends on `ffmpeg` having `libfreetype`/`drawtext`.
- **Preserve:** Treat the blind-critic 12-frame contact sheet plus at least one repair round as mandatory before delivering a Short Film Mode master.

---

## 6. Fast Canvas Capture, Stem-Aware Foley & Cross-Artifact Core Contract (v2 Foundation)

- **Observation:** Capturing full-page PNG screenshots per frame in Playwright bottlenecked 60–90 second 1080p renders, long encodes triggered Node stream listener warnings on `ffmpeg` backpressure, and derivative artifacts (briefs, essays, show notes) lacked a shared deterministic check for numeric drift or dropped `sources[].limit` caveats.
- **Decision:**
  - Upgrade `production/kit/render-canvas.mjs` with `--capture fast` (`canvas.toBlob` JPEG Q98 piped into `ffmpeg` `image2pipe mjpeg`, achieving roughly a **22× renderer speedup** while preserving deterministic frame timing), single-listener `ffmpeg` stdin drain handling, `--sheets-only` pre-render critic gating, and `--aspect 16:9|9:16|1:1` presets forwarding `?aspect=` to the scene engine.
  - Extend `production/kit/foley.py` (`Mix.write`) to verify hits across combined non-voice stems (`hit_stems=('fx', 'mus')`) with optional stem-tagged cues while keeping legacy callers unchanged.
  - Export zero-dependency `extractCoreContract` and `checkArtifactContract` in `skills/story-architecture/scripts/check-coherence.mjs` to lock numeric/entity facts, `sources[].limit` caveats, and semantic color roles across every derivative room artifact.
- **Preserve:** Keep `--sheets-only` fast pre-render inspection available without encoding video, and keep `checkArtifactContract` strictly zero-dependency so `npm run test:stories` runs without `npm ci`.

## 7. Cinematic Data Choreography & Single-Source Data-Binding Guard

- **Observation:** Static data slides fail Short Film pacing, while hand-transcribed chart numbers and rounded percentages frequently drifted from the underlying dataset or mixed units (`ms` vs. `%`) across spoken lines and rendered visuals.
- **Decision:**
  - Ship an offline, zero-dependency Canvas2D data choreography kit (`production/kit/story-charts.js`) with five deterministic primitives (`morphBars`, `slopeShift`, `zoomOutlier`, `annotatedTimeline`, `counterfactualSplit`) styled across all four Look-Kit themes, enforcing a `>= 24px`/`28px` 1/3-scale legibility floor, explicit dual-band scale breaks, and Cross-Frame Semantic Color Lock.
  - Add a Single-Source Data-Binding Guard (`skills/story-architecture/scripts/check-data-binding.mjs`, wired as `check.mjs --data <data.json>`) that recomputes dataset rollups, checks unit-aware rounding tolerances, and passes a 6-case adversarial self-test.
- **Preserve:** Never allow rounded or unit-drifted claims to ship without passing `--data` binding; keep `story-charts.js` 100% offline and deterministic across non-monotonic frame scrubs.

## 8. Hybrid 3D Motion Stage & Camera Choreography Kit

- **Observation:** Pure 2D motion graphics can flatten spatial architecture stories, yet naive browser WebGL renders break headless frame capture (`preserveDrawingBuffer` cleared before readback), produce blurry 3D text, or drift visually from StorySmith's Look Kit.
- **Decision:** Add an offline ES module (`production/kit/stage-3d.js`, documented in `production/kit/look-3d.md`) that pairs Look-Kit-synced 3D lighting worlds (`obsidian`, `studio`, `editorial`, `swiss`) with deterministic camera rail primitives (`dolly`, `orbit`, `craneUp`, `rackFocusCut`, `evaluateCameraRail`), pure 3D-to-2D screen-space HUD projection (`projectToCanvas2D`, `clampCanvasAnchor`), and offscreen `preserveDrawingBuffer: true` WebGL-to-Canvas2D compositing compatible with `render-canvas.mjs --capture fast`.
- **Preserve:** Keep typography crisp on the Canvas2D HUD layer rather than baked into 3D textures, keep `preserveDrawingBuffer: true` mandatory for deterministic capture, and verify cutaways via `--sheets-only` before full MP4 encodes.

## 9. Multi-Voice Audio Cinema, Broadcast Audio-Only Cut & Local Rehearsal X-Ray

- **Observation:** Single-voice narration flattened multi-perspective stories, uncalibrated speaker clips jumped in perceived loudness, busy listeners often wanted a commuter-ready audio cut without waiting for Chrome video rendering, and presenters practicing aloud benefited from objective local acoustic feedback rather than graded transcripts.
- **Decision:**
  - Upgrade `preview/voice.py` with backwards-compatible multi-voice casting (`--list-voices`, per-beat `speaker`/`voice`/`speed` overrides) and `-18.5 dBFS` active-RMS clip matching.
  - Add `production/kit/score-presets.py` with four Look-Kit sonic themes (`obsidian`, `editorial`, `swiss`, `studio`), stem-aware foley cues, and `-16.0 LUFS` voice-ducked mastering.
  - Add a zero-Chrome **Broadcast Audio-Only Cut** CLI (`delivery/deliver-audio.mjs`, `npm run deliver:audio`) emitting 192 kbps stereo `.mp3`/`.m4a` with embedded `FFMETADATA1` chapters plus companion show-notes Markdown preserving every `sources[].limit` caveat.
  - Promote 100% local acoustic `rehearsal/xray.py` (`npm run rehearsal:xray`) with blind alignment, offline Look-Kit HTML reports, and a single non-graded coaching cue per take.
- **Preserve:** Keep rehearsal audio analysis strictly local and private (zero cloud upload), and keep `deliver-audio.mjs` completely free of Chrome/Playwright dependencies.

## 10. Multi-Room Transmutation ("One Spine, Five Rooms") & Progressive-Disclosure Red-Team

- **Observation:** Re-authoring the same argument separately for an executive brief, a live deck, a short motion film, an interactive essay, and an audio cut caused silent fact drift and routinely dropped source caveats (`sources[].limit`). Meanwhile, dumping four simulated adversarial personas unprompted during early story drafting overwhelmed speakers and tempted oral script bloat.
- **Decision:**
  - **Multi-Room Transmutation:** Add `delivery/deliver-brief.mjs` (`npm run deliver:brief`), `delivery/deliver-scrolly.mjs` (`npm run deliver:scrolly` with `window.renderFrame(t)` scrubbing and live `16:9`/`9:16` toggle), and `delivery/transmute.mjs` (`npm run transmute`) to compile one canonical `story.json` across five rooms—Executive Brief, Team Deck, Short Film `16:9`/`9:16`, Scrollytelling Essay, and Audio-Only Cut—with `--verify` running Layer 1's `checkArtifactContract` across generated text/HTML rooms to guarantee zero fact drift and zero dropped caveats.
  - **Progressive-Disclosure Adversarial Red-Team & Split-Channel Defense:** Add opt-in `skills/story-redteam/SKILL.md` and zero-dependency `field/redteam-report.mjs` (`npm run redteam`). Stay completely quiet during normal drafting; offer at most one opt-in line after a draft stabilizes. When invoked, lead with only the **top 2–3 surgical repairs** enforcing **Split-Channel Defense** (speak 1 headline guardrail aloud `<= 25` words to preserve oral concept economy, put gates/checklists on `beat.visual`, offload secondary defenses to the `<= 45`-word **Q&A Battle Card**, zero oral bloat `<= +8%` / `+30w`) and keep the full 4-persona Attention & Trust Heat-Map expandable on request.
- **Preserve:** Always tag red-team simulations `epistemicStatus: "simulated-hypothesis"`, keep `redteam.json` out of `story.json`, never treat simulated personas as real listener evidence (`field/README.md`), and preserve every `sources[].limit` caveat in every transmuted room.
