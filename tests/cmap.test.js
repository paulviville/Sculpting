/// Invariant + operation tests for the CMap core (CMap1, CMap2) and an OFF
/// round-trip. Runs headless in Node via `node --test` (no WebGL needed).
///
/// The invariant suite is the important part: every permutation must stay a
/// valid involution / mutual-inverse after each mutating operation.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CMap1, CMap2 } from '../CMapJS/CMap/CMap.js';
import { loadCMap2, exportCmap2 } from '../CMapJS/IO/SurfaceFormats/CMap2IO.js';
import { tetrahedron_off } from '../meshes.js';

/// --- invariant helpers ---------------------------------------------------

/// phi1 is a general permutation (product of face cycles) and phi_1 its
/// exact inverse; phi2 is an involution (edge pairing).
function assertCMap1Invariants(map, label) {
	map.foreachDart(d => {
		assert.equal(map.phi_1[map.phi1[d]], d, `${label}: phi_1 is the inverse of phi1 (dart ${d})`);
		assert.equal(map.phi1[map.phi_1[d]], d, `${label}: phi1 is the inverse of phi_1 (dart ${d})`);
	});
}

function assertCMap2Invariants(map, label) {
	map.foreachDart(d => {
		assertCMap1Invariants(map, label);
		assert.equal(map.phi2[map.phi2[d]], d, `${label}: phi2 is an involution (dart ${d})`);
	});
}

/// An edge in a CMap2 is a phi2-orbit (a pair of darts); count distinct orbits.
function countEdges(map) {
	const seen = new Set();
	let edges = 0;
	map.foreachDart(d => {
		if ( seen.has(d) ) return;
		edges++;
		seen.add(d);
		seen.add(map.phi2[d]);
	});
	return edges;
}

/// --- CMap1 ---------------------------------------------------------------

test('CMap1.addFace builds a single phi1 cycle of the requested length', () => {
	const map = new CMap1();
	const d0 = map.addFace(5, false);
	assert.equal(map.nbDarts(), 5);

	let n = 1, d = map.phi1[d0];
	while ( d !== d0 && n < 100 ) { n++; d = map.phi1[d]; }
	assert.equal(n, 5, 'phi1 orbit of d0 has length 5');
	assertCMap1Invariants(map, 'addFace');
});

test('CMap1.cutEdge inserts exactly one dart into the face cycle', () => {
	const map = new CMap1();
	const d0 = map.addFace(3, false);
	const before = map.nbDarts();
	map.cutEdge(d0, false);
	assert.equal(map.nbDarts(), before + 1, 'cutEdge adds one dart');
	assertCMap1Invariants(map, 'cutEdge');
});

test('CMap1.collapseEdge removes the target dart from the cycle', () => {
	const map = new CMap1();
	const ed = map.addFace(4, false);
	const before = map.nbDarts();
	const succ = map.collapseEdge(ed, false);

	assert.equal(map.nbDarts(), before - 1, 'collapseEdge removes one dart');
	// the successor is still live and the deleted dart is gone
	assert.notEqual(map.d[succ], -1, 'returned successor dart is still alive');
	assertCMap1Invariants(map, 'collapseEdge');
});

test('CMap1.splitVertex inserts one dart before the vertex', () => {
	const map = new CMap1();
	const vd = map.addFace(3, false);
	const before = map.nbDarts();
	map.splitVertex(vd, false);
	assert.equal(map.nbDarts(), before + 1, 'splitVertex adds one dart');
	assertCMap1Invariants(map, 'splitVertex');
});

/// --- CMap2 (loaded OFF) --------------------------------------------------

test('CMap2: loaded tetrahedron has the expected counts and invariants', () => {
	const map = loadCMap2('off', tetrahedron_off);

	assert.equal(map.nbDarts(), 12, '4 faces × 3 sides = 12 darts');
	assert.equal(map.nbCells(map.vertex), 4, '4 vertices');
	assert.equal(map.nbCells(map.face), 4, '4 faces (phi1 orbits)');
	assert.equal(countEdges(map), 6, '6 edges (phi2 orbits)');

	assertCMap2Invariants(map, 'tetrahedron');
});

test('CMap2.cutEdge preserves the permutation invariants', () => {
	const map = loadCMap2('off', tetrahedron_off);
	const darts = [];
	map.foreachDart(d => { darts.push(d); });

	const before = map.nbDarts();
	map.cutEdge(darts[0]);
	assert.ok(map.nbDarts() > before, 'cutEdge adds darts');
	assertCMap2Invariants(map, 'cutEdge');
});

test('CMap2.flipEdge preserves dart count and invariants', () => {
	const map = loadCMap2('off', tetrahedron_off);
	const darts = [];
	map.foreachDart(d => { darts.push(d); });

	const before = map.nbDarts();
	map.flipEdge(darts[0]);
	assert.equal(map.nbDarts(), before, 'flipEdge keeps the same dart set');
	assertCMap2Invariants(map, 'flipEdge');
});

test('CMap2.cutFace preserves the permutation invariants', () => {
	const map = loadCMap2('off', tetrahedron_off);
	const darts = [];
	map.foreachDart(d => { darts.push(d); });

	// two darts on the same face (any d0 and its phi1 successor share a face)
	map.cutFace(darts[0], map.phi1[darts[0]]);
	assertCMap2Invariants(map, 'cutFace');
});

test('CMap2.addPyramid / addPrism build valid maps', () => {
	const pyramid = new CMap2();
	pyramid.addPyramid(4, false);
	assertCMap2Invariants(pyramid, 'addPyramid');

	const prism = new CMap2();
	prism.addPrism(4, false);
	assertCMap2Invariants(prism, 'addPrism');
});

/// --- OBJ round-trip ------------------------------------------------------

const tetrahedron_obj = `
# tetrahedron
v 0.5 -0.306 -0.288
v 0 -0.306 0.577
v -0.5 -0.306 -0.288
v 0 0.612 0
f 1 2 3
f 1 4 2
f 1 3 4
f 4 3 2
`;

test('OBJ -> CMap2 -> OBJ round-trip preserves vertex and face counts', () => {
	const map = loadCMap2('obj', tetrahedron_obj);
	assert.equal(map.nbCells(map.vertex), 4, '4 vertices from OBJ');
	assert.equal(map.nbCells(map.face), 4, '4 faces from OBJ');
	assertCMap2Invariants(map, 'OBJ');

	const out = exportCmap2(map, 'obj');
	assert.ok(/^#?\s*\n?v |^v |# OBJ/.test(out) && out.includes('f '), 'export produces OBJ');

	const reloaded = loadCMap2('obj', out);
	assert.equal(reloaded.nbCells(reloaded.vertex), 4, 'vertex count survives the OBJ round-trip');
	assert.equal(reloaded.nbCells(reloaded.face), 4, 'face count survives the OBJ round-trip');
	assertCMap2Invariants(reloaded, 'OBJ round-trip');
});

/// --- OFF round-trip ------------------------------------------------------

test('OFF -> CMap2 -> OFF round-trip preserves vertex and face counts', () => {
	const map = loadCMap2('off', tetrahedron_off);
	const vCount = map.nbCells(map.vertex);
	const fCount = map.nbCells(map.face);

	const out = exportCmap2(map, 'off');
	assert.ok(out.startsWith('OFF'), 'export produces an OFF file');

	const reloaded = loadCMap2('off', out);
	assert.equal(reloaded.nbCells(reloaded.vertex), vCount, 'vertex count survives the round-trip');
	assert.equal(reloaded.nbCells(reloaded.face), fCount, 'face count survives the round-trip');
	assertCMap2Invariants(reloaded, 'round-trip');
});
