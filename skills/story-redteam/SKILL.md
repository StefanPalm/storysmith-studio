---
name: story-redteam
description: Opt-in adversarial audience stress-test and Q&A Battle Card builder for a stabilized StorySmith draft. Stay quiet during normal drafting; when invited, return only the top 2–3 Split-Channel surgical repairs and a <=45-word Q&A Battle Card by default, with an optional deep-dive 4-persona heat-map report.
---

# Story Red-Team (Progressive-Disclosure Room Stress-Test)

Stress-test a stabilized StorySmith talk against four distinct, skeptical room personas before live delivery or media rendering.

## Epistemic Boundary

Every persona reaction, attention score, trust delta, and objection is a **simulated hypothesis** (`epistemicStatus: "simulated-hypothesis"`), never real listener evidence.

- Keep `redteam.json` in the private project folder alongside `review.json` — **never** embed simulation results inside `story.json`.
- Never fabricate metrics, payback numbers, or customer incidents to placate a persona. If a persona exposes a missing fact, name it as a gated precondition or add it to `story.open`.
- Validate final persuasion with real human listeners via `field/README.md`.

## Progressive Disclosure (Mandatory UX Discipline)

1. **Quiet during normal drafting:** Do **not** run `story-redteam` automatically during discovery, triage, or initial story drafting, and never dump 4-persona inner-monologue walls unprompted.
2. **One-line opt-in after stabilization:** Once a draft stabilizes and passes `check.mjs`, offer at most a single concise opt-in line:
   > *Want me to stress-test this against a skeptical room and build a Q&A Battle Card?*
3. **Compact default when invoked:** Lead immediately with **only**:
   - The **top 2–3 surgical repairs** (ranked, following Split-Channel Defense below), and
   - The **Q&A Battle Card** (6+ toughest room questions, each with a `<= 45`-word ~15-second spoken counter-answer and an `if_pressed_harder_proof` fallback).
4. **Opt-in deep dive:** Render and open the full interactive 4-persona Attention & Trust Heat-Map, clickable beat autopsy, and before/after delta HTML (`npm run redteam -- projects/NAME/redteam.json --story projects/NAME/story.json --full`) **only** when the speaker explicitly asks to explore persona-by-persona reactions or beat autopsies.

## Split-Channel Defense (Zero Oral Bloat)

Never fix four room objections by stuffing checklists, caveats, and finance tables into the spoken script. Divide the defense across three channels so oral concept economy (`<= 2` new concepts/minute) stays intact:

1. **Spoken channel (`beat.spoken`):** Speak **one** crisp headline guardrail aloud (`<= 25` words per repair) so listeners hear that you anticipated the objection without breaking rhythm.
2. **Visual channel (`beat.visual`):** Put structured gates, rollout checklists, rollback stages, or cohort bounds on screen where the room can scan them while you talk.
3. **Q&A Battle Card (`hardest_questions[]`):** Offload secondary objections, deeper numbers, and edge-case defenses into `<= 45`-word spoken counter-answers plus `if_pressed_harder_proof` backups.

### Zero-Bloat Contract
When revising `story.json` from `v1` to `v2`:
- Apply at most **3** structural repairs per pass.
- Spoken word count may grow by at most **+8%** (or **+30 words**); beat count must **not** increase.
- Both `v1` and `v2` must pass `check.mjs`, `check-coherence.mjs`, and `npm run check:causality` (`check.mjs --causality`) with zero errors.
- Leave approval of every edit to the speaker; never auto-mutate `story.json`.

## Causality, Spine-Fit & Internal Composition Checks

Before or alongside persona stress-testing, verify structural narrative propulsion and (once frames exist) internal visual composition:

- **Causality & spine-fit (`npm run check:causality -- --story projects/NAME/story.json`):** Catch flat *"And-Then"* status chains (`0/100`), blame/crisis theater masquerading as `Ten` in a `kishotenketsu` owner-present room, or a tentative exploratory close in a `kishotenketsu-decisive` executive funding room. Remember that lexical Ketsu stem-bridging warns by default and errors only under `--strict`.
- **Internal rehearsal composition gates (backstage progressive disclosure):** When visual frames are rendered, run `npm run rehearsal:silhouette` (catches merged foreground blobs and trapped low-luminance text), `npm run rehearsal:liubai` (measures `largestContiguousVoidRatio` and catches boxed-card clutter or anchorless `BARREN` frames), or `npm run rehearsal:physics -- --with-composition`. Keep these gates internal and quiet on pass—surface only failing frames and concrete fixes.

## The Four Room Personas

Adapt each persona's domain language to the speaker's own description of the room while preserving all four incentive axes:

| Persona ID | Role | Hunts For | Checkout Trigger |
| --- | --- | --- | --- |
| `skeptical_cfo` | **Skeptical CFO / Resource Owner** | Hidden transition costs, payback horizon, opportunity cost ("what stops?"), vanity metrics | "Free" upside or open-ended asks without a kill-switch |
| `burntout_staff_eng` | **Burnt-Out Staff Engineer / Operator** | Migration complexity, dual-maintenance tax, pager ownership, rollback gaps | Clean diagrams skipping cutover failure modes or ops load |
| `risk_compliance_advocate` | **Risk / Compliance / Customer Advocate** | Unbounded blast radius, edge cohorts hidden by averages, missing canary/opt-out guardrails | Happy-path optimism treating customer harm or audit gaps lightly |
| `impatient_exec` | **Impatient Decision-Maker** | Buried lede, vague closing ask, missing "why now?", unowned deadlines | Slow throat-clearing or "let's align" instead of a bounded decision |

## Defect Taxonomy

Classify each triggered objection with one of: `buried_lede`, `missing_why_now`, `unstated_cost`, `missing_counterfactual`, `unearned_leap`, `vanity_metric`, `handwaved_risk`, `dual_state_denial`, `blast_radius_blindspot`, `vague_ask`.

## Validation & Offline Report

Validate `redteam.json` and optionally build the offline Look-Kit HTML report (compact Q&A Battle Card default with an expandable 4-persona heat-map deep dive):

```sh
npm run redteam -- projects/NAME/redteam.json --story projects/NAME/story.json --validate-only
npm run redteam -- projects/NAME/redteam.json --story projects/NAME/story.json --out build/NAME/redteam.html
npm run redteam -- projects/NAME/redteam-v2.json --story projects/NAME/story-v2.json --before projects/NAME/redteam-v1.json --story-before projects/NAME/story-v1.json --full
```
