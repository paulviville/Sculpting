# Sculpted surfaces: `.sculpt` files

A JSON text with the coarsest mesh, and the subdivision and deltas of each level. The surfaces of the levels are not stored:
they are computed again, with the same values.

```json
{
  "format": "multires-sculpt",
  "version": 1,
  "name": "tetrahedron",
  "geometry": "vec3",
  "mesh": {
    "vertices": [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]],
    "faces": [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]
  },
  "levels": [
    { "nbVertices": 4, "deltas": [[0, [0.5, 0, 0]]] },
    { "scheme": "butterfly", "nbVertices": 10, "deltas": [] }
  ]
}
```

| Field | Content |
| --- | --- |
| `geometry` | `vec3`, `dq-shortest-path`, `dq-given-signs` or `dq-screw` |
| `mesh` | Level 0 without its deltas. Faces are lists of vertex indices |
| `levels` | Level 0 first. The level i is the subdivision of the level i - 1, deltas included |
| `scheme` | `butterfly`, `catmull-clark`, `catmull-clark-interpolating`, `doo-sabin`, `loop`, `sqrt2` or `sqrt3`. Not in level 0 |
| `nbVertices` | Number of vertices of the level, checked when the file is read |
| `deltas` | `[vertex, delta]` for each edited vertex |

A delta is:
- with `vec3`, the translation `[x, y, z]` added to the position given by the subdivision;
- with dual quaternions, the 8 numbers of a unit dual quaternion, real `x, y, z, w` then dual `x, y, z, w`.
  It is multiplied on the right of the one given by the subdivision: `value = base * delta`.

The vertices of level 0 are in the order of `mesh` in the files written by the app. With faces written by hand, it can be another one.
The order on the other levels is the one in which
`Multires` visits the subdivided map: it depends on the order of the faces of `mesh`, and on the code of the schemes and of CMapJS.
If a change of this code changes the order of the vertices, `version` has to change too. `nbVertices` only detects another number of vertices.
