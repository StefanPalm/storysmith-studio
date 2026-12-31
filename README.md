# StorySmith Studio

**Before you make your next slide, watch the story you’re about to tell.**

“I’d spent an hour choosing the font.” In [Three calls](demo/Three-calls.mp4), a speaker takes a perfectly good slide to StorySmith. A question from the coach and a few seconds of video change what she wants to say.

*StorySmith Studio* is a private studio workspace built on StorySmith—pairing spoken-story coaching with a local-first visual production, audio cinema, acoustic rehearsal, multi-room delivery, and opt-in stress-testing suite.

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

### Coaching & Spine Triage
- **Single-spine discipline:** One audience shift, one turning point, ~2 new concepts per spoken minute, and at most one closing decision—with dropped threads captured cleanly instead of bloating the talk.
- **Two explicit delivery modes:** **Live Presentation Mode** (speaker-paced visuals, Presenter View notes, editable `.pptx`) and **Short Film Mode** (`<= 185` spoken words, deliberate pauses, continuous timed motion).
- **Audience-to-Look Router:** Routes every story to one of four zero-CDN modern looks (`obsidian`, `editorial`, `swiss`, `studio`) in [`production/kit/look-kit.js`](production/kit/look-kit.js), governed by [`production/kit/look-kit-spec.md`](production/kit/look-kit-spec.md) and audited by the [Blind Graphic Critic](production/kit/critic-graphic.md).

### Visual Production
- **Fast deterministic 1080p Canvas2D renderer:** `npm run render:canvas` supports `--capture fast` (~22× faster encoding), a ~3-second `--sheets-only` 12-frame blind-critic contact-sheet gate before full encodes, and `16:9` / `9:16` aspect presets ([film kit guide](production/kit/README.md)).
- **Cinematic Data Choreography:** [`production/kit/story-charts.js`](production/kit/story-charts.js) renders five Look-Kit-styled motion primitives (`morphBars`, `slopeShift`, `zoomOutlier`, `annotatedTimeline`, `counterfactualSplit`) guarded by `check.mjs --data` ([`check.mjs`](skills/story-architecture/scripts/check.mjs)) for single-source numeric binding.
- **Hybrid 3D Motion Stage:** [`production/kit/stage-3d.js`](production/kit/stage-3d.js) pairs Look-Kit-synced Three.js camera rails with offscreen WebGL-to-Canvas2D compositing so 3D depth stays sharp behind crisp 2D HUD typography.

### Audio Cinema & Rehearsal
- **Multi-voice local Kokoro casting:** [`preview/voice.py`](preview/voice.py) casts across 28 local English voices (`--list-voices`) with automatic `-18.5 dBFS` active-RMS level matching and film-absolute sentence timestamps.
- **Look-matched sonic themes:** [`production/kit/score-presets.py`](production/kit/score-presets.py) compiles four declarative `-16.0 LUFS` voice-ducked stereo themes (`obsidian`, `editorial`, `swiss`, `studio`) on top of `foley.py`.
- **Local Acoustic Rehearsal X-Ray:** `npm run rehearsal:xray` analyzes one or two local takes via offline DSP (zero cloud uploads), measuring pause-landing precision, cadence, energy range, and pitch contrast with one non-graded coaching cue per take ([rehearsal guide](rehearsal/README.md)).

### One Spine, Five Rooms (`npm run transmute`)
Compile one canonical `story.json` into five room-native formats—all checked by `coreContract` and `sources[].limit` caveat-lock verification in [`check-coherence.mjs`](skills/story-architecture/scripts/check-coherence.mjs) ([delivery guide](delivery/README.md)):

1. **Executive Decision Brief HTML** (`npm run deliver:brief`) — zero-CDN 90-second brief with locked facts and source caveats.
2. **Editable 16:9 Team Presentation `.pptx`** (`npm run deliver:pptx`) — Look-Kit-styled slides with Presenter View speaker notes.
3. **`16:9` & `9:16` Short Motion Films** (`npm run render:canvas`) — deterministic H.264 masters from one adaptive `film.html`.
4. **Offline Interactive Scrollytelling Essay** (`npm run deliver:scrolly`) — zero-CDN web essay scrubbing `window.renderFrame(t)` with a live `16:9` / `9:16` toggle.
5. **Broadcast Audio-Only Story Cut** (`npm run deliver:audio`) — zero-Chrome 192 kbps `.mp3`/`.m4a` with embedded chapters and show notes.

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

Open this folder in your agent and say “Use StorySmith to coach me.” If skill discovery is unavailable, ask it to read [AGENTS.md](AGENTS.md) directly. All five [Agent Skills](skills/) (`storysmith`, `story-architecture`, `story-rehearsal`, `story-production`, and opt-in `story-redteam`) are linked under both `.agents/skills` and `.claude/skills`. For a separate install, copy the five actual folders together. The checkout contains the optional media tools.

| I want to… | What I need |
| --- | --- |
| Find and rehearse a story in chat | An AI assistant and the [chat edition](chat-edition/START.md) |
| Check a structured story | Node 18 or later. Run `npm run test:stories` without installing dependencies |
| Check what local tools are ready | Node 18 or later. Run `npm run doctor` before `npm ci` to see your capability tier and exact install steps |
| Watch the offline example | The [film and rehearsal](demo/Three-calls.html) or the [playback](demo/Three-calls-playback.html) in Chrome |
| Watch my own story and change its words | A workspace agent and the [preview setup](preview/README.md) |
| Make a 2D/3D short film or data film | A workspace agent and [the film kit](production/kit/README.md) |
| Analyze local rehearsal takes | Run `npm run rehearsal:xray` ([rehearsal guide](rehearsal/README.md)) |
| Transmute one story across rooms | Run `npm run transmute` ([delivery guide](delivery/README.md)) for Brief HTML, PPTX, 16:9/9:16 Film, Scrollytelling Essay, and Audio-Only Cut |
| Stress-test a draft & build a Q&A Battle Card | Opt in to `story-redteam` or run `npm run redteam` ([field guide](field/README.md)) |
| Try a PowerPoint export | Choose Deliver in the interactive story above or run `npm run deliver:pptx` |

## Quick Command Reference

| Command | Purpose |
| --- | --- |
| `npm run test:stories` | Run story schema, coherence, data-binding, contract, and red-team tests (zero `npm ci` needed) |
| `npm run doctor` | Check local Node, Chrome, `ffmpeg`, `uv`, and Kokoro TTS readiness by capability tier |
| `npm run studio` | Launch interactive story playback to audition alternative lines or type your own words |
| `npm run preview` | Render a story preview and portable offline rehearsal player (`build/NAME/StorySmith.html`) |
| `npm run render:canvas` | Render deterministic 1080p `16:9`/`9:16` Canvas2D/WebGL short films (`--capture fast`, `--sheets-only`) |
| `npm run deliver:pptx` | Export an editable 16:9 Look-Kit `.pptx` deck with Presenter View speaker notes |
| `npm run deliver:audio` | Export a zero-Chrome `-16.0 LUFS` `.mp3`/`.m4a` story cut with chapters and show notes |
| `npm run deliver:brief` | Export a zero-CDN Executive Decision Brief HTML preserving locked facts and caveats |
| `npm run deliver:scrolly` | Export an offline interactive Scrollytelling Essay scrubbing `window.renderFrame(t)` |
| `npm run transmute` | Compile one `story.json` across any subset of the five rooms with `--verify` contract checks |
| `npm run rehearsal:xray` | Run 100% local DSP acoustic analysis comparing one or two rehearsal takes against `story.json` |
| `npm run redteam` | Validate or render an opt-in Split-Channel Defense report, Q&A Battle Card, and 4-persona Heat-Map |

The generated media in a developer’s `build/` folder is absent from a fresh clone. Custom rendering and production need additional local tools. Keep working drafts in `projects/` and generated files in `build/`. Both are ignored by Git. Check what is embedded before sharing any exported file.

[AGENTS.md](AGENTS.md) · [How coaching works](COACHING.md) · [Architecture learnings](docs/learnings.md) · [Skills](skills/) · [Film kit](production/kit/README.md) · [Delivery](delivery/README.md) · [Rehearsal](rehearsal/README.md) · [Listener feedback & red-team](field/README.md) · [Rebuild Three calls](launch/README.md)
