---
name: story-discovery
description: Pre-Beat-1 investigative discovery and forensic triage for messy multi-file inputs (notes, transcripts, CSVs, Slack dumps, conflicting drafts). Runs deterministic scanning, resolves cross-document contradictions and orphan claims, pitches 3 rival story spines with explicit Cut Lists, and asks up to 3 surgical Socratic questions before handing one clean spine to story-architecture.
---

# Story Discovery (Pre-Beat-1 Forensic Intake)

Turn a messy multi-file folder into one honest, speakable spine—never a kitchen-sink summary that gives every attached file a cameo beat.

## When to Trigger (Progressive Disclosure)

- **Trigger BEFORE Beat 1** whenever the speaker provides **3+ raw source files** (`.md`, `.txt`, `.csv`, `.json`), conflicting drafts, raw transcripts/chats alongside data exports, or asks *"turn this folder into a presentation / executive update."*
- **Do NOT trigger** when a speaker already arrives with one clear thesis, a single short outline, or a rehearsal recording (`storysmith` and `story-rehearsal` stay fast and direct).

## 4-Step Discovery Protocol

### 1. Run the Deterministic Forensic Pre-Scan First (Zero LLM Guesswork)

Before drafting a single line, scan the raw input directory with StorySmith's zero-dependency forensic scanner:

```sh
npm run discover -- --dir projects/NAME/raw --out build/NAME/forensic-ledger.json --md build/NAME/forensic-ledger.md
```

Read `forensic-ledger.json` and `forensic-ledger.md` first. Respect the authority hierarchy:
- **Ground truth:** `telemetry_data` (CSV/JSON exports) and `reconciled_record` (FP&A reconciliations, incident postmortems).
- **Primary field evidence:** `field_record` (standup transcripts, customer interviews).
- **Unverified / stale:** `draft_or_chat` (draft memos, Slack excerpts) and `stale_plan` (outdated roadmaps). Never allow a draft or stale plan to override telemetry or a reconciled record.

### 2. Resolve the Contradiction Radar & Quarantine Orphan Claims

Walk every flagged item with exact `file:line` provenance:
- **Cross-document numeric & CSV mismatches:** Reconcile segment-as-overall cherry-picking, denominator splits (e.g., accounts vs. volume), and scope mismatches (e.g., direct loss vs. all-in P&L cost).
- **Unsupported orphan claims:** Quarantine any bold quantitative assertion that has zero high-authority backing or is refuted elsewhere in the corpus. Never let a quarantined orphan appear unnegated in `story.json`.
- **Buried caveats (`sources[].limit` candidates):** Harvest methodological limits (sample size, seasonal/promo skew, preliminary/unaudited disputes, excluded cohorts) with exact `file:line` locators.

### 3. Pitch 3 Genuinely Distinct Rival Spines + Explicit Cut Lists

Operating strictly on top of `forensic-ledger.json`, propose **three non-overlapping story spines** from the same corpus—each serving a different room, audience shift, and turning point:

- **Apply the Spine Router** strictly by **evidence topology**, **owner presence**, and **decision mandate**—never cultural stereotypes:
  - Choose **`western`** (Pixar *Because of That / Therefore / But*) for acute turnarounds, SLA/security breaches, or competing-resource conflicts.
  - Choose **`kishotenketsu`** (*Ki → Shō → Ten → Ketsu*, conflict-free reframing) whenever the ledger reveals an orthogonal discovery, behavioral surprise, architecture shift, or blameless postmortem and current system owners sit in the room.
  - Choose **`kishotenketsu-decisive`** (*Ki → Shō → Ten* conflict-free reframing + explicit stop/fund decision in *Ketsu*) when a behavioral or research insight must secure a budget or steering decision without triggering owner defensiveness.
  - Include a conflict-free Kishōtenketsu or Kishōtenketsu + Decisive Ketsu spine among the 3 rival pitches whenever the evidence supports an orthogonal perspective shift.
- Enforce **one audience shift**, **one turning point**, **within-budget concepts** (`<= 2` new concepts per spoken minute; max 5–6 for a 3-minute talk), and **at most one closing decision**.
- Give every spine a 5-beat preview, a concept-budget score, and an explicit **"What This Angle Cuts"** list so the speaker sees nothing was lost and does not suffer FOMO into a kitchen-sink talk.
- Mark your recommended spine first.
- Compile the offline interactive **Discovery Dossier** (`build/NAME/discovery-dossier.html`) when a browser preview is available:

```sh
npm run discover:dossier -- --ledger build/NAME/forensic-ledger.json --angles build/NAME/discovery-angles.json --out build/NAME/discovery-dossier.html
```

### 4. Ask at Most 3 Surgical Socratic Questions

Never subject the speaker to an intake form. Ask at most **3 decision-changing questions** (with a recommended default choice on each):
1. **Room & decision ownership:** Which room and single decision owns this speaking slot? (Maps directly to Spine A / B / C.)
2. **Evidence / feasibility gate:** One concrete verification gate needed before the room asks for proof.
3. **Caveat / errata boundary:** Whether to disclose an open preliminary range aloud or hold it for the written pre-read.

## Mandatory Handoff Guardrails into `story-architecture`

When the speaker locks one spine and you compile `projects/NAME/story.json` (and validate with `check.mjs --coherence --causality --strict` or `npm run check:causality`), enforce all three rules from controlled blind A/B discovery trials:

1. **Let the Discovery Dossier serve as the written pre-read errata while `story.json` holds one crisp spoken spine.** Never try to cram every file reconciliation into a 3-minute talk—park unused angles and cross-file errata in `discovery-dossier.html` so the spoken track stays breathable and focused.
2. **Scope `coreContract.caveats` strictly to the active spine's sources.** Populate `sources[].limit` and `coreContract.caveats` only from files actually cited by the chosen spine. Never bolt an unintroduced caveat from an excluded file onto a spoken beat just to satisfy a global corpus list.
3. **Preserve a 3–5 word spoken scope clause on any retired headline number.** Whenever a spoken beat retires a contradicted draft figure, name *why* it differs in 3–5 words aloud (e.g., *"18% overall, not 42%—cached cards only"* or *"$680K all-in, not $310K direct loss"*) so a listener quoting the old draft cannot ambush the speaker mid-slide. Keep quarantine visuals synchronized with the beat that speaks them.

Keep private source files under `projects/NAME/` and generated ledgers/dossiers under `build/NAME/`. Leave final spine approval to the speaker.
