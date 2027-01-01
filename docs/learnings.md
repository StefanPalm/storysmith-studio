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

---

## 11. Cognitive Load, Attention Physics & Room-Optics Gate (v3 — Lab 11)

- **Observation:** Static slides and short-film keyframes that looked sharp on a bright laptop screen routinely failed in a 15-meter conference room—either because competing visual cards hijacked first-800ms fixations, dense on-screen copy collided with concurrent speech (split-attention overload), projector ambient glare washed out low-contrast text, or chart series collapsed under Deuteranopia/Protanopia.
- **Decision:** Ship a 100% local Python vision-science and room-optics simulator (`rehearsal/eye-physics.py`, `npm run rehearsal:physics`) requiring zero cloud APIs:
  - Computes Hou & Zhang Spectral Residual + Itti-Koch multi-scale luminance/color-opponent/edge saliency with Gaussian Inhibition-of-Return (IOR) Top-3 fixations (`~180ms`, `~460ms`, `~740ms`), `focal_hit_rank`, and `focal_dominance_margin` to catch equal-box ties and secondary-card hijacks.
  - Audits Dual-Channel Split-Attention / Cognitive Load Index (`CLI 0–100`), 15m bright-room projector veiling glare + Optical MTF stroke survival (`projected WCAG >= 2.2:1`, `>= 22px` font floor), and Vienot/Brettel (1999) Deuteranopia/Protanopia dichromacy (`ΔE >= 18` across chart series).
  - Enforces **progressive disclosure** by default: quiet one-line pass when every beat clears, surfacing only failing beats and targeted repairs when a gate trips, with optional `--json` machine output and an offline zero-CDN `--atlas` HTML visual inspector.
- **Preserve:** Keep `eye-physics.py` strictly local and non-blocking until visual frames exist; never gate early text coaching on room-optics simulations.

## 12. Documentary Cinema Cut, 6-Scale Shot Grammar & Two-Pass Linear Loudnorm (v3 — Lab 12)

- **Observation:** Even well-illustrated short films felt mechanical when audio and visual cuts landed on a rigid `0 ms` lock, when consecutive beats repeated identical card layouts without quiet breaths, or when single-pass dynamic compression pumped silence during intentional pre-reveal pauses.
- **Decision:** Promote a documentary editing engine across `production/kit/`:
  - Add zero-dependency `production/kit/shot-grammar.mjs` (`npm run cinema:lint`) auditing beat plans against 6 cinema shot scales (`MACRO_WORLD`, `HERO_STAT`, `DATA_PROOF`, `HUMAN_ARTIFACT`, `TENSION_CONTRAST`, `QUIET_BREATH`), catching scale monotony, missing `QUIET_BREATH` troughs, flat motion energy, `0 ms` A/V cut locks, uniform transitions, and `< 18px` micro-label legibility violations, returning a 0–100 health score and Pacing Heartbeat series.
  - Add zero-dependency `production/kit/cinema-cut.mjs` (`npm run cinema:cut`) compiling Walter Murch J/L-cut timelines snapped to word/clause anchors, beat-matched micro-transitions (`clean_cut`, `camera_push_through`, `darkness_breath`, `match_dissolve`), sonic bridges compatible with `score-presets.py`, automatic WebVTT (`.vtt`) sidecar captions, and an optional offline zero-URL `--heartbeat` NLE HTML visualizer.
  - Wire optional `--cinema-plan` / `--timeline` (`window.__CINEMA_TIMELINE__`) injection into `production/kit/render-canvas.mjs` without altering `--capture fast`, `--sheets-only`, or `--aspect`, and upgrade `production/kit/foley.py` with optional **two-pass linear EBU R128 loudnorm** (`--linear-loudnorm`, `LRA=7`, `-16 LUFS`, `-1.5 dBTP`) so intentional quiet breaths stay dynamically intact.
- **Preserve:** Keep `cinema-cut.mjs` and `shot-grammar.mjs` zero-dependency and backwards-compatible with existing static `timing.json` workflows.

## 13. Live Presenter Stage Deck (Room 6), Bounded What-If Sensitivity & Epistemic Honesty Guardrails (v3 — Lab 13)

- **Observation:** Live executive rooms rarely accept a static deck when numbers are challenged during Q&A, yet ad-hoc spreadsheet tweaks break narrative pacing and let speakers slide parameters far outside verified pilot bounds without signaling that the output is now an unverified extrapolation.
- **Decision:** Add **Room 6 — Live Presenter Stage Deck** (`delivery/deliver-live.mjs`, `npm run deliver:live`) backed by a zero-dependency deterministic sensitivity engine (`delivery/sensitivity-engine.mjs`) and wired into `delivery/transmute.mjs` ("One Spine, Six Rooms", keeping `deliver:scrolly` as an optional web-essay room):
  - Emits an offline, zero-CDN presenter HTML stage supporting all 4 built-in Look-Kits plus Layer 1 forged themes (`--theme`), theater controls (`1`–`9`, `←`/`→`, `B` Blackout, `W` What-If Sensitivity Drawer, `Q` Q&A Battle Cards, `P` Teleprompter & Pace HUD with dual-window popout), and full `coreContract` caveat preservation.
  - Enforces **Epistemic Precision Degradation** in `sensitivity-engine.mjs`: levers inside verified `sources[].limit` bounds show `Verified Baseline` or `In-Bounds Modeled`; dragging past pilot bounds automatically degrades precision, switches status to `Extrapolated — Outside Pilot Bounds`, fires configured kill-switch alerts, and offers one-click `Reset to Verified`.
  - Adds opt-in interactive-honesty checks (`checkInteractiveHonesty`: `preset-qa-drift`, `model-bounds-vs-sources`, `kill-switch-parity`) to `skills/story-architecture/scripts/check-coherence.mjs`.
- **Preserve:** Never allow an interactive stage preset to contradict a Q&A Battle Card or present out-of-bounds slider extrapolations with fake verified precision.

## 14. Pre-Beat-1 Story Discovery Engine & Blind-A/B Spoken Provenance Rules (v3 — Lab 14)

- **Observation:** In controlled blind A/B tests on a synthetic 8-file messy enterprise corpus, skipping pre-Beat-1 discovery caused even a frontier LLM to write a kitchen-sink summary giving every file a cameo beat—failing `check.mjs --coherence --strict` (11 metrics in one beat) and scoring `3.8/10` on single-spine focus (`6.8/10` overall). Running deterministic forensic scanning plus 3-spine discovery raised overall blind scores to `8.2/10` (`+1.4`) and single-spine focus to `8.6/10` (`+4.8`), while exposing three subtle over-pruning pitfalls when moving from ledger to spoken script.
- **Decision:** Promote Story Discovery as a core pre-Beat-1 front door (`intake/mine-corpus.mjs` via `npm run discover`, `intake/render-dossier.mjs` via `npm run discover:dossier`, and `skills/story-discovery/SKILL.md`):
  - Run zero-dependency deterministic scanning first over `.md`, `.txt`, `.csv`, and `.json` folders to extract exact `file:line` numeric claims, verify CSV ground truth (catching segment cherry-picking and ground-truth clashes), flag cross-document contradictions, quarantine unsupported orphan claims, detect stale-date/denominator drifts, and harvest `sources[].limit` caveats.
  - Pitch 3 genuinely distinct rival story spines with explicit **Cut Lists** and concept-budget scores plus at most **3 surgical Socratic questions** in an offline zero-URL Discovery Dossier HTML.
  - Bake three blind-A/B editorial guardrails into `story-discovery` and `story-architecture`: (1) use `discovery-dossier.html` as the permanent written pre-read errata while `story.json` holds one breathable spoken spine; (2) scope `coreContract.caveats` strictly to the chosen spine's active sources; and (3) require a **3–5 word spoken scope clause** whenever a beat retires a contradicted headline number.
- **Preserve:** Keep `story-discovery` progressive-disclosure (trigger on `>= 3` raw files or conflicting dumps; skip for single-thesis briefs) and zero-dependency so `npm run discover -- --self-test` works before `npm ci`.

## 15. Parametric Brand DNA Theme Forge & 100% Token-Driven Visuals (v3 — Lab 15)

- **Observation:** Hardcoding `look.id ===` theme branches and ad-hoc light-mode overrides inside chart renderers broke whenever teams needed custom corporate brand palettes, and naive hex swaps routinely violated perceptual contrast or Deuteranopia chart legibility.
- **Decision:** Add a zero-dependency **Parametric Brand DNA & Multi-Modal Theme Forge** (`production/kit/theme-forge.mjs`, `npm run forge:theme`) and refactor `production/kit/look-kit.js` (`registerLook`/`resolveLook`) and `production/kit/story-charts.js` to be 100% token-driven:
  - Synthesizes all 5 Studio modalities (`lookKit`, `stage3d`, `cssVars`, `pptxPalette`, `sonicRecipe`) from 2 brand hex colors and 3 mood knobs (`surface: light|dark`, `tone: technical|editorial|warm|bold`, `density: airy|structured`).
  - Mathematically verifies contrast and color-vision safety in OkLCH against APCA (`SAPC 0.0.98G-4g`), WCAG 2.1, and Machado (2009) Deuteranopia separation, guarded by a 5-case hostile-color `--stress-test` suite.
- **Preserve:** Keep all 4 built-in Look-Kits (`obsidian`, `editorial`, `swiss`, `studio`) intact and backwards-compatible, and prohibit `look.id ===` visual-logic branching in chart and delivery renderers so forged themes work seamlessly across charts, films, decks, and Room 6 Live Stage Decks.

---

## 16. Brand-Aware Pixar Color Scripts & Per-Beat Perceptual Contrast (v4 — Lab 16)

- **Observation:** Static palettes flattened emotional progression across a 60–90s film, yet naive HSL or polar-hue beat shifts drifted corporate brand colors off-spec, muddy-shifted midpoints, or silently broke APCA/WCAG contrast and Deuteranopia separation on crisis beats.
- **Decision:** Promote a zero-dependency **Pixar Color Script engine** (`production/kit/color-script.mjs`, `npm run color:script`) wired optionally into `look-kit.js`, `theme-forge.mjs`, and `render-canvas.mjs`:
  - Interpolates beat atmosphere in **Cartesian OkLab `(a, b)`** rather than polar hue so transitions stay perceptually smooth and never cross unintended mud zones.
  - Solves per-beat **APCA, WCAG 2.1, and Deuteranopia** legibility on every generated state and enforces `>= 60°` hue separation between crimson-crisis tension and daylight-resolution beats.
  - Applies **brand-aware intensity defaults**: **Executive (`0.55`)** for unbranded stories and **Static (`0.0`)** when corporate brand-locked so rigid brand palettes never silently drift.
- **Preserve:** Never shift a brand-locked palette away from `0.0` unless explicitly opted in, and never bypass per-beat APCA/WCAG/Deuteranopia verification.

## 17. Internal Silhouette Staging QA Gate & Restrained Living Motion (v4 — Lab 17)

- **Observation:** Exposing raw black-and-white silhouette diagnostics directly to presenters added cognitive clutter, while cartoon-style squash-and-stretch or bouncy spring easing undercut credibility in executive rooms.
- **Decision:**
  - Add an **internal Silhouette Staging QA gate** (`rehearsal/silhouette-check.py`, `npm run rehearsal:silhouette`) hidden from end-users by default under progressive disclosure (concise summary + JSON by default; B&W silhouette plates/atlas only on explicit request). Uses 2.5% perimeter-ring ground detection, `rx=2, ry=1` kerning coalescing, merged/overlapping foreground blob detection, and trapped low-luminance text detection inside saturated fills.
  - Ship a **restrained Living Motion kit** (`production/kit/living-motion.js`) defaulting to the **`executive`** preset (`<= 2%` micro-settle overshoot, **`0` secondary bounces**, `<= 4` concurrent movers enforced by `motionBudgetGuard`, `65–85ms` `staggerWave`, and `arcInterpolate`), keeping `cinema` (`<= 6%` clamp) strictly opt-in.
- **Preserve:** Keep silhouette plates backstage by default so presenters see actionable fixes rather than raw diagnostic art, and keep `executive` (`0` bounces) as the default motion preset.

## 18. Kishōtenketsu Spines, Evidence-Driven Spine Router & Causality Linter (v4 — Lab 18)

- **Observation:** Flat chronological *"And-Then"* status decks passed structural and cross-modal coherence (`check.mjs --coherence --strict`) with zero errors while leaving rooms disengaged (`0/100` propulsion). Meanwhile, defaulting every talk to Western conflict/crisis framing actively backfired in blind room trials when current system owners sat at the table—dropping Psychological Safety to `3/10`—whereas pure exploratory Kishōtenketsu lost on Actionability (`7/10` vs. `9/10`) in an urgent CFO turnaround room.
- **Decision:** Promote **Kishōtenketsu** and a zero-dependency **Causality & Spine Linter** (`skills/story-architecture/scripts/check-causality.mjs`, `npm run check:causality`, and opt-in `check.mjs --causality`) across three first-class spines routed strictly by **evidence topology, owner presence, and decision mandate** (never cultural stereotypes):
  - **`western`:** Pixar's *"Because of That / Therefore / But"* causal chain for acute turnarounds, breaches, or competing-resource conflicts; blocks flat *"And-Then"* status chains.
  - **`kishotenketsu`:** Classical conflict-free 4-act arc (**Ki** establish world → **Shō** deepen earnest craft without blame → **Ten** genuine orthogonal perspective shift / juxtaposition, zero fake crisis → **Ketsu** synthesis bridging Ki + Ten) for research discoveries, behavioral surprises, architecture shifts, and blameless postmortems with system owners in the room.
  - **`kishotenketsu-decisive`:** The Lab 18 executive hybrid (**Kishōtenketsu + Decisive Ketsu**) for funding/steering rooms—preserves high-trust conflict-free reframing across `Ki → Shō → Ten` while requiring an explicit stop/fund, budget, or actionable decision ask in `Ketsu`.
  - **Pronoun Coreference Guardrail:** Lexical Ketsu stem-bridging **warns by default** and **errors only on `--strict`** so natural spoken pronoun coreference (as in *Three calls*) never triggers false-positive failures.
- **Preserve:** Keep `spineMode` and `beat.phase` optional and additive, keep `--causality` opt-in on `check.mjs` so existing v1–v3 invocations remain 100% backwards-compatible, and never route spines using cultural or regional stereotypes.

## 19. Internal Liúbái Composition Gate, Jo-Ha-Kyū Macro Pacing & Selective Signal-in-the-Void Ma (v4 — Lab 19)

- **Observation:** Simple pixel-ratio whitespace checks couldn't distinguish calm, unified negative space from fragmented boxed-card layouts—or from empty anchorless slides—while scattering long silent pauses after every beat broke narrative momentum and let dynamic audio compression pump silence into audible noise cliffs.
- **Decision:**
  - Add an **internal Liúbái composition gate** (`rehearsal/liubai-metric.py`, `npm run rehearsal:liubai`, wired optionally via `rehearsal/eye-physics.py --with-composition`) measuring `largestContiguousVoidRatio` in CIE `L*a*b*` to separate unified breathing space from boxed-card clutter, paired with a **`BARREN`** anchorless-frame guard.
  - Promote **Jo-Ha-Kyū macro pacing** and **selective Signal-in-the-Void Ma** (`production/kit/johakyu-pacing.mjs`, `npm run cinema:pacing`, wired optionally into `cinema-cut.mjs --pacing johakyu` and `deliver-audio.mjs --pacing johakyu`) plus Ma window processing in `production/kit/foley.py`:
    - Calibrates narration around StorySmith's calm Kokoro narrator band (**`0.78–0.88`** across `Jo 0.78–0.82`, `Ha 0.83–0.88`, `Kyū 0.78–0.83`, never `> 0.90` by default) with natural sentence-gap floors (`>= 0.26s`), non-zero inter-beat pauses (`>= 0.35s`), deceleration on `role: "breath"` / `"quiet"` / `"dialogue"` / `"pivot"` beats, and a `--strict` rushed-narration guardrail (`speed > 0.92`, `gap < 0.22s`, or measured WPM `> 165`).
    - Budgets only **`1–2` earned turning-point Ma windows** per piece and enforces an **anti-monotony guard** flagging `>= 3` consecutive identical spatial templates, density tiers, or pacing patterns.
    - Enforces medium-specific Ma ceilings (**`1.3–1.6s`** with living micro-drift for visual films; **`0.9–1.2s`** for audio-only cuts), a **`-42..-36 dBFS`** soft harmonic room-tone decay floor (preventing hard digital mute cliffs), and automatic **`--linear-loudnorm`** enforcement whenever Ma windows are active.
- **Preserve:** Keep Liúbái and Silhouette gates backstage under progressive disclosure, never turn Ma into a pause on every beat, and never allow digital-zero mute cliffs or single-pass dynamic AGC on Ma masters.
