# The film kit

Start here when making an animated film. For the playback, start with [the storyboard](storyboard.md), which can have any look. For 3D, do not begin from a blank scene. Everything is code: pictures, acting, voice timing, music and sound effects. It runs on your own computer and needs no paid service.

You need Node 20 or later, `npm install`, `npx playwright install chromium`, ffmpeg, and [uv](https://docs.astral.sh/uv/) for the sound. [Preview setup](../../preview/README.md) covers the local voice.

| File                   | What it gives you                                                                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kit.js`               | The three.js scene, soft-clay materials and textures (clay, knit, wood, crust), rounded boxes, tapered tubes, hands with fingers, the `Kid` puppet, timing with `M(t, v0, [[start, dur, to, ease]])`                                                          |
| `cast.js`              | `keeper` (old man, moustache, spectacles), `child`, `mother`, `master`, `apron`, `bag`. Recast with colours, hats, hair and skin. Feet at the origin, facing +z. Adults are about 2.8 tall, children about 2                                                  |
| `people.js`            | `person(...)`: believable grown-ups with their own face, hair, glasses, clothes and `jacket`. Six ready `LOOKS` to recast from                                                                                                                                |
| `poses.js`             | `sit`, `stand`, `hand`, `handAt` (a hand at a point in the room), `cup` (fingers round a mug)                                                                                                                                                                 |
| `board.js`             | `board(shots, { people })`: one finished still per cut in 3D. See [the 3D film look](look-3d.md)                                                                                                                                                              |
| `draw.mjs`             | The same for any other look: a web page draws each cut. See [the storyboard](storyboard.md)                                                                                                                                                                   |
| `look-kit-spec.md`     | The 6-law anti-cliché contract, Audience-to-Look routing table (`obsidian`, `editorial`, `swiss`, `studio`) and legibility standards for non-character business, tech and strategy talks                                                                       |
| `look-kit.js`          | Offline ES module served at `/kit/look-kit.js` by `draw.mjs` (`LOOKS`, `applyLook`, `stageShell`, `grainSVG`, `gridSVG`, `drawCanvasAtmosphere`)                                                                                                              |
| `limbs.js`, `hands.js` | Real elbows, knees and fingers. `people.js` brings them along. `inHand` places a thing in a hand                                                                                                                                                              |
| `acting.js`            | `base` pose, `attend` (eyes first, the head follows in a small dip, a blink hides the turn), `walk`, `reach` (a hand at a point in the world), `plant` (feet that stay put), `hop`, `place`                                                                   |
| `stage.js`             | `film({ frames, shots, act, light, grade })`. Every frame averages many samples over the lens, the shutter and the lights, so focus, motion and shadows are soft. Hair and cloth settle afresh at each cut (`lagFrom`). `haze` makes light visible in the air |
| `foley.py`             | Synthesised steps, wood, cloth, breath, glass, rain, ice, piano, hum, strings and rooms. `Mix` ducks under the voice, prints what is loudest each second and checks that hits land on their cue                                                               |
| `render.mjs`           | Contact sheets, stills, storyboards, two checks and the finished picture. Run it without arguments for help                                                                                                                                                   |
| `critic.md`            | The brief for a first-time viewer. See [the critic](#the-critic). `critic-board.md` is the one for a character or 3D storyboard; `critic-graphic.md` is the blind graphic-design rubric for non-character business, tech and strategy talks                   |

The worked example is [The Little Step](../little-step/README.md): `film.js` (shots and acting), `set.js` (the place) and `score.py` (sound). Copy its shape, not its story, room or people. The cast is a starting point too: change it until it belongs to this speaker's story.

## Working order

1. Take the approved words and time them to the real voice. Shots follow speech, never the other way round.
2. Block out the film with simple shapes and look at all of it: `--sheet all.jpg`.
3. Fix the staging before any detail. Then acting, light and sound.
4. Run `--check` and `--jumps`. Look at `--strips` yourself.
5. Two rounds with the critic.
6. Render with `--out`, add the sound and check the finished file.

Put drafts and renders in `build/`.

## Staging

1. The set has a job. Each prop is there because somebody uses it, or because it hides or reveals something.
2. Put people on a line with a clear gap to the camera. Nothing covers a face, a hand or the object the line is about.
3. Three depths in every wide shot: something close and soft, the action, something beyond. Pull focus when attention moves.
4. Show the cause, then the effect. Somebody pushes the thing that moves, and the weight arrives before the movement.
5. End on an image that answers the first one. Repeat a framing with one thing changed.
6. The film should make sense on mute, and again with the picture off.

## Acting

1. Eyes, then head, then body. Never all at once. A blink on the turn.
2. Before a gesture, a small move the other way. After it, a settle.
3. Nothing is ever frozen: breath, a shift of weight, a slow drift. Nothing wobbles for no reason either.
4. Give a look time. Half a second to notice, half a second to understand, then act.
5. People look at each other, the thing or the way out. Almost never at the lens.
6. Keep eyes modest. White all round the iris means startled. In a sideways look `K.cheat` keeps the iris where the camera can see it. Set it to 0 to turn that off.

## Light and lens

1. One strong direction (sun, window, lamp) and a cooler or warmer answer from the other side.
2. Real openings in real walls. Keep each soft light's `dist` inside the room. Check wall joints for leaks.
3. A camera has its height for a reason: whose eyes are these? 32–42 degrees, a slow drift, no wandering.

## Sound

1. Everything that touches makes a sound at the moment it touches. Give `Mix` the cue and read its report.
2. The room is never silent. A change of place or time is heard as well as seen.
3. The voice wins. Music stays under it and speaks in the pauses.
4. A small tune can carry the callback: play it once early, and answer it at the end.
5. Leave the moment before the reveal nearly empty.

## Faults to look for

- **Bodies.** Knees through a skirt or an apron (`legs: { knee: 0.08 }` keeps them in). Hands that hover above what they hold. Feet that slide. Legs without a body above a counter.
- **Framing.** Heads cut off. A prop in front of a face or in front of the very thing we were meant to see. A figure crossing a face: raise the camera. Empty walls behind a close-up.
- **Continuity.** Props that jump at a cut. Footsteps that no longer match the sound: change a stride and the step times in the score must move with it. A face turned to the wall while the voice talks about it. Two people raising their hands to the same height at the same moment.
- **Hair.** A bald patch behind a fringe or at the nape. A fringe floating off the forehead: start it behind the crown and add temple locks. Scalloped shadows on a cheek: set `castShadow = false` on those locks.
- **Finish.** Bright dashes on distant edges. A black slab under a rounded shoe.

## The critic

You stop seeing your own film quickly. Give it to an agent that has seen neither the film nor the code.

```sh
node production/kit/render.mjs <film.js> --strips build/my-film/round-1
```

Send the critic [critic.md](critic.md), that folder, `story.json` and `timing.json`, plus the path to `film.js` only so it can render a closer look. Leave out your intentions and what earlier critics said.

1. Start with the first impression. The one change that would lift it most comes before any small fault. Then repair every `BLOCKER` and `VISIBLE` fault.
2. Look at each repair yourself. A repair can break something else.
3. Run `--check` and `--jumps` again and keep a copy of this cut.
4. Start the next round with a **new** critic and a new folder.

Two rounds are standard. Add a third for work that really matters. Stop when the rounds are used up, not when a critic says `DONE`: a hard critic may never say it. In a nine-round trial, visible faults fell from 15 to 7 to 4 in the first three rounds. After that the count went up and down without settling.

The critic sees still frames. It cannot judge motion or hear sound. `--jumps` finds parts that teleport and the `Mix` report shows what lands on its cue, but only a person watching and listening can say how it feels.
