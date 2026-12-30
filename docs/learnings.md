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
