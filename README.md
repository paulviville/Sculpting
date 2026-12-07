# Sculpting

Proof of concept of multiresolution sculpting with subdivision surfaces, based on [CMapJS](https://github.com/paulviville/CMapJS)
and on the subdivision schemes of [DQGeometry](https://github.com/paulviville/DQGeometry).

A mesh is level 0, and each subdivision adds a level. Every level has deltas: they move its vertices, and all the next levels follow.

The vertices are positions (vec3) or dual quaternions (DQ), a position and a rotation displayed as a cone:

| Vertices | Deltas | Blending |
| --- | --- | --- |
| vec3 | Translations, in world axes: details do not turn with the coarse levels | Weighted sums |
| DQ, shortest path | Rigid transformations, in the frame of the vertex: details follow | Linear, independent of the signs of the dual quaternions |
| DQ, given signs | Same | Linear, as in the article: more than 180° goes along the long path |
| DQ, screw | Same | Screw motions |

Going from vec3 to DQ keeps the shape. Going back to vec3 only keeps the translations of the deltas. Both can be undone.

## Running

Fetch the submodule after cloning: `git submodule update --init`.

Open the folder in VS Code, then *Open with Live Server* on `index.html`. There is no build step:
three.js and lil-gui are loaded from jsDelivr through the import map in `index.html`.

## Sculpting

| Action | Control |
| --- | --- |
| Select a vertex of the edited level | click |
| Add or remove a vertex | Shift + click |
| Add the vertices of a box | Shift + drag |
| Select all, nothing | A, Esc |
| Translate, rotate around the center of the selection | T, R, then the gizmo |
| Undo, redo | Ctrl + Z, Ctrl + Y |
| Save the levels in a `.sculpt` file | Ctrl + S |
| Turn, pan, zoom | drag, right drag, wheel |

- Changing the edited level clears the selection.
- A box only takes the vertices facing the camera, unless "see / select through" is checked.
- With a mirror plane, the images of the selected vertices (purple) follow. They are found on the surface without deltas,
  so an asymmetric edition does not break them. The status counts the selected vertices without an image.

- A `.sculpt` file has the mesh of level 0, the subdivisions and the deltas of each level, see [FORMAT.md](FORMAT.md).
  Open or drop it to go on. The history, the mirror and the view are not saved. The other formats only have the finest level.

## Tests

`npm install` once, to fetch three.js for node, then `npm test`.

## Files

```
index.html         import map and layout
main.js            entry point
src/App.js         "Viewer" tab: displayed map and view settings
src/ViewGUI.js     interface of the "Viewer" tab
src/SculptEditor.js  "Sculpting" tab: display, selection, gizmo, history
src/SculptGUI.js   interface of the "Sculpting" tab
src/Cones.js       display of dual quaternions, from DQGeometry
src/VertexSelector.js  clicks and selection box
src/sculpting/     multiresolution, without display
  Multires.js      levels, deltas, propagation
  Masks.js         recording of a subdivision, to evaluate it again
  VectorPoses.js   geometry of the vertices as vec3
  DQPoses.js       geometry of the vertices as dual quaternions
  MirrorPlane.js   mirror edition
  SculptFile.js    reading and writing of .sculpt files
src/subdivision/, src/curves/spaces.js, src/DualQuaternion.js  copied from DQGeometry
slides/            presentation, see slides/README.md
test/              node tests
libs/CMapJS/       submodule, not to be edited here
FORMAT.md          format of .sculpt files
NOTES.md           progress
```
