# CMapJS — combinatorial maps

A small, dependency-light library for **combinatorial (cellular) maps**:
topology-only meshes where connectivity is stored as permutations over
*darts*, and cell geometry (positions, etc.) is attached separately as
*attributes*. The rendering layer (`CMapJS/Rendering`) and the app build on
`CMap2`; the 3-D `CMap3`, `Graph` and `IncidenceGraph` classes are available
for higher-dimensional / graph work.

The code has **tests** (`tests/cmap.test.js`, run with `node --test`) that pin
down the permutation invariants after every mutating operation — treat those as
the contract.

---

## 1. Core idea: darts + permutations

The fundamental atom is a **dart**. A dart is a single integer id (a cell of
type `dart`). All topological structure is a set of **permutations over darts**
stored as dart-container attributes:

| Relation | Added in | Meaning | Property |
|---|---|---|---|
| `d`   | CMapBase | liveness marker. `d === dart` ⇒ alive, `d === -1` ⇒ deleted | — |
| `phi1` / `phi_1` | CMap1 | order of darts around a **face** (a face = a `phi1` orbit) | `phi1` is a permutation, `phi_1` its exact inverse |
| `phi2` | CMap2 | pairs the two darts of an **edge** (an edge = a `phi2` orbit of size ≤ 2) | `phi2` is an involution |
| `phi3` | CMap3 | links faces into **volumes** | permutation |

So:
- **CMap0** — darts only, plus a `vertex` cell type (each vertex = 1 dart).
- **CMap1** — + `edge` (1 dart each) and `face` (`phi1` orbit). A 1-D complex.
- **CMap2** — + `volume` (`phi1` ∪ `phi2` orbit). A surface: vertices, edges,
  faces, and the solid a face bounds. This is what the app uses.
- **CMap3** — a 3-D map (its own `vertex`/`edge`/`face`/`connex` + inherited
  `volume`).

> **Invariants (asserted by the tests):** `phi1[phi_1[d]] === d` and
> `phi_1[phi1[d]] === d` for every live dart; `phi2[phi2[d]] === d`.
> Note `phi1` is a *cycle* (not an involution) — only `phi2` is an involution.

## 2. The two id spaces (the root of most bugs)

There are **two different integer id spaces** that must not be mixed:

- **Dart ids** — the atoms. `map.phi1[d]`, `map.newDart()`, `map.deleteDart(d)`.
- **Cell ids** — a cell of a given *cell type* (embedding). E.g. a vertex id, a
  face id. `map.newCell(emb)`, `map.nbCells(emb)`, `map.deleteCell(emb, cid)`.

An **embedding** (a.k.a. cell type, currently named `emb` throughout the code)
is a dart-indexed array `embeddings[emb]`. For a dart `d`:

- `map.cell(emb, d)` → the cell id of type `emb` that dart `d` belongs to.
- `map.setEmbedding(emb, d, cid)` → point dart `d` at cell `cid` (fixing up
  reference counts of the old/new cells).

Because embedding arrays are **indexed by darts**, code that does
`embeddings[emb][cellId] = null` is wrong (it nulls a dart slot, not the cell's
darts). `CMapBase.deleteCell` handles this correctly by un-embedding the cell's
own darts via `foreachDartOf(emb, cid, …)` first.

## 3. Traversal & markers

- `map.foreachDart(func)` — every live dart (skips `d === -1`).
- `map.foreach(emb, func, {useEmb})` — one call per cell of type `emb`
  (`useEmb` true ⇒ dedup by cell id, false ⇒ dedup by orbit).
- `map.foreachDartOf(emb, cid, func)` — the darts belonging to cell `cid`.
- `map.nbCells(emb)`, `map.nbDarts()`, `map.nbDartsOfOrbit(emb, cid)`.

Markers are cheap plain arrays (no pooling):
- `map.newMarker(emb)` → a **cell marker** (when `emb` given) or a **dart
  marker** (when `undefined`).
- `mark/unmark/marked`, `markCell/unmarkCell/markedCell`, `remove()` (clears).
- `markAsBoundary` / `isBoundary` / `markCellAsBoundary` / `isBoundaryCell`.

## 4. Operations (representative)

CMap1: `addFace(n)`, `cutEdge(ed)`, `collapseEdge(ed)`, `splitVertex(vd)`.
CMap2: `closeHole(d0)`, `close()`, `cutEdge`, `collapseEdge`, `splitVertex`,
`cutFace(fd0, fd1)`, `mergeFaces(ed)`, `flipEdge(ed)`, `addPrism(n)`,
`addPyramid(n)`, `getDual()`. CMap3: `cutEdge`, …

Most operations take a `setEmbeddings` flag; pass `false` when you are driving
the lower-level permutation yourself (as the higher-level overrides do).

## 5. IO & formats

| Class | File | Formats |
|---|---|---|
| CMap2 | `IO/SurfaceFormats/CMap2IO.js` | `off`, `obj` |
| CMap3 | `IO/VolumesFormats/CMap3IO.js` | `mesh` |
| Graph | `IO/GraphFormats/GraphIO.js` | `cg` |
| IncidenceGraph | `IO/IncidenceGraphFormats/IncidenceGraphIO.js` | `ig` |

All loaders take a string and return a map; all exporters take a map and return
a string. The surface geometry contract shared by OFF/OBJ is
`{ v: [[x,y,z],…], f: [[i0,i1,i2],…] }` (0-based index triangles).

## 6. Worked example (CMap2)

```js
import { loadCMap2, exportCmap2 } from './IO/SurfaceFormats/CMap2IO.js';

const map = loadCMap2('off', offString);   // or 'obj'

const vertex = map.vertex;
const position = map.getAttribute(vertex, 'position');   // Vector3 per vertex
position[0].add(new THREE.Vector3(0.1, 0, 0));          // move a vertex

// one face, its three corner darts:
map.foreachDartOf(map.face, someFaceId, d => {
  console.log(map.cell(vertex, d), map.phi1[d], map.phi2[d]);
});

const off = exportCmap2(map, 'off');        // back to a string
```

## 7. Invariants to preserve when editing the core

- `phi1`/`phi_1` remain exact inverses; `phi2` remains an involution.
- Deleting a dart unsews it from every permutation *before* `deleteDart`
  (callers' contract — `deleteDart` does not rewire neighbours).
- `deleteElement` clears a freed index's attribute slots so a reused id never
  surfaces a stale value; the `d` liveness marker is re-asserted afterwards in
  `deleteDart` (it is itself a dart-container attribute).

See `CMapJS/TODO` for the open (larger) items: `map.copy/clone`, a
`CMap2.call(cmap1)` upcast, `isIncidentToBoundary`, and the `emb → cellType`
rename.
