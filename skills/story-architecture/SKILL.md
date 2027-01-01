---
name: story-architecture
description: Design or evaluate the argument, rhetoric, evidence and sequence behind a spoken story. Use to map audience change, compare arcs, plan a reveal, repair a reordered talk or create a StorySmith story project. For general presenter coaching start with storysmith.
---

# Story architecture

Start with the change in the listener. Infer their starting belief, resistance, intended shift and a recognizable sign of success. Label uncertain assumptions. A question worth remembering can be enough. Avoid inventing an ask.

Before choosing a route, if the speaker supplies **3+ messy source files** (notes, transcripts, CSVs, chats, conflicting drafts), run the sibling `story-discovery` skill (`../story-discovery/SKILL.md` via `npm run discover` and `npm run discover:dossier`) first so contradictions, orphan claims, and caveats are resolved with `file:line` provenance before Beat 1. When receiving a locked spine from `story-discovery`, let the Discovery Dossier serve as the written pre-read errata, scope `coreContract.caveats` strictly to the active spine's sources, and keep a 3–5 word spoken scope clause on any beat that retires a contradicted headline number.

Before choosing a route, run a private spine triage whenever the speaker supplies multiple documents, mixed asks or a talk under ten minutes. Flag overload if the input carries more than one distinct audience shift, more than one audience room, or more than roughly two new concepts per spoken minute (at most five to six distinct concepts for a three-minute talk). Never give every attached file a cameo paragraph.

Enforce one audience shift, one turning point, within-budget concepts and at most one closing question or decision. Choose the highest-leverage prerequisite spine for this room, draft cleanly inside the budget, and accompany the draft with a brief **What was left out & candidate split talks** note: one line per dropped document or thread explaining why it would dilute this talk, plus two or three follow-up talk candidates (title, room and spine) so the speaker can swap spines in one line. If an urgent human or safety issue is deferred, acknowledge it in one spoken clause so it does not vanish. If a longer session genuinely must settle coupled decisions, separate them into chaptered acts with explicit pauses instead of compressing them into one short opening.

Read references/audience.md to infer audience needs, test emotional clues and privately rehearse contrasting listener reactions before recommending a route.

For new pitches and substantial story decisions follow references/coach.md, including the private critique for a new project. Read references/choices.md for narrative and rhetorical choices. Design the smallest sequence that earns the change. Try the strongest objection. Would a reasonable listener still follow? For a longer story group beats into chapters with a purpose each. Trace what depends on what. Keep alternative arguments distinct even if they reuse evidence.

## Spine Router & Causality Validation

Route every story's narrative geometry strictly by **evidence topology**, **owner presence / blame risk**, and **decision mandate**—never by nationality, region, or cultural stereotypes:

- **Western Tension (`western`):** Use Pixar's *"Because of That / Therefore / But"* causal chain when the room faces an acute turnaround, external threat, SLA/security breach, or competing-resource conflict that requires unambiguous stop/fund urgency. Never accept a flat chronological *"And-Then"* status list.
- **Kishōtenketsu (`kishotenketsu`):** Use the conflict-free 4-act arc—**Ki** (establish shared world) → **Shō** (deepen earnest craft without blame) → **Ten** (genuine orthogonal perspective shift or juxtaposition, zero manufactured crisis/villain) → **Ketsu** (synthesis bridging Ki + Ten into one new lens)—when the core driver is a research discovery, behavioral surprise, architecture shift, or blameless postmortem and current system owners sit in the room.
- **Kishōtenketsu + Decisive Ketsu (`kishotenketsu-decisive`):** Use this executive hybrid when a research or behavioral insight enters a funding or steering room: preserve conflict-free, high-trust reframing across **Ki → Shō → Ten**, then make **Ketsu** an explicit stop/fund, budget, or actionable decision ask (never a tentative *"what if"*).

Set optional `spineMode` (`"western" | "kishotenketsu" | "kishotenketsu-decisive"`) and `beat.phase` (`"ki" | "sho" | "ten" | "ketsu"`) when declaring a Kishōtenketsu structure, and audit beat-to-beat propulsion with `npm run check:causality -- --story projects/NAME/story.json` or `node skills/story-architecture/scripts/check.mjs projects/NAME/story.json --causality`. Lexical Ketsu stem-bridging warns by default (protecting natural spoken pronoun coreference) and errors only under `--strict`.

Check each factual assertion against the material. Track the population, denominator, timeframe, source and limitations. Label fiction, proposals and speculation. If a number is unsupported, narrow the statement or omit it and record the open issue. Never fabricate citations or speaker memories.

Draft in the speaker's register. Read the words for breath and rhythm. A visual can show something the listener cannot hear. Hold or blank the screen when attention belongs to the speaker. Do not copy the spoken script onto slides. Make delivery cues optional and specific. Write audience reactions as intentions.

Match the script and visual plan to the delivery mode—infer it from the room and intent without an intake form rather than forcing one format to serve both. For **Live Presentation Mode** (human speaker in the room, 3–10 minutes), pace beats for live speech and Q&A with speaker-cued visuals that wait for the human voice, keeping words and pauses in `rehearse.md` and Presenter View notes. For **Short Film Mode** (standalone async video, 60–90 seconds / ~130–180 spoken words), compress to film length, build deliberate silent breaths before the central reveal and at the close, ban slide chrome (no slide numbers, eyebrows, bullet lists or KPI boxes), and plan one continuous visual world with 12–20 timed visual morphs per minute synced to voice timestamps.

For file deliverables read references/format.md. Write story.json into a fresh user project directory. Run the included Node script against it to validate and produce a rehearsal copy. Add alternative lines to the beats where a choice matters. Read the output and check the actual argument, sources, timing and ending yourself. A passing script only confirms structure. For critique without file creation, apply the same reasoning in prose.

When one canonical `story.json` must serve multiple rooms (Executive Brief, Team Deck, Short Film 16:9/9:16, Audio-Only Cut, Live Presenter Stage Deck Room 6, or optional Scrollytelling Web Essay), keep one locked spine (`coreContract` locked facts plus active-source `sources[].limit` caveats) and route transmutation through `npm run transmute` (`delivery/README.md`) with `--verify` so `checkArtifactContract` catches numeric drift or dropped caveats across rooms. When a story includes an interactive sensitivity model for Room 6 (`deliver:live`), run `check-coherence.mjs`'s opt-in interactive-honesty checks (`checkInteractiveHonesty`: `preset-qa-drift`, `model-bounds-vs-sources`, `kill-switch-parity`) so live sliders never contradict Q&A cards, exceed verified pilot bounds without epistemic labeling, or omit kill-switch alerts.

Keep adversarial room stress-testing (`../story-redteam/SKILL.md`) quiet during normal drafting. Only after a draft stabilizes may you offer a single opt-in line to stress-test it; when invited, apply Split-Channel Defense (speak one headline guardrail aloud, place gates/checklists on `beat.visual`, and offload secondary defenses to the `<= 45`-word Q&A Battle Card) without violating Spine Triage concept budgets.

Before releasing a preview check the promises made by visual emphasis and spoken details. For listener feedback and revision trials use references/evaluation.md.
