# Slides

reveal.js deck on multiresolution sculpting, on the model of the one of DQGeometry. It can be read alone: subdivision and dual quaternions
are explained again. The scenes are live and run the code of `../src`: no iframe, no video.

Open `slides/index.html` with Live Server from the Sculpting folder, or `/slides/` on the published site.
The deck needs an internet connection: reveal.js, KaTeX and three.js are loaded from jsDelivr.

Keys: arrows or space to navigate, S speaker notes, O overview, F fullscreen. Scenes can be turned with the mouse.
In the two live slides (mirror, demo): click, Shift + click or Shift + drag to select, T to translate, R to rotate, Ctrl + Z and Ctrl + Y.

## Scenes

| Module | Slides | Shows |
| --- | --- | --- |
| `multires.js` | all the others | Levels of an example, with variable amounts of edition |
| `sculpt.js` | mirror, demo | `SculptEditor` |
| `quaternion.js`, `rigid-motion.js`, `motions.js` | quaternions, dual-quaternions, averages | Copied from DQGeometry |

- `scenes/examples.js` has the sculpted surfaces, without display: head, tail, starfish, ring, and the simple ones of the explanations.
  The same edits can be built in vec3 and in DQ.
- `scenes/common.js` has the parts the scenes share. Its `SlideViewer` stands for the `Viewer` of CMapJS, so the editor runs unchanged.

## Editing

- Text, order and notes: `index.html`, one `<section>` per slide.
- Parameters of a scene: `data-three-options` on its canvas. The options and events are documented in each module.
- Events sent by fragments, sliders and buttons: see the top of `reveal-three.js`.
- Numbers of vertices and deltas are written in the text: check them after a change of `examples.js`.
- Look: `theme.css`. Edited vertices are red, the others yellow, surfaces blue.
