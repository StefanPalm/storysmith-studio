# The 3D film look

Soft, lit three-dimensional sets with modelled people. It is one of the looks a [storyboard](storyboard.md) can have. Read that first for the cuts, the sheets and the order of work.

It is at its best when a place should draw the listeners in, or when a hand, a back or a thing left behind tells the story. Big round heads can look like toys to a board or to people who have had bad news.

## The scene file

Write `projects/NAME/board.js`. Make the place, cast the people, then describe the pictures.

```js
import { THREE, V, box, std, add } from "../../production/kit/kit.js";
import { mouth } from "../../production/kit/acting.js";
import { face } from "../../production/kit/stage.js";
import { person, jacket } from "../../production/kit/people.js";
import { sit } from "../../production/kit/poses.js";
import { board } from "../../production/kit/board.js";

const ana = person({
  cut: "bob",
  skin: "#e8b592",
  hair: "#5b3524",
  top: "#3c6e71",
});
// ... the room: walls with a real window, a floor, the things people use

board(
  [
    {
      beat: "opening", // the id of the beat in story.json
      line: 1, // the sentence it appears with
      cam: { p: [1.4, 2.4, 4.2], l: [0, 2, 0], f: 34, fo: face(ana), ap: 0.02 },
      light: evening,
      act: () =>
        sit(ana, {
          root: V(0, 0, 0),
          f: 20,
          look: [1, 1.2, 1],
          m: mouth({ smile: -0.2, w: 0.8 }),
        }),
    },
  ],
  { people: [ana] },
);
```

- `root` and `f` (degrees) place a person. They face +z at 0. Moving the puppet's group does nothing.
- An adult's eyes are at about 3 standing and 2.5 on a chair 0.8 high. A table is about 1.5.
- `light` is `{ env, sun, softs, haze }`, or a function that returns it. Every sun and soft light needs a reason in the room. The comments in `stage.js` list the options.
- `show` lists objects that belong to some pictures only. `build(group)` makes things for one picture alone.
- `box`, `cyl` and `capR` return shapes. Put them in the room with `add` or a `THREE.Mesh`.

```sh
node production/kit/render.mjs projects/NAME/board.js --board build/NAME-look --spp 24
node production/kit/render.mjs projects/NAME/board.js --board projects/NAME/looks/film --only 1,3,4,6,7,9
node production/kit/render.mjs projects/NAME/board.js --board projects/NAME/board
```

The first is a quick look. The second makes the story sheet. The third is every cut, with `board.json` for the playback.

## What makes it look like a film

1. **A place, not a stage.** Walls, a floor, a ceiling line or a horizon. Things with wear and use, that belong to these people. Something beyond the window. Give the edges of the frame something to hold.
2. **One light with a cause.** A window, a lamp, a screen. Warm against cool. Let parts fall into shadow. Flat, even light is what makes clay look like a toy.
3. **Three depths.** Something near and soft, the person, something beyond.
4. **People caught in the middle of something.** Weight on one side, a hand doing its job, eyes on what matters to them. Nobody faces the lens with their arms down. Two people never hold the same pose.
5. **Faces that fit adults.** Small changes. A tired lid says more than a big mouth.
6. **Come closer.** If the picture is about a face or a thing, let it fill the frame.

## Work in this order

1. All pictures with simple shapes. Look at the sheet and fix the staging of all of them first.
2. The place, then light, then people and poses, then the small things.
3. Look at every picture at full size. Look at hands, feet on the floor, things that touch.

---

## Hybrid 3D Motion Stage (`stage-3d.js`)

For architectural reveals, spatial systems, section cutaways, and camera-driven technical or strategy short films, use `/kit/stage-3d.js` instead of building a custom Three.js harness or flattening a spatial argument into 2D slides.

### Choosing the right visual surface

| Surface | Best when | Kit entry point |
|---|---|---|
| **2D Canvas / Data Choreography** | Trends, distributions, timelines, rankings, or crisp typographic essays | `/kit/look-kit.js`, `/kit/story-charts.js` |
| **Hybrid 3D Motion Stage** | A camera move, spatial cutaway, depth relationship, or physical system model carries the turn—paired with razor-sharp 2D headlines and projected callouts | `/kit/stage-3d.js` + `render-canvas.mjs --capture fast` |
| **Raytraced 3D Character Sets** | Human scenes where posture, hands, faces, or a lived-in room tell the story | `board.js`, `people.js`, `stage.js` |

### Aesthetic poles & deterministic camera rail

`stage-3d.js` syncs 3D lighting, fog, and PBR materials with the Look Kit across two primary poles—`obsidian` (dark obsidian glass & amber rim light) and `studio` (sunlit warm architectural ceramic/paper with soft shadows)—plus `editorial` and `swiss` presets or any `look-kit.js` token object via `resolveStageLook(lookOrId, overrides)`.

Keep every camera move and animation a pure function of time `t` (never `requestAnimationFrame` deltas) using `dolly`, `orbit`, `craneUp`, `rackFocusCut`, and `evaluateCameraRail(keyframes, t)`. Project 3D world anchors into safe screen-space HUD coordinates with `projectToCanvas2D` and `clampCanvasAnchor` so callouts never clip viewport edges or collide with top headlines.

### The `preserveDrawingBuffer: true` + Canvas2D HUD contract

1. **Always pass `preserveDrawingBuffer: true`** to `THREE.WebGLRenderer` (enforced by `STAGE_WEBGL_DEFAULTS` and `createHybridStage`). Without it, frames can clear to black after rAF before readback.
2. **Render WebGL offscreen, composite onto visible Canvas2D:** keep the WebGL `<canvas>` detached from the DOM, expose a single visible 1920×1080 Canvas2D as `window.RENDER_CANVAS`, and synchronously blit `ctx2d.drawImage(glCanvas, 0, 0)` immediately after `renderer.render(scene, camera)` via `stage.composite3D()` (or `compositeWebGLToCanvas2D`). Draw headlines, corner datums, air-gap brackets, and projected callouts on the 2D canvas so typography stays razor-sharp and `render-canvas.mjs` (`--capture fast` or `--capture raw`) works without WebGL2 `getContext("2d")` conflicts.
3. **Prefer hardware GPU (ANGLE Metal on macOS):** `stage.backend` reports the active GL renderer and sets `isSoftware: true` if Chrome falls back to SwiftShader (which is ~16× slower and not pixel-identical to Metal).

### Pre-render `--sheets-only` cutaway verification rule

Before encoding a full MP4, always generate and inspect a 12-frame contact sheet with `--sheets-only`:

```sh
npm run render:canvas -- projects/NAME/film.html \
  --duration 60 --sheets-only --sheet build/NAME/critic-sheet.jpg
```

Audit the sheet (and any cutaway transition frames at full resolution) against [critic-graphic.md](critic-graphic.md) for foreground occlusion (e.g., a plaza slab hiding a subterranean cutaway), projected callout collisions, and 1/3-scale legibility. Once the cutaway and HUD pass review, render the final film with fast GPU-composited streaming:

```sh
npm run render:canvas -- projects/NAME/film.html \
  --duration 60 --fps 30 --capture fast \
  --audio build/NAME/mix.wav --out build/NAME/film.mp4 \
  --sheet build/NAME/final-sheet.jpg
```

