# StorySmith Modern Look Kit

A minimal set of reusable graphic-design primitives for non-character talks (strategy, product, engineering, architecture, and keynote stories). Its purpose is to make modern, studio-grade visual storytelling the default on the first try—eliminating Year-2000 corporate PowerPoint habits without forcing the speaker to micromanage aesthetics.

Use alongside [the storyboard guide](storyboard.md) and [the graphic-design critic](critic-graphic.md). Import the runtime helper from `/kit/look-kit.js` inside any storyboard web page rendered by `production/kit/draw.mjs`.

## Audience-to-Look Router

Never default every talk to one dark keynote look regardless of room or message. Match the recommended look to the audience, occasion, and message, and pair it with two genuinely different alternatives. Any custom visual style or [Lit 3D film](look-3d.md) remains equally open when the story calls for it.

| Look | ID | Best Fit (Room & Message) | Signature Craft |
| --- | --- | --- | --- |
| **Obsidian Keynote** | `obsidian` | Product, tech, or strategy conviction | Deep obsidian stage, cool directional key light, tight neo-grotesk type, subtle film grain |
| **Editorial Poster** | `editorial` | Essays, reflections, or leadership narratives | Warm archival paper ground, high-contrast serif display, restrained print ink accents, tactile grain |
| **Kinetic Swiss** | `swiss` | Engineering, metrics, or architecture clarity | Gallery chalk ground, visible 12-column grid, crisp rules, square geometry, one high-signal accent |
| **Warm Studio Light** | `studio` | Workshops, onboarding, or customer rooms | Sunlit warm alabaster wash, soft porcelain elevation, calm and approachable contrast |

## Six Anti-Cliché Laws

Every look in the kit enforces six structural constraints:

1. **One visual thesis per frame.** Show one dominant focal idea (plus at most one supporting annotation layer). Never use bullet lists, dense tables, repeating top header banners, footers, or slide-number badges.
2. **1/3-scale legibility floor & SVG padding.** Every cut is rendered at `1920 × 1080` and must read unmistakably on the 6-frame contact sheet (~1/3 scale). Keep primary display type `≥ 68px` (hero figures `96–180px`), diagram labels `≥ 26px`, and secondary monospace metadata `≥ 22px` with high foreground luminance (never dim slate micro-text). Avoid single-word headline orphans and enforce `≥ 20px` internal horizontal padding inside SVG containers and badges so text never crowds a stroke or border. Target `≤ 20` on-screen words per frame—short nouns, numbers, and structural labels, never prose sentences.
3. **Palette restraint & Cross-Frame Semantic Color Lock (60–30–10).** Never use rainbow 4-color quadrants or clashing card borders. Each look locks:
   - atmospheric ground (`60%`+) with `≥ 35%` open negative space
   - one elevated surface tone + razor `1px` architectural hairlines
   - primary ink and high-legibility secondary ink (strong contrast for primary labels)
   - one signature accent + one disciplined operational signal pair (`danger` / `ok`, plus optional `warn`)
   - **Cross-Frame Semantic Color Lock:** Once a concept, axis, tier, or state is assigned a color in an earlier frame (for example, Axis A = `--lk-accent`, Axis B = `--lk-ok`), preserve that exact color assignment on every later frame depicting that concept or axis. Never let accent colors drift between cuts.
4. **Optical depth, not drop-shadow cards.** Replace flat `#ffffff` boxes and heavy blurry shadows with directional ambient light fields, hairline geometry, subtle procedural film/paper grain (`2%–4%`), and crisp alignment to an implicit 12-column grid (`96px` outer safe margin).
5. **Anti-template layout cadence.** No two consecutive frames may share the same layout skeleton. Vary scale, axis, and focal position across cuts (for example, *Focal Monolith → Asymmetric Split → Orthogonal Diagram → Stratified Layers → Progressive Steps → Bookend Resolution*), and let the final frame visually answer the opening frame.
6. **Spoken-vs-visual lock.** Every number, count, axis, and mechanism spoken in `story.json` must match what is drawn 1:1. Never spoil a future beat's reveal in an earlier frame.

## Four Built-In Modern Looks

All four looks run 100% offline with zero network fonts or CDNs, using crisp cross-platform local typography stacks.

### 1. Obsidian Keynote (`obsidian`)
- **For the room:** High-conviction executive, product, and tech keynote feel—calm authority, surgical focus, zero visual noise.
- **Atmosphere & surface:** Deep obsidian stage (`#090B10`) lit by a restrained cool-cyan and indigo directional wash; translucent slate elevation (`rgba(18, 23, 35, 0.86)`); razor `1px` hairlines (`rgba(255, 255, 255, 0.12)`); `3.2%` fine film grain.
- **Palette:** Chalk white (`#F5F7FA`) primary ink, luminous cool slate (`#B0BCD0`) secondary, electric ice-cyan (`#38BDF8`) primary accent, indigo (`#818CF8`) secondary tone, surgical coral (`#FB7185`) alert, emerald (`#34D399`) verified signal, amber (`#FBBF24`) caution.
- **Typography:** Tight-tracked neo-grotesk (`SF Pro Display`, `Inter`, `Helvetica Neue`) + tabular mono (`SF Mono`, `JetBrains Mono`, `Menlo`) for codes, metrics, and structural tags.
- **Geometry:** Clean `10px` architectural radii (`6px` compact chips), restrained ambient depth, crisp hairline edges.

### 2. Editorial Poster (`editorial`)
- **For the room:** Thoughtful, magazine-grade authority for essays, reflections, and leadership narratives—feels printed, considered, and human rather than corporate software.
- **Atmosphere & surface:** Warm archival cream stock (`#F4EFE6`) with subtle warm paper vignette; pale linen surfaces (`rgba(252, 249, 243, 0.88)`) and bone inset panels (`#EDE5D6`); crisp dark ink rules (`rgba(22, 21, 19, 0.16)`); `4%` fine paper grain.
- **Palette:** Deep carbon-charcoal (`#161513`) primary ink, warm umber (`#5E564B`) secondary, vermilion-terracotta (`#C84228`) signature accent, archival pine (`#1B5E4B`) verified/secondary signal, ochre (`#B7791F`) caution.
- **Typography:** High-contrast editorial serif display (`New York`, `Iowan Old Style`, `Palatino`, `Georgia`) paired with clean grotesk labels and tabular mono indices.
- **Geometry:** Sharp `2px` print corners, zero drop shadows, strong horizontal/vertical hairline rules, asymmetric poster balance.

### 3. Kinetic Swiss (`swiss`)
- **For the room:** Uncompromising engineering, metrics, and architecture clarity—graphic and razor-sharp for technical and product rooms.
- **Atmosphere & surface:** Gallery chalk-white (`#F7F7F4`) with faint architectural `12`-column Swiss grid lines (`rgba(11, 11, 12, 0.065)`); pure white (`#FFFFFF`) or stark `#ECECE5` structural blocks; bold black index rules; `2%` matte print grain.
- **Palette:** Pure carbon black (`#0B0B0C`) primary ink, graphite (`#4E5056`) secondary, International Signal Orange (`#FF3B00`) single accent, deep blueprint navy (`#16335B`) secondary technical tone, signal green (`#0E7A4D`) verified.
- **Typography:** Heavy, tight neo-grotesk (`Helvetica Neue`, `Avenir Next`, `Inter`) with strong scale jumps + crisp mono indices.
- **Geometry:** Strictly `0px` square corners, zero drop shadows, bold rule-weight contrast (`1.5px` rules vs `4px` datum bars).

### 4. Warm Studio Light (`studio`)
- **For the room:** Calm Scandinavian design-studio daylight—approachable, trustworthy, and modern for workshops, onboarding, and customer rooms.
- **Atmosphere & surface:** Sunlit alabaster (`#FBF8F3`) washed with a soft diagonal warm-daylight gradient; clean porcelain panels (`rgba(255, 255, 255, 0.86)`) with `1px` warm stone borders; `2.8%` matte tactile grain.
- **Palette:** Deep espresso charcoal (`#1E1B18`) primary ink, warm taupe-stone (`#685F56`) secondary, deep fjord teal (`#0F766E`) signature accent and verified signal, burnished amber (`#D97706`) secondary/caution accent, muted crimson (`#C23B3B`) alert.
- **Typography:** Refined geometric humanist sans (`Avenir Next`, `SF Pro Display`, `Inter`) + crisp mono labels.
- **Geometry:** Gentle `14px` tactile corners (`8px` chips), ultra-soft diffused daylight ambient shadow (`0 18px 46px rgba(30, 27, 24, 0.07)`), generous whitespace.

## Quick Usage in a Storyboard Page

```html
<body>
  <div id="stage"></div>
  <script type="module">
    import { applyLook, stageShell } from "/kit/look-kit.js";
    window.ready = false;
    window.board = [{ beat: "opening", line: 1 }];

    const look = applyLook("obsidian");
    document.getElementById("stage").innerHTML = stageShell(look, {
      kicker: "01 / THE OPENING CLAIM",
      content: `...`,
    });
    window.ready = true;
  </script>
</body>
```
