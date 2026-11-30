# Sculpting — Code Review & Improvement Plans

Date: 2026-11-30

**Execution status (same day):**
- ✅ **Bootstrap** — git repo, `.gitignore`, `package.json`, portable Node v24, `three@0.187.0` + `lil-gui` installed, `node --test` runner (`tests/`).
- ✅ **Plan B (DualQuaternion)** — full rewrite (`DualQuaternion.js`, three-independent, pinned world-frame convention), 26 passing tests incl. `Matrix4` cross-checks and an app-flow test; `MeshHandler`/`TransformTool` call sites fixed (`L = P'·P⁻¹`, `newPose = L·P`, `getTranslation()`). Commit `d4745a1`.
- ✅ **Plan C (three.js)** — vendored r124 `CMapJS/Libs/` removed; all imports now bare `three` + `three/addons/*` + `lil-gui` via an import map in `index.html`; `Renderer.js` rewritten on BufferGeometry (duplicated-vertex flat shading, `update_pos` refills position + recomputes normals, guarded `delete()`); TransformControls no longer scene-added (r169+), `setMode`/`setSpace` added, listeners registered once, `refresh()` after subdivision; physical-light intensities, `setPixelRatio`, `SRGBColorSpace`, `setAnimationLoop`; `tooldID`→`toolGen`, real OFF download, stale-tool cleanup; dead files deleted (`displayOnly.js`, `RendererSpherical.js`). 29/29 tests pass. **C0 visual baseline still needs a browser** (see C5).
- ✅ **Plan A (CMapJS) — core done.**
  - **A1 bug fixes** (commit `1d1c104`): marker system simplified (dropped dead pool + deduped `newMarker`; `remove()` now just clears; `foreachAdjacent` dedups correctly + `marker.remove()`); `deleteCell` un-embeds the cell's darts; `DartMarkerProto.unmark` fixed (`false`) + `marked()` null-safe; `deleteDart` re-asserts the `d` liveness marker after `deleteElement` clears it; `AttributeContainer.deleteElement` clears a freed index's attribute slots (no stale values); `CMap1.splitVertex` `phi_1(vd)`→`phi_1[vd]`; `CMap2.addPyramid` `phi1[d]`→`phi1[d1]`; `Graph.disconnectVertices` `d0`→`vd0`; debug logs removed from `IncidenceGraph.cutFace`, `CMap2.collapseEdge`; CMap3 dangling no-op placeholders deleted.
  - **A2 tests** (commit `1d1c104`): `tests/cmap.test.js` — φ₁/φ₋₁ inverse + φ₂ involution invariants after every op, CMap1 addFace/cutEdge/collapseEdge/splitVertex, CMap2 cutEdge/flipEdge/cutFace/addPyramid/addPrism on a loaded tetrahedron, plus OFF and OBJ round-trips.
  - **A5 IO tidy** (commit `388b2f8`): deleted 8 zero-byte stubs + the duplicated `Volumes_Formats/` folder + dead `Utils/Display.js`; implemented OBJ import/export (wired into CMap2IO); removed IO debug spam. Real OFF download was already present in `main.js.saveMesh`.
  - **Docs**: `CMapJS/README.md` (dart-permutation model, the dart-id vs cell-id distinction, class hierarchy, invariants, worked example); `unsewPhi1`/`collapseEdge` docstrings corrected.
  - **Remaining (larger, deferred):** A3 architecture (split `CMapBase`, `emb`→`cellType` rename, `map.copy/clone`, `CMap2.call(cmap1)` upcast) and A4 typed-array positions — both high-risk, best done with a browser for visual/perf validation. **C0/C5 still need a browser** for the visual baseline + interaction pass.

**Gotchas discovered while executing (r187):**
- `Matrix4.compose()` reads `quaternion._x/_y/_z/_w` (Quaternion backing fields) — plain `{x,y,z,w}` objects fed to `makeRotationFromQuaternion`/`compose` **silently produce NaN**. Always pass real `THREE.Quaternion`s.
- `Matrix4.makeRotationTranslation` and `applyToVector3` are gone — use `makeRotationFromQuaternion(q).setPosition(x,y,z)` and `vector.applyMatrix4(m)`.
- `Quaternion.setFromAxisAngle` does **not** normalize the axis (older three did) — normalize first.

---

Scope: `CMapJS/` (combinatorial maps library), `DualQuaternion.js`, and the three.js
rendering stack (`main.js`, `MeshViewer.js`, `MeshHandler.js`, `TransformTool.js`,
`CMapJS/Rendering/`, `CMapJS/Libs/`).

---

## 1. Current state (executive summary)

| Area | State |
|---|---|
| **CMapJS core** (`CMap/CMap0-3`, `AttributeContainer`, `Graph`, `IncidenceGraph`) | Clever dart-permutation design, but **no tests**, several real bugs (crashers + logic errors), duplicated/misnamed abstractions, TODO list already acknowledges missing docs |
| **CMapJS IO** | OFF works; OBJ/Ply/Loaders/Exporters files are **empty (0 bytes)**; a **duplicated folder** `VolumesFormats` vs `Volumes_Formats` (identical contents); `displayOnly.js` imports a **non-existent path** (`Surface_Formats`) |
| **CMapJS Rendering** | Written against the **legacy `THREE.Geometry` / `Face3` / `FaceColors` API** (pre-r125); works only because vendored three r124 still auto-converts; `displayOnly.js` / `RendererSpherical.js` are dead/broken |
| **DualQuaternion** | `transform()` and `invert()` are **mathematically wrong** for rotated transforms; lerp is non-normalized; no tests; per-vertex storage is extremely allocation-heavy |
| **App** | Works for basic flow; debug `console.log`s everywhere; `saveMesh` only logs to console; TransformTool leaks listeners and goes stale after subdivision; DQ usage compounds the DQ bugs |
| **three.js stack** | **Vendored three r124 (Aug 2020)** + hand-copied OrbitControls/TransformControls + dat.gui + stats. ~6 years behind; blocks BufferGeometry-only future APIs |
| **Tooling** | **No git repo, no package.json, no tests, no lint** |

Biggest risks, in order:

1. **DualQuaternion math is wrong** — every sculpted rotation is computed with broken
   `transform()`/`invert()`; results are silently incorrect (only pure translations come
   out right).
2. **Renderer is built on removed APIs** — the legacy-Geometry path was removed in three
   r125; the next three.js upgrade breaks the whole render pipeline until
   `CMapJS/Rendering/Renderer.js` is rewritten.
3. **CMap core bugs** — a few one-line crashers (`phi_1(vd)`, `phi1[d]`) and logic bugs
   (adjacency dedup, marker `unmark`, cell deletion) sit in the foundation everything else
   uses.

---

## 2. Review findings (details)

### 2.1 CMapJS core

**Bugs (crashers):**

- `CMap/CMap1.js:159` — `splitVertex`: `let d0 = this.phi_1(vd);` calls an array as a
  function → `TypeError`. Should be `this.phi_1[vd]`.
- `CMap/CMap2.js:439` — `addPyramid`: `this.sewPhi2(this.phi_1[d0], this.phi1[d]);` —
  `d` is undefined (should be `d1`) → `TypeError`.
- `CMap/Graph.js` — `disconnectVertices`: the edge-embedding block references `d0`,
  which is not in scope → `ReferenceError` whenever edges are embedded.

**Bugs (logic):**

- `CMap/CMapBase.js:295` — `DartMarkerProto.unmark` does `this[d] = true;` (marks
  instead of unmarking). Compare the correct `CellMarkerProto.unmark` at line 313.
- `CMap/CMapBase.js:250,257` — `this.newMarker` is **defined twice**; the second
  definition (always allocate) shadows the marker-pool version, so the pool is dead code
  and `MarkerRemover.remove()` callers are the only ones getting any reuse.
  `this.storedMarkers = []` is also assigned twice (lines 13–14).
- `CMap/CMapBase.js:204,210` — `foreachAdjacent`: after discovering `adjc` it marks
  `cd` (the *original* cell) instead of `adjc`, so the dedup never works and **every
  adjacent cell is visited repeatedly**.
- `CMap/CMapBase.js:67` — `deleteCell`: `embeddings[emb][e] = null;` uses a **cell id as
  a dart id**. The embedding arrays are indexed by darts; this nulls the wrong slot and
  leaks the cell's real embeddings.
- `CMap/CMap1.js` — `unsewPhi1(d0)` isolates `phi1[d0]` (the *next* dart), not `d0`,
  contradicting its docstring and the way `collapseEdge` uses it (it deletes `ed`,
  which stays in the face cycle → dangling references).
- `CMap/CMap2.js` — `getDual()`: mixes darts and cell ids (`dualDart[ed]` where `ed`
  iterates *cells* of the edge type; `dualDart[this.phi2[d]] = fd` keyed by the
  neighbour dart). Needs a rewrite or removal until tested.
- `CMap/CMap3.js:448-450` — dangling placeholder statements
  `this.collapseEdge; this.mergeFaces; this.mergeVolumes;` (no-ops; `mergeVolumes`
  doesn't exist anywhere).
- `CMap/CMap3.js` — `degree()`/`codegree()` are copy-pasted from CMap2 and are wrong
  for 3-cells (e.g. `case this.face: degree = 1;` for a 3-face that has up to 2
  volumes; no `volume` codegree).
- `CMap/CMap2.js:234` — leftover `console.log(d, vid0)` in `collapseEdge`; the adjacent
  `// this.deleteCell(vertex, vid1); // should remove this and test` shows an
  unresolved known issue.
- `CMap/CMap2.js:99`, `CMap/CMap3.js:187,213` — traversals create markers and never
  call `marker.remove()` (leak; see also commented-out `// marker.remove();` at
  CMap3.js).
- `CMap/AttributeContainer.js` — `deleteElement()` does not clear the attribute values
  at the freed index; when the id is reused by `newElement()`, **stale values reappear**
  (e.g. a stale `position[vid]` Vector3 survives if the new owner doesn't overwrite).
- `CMap/CMapBase.js` — `deleteDart()` doesn't repair other permutations that still
  point at the deleted dart (contract: callers must unsew first — never documented).
- `CMap/IncidenceGraph.js:355,363` — `console.log(inside)` / `console.log(first, second)`
  debug leftovers in `cutFace`.

**Design / maintainability:**

- `emb` (embedding) is used for "cell type" — the TODO already proposes renaming to
  `celltype`. The `useEmb` option of `foreach()` has inverted/confusing semantics
  (true = *embedded* = use cell marker).
- `CMapBase` mixes 4 concerns: permutation store, cell containers, markers/traversal,
  and boundary marking — 338 lines of function-object style that is hard to test.
- No `clone()/copy()` (TODO item), no casting `CMap2.call(cmap1)` (TODO item).
- `addPrism`/`addPyramid` contain the same 4× duplicated "repair embeddings" block.
- `nbDartsOfOrbit`, `degree`, `codegree` semantics differ per level without
  documentation.
- No JSDoc on the core API; `CMapJS/TODO` itself ends with
  "STOP PROCRASTINATING DOCUMENTATION".

### 2.2 CMapJS IO

- **Empty files (0 bytes):** `IO/Loaders.js`, `IO/Exporters.js`,
  `IO/SurfaceFormats/Obj.js`, `IO/SurfaceFormats/Ply.js`, `IO/GraphFormats/Cgr.js`,
  `IO/GraphFormats/Skel.js`, `IO/VolumesFormats/Volumes.js` (×2 folders).
- **Duplicated folder:** `IO/VolumesFormats/` and `IO/Volumes_Formats/` are byte-identical
  (`CMap3IO.js`, `Mesh.js`, `Volumes.js`).
- `CMap2IO.js` — `console.table(position)` and `map.debug()` on every load; `saveMesh`
  in `main.js:126` does `console.log(exportCmap2(...))` — the OFF export is **logged,
  never downloadable**.
- `mapFromGeometry` uses an O(1+avg²) dartPerVertex list for φ2 sewing — fine for the
  bundled primitives, will hurt on real meshes.

### 2.3 CMapJS Rendering (three.js-dependent)

- `Rendering/Renderer.js` — uses removed/deprecated API:
  - `new THREE.Geometry()` + `geometry.vertices = position` (faces, line 195-ish),
  - `new THREE.Face3(...)` (lines 209, 308),
  - `vertexColors: THREE.FaceColors` (lines 227, 253),
  - `geometry.verticesNeedUpdate = true` (`update_pos`, line 41),
  - `THREE.SphereGeometry` / `THREE.CylinderGeometry` as **legacy Geometry** feeding
    `InstancedMesh` (lines 57, 117) — only works because r124 still auto-converts.
  - `InstancedMesh(geometry, material, maxId + 1)` — sized by max *cell id*, not cell
    count (wasteful after deletions).
  - `volumes` block: `markerVertices` created and never used; `mesh_center` computed
    and never used; per-volume legacy-Geometry meshes.
- `Rendering/RendererSpherical.js` — `this.curvedFaces = (!face) ? undefined : true;`
  (assigns a boolean, not a renderer); legacy `THREE.Geometry` for geodesics.
- `Rendering/displayOnly.js` — **broken import** `../IO/Surface_Formats/CMap2IO.js`
  (folder is `SurfaceFormats`); custom `gl_VertexID` shader; not referenced anywhere →
  dead code that can't even load.
- `RendererCellProto.delete()` — `this.mesh.parent.remove(this.mesh)` crashes when the
  mesh was never added (parent undefined).

### 2.4 App layer

- `main.js`
  - `tooldID` typo (line 82 ff.) — "toolId" or `toolGen` intended.
  - `window.transformTest` global debug hook (line ~143).
  - `console.log` in `mouseDown` (182, 185) and keyup handler (224); `keyHeld` map is
    written but never read.
  - `loadMesh()` creates a new `MeshHandler`/`MeshViewer` but never clears
    `settings.tools` → **stale TransformTools** referencing the previous mesh after any
    mesh reload.
  - `closeTool()` dereferences `this.activeTool` without a guard.
  - No `renderer.setPixelRatio(window.devicePixelRatio)` → blurry on HiDPI.
- `MeshHandler.js`
  - `#applyTransform`: `vpos.multiply(transform)` — composes **position × transform**.
    For dual quaternions, transforming a point is `transform × position`; the current
    order only happens to be fine for pure translations.
  - `#setPositions` (307, 313): position recovered via
    `dq.transform(new Vector3(0,0,0))` — depends on the broken `DualQuaternion.transform`
    (see 2.5). With the current math this returns `R·(t+0)` semantics, i.e. the
    translation is *rotated*, and any real part rotation silently distorts positions.
  - `updatePositions()` cascades a full recompute of **all** later generations on every
    drag frame — O(V × generations) per mousemove.
  - Positions are stored as DQ objects: each DQ = 2 `THREE.Quaternion` objects →
    ~2 object allocations + 16 floats per vertex per generation. Should be flat
    `Float32Array`s (see Plan B).
  - `console.log(newGeneration)` (114), `console.log(vid, generationId)` (266).
  - Own `#topologicalButterfly` duplicates (worse: diverges from) the CMapJS
    `Butterfly.js` / `Utils/Subdivision.js` machinery — two butterfly implementations.
- `TransformTool.js`
  - `show()` adds `change`/`dragging-changed` listeners **every time** (line 175) with
    fresh bound callbacks; `hide()` never removes them → `#onChange` runs N times after
    N shows.
  - `#vertices` is captured once in the constructor (line 32); after a subdivision the
    vertex list, instanced count and raycast→vertex mapping are all **stale**.
  - `#computeTransform` (line 118): `dq0.invert()` — uses the broken `invert()`.
  - `#updateRenderer`/`#updateMatrix`/`#setTarget`: `dq.multiply(trans)` — same wrong
    composition order as MeshHandler; `dq.transform(new Vector3())` — same broken call.
  - `#dummy` is created in `initializeTransformControl` but `show()`/`#setTarget` assume
    it exists — fragile ordering.
- `MeshViewer.js`
  - `console.log(params)` (16), `console.log(facesMesh)` (28).
  - `updateFacesPos()` relies on the legacy `verticesNeedUpdate`/`normalsNeedUpdate`
    flags — must change with the three.js update.
  - Every `update*()` fully destroys and rebuilds geometry (delete → create → addTo) —
    expensive; a needsUpdate-based path is much cheaper.

### 2.5 DualQuaternion.js

Convention in use: `DQ = (q, q*)` with `q* = ½·q·t̂` (rotation `q`, translation `t`),
point `p` encoded as `(1, p̂)` **without** the ½ (see `transform()`).

- **`transform(p)` (line 261) is wrong.** With the ½-missing point encoding and the
  `T·p̂·T̄` sequence, the method returns `R·(p + t)` instead of the correct
  `t + R·p`. All call sites use `dq.transform(new Vector3(0,0,0))`, which yields
  `R·t` — correct only when `R` is identity (pure translation). **Every rotated
  sculpting operation is computed incorrectly.**
- **`invert()` (line 139) is wrong.** It computes `(q̄, q*̄)/|q|²`, but from the dual
  product rule `(q_r,q_d)·(a,b) = (q_r·a, q_d·a + q_r·b)` the inverse dual part must be
  `b = −q̄·q_d·q̄` (no conjugation of `q_d`, and sandwiched by `q̄`). Verified
  numerically for a 90° rotation + translation. `TransformTool.#computeTransform`
  depends on it → stored local transforms are wrong for anything with rotation.
- `lerp` / `lerpShortest` (162 ff.): component-wise lerp without re-normalization →
  intermediate DQs are non-unit and translations drift. Should slerp the real part,
  nlerp the dual, then renormalize.
- `addScaledDualQuaternion` (58): allocates a clone per call; used in hot butterfly
  weight loops.
- `dot()` (94) only uses the real part — fine for sign tests, misleading name for a
  general dot.
- Missing: `transformVector`/`transformDirection` (the *correct* point mapping),
  `slerp`, `setFromMatrix4`, `decompose`, `equalsEpsilon`, flat-array
  (`Float32Array`) import/export for bulk storage, `makeScaleFree`.
- **No tests at all** for a math class whose core methods are wrong.

### 2.6 three.js stack & tooling

- `Libs/three.module.js` is **r124** (2020). `OrbitsControls.js` and
  `TransformControls.js` are hand-copied examples from the same era; `dat.gui` and
  `stats` are vendored (stats is unused).
- Legacy-Geometry usage (2.3) means **any** three.js bump to r125+ breaks rendering
  until `Renderer.js` is rewritten — the update is not optional to modernize.
- No `package.json`, no lockfile, no git (the repo isn't under version control),
  no test runner, no linter. `.vscode/settings.json` only sets a Live Server port —
  the app is served as static files with bare relative ESM imports.
- `dat.gui` is unmaintained (fine to keep short-term; `lil-gui` is the drop-in
  replacement).

---

## 3. Plan A — CMapJS

Goal: a correct, documented, tested CMap core where operations are provably
well-formed.

### A1. Fix known bugs (start here; each is small)

| # | Fix | Where |
|---|---|---|
| 1 | `unmark` → `this[d] = false` (or `delete this[d]`) | CMapBase.js:295 |
| 2 | Remove duplicate `newMarker` / `storedMarkers`; pick one marker strategy (pooled + mandatory `remove()`, or plain objects) and enforce it at every call site (CMap2.js:99, CMap3.js:187/213, Renderer.js) | CMapBase.js:13-14, 250-258 |
| 3 | `foreachAdjacent` mark `adjc`, not `cd` | CMapBase.js:210 |
| 4 | `deleteCell` unembeds the cell's darts (iterate `foreachDartOf(emb, e)`), doesn't null `embeddings[emb][e]` | CMapBase.js:67 |
| 5 | `phi_1(vd)` → `phi_1[vd]` | CMap1.js:159 |
| 6 | `this.phi1[d]` → `this.phi1[d1]` | CMap2.js:439 |
| 7 | `unsewPhi1` removes `d0` itself; re-derive `collapseEdge` accordingly | CMap1.js |
| 8 | Fix `disconnectVertices` scope bug | Graph.js |
| 9 | Drop `console.log`s in `IncidenceGraph.cutFace` (lines 355, 363) | IncidenceGraph.js |
| 10 | Implement or delete `collapseEdge/mergeFaces/mergeVolumes` placeholders; fix CMap3 `degree`/`codegree` for 3-cells | CMap3.js:448-450 |
| 11 | `deleteElement` clears all attribute slots at the freed index | AttributeContainer.js |
| 12 | Remove dead code (`markerVertices` in Renderer volumes, commented `catmullClark_inter`, commented blocks in CMapBase/CMap2) | various |

### A2. Test infrastructure (do alongside A1, not after)

- Add `package.json` + a test runner that works in plain Node (`node:test` or vitest).
  The CMap core only imports three for `Vector3` — either keep that (three loads fine in
  Node) or decouple geometry into plain arrays (recommended long-term, see A4).
- **Invariant suite** run after *every* mutating operation on random small maps:
  - φ₁/φ₂(/φ₃) are involutions; φ₋₁ is the inverse of φ₁.
  - Cell orbits are consistent: `cell(emb, d) == cell(emb, d')` ⇔ same orbit.
  - `nbCells`/`nbDarts` match container refcounts (no leaks).
  - Euler characteristic / boundary dart counts for expected operations.
- **Operation tests**: `addPrism`, `addPyramid`, `cutEdge`, `cutFace`,
  `collapseEdge`, `splitVertex`, `closeHole`, `flipEdge`, `mergeFaces` — assert exact
  cell counts and connectivity on known small cases (e.g. tetrahedron → prism → …).
- **IO round-trips**: OFF → CMap2 → OFF (stable vertex/face counts); same for the
  volume formats once the folder duplication is resolved.

### A3. Architecture cleanup

- Split `CMapBase` responsibilities: **permutations** (φ store) / **cells**
  (attribute containers) / **traversal** (markers, foreach family) / **boundary**.
- Rename `emb` → `cellType` (TODO already asks); rename `useEmb` → `markCells`;
  document the dart/cell id distinction prominently (it is the root of half the bugs
  above — `deleteCell`, `getDual`, `IncidenceGraph` all mix the two spaces).
- Implement TODO items: `map.copy()/clone()`, `set_cellEmbedding`, `degree`/`codegree`
  completed for all levels, `isIncidentToBoundary`, casting `CMap2.call(cmap1)`,
  `phi(path, d)` unified across levels (exists in CMap1 — extend properly).
- DRY the embedding-repair blocks (`addPrism`/`addPyramid`/CMap3 ops) into one
  helper: `repairEmbeddings(dart, ...cellTypes)`.
- JSDoc every public method; write `CMapJS/README.md` with the dart-permutation model,
  the id spaces (dart ids vs cell ids), and a worked example (the TODO's "document
  CMapBase / CMap0 / Renderer / All" item).

### A4. Data-model modernization (bigger, after A1–A3)

- Back vertex positions with **typed arrays** (`Float32Array`) instead of
  `Vector3`-in-JS-array. This is a prerequisite for cheap BufferGeometry uploads
  (Plan C) and kills a huge allocation count. Keep a thin `Vector3` view API for
  modeling code that wants it.
- Consider a single `AttributesContainer` per level with named typed attributes
  (position: f32×3, parent: i32, …) — the current "array of any JS values" model is
  what makes stale-value bugs (A1.11) possible.

### A5. IO & Modeling tidy-up

- Delete or fill the 0-byte files (`Obj.js`, `Ply.js`, `Loaders.js`, `Exporters.js`,
  `Cgr.js`, `Skel.js`, `Volumes.js`); delete one of the two `VolumesFormats` folders;
  fix the `displayOnly.js` import or delete the file (recommend delete — it's unused).
- Implement OBJ + PLY import (they're small, and the `{v, f}`/`{v, hex}` geometry
  contract already exists).
- Real file download for export (Blob + `URL.createObjectURL`) instead of
  `console.log`.
- Modeling: remove `console.log(pos)` in CatmullClark; add boundary handling to the
  subdivision schemes; **converge on one butterfly** — let `MeshHandler` use the
  CMapJS `cutAllEdges`+`quadrangulateAllFaces`/`triangulateAllFaces` utilities instead
  of its private `#topologicalButterfly`.

---

## 4. Plan B — DualQuaternion

Goal: a small, *correct*, tested DQ class with a documented convention, plus a
flat-buffer bulk API so the app stops storing one object graph per vertex.

### B1. Pin the convention (write it in the header comment)

- `DQ = (q, q*)`, `q* = ½·q·t̂` (rotation `q`, translation `t`) — keep the existing
  factory convention.
- Point `p` ⇒ `p̂ = (1, ½·p̃)` — **add the missing ½** (or switch to the no-½
  convention everywhere; pick one, test both endpoints).
- State explicitly: transforming a point = `T·p̂·T̄`; transforming a direction =
  `q·v̂·q̄`.

### B2. Fix the math (with a test for each fix)

1. `transform(p)` → implement as `T·p̂·T̄` under the pinned convention; result must
   equal `t + R·p`. Add `transformDirection(v)` = `R·v`.
   - Tests: pure translation, pure rotation, combined; compare against
     `new Matrix4().makeRotationTranslation(...)` on the same inputs.
2. `invert()` → `(q̄, −q̄·q*·q̄)/|q|²` (dual part: no conjugation of `q*`, sandwiched
   by `q̄`).
   - Tests: `q·q⁻¹ ≈ identity` and `q⁻¹·q ≈ identity` for random rotations +
     translations; `setFromTranslation(t).invert()` ≈ `setFromTranslation(−t)`.
3. `lerp`/`lerpShortest` → slerp real part, nlerp dual part, renormalize; keep the
   sign-flip for shortest path.
   - Tests: endpoints exact, midpoints unit, translation of a pure-translation pair is
     the linear midpoint.
4. Add `slerp(dq0, dq1, t)` static (the canonical DQ blend — this is the whole point
   of using DQs over matrices).
5. Add `equalsEpsilon`, `fromBuffer(Float32Array, offset)`, `toBuffer`,
   `setFromMatrix4`, `decompose(position, quaternion)`; keep `toArray`/`fromArray`.
6. `addScaledDualQuaternion` → zero-allocation (temp scratch), and add
   `makeScaleFree()` so weighted sums (butterfly weights) are one pass.

### B3. Storage model (app side)

- Replace per-vertex DQ objects in `MeshHandler` with **one `Float32Array(16) per
  generation attribute** (real: 4, dual: 4, padded to 16 if desired) + a `DualQuaternion`
  view that can be loaded at index `i`. Same for `transforms*`.
  - This alone removes ~8 object allocations per vertex per generation and makes the
    per-frame cascade in `updatePositions()` far cheaper.
- Re-derive the app call sites with the fixed API:
  - `MeshHandler.#applyTransform`: `transform.multiply(position)` (transform on the
    left), not `position.multiply(transform)`.
  - `MeshHandler.#setPositions`: `dq.decompose(pos)` or `dq.getTranslation()` +
    `dq.getRotation()` — no more `transform(Vector3(0,0,0))` trick.
  - `TransformTool`: same substitutions; also fix the listener accumulation and the
    stale-vertex-list issues (2.4).
- Keep `DualQuaternion.js` three-independent if possible (plain 4-component quats), so
  it stays usable without the renderer; three's `Quaternion` can be an optional
  adapter. (Nice-to-have, not required.)

### B4. Acceptance criteria

- Full unit suite green (identity, factory round-trips, product/inverse,
  transform vs Matrix4 equivalence on random data, slerp properties).
- A `window`/console dev helper that drags a vertex with a rotation shows the same
  result as the equivalent `Matrix4` transform (visual + numeric check).
- No per-vertex object allocation on the hot path (`updatePositions` measurable in
  Node on a 10k-vertex generation).

---

## 5. Plan C — three.js render update

Goal: move from vendored **r124** to the current stable release on a reproducible
setup, rewrite the renderer on **BufferGeometry**, and fix the
color/light/controls APIs that changed along the way.

### C0. Baseline & tooling (before touching anything)

1. `git init` + initial commit (the tree is not under version control — this is the
   single most important step before the rewrite).
2. Add `package.json` (`npm i -D three`), decide the import strategy:
   - **Option B (recommended now): import map, no bundler.**
     ```html
     <script type="importmap">
     { "imports": {
         "three": "node_modules/three/build/three.module.js",
         "three/addons/": "node_modules/three/examples/jsm/"
     } }
     </script>
     ```
     Works with the current "static files + ES modules" setup (Live Server is fine).
   - Option C (later): add Vite/esbuild for tree-shaking + test integration.
3. Capture the r124 visual baseline: screenshots of each primitive at 0/3/5
   subdivisions, with/without vertex+edge overlays, same camera/lighting — for visual
   regression comparison after the migration.

### C1. Swap the libraries

- Delete `Libs/three.module.js`, `Libs/OrbitsControls.js`, `Libs/TransformControls.js`.
- Import:
  - `three` (core),
  - `three/addons/controls/OrbitControls.js`,
  - `three/addons/controls/TransformControls.js`.
- Replace `Libs/dat.gui.module.js` with `lil-gui` (same API shape: `add`,
  `addColor`, `addFolder`, `onChange`) — or keep dat.gui if you prefer; it still works.
- Delete `Libs/stats.module.js` (unused).
- Update all `import ... from './CMapJS/Libs/three.module.js'` sites
  (main.js, MeshViewer.js, MeshHandler.js, TransformTool.js, meshes.js, CMapJS
  Rendering/IO/Modeling files).

### C2. BufferGeometry rewrite (the core of the update)

Everything legacy-Geometry in `CMapJS/Rendering/Renderer.js` becomes explicit
BufferGeometry:

1. **Faces** — build:
   - `position: Float32BufferAttribute` (write out of the CMap `position` attribute —
     with Plan A4's typed-array positions this is a near-zero-copy `copy`),
   - `index: BufferAttribute` (Uint16/Uint32 by vertex count) from the fan
     triangulation `f_ids[0], f_ids[i-1], f_ids[i]`,
   - normals: keep the current look with **flat shading via duplicated vertices** or
     `computeVertexNormals()` + `flatShading: true`; the old `Face3`-per-triangle +
     `computeFaceNormals` look is best reproduced by one vertex per triangle face.
   - Replace `update_pos()` with `geometry.attributes.position.needsUpdate = true`
     (+ normals if recomputed). This also lets `MeshViewer.updateFacesPos` stop
     rebuilding the whole mesh.
   - `THREE.FaceColors` → per-vertex `color` attribute + `vertexColors: true`
     (boolean) only where per-instance/vertex colors are actually used.
2. **Vertices** — keep `InstancedMesh`, but:
   - `SphereGeometry` is a BufferGeometry in modern three (no code change),
   - count = actual cell count, not `maxId + 1`;
   - `instanceMatrix.needsUpdate = true` on move (already done in `move()` — keep).
3. **Edges** — keep the instanced-cylinder approach (works unchanged with buffer
   geometries); verify the `CylinderGeometry` orientation matrix still matches
   (it will — it's plain math).
4. **`RendererSpherical.js`** — port geodesics to `LineSegments` with a
   `Float32Array` position buffer, or delete (it's unused by the app). Note
   `linewidth` is ignored on most platforms regardless of version.
5. **`displayOnly.js`** — delete (broken import, unused). If the hex-volume viewer is
   wanted again, re-port it later with `RawShaderMaterial` on WebGL2 (guaranteed since
   r163, so `gl_VertexID` is fine).
6. **`RendererCellProto.delete()`** — guard the `parent` (fix the crash when a cell
   renderer was never added).

### C3. API changes to make along the way (r125 → current)

| Change | Action |
|---|---|
| `Geometry`/`Face3` removed (r125) | covered by C2 |
| `THREE.Math` → `MathUtils` (r137) | search-and-fix in app code (controls come pre-fixed from addons) |
| `vertexColors` is a boolean (r132+) | covered by C2 |
| `outputEncoding/sRGBEncoding` → `outputColorSpace/SRGBColorSpace`, ColorManagement on by default (r152) | set `renderer.outputColorSpace = THREE.SRGBColorSpace` explicitly; re-tune the palette hexes (they are now interpreted as sRGB — expected, and nicer) |
| Physical light units, `useLegacyLights` gone (r155+) | `PointLight` intensity 1 at ~13 units distance will be **nearly black** with default `decay = 2`. Raise intensity (≈ 100–300) or set `decay = 0`, and re-tune `AmbientLight 0.5`. Screenshot-compare against the C0 baseline |
| WebGL2-only (r163+) | nothing to do (no WebGL1 paths in use) |
| `TransformControls`: **do not add to scene** (r169+) | remove `this.#scene.add(this.#transformControl)` (TransformTool.js:172); keep `.attach(dummy)` and the event names (`change`, `dragging-changed`) |
| `renderer.setPixelRatio(window.devicePixelRatio)` | add in main.js (missing today → blurry HiDPI) |
| Optional: `renderer.setAnimationLoop(mainloop)` | cleaner than manual `requestAnimationFrame`; behavior identical |

### C4. App fixes to bundle in (small, while we're in there)

- `main.js`: rename `tooldID` → `toolGen`; delete `window.transformTest` + stray
  `console.log`s; clear `settings.tools` in `loadMesh()`; guard `closeTool()`.
- `TransformTool.js`: register listeners once (in `initializeTransformControl`),
  remove on `hide()`; rebuild the instanced tool when the generation's vertex list
  changes (expose a `refresh()` called by `subdivide()`); use the fixed DQ API (B2/B3).
- `MeshViewer.js`: remove debug logs; switch `update*` paths to the
  needsUpdate-based face update (C2.1) so dragging a tool no longer rebuilds all
  geometry.
- Export: real OFF download via Blob (A5).

### C5. Verification

- C0 baseline screenshots match within tolerance (same meshes, subdivisions,
  overlays, tool poses).
- Interaction pass: orbit/zoom/pan, tool translate/rotate (R/T), local/world (L/Z),
  middle-mouse raycast select, subdivision 0→5, reload mesh, HiDPI crispness.
- No console errors/warnings (three.js deprecation warnings must be zero — they are
  the canary for missed migrations).
- Perf sanity: 5 subdivisions of the icosahedron at 60 fps on a mid-range laptop
  (BufferGeometry + needsUpdate should be *faster* than the r124 auto-conversion
  path).

### C6. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Face orientation/normals look different after buffer rewrite | flat-shading via duplicated vertices reproduces the old face-normal look exactly; screenshot compare (C0) |
| Lighting looks drastically different (physical units) | re-tune in one commit, isolated, so it's reviewable |
| TransformControls behavior drift (r169+ attach/scene changes) | pin three version in `package.json`; keep the controls upgrade isolated from the renderer rewrite |
| DQ fixes change sculpting results | expected — current results are mathematically wrong; validate against Matrix4 equivalence (B4) |

---

## 6. Suggested order & rough effort

1. **Bootstrap** — git, package.json, import map, test runner: **0.5 d**
2. **Plan B (DualQuaternion)** — fixes + tests + MeshHandler/TransformTool
   call-site fixes: **1–2 d** *(unblocks correct sculpting; independent of three version)*
3. **Plan C (three.js update)** — baseline, lib swap, BufferGeometry rewrite,
   color/light/controls fixes, app fixes: **3–5 d** *(do before deep CMapJS work so
   renderer regressions stay attributable)*
4. **Plan A (CMapJS core)** — bug fixes (A1) + invariants/operation tests (A2): **2–4 d**
5. **Plan A (architecture/IO/modeling)** — A3–A5, incl. typed-array positions and the
   single-butterfly convergence: **2–4 d** (can be spread out)

Total: roughly **9–15 focused days** for a clean, test-backed codebase on a current
three.js.
