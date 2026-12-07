# Progress

| Phase | State |
| --- | --- |
| 1. vec3 sculptor | done (2026-12-07), to be reviewed |
| 2. Dual quaternions | done (2026-12-07), to be reviewed |

The previous app is in `SculptingWS/SculptingLegacy`, and in the `main` branch.

## Phase 1

- Schemes are not modified: `Masks` runs them once in a space that records the combinations, then evaluates these in any space.
  Only the combinations of points that changed are computed again.
- Each level has its own map: Doo-Sabin keeps no vertex, so levels can not share one.
- A delta is a translation in world axes. Details do not turn with the coarse levels: see phase 2.
- Loop and Butterfly triangulate other faces first. The diagonals may not be symmetric: some vertices then have no mirror image.
- A level is limited to 100000 vertices.

## Phase 2

- `DQPoses` replaces `VectorPoses`, nothing else changes in the levels. Deltas are in the frame of the vertex, `value = base * delta`.
  The old app used `delta * base`: details did not follow rotations.
- The vertices of the mesh start without rotation: the surface is then exactly the vec3 one.
- Mirror: a vertex on the plane only turns around the normal, the only rotations that are their own image.
- Opposite rotations can cancel each other in a mask, the point is then not defined. The edition is refused and the levels are restored.
  `LinearDQSpace.combine` (`src/curves/spaces.js`) has a threshold for this, which is not in DQGeometry: there only an exact zero is refused.
- Dragging 3 vertices of level 0 of the torus, with 18432 vertices at level 3: about 20 ms for each move, in vec3 and in DQ.

## Save format (2026-12-07)

- `.sculpt` files, see `FORMAT.md`. Deltas are stored by vertex index, so the levels must have the same order once computed again:
  level 0 is always built from a list of faces, the one that is saved.
- Butterfly is the first scheme of both tabs, the interpolating Catmull-Clark of DQGeometry is in the list.

## Slides (2026-12-07)

- New deck in `slides`, 22 slides, first version to be reviewed. Style, `reveal-three.js` and three scenes come from DQGeometry.
- Plan: problem, subdivision, levels and deltas, limit of vec3, dual quaternions, deltas in the frame of the vertex, mirror, examples, demo, limits.
- Tested in the browser at 1280 x 720: all slides and steps, gizmo with the mirror, selection, all models, geometries and schemes of the demo.
