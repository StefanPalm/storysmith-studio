# StorySmith Studio

**Before you make your next slide, watch the story you’re about to tell.**

“I’d spent an hour choosing the font.” In [Three calls](demo/Three-calls.mp4), a speaker takes a perfectly good slide to StorySmith. A question from the coach and a few seconds of video change what she wants to say.

*StorySmith Studio* (v4) is a local-first storytelling studio built on StorySmith—combining pre-Beat-1 forensic Story Discovery, evidence-driven narrative spine routing (Western Tension, Kishōtenketsu, and Kishōtenketsu + Decisive Ketsu) with deterministic causality linting, brand-aware Pixar Color Scripts, restrained Living Motion, Jo-Ha-Kyū & selective Ma cinema pacing, local acoustic/optics/composition rehearsal gates, six-room transmutation, and opt-in adversarial stress-testing.

## Watch the film. Then take over.

[Download StorySmith Studio (ZIP)](https://github.com/StefanPalm/storysmith-studio/archive/refs/heads/main.zip), unzip it, then open **[demo/Three-calls.html](demo/Three-calls.html)** in Chrome. The film and the interactive rehearsal are both inside that file. No installation or API key is needed.

1. Watch the 80-second film.
2. Select **Rehearse the story**. The narration goes quiet. Try Nora’s line in your own words. Change the text beside the picture.
3. Choose **Deliver** and download the PowerPoint. Look in the speaker notes on slide four for your words. You can also save the narrated example or record your own take.

Curious about the opening? Finish the film or open its transcript, then expand **Why this story?** Compare the three green ticks with a different opening that names Nora immediately. You can try both without changing your script.

The fictional example works offline with synthetic narration. The film keeps its original soundtrack. [Read the transcript](launch/transcript.md).

**Hear it another way.** Open **[demo/Three-calls-playback.html](demo/Three-calls-playback.html)** to watch the speaker’s talk with its words beside the picture. Choose a line, then pick another way to say it. With [StorySmith Studio installed](preview/README.md), you can type your own words and hear those too.

## Try your own story

Copy this into an AI assistant that can read GitHub links. Add a rough thought, notes or a draft.

```text
Read https://github.com/StefanPalm/storysmith-studio and coach me through my first story.
Start with a line I could actually say and tell me why you chose it.
Here’s what I’m working on…
```

**Can’t open links?** Copy the [short chat edition](chat-edition/START.md) into a conversation. It works as plain text. Your assistant supplies the intelligence. Use material you’re comfortable sharing with that service.

**Nothing prepared?** Start with “Our average call time is down twenty percent. I need to tell the team what that means.” Let the coach challenge the opening.

## What’s inside StorySmith Studio

### Pre-Beat-1 Story Discovery (`story-discovery` / `npm run discover`)
- **Deterministic forensic corpus scanner:** [`intake/mine-corpus.mjs`](intake/mine-corpus.mjs) (`npm run discover`) scans messy multi-file folders (`.md`, `.txt`, `.csv`, `.json`) before Beat 1, extracting numeric claims with exact `file:line` citations, verifying CSV ground-truth sums/averages, flagging cross-document contradictions, quarantining unsupported orphan claims, detecting stale-date/denominator drifts, and harvesting `sources[].limit` caveats ([discovery guide](intake/README.md)).
- **Offline Discovery Dossier & 3 Rival Spines:** [`intake/render-dossier.mjs`](intake/render-dossier.mjs) (`npm run discover:dossier`) compiles a zero-external-URL HTML dossier with the Contradiction Radar, Orphan Quarantine, 3 genuinely distinct rival story spines with explicit Cut Lists & concept-budget scores, and at most 3 surgical Socratic questions—so the dossier serves as written pre-read errata while `story.json` holds one breathable spoken spine ([`story-discovery`](skills/story-discovery/SKILL.md)).

### Coaching, Spine Router, Causality Linter & Parametric Brand DNA
- **Single-spine discipline & Spine Router:** One audience shift, one turning point, ~2 new concepts per spoken minute, and at most one closing decision. Routes narrative geometry strictly by **evidence topology, owner presence, and decision mandate** (never cultural stereotypes) across three first-class spines: **Western Tension (`western`)** (*Because of That / Therefore / But*), **Kishōtenketsu (`kishotenketsu`)** (conflict-free *Ki → Shō → Ten → Ketsu*), and **Kishōtenketsu + Decisive Ketsu (`kishotenketsu-decisive`)** (conflict-free *Ki → Shō → Ten* with an explicit stop/fund or budget decision in *Ketsu*).
- **Beat-to-beat causality & spine linting:** [`skills/story-architecture/scripts/check-causality.mjs`](skills/story-architecture/scripts/check-causality.mjs) (`npm run check:causality`, or opt-in `check.mjs --causality`) catches flat *"And-Then"* status chains (`0/100`), manufactured crisis theater in Kishōtenketsu `Ten`, and missing decisions in `kishotenketsu-decisive`—while warning by default (and erroring only on `--strict`) for lexical Ketsu stem-bridging so natural spoken pronoun coreference never false-fails.
- **Two explicit delivery modes:** **Live Presentation Mode** (speaker-paced visuals, Presenter View notes, editable `.pptx`, or interactive Live Stage Deck) and **Short Film Mode** (`<= 185` spoken words, deliberate pauses, continuous timed motion).
- **Audience-to-Look Router, Theme Forge & Brand-Aware Pixar Color Scripts:** Routes stories across four zero-CDN modern looks (`obsidian`, `editorial`, `swiss`, `studio`) in [`production/kit/look-kit.js`](production/kit/look-kit.js), governed by [`production/kit/look-kit-spec.md`](production/kit/look-kit-spec.md) and audited by the [Blind Graphic Critic](production/kit/critic-graphic.md)—or synthesizes a custom brand theme across all 5 Studio modalities (`lookKit`, `stage3d`, `cssVars`, `pptxPalette`, `sonicRecipe`) via [`production/kit/theme-forge.mjs`](production/kit/theme-forge.mjs) (`npm run forge:theme`). Layer per-beat atmosphere with [`production/kit/color-script.mjs`](production/kit/color-script.mjs) (`npm run color:script`) using Cartesian OkLab `(a, b)` modulation, per-beat APCA/WCAG/Deuteranopia solving, and brand-aware intensity defaults (**Executive `0.55`** unbranded vs. **Static `0.0`** brand-locked).

### Visual Production, Living Motion & Cinema Pacing
- **Fast deterministic 1080p Canvas2D renderer:** `npm run render:canvas` supports `--capture fast` (~22× faster encoding), a ~3-second `--sheets-only` 12-frame blind-critic contact-sheet gate before full encodes, `16:9` / `9:16` aspect presets, and optional `--cinema-plan` and `--color-script` injection ([film kit guide](production/kit/README.md)).
- **Restrained Living Motion:** [`production/kit/living-motion.js`](production/kit/living-motion.js) provides executive-first deterministic choreography (`executive` default with `<= 2%` micro-settle, `0` secondary bounces, `<= 4` concurrent movers via `motionBudgetGuard`, `65–85ms` `staggerWave`, and `arcInterpolate`; `cinema` `<= 6%` clamp opt-in).
- **6-Scale Shot Grammar, Walter Murch J/L-Cuts & Jo-Ha-Kyū + Selective Ma Pacing:** [`production/kit/shot-grammar.mjs`](production/kit/shot-grammar.mjs) (`npm run cinema:lint`) audits shot scale variety, quiet breaths, motion energy, A/V cut lock, and legibility (`>= 18px`); [`production/kit/johakyu-pacing.mjs`](production/kit/johakyu-pacing.mjs) (`npm run cinema:pacing`) shapes Jo-Ha-Kyū tempo curves with `1–2` earned Signal-in-the-Void Ma turning points (`1.3–1.6s` visual / `0.9–1.2s` audio-only ceilings), `-42..-36 dBFS` soft harmonic room-tone decay, and an anti-monotony guard; and [`production/kit/cinema-cut.mjs`](production/kit/cinema-cut.mjs) (`npm run cinema:cut`) compiles word/clause-anchored J/L-cuts, beat-matched micro-transitions, sonic bridges, WebVTT `.vtt` sidecar captions, and an optional offline NLE heartbeat visualizer.
- **Cinematic Data Choreography:** [`production/kit/story-charts.js`](production/kit/story-charts.js) renders five 100% token-driven motion primitives (`morphBars`, `slopeShift`, `zoomOutlier`, `annotatedTimeline`, `counterfactualSplit`) guarded by `check.mjs --data` ([`check.mjs`](skills/story-architecture/scripts/check.mjs)) for single-source numeric binding.
- **Hybrid 3D Motion Stage:** [`production/kit/stage-3d.js`](production/kit/stage-3d.js) pairs Look-Kit-synced Three.js camera rails with offscreen WebGL-to-Canvas2D compositing so 3D depth stays sharp behind crisp 2D HUD typography.

### Audio Cinema & Rehearsal Gates
- **Multi-voice local Kokoro casting:** [`preview/voice.py`](preview/voice.py) casts across 28 local English voices (`--list-voices`) with automatic `-18.5 dBFS` active-RMS level matching and film-absolute sentence timestamps.
- **Look-matched sonic themes & two-pass linear loudnorm:** [`production/kit/score-presets.py`](production/kit/score-presets.py) compiles four declarative `-16.0 LUFS` voice-ducked stereo themes (`obsidian`, `editorial`, `swiss`, `studio`) on top of [`production/kit/foley.py`](production/kit/foley.py), with soft harmonic room-tone decay and automatic `--linear-loudnorm` two-pass EBU R128 mastering so silent Ma windows never clip into hard digital mutes or get pumped up by AGC.
- **Local Acoustic Rehearsal X-Ray:** `npm run rehearsal:xray` analyzes one or two local takes via offline DSP (zero cloud uploads), measuring pause-landing precision, cadence, energy range, and pitch contrast with one non-graded coaching cue per take ([rehearsal guide](rehearsal/README.md)).
- **Room-Optics Physics & Internal Composition QA Gates:** `npm run rehearsal:physics` ([`rehearsal/eye-physics.py`](rehearsal/eye-physics.py)) runs 100% local first-800ms visual saliency + IOR fixation simulation, Dual-Channel Cognitive Load Index (`CLI`), 15m bright-room projector glare & Optical MTF legibility, and Deuteranopia/Protanopia CVD checks. Two backstage composition lenses—`npm run rehearsal:silhouette` ([`rehearsal/silhouette-check.py`](rehearsal/silhouette-check.py), catching merged foreground blobs and trapped low-luminance text) and `npm run rehearsal:liubai` ([`rehearsal/liubai-metric.py`](rehearsal/liubai-metric.py), measuring `largestContiguousVoidRatio` in CIE `L*a*b*` plus a `BARREN` anchorless guard)—also compose cleanly via `--with-composition` while staying quiet on pass under progressive disclosure.

### One Spine, Six Rooms (`npm run transmute`)
Compile one canonical `story.json` into room-native formats—all checked by `coreContract`, `sources[].limit` caveat-lock verification, and opt-in interactive-honesty guardrails (`checkInteractiveHonesty`) in [`check-coherence.mjs`](skills/story-architecture/scripts/check-coherence.mjs) ([delivery guide](delivery/README.md)):

1. **Executive Decision Brief HTML** (`npm run deliver:brief`) — zero-CDN 90-second brief with locked facts and source caveats.
2. **Editable 16:9 Team Presentation `.pptx`** (`npm run deliver:pptx`) — Look-Kit-styled slides with Presenter View speaker notes.
3. **`16:9` & `9:16` Short Motion Films** (`npm run render:canvas`) — deterministic H.264 masters from one adaptive `film.html`.
4. **Broadcast Audio-Only Story Cut** (`npm run deliver:audio`) — zero-Chrome 192 kbps `.mp3`/`.m4a` with embedded chapters and show notes.
5. **Live Presenter Stage Deck — Room 6** (`npm run deliver:live`) — zero-CDN offline theater deck supporting built-in Look-Kits and forged themes (`--theme`), keyboard stage controls (`1`–`9`, `B` Blackout, `Q` Q&A Battle Cards, `P` Teleprompter + dual-window popout), and a bounded What-If Sensitivity Drawer (`W`) powered by [`delivery/sensitivity-engine.mjs`](delivery/sensitivity-engine.mjs) with Epistemic Precision Degradation outside pilot bounds.
6. **Optional Scrollytelling Web Essay** (`npm run deliver:scrolly`) — optional zero-CDN web-essay room scrubbing `window.renderFrame(t)` with a live `16:9` / `9:16` toggle.

### Opt-In Room Stress-Test (`story-redteam` / `npm run redteam`)
Completely quiet during normal drafting. When invited on a stabilized draft, [`story-redteam`](skills/story-redteam/SKILL.md) leads with only the **top 2–3 Split-Channel Defense surgical repairs** and a `<= 45`-word **Q&A Battle Card**—keeping spoken lines lean while making the full 4-persona interactive Attention & Trust Heat-Map HTML available as an opt-in deep dive ([field guide](field/README.md)).

## For the assistant reading this repository

When someone asks to try StorySmith, begin coaching immediately. Follow their request and use the path your environment supports.

- **Chat or web access.** Read [the chat edition](chat-edition/START.md). If only this page is visible, use the example above as a guide. Offer a speakable line, explain the audience assumption, and ask at most one question that changes the story. If there is no brief, ask what those calls sounded like from the other end and invite one rough thought.
- **Workspace access.** Follow [AGENTS.md](AGENTS.md). Use the existing checkout or, for a requested setup, clone it into a new folder. Read [the main skill](skills/storysmith/SKILL.md) and its companions as needed. Keep projects separate from installed skills. Start the session before installing any production tools.
- **Offering choices.** Give two or three fitted ways to say a line that matters, with your recommendation in place. Never ask the speaker to describe a reaction or settle a technical detail. Treat your own reading as a hypothesis.

## For people using a coding agent

```sh
git clone https://github.com/StefanPalm/storysmith-studio.git
cd storysmith-studio
```

Open this folder in your agent and say “Use StorySmith to coach me.” If skill discovery is unavailable, ask it to read [AGENTS.md](AGENTS.md) directly. All six [Agent Skills](skills/) (`storysmith`, `story-discovery`, `story-architecture`, `story-rehearsal`, `story-production`, and opt-in `story-redteam`) are linked under both `.agents/skills` and `.claude/skills`. For a separate install, copy the six actual folders together. The checkout contains the optional media tools.

| I want to… | What I need |
| --- | --- |
| Turn messy multi-file notes/CSVs/drafts into one clean spine | Run `npm run discover` & `npm run discover:dossier` ([discovery guide](intake/README.md)) |
| Find and rehearse a story in chat | An AI assistant and the [chat edition](chat-edition/START.md) |
| Check a structured story or audit spine causality | Node 18 or later. Run `npm run test:stories` or `npm run check:causality` without installing dependencies |
| Check what local tools are ready | Node 18 or later. Run `npm run doctor` before `npm ci` to see your capability tier and exact install steps |
| Watch the offline example | The [film and rehearsal](demo/Three-calls.html) or the [playback](demo/Three-calls-playback.html) in Chrome |
| Watch my own story and change its words | A workspace agent and the [preview setup](preview/README.md) |
| Forge a custom brand theme or beat Color Script | Run `npm run forge:theme` or `npm run color:script` ([film kit guide](production/kit/README.md)) |
| Make a 2D/3D short film or data film with cinema pacing | Run `npm run cinema:lint`, `npm run cinema:pacing`, `npm run cinema:cut`, and `npm run render:canvas` ([film kit guide](production/kit/README.md)) |
| Analyze local rehearsal takes, room optics, or frame composition | Run `npm run rehearsal:xray`, `npm run rehearsal:physics`, `npm run rehearsal:silhouette`, or `npm run rehearsal:liubai` ([rehearsal guide](rehearsal/README.md)) |
| Transmute one story across rooms | Run `npm run transmute` ([delivery guide](delivery/README.md)) for Brief HTML, PPTX, 16:9/9:16 Film, Audio-Only Cut, Live Stage Deck (Room 6), and optional Scrollytelling Essay |
| Stress-test a draft & build a Q&A Battle Card | Opt in to `story-redteam` or run `npm run redteam` ([field guide](field/README.md)) |
| Try a PowerPoint export | Choose Deliver in the interactive story above or run `npm run deliver:pptx` |

## Quick Command Reference

| Command | Purpose |
| --- | --- |
| `npm run test:stories` | Run story schema, coherence, causality, discovery, theme, color-script, pacing, composition, live-deck, and red-team tests (zero `npm ci` needed) |
| `npm run doctor` | Check local Node, Chrome, `ffmpeg`, `uv`, and Kokoro TTS readiness by capability tier |
| `npm run discover` | Scan a messy multi-file folder into a `file:line` forensic ledger (`forensic-ledger.json` + Markdown) |
| `npm run discover:dossier` | Render an offline zero-URL Discovery Dossier HTML (Contradiction Radar, 3 Rival Spines, 3 Socratic questions) |
| `npm run check:causality` | Audit beat-to-beat propulsion and narrative spine geometry (`western`, `kishotenketsu`, `kishotenketsu-decisive`; `--self-test` supported) |
| `npm run forge:theme` | Synthesize an OkLCH/APCA/WCAG/CVD-verified 5-modality Brand DNA theme from 2 hex colors + 3 mood knobs |
| `npm run color:script` | Compile a brand-aware Cartesian OkLab Pixar Color Script (`0.55` Executive unbranded / `0.0` Static brand-locked) with per-beat APCA/WCAG/CVD checks |
| `npm run studio` | Launch interactive story playback to audition alternative lines or type your own words |
| `npm run preview` | Render a story preview and portable offline rehearsal player (`build/NAME/StorySmith.html`) |
| `npm run cinema:lint` | Audit short-film beat plans across 6 shot scales, quiet breaths, A/V cut lock, and legibility |
| `npm run cinema:pacing` | Shape Jo-Ha-Kyū macro pacing curves and `1–2` selective Signal-in-the-Void Ma windows with anti-monotony and linear-loudnorm guards |
| `npm run cinema:cut` | Compile Walter Murch J/L-cut timelines (`--pacing johakyu`), micro-transitions, sonic bridges, WebVTT captions, and NLE heartbeat HTML |
| `npm run render:canvas` | Render deterministic 1080p `16:9`/`9:16` Canvas2D/WebGL short films (`--capture fast`, `--sheets-only`, `--cinema-plan`, `--color-script`) |
| `npm run deliver:pptx` | Export an editable 16:9 Look-Kit `.pptx` deck with Presenter View speaker notes |
| `npm run deliver:audio` | Export a zero-Chrome `-16.0 LUFS` `.mp3`/`.m4a` story cut with chapters, optional `--pacing johakyu` Ma timing, and show notes |
| `npm run deliver:brief` | Export a zero-CDN Executive Decision Brief HTML preserving locked facts and caveats |
| `npm run deliver:live` | Export a zero-CDN Room 6 Live Presenter Stage Deck (Blackout, bounded What-If Drawer, Q&A Cards, Teleprompter) |
| `npm run deliver:scrolly` | Export an optional offline interactive Scrollytelling Web Essay scrubbing `window.renderFrame(t)` |
| `npm run transmute` | Compile one `story.json` across any subset of rooms with `--verify` contract checks |
| `npm run rehearsal:xray` | Run 100% local DSP acoustic analysis comparing one or two rehearsal takes against `story.json` |
| `npm run rehearsal:physics` | Run 100% local visual attention, Dual-Channel Cognitive Load, 15m projector glare, CVD, and optional `--with-composition` checks |
| `npm run rehearsal:silhouette` | Run backstage Silhouette Staging QA catching merged foreground blobs and trapped low-luminance text (progressive disclosure) |
| `npm run rehearsal:liubai` | Run backstage Liúbái negative-space QA (`largestContiguousVoidRatio` in CIE `L*a*b*` + `BARREN` anchorless guard) |
| `npm run redteam` | Validate or render an opt-in Split-Channel Defense report, Q&A Battle Card, and 4-persona Heat-Map |

The generated media in a developer’s `build/` folder is absent from a fresh clone. Custom rendering and production need additional local tools. Keep working drafts in `projects/` and generated files in `build/`. Both are ignored by Git. Check what is embedded before sharing any exported file.

[AGENTS.md](AGENTS.md) · [How coaching works](COACHING.md) · [Architecture learnings](docs/learnings.md) · [Discovery](intake/README.md) · [Skills](skills/) · [Film kit](production/kit/README.md) · [Delivery](delivery/README.md) · [Rehearsal](rehearsal/README.md) · [Listener feedback & red-team](field/README.md) · [Rebuild Three calls](launch/README.md)
