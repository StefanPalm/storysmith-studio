# Story Discovery Intake (`intake/`)

Turn a messy multi-file folder (notes, drafts, Slack copy-pastes, transcripts, CSV exports, JSON telemetry) into a verified **Forensic Ledger** and an interactive offline **Discovery Dossier** *before* drafting Beat 1.

Use this stage whenever a speaker brings **3+ raw source files** or conflicting drafts. Skip it when a speaker already arrives with one focused thesis or a single short outline.

## Quick Start

### 1. Run the Deterministic Forensic Corpus Scanner

```sh
npm run discover -- --dir projects/NAME/raw --out build/NAME/forensic-ledger.json --md build/NAME/forensic-ledger.md
```

Zero-dependency Node 18+ scanner (`intake/mine-corpus.mjs`) over `.md`, `.txt`, `.csv`, and `.json` files:
- Indexes numeric assertions (`$`, `%`, `ms`, `minutes`, `points`, `months`) with exact `file:line` provenance.
- Parses CSV tables, checks internal delta arithmetic, and flags **segment-as-overall cherry-picking** and **CSV ground-truth mismatches**.
- Surfaces **cross-document numeric contradictions**, **unsupported orphan claims** (zero high-authority corroboration or explicitly refuted elsewhere), **stale-date / denominator drifts**, and buried **`sources[].limit` caveat candidates**.

Run the built-in self-test (multi-file review + unseen domain generalization fixture):

```sh
npm run discover -- --self-test
```

### 2. Render the Offline Interactive Discovery Dossier HTML

```sh
npm run discover:dossier -- --ledger build/NAME/forensic-ledger.json --angles build/NAME/discovery-angles.json --out build/NAME/discovery-dossier.html
```

Zero external URLs, 100% offline, styled with StorySmith's Look-Kit (`--look editorial|swiss|obsidian|studio`, default `editorial`). Passing `--angles` is optional: omitting it still renders a clean interactive Contradiction Radar and Caveat Catcher directly from `forensic-ledger.json`.

The full Discovery Dossier gives the author four scannable surfaces—and doubles as the permanent **written pre-read / errata companion** so the spoken talk stays crisp:

1. **Contradiction Radar** — side-by-side claims with `file:line` badges, authority tiers, and `Verified Truth` / `Cut From Talk` / `Unresolved` toggles.
2. **Orphan Claim Quarantine & Caveat Catcher** — uncorroborated hype claims blocked before Beat 1 alongside ready-to-paste `sources[].limit` strings.
3. **Three Rival Story Spines** — distinct room, audience shift, 5-beat preview, concept-budget score, explicit **Cut List**, and an active-source-scoped `coreContract` preview.
4. **Three Surgical Socratic Questions** — the minimum editorial decisions needed to lock Beat 1 without an intake form.

Run the dossier self-test:

```sh
npm run discover:dossier -- --self-test
```

## Editorial Guardrails (From Blind A/B Discovery Trials)

- **Separate pre-read from spoken spine:** Let `discovery-dossier.html` carry full cross-file reconciliation and errata; keep `story.json` to **one** audience shift, **one** turning point, and `<= 2` new concepts per spoken minute.
- **Scope `coreContract.caveats` to active spine sources:** Populate `sources[].limit` and `coreContract.caveats` strictly from files actually used by the chosen spine—never bolt an unintroduced caveat from a cut file onto a spoken beat.
- **Preserve a 3–5 word spoken scope clause on retired numbers:** Whenever a beat retires a contradicted headline figure (e.g., *"18% overall, not 42%—cached cards only"*), name the scope difference aloud in 3–5 words so the room cannot ambush the speaker mid-slide.

See [`skills/story-discovery/SKILL.md`](../skills/story-discovery/SKILL.md) for the full coaching protocol and handoff into [`story-architecture`](../skills/story-architecture/SKILL.md).
