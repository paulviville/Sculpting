import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { proceduralSamples } from 'cmapjs/App/Samples.js';
import { samples } from '../src/Samples.js';
import { surfaceSchemes } from '../src/subdivision/index.js';
import { positionOf } from '../src/subdivision/utils.js';
import History from '../src/sculpting/History.js';
import MirrorPlane, { applyMotion, listMoves } from '../src/sculpting/MirrorPlane.js';
import Multires from '../src/sculpting/Multires.js';
import RigidMotion from '../src/sculpting/RigidMotion.js';

/* ---------- Helpers ---------- */

const names = Object.keys(surfaceSchemes);
const build = (mesh, schemes) => {
	const multires = new Multires(samples[`surface: ${mesh}`]());
	for(const name of schemes) multires.subdivide(name, surfaceSchemes[name]);
	return multires;
};
const positions = map => map.cache(map.vertex).map(vd => positionOf(map)[map.cell(map.vertex, vd)]);
const copyOf = level => positions(level.map).map(p => p.clone());
const assertNear = (a, b, epsilon = 1e-12) => {
	assert.equal(a.length, b.length);
	a.forEach((p, i) => assert.ok(p.distanceTo(b[i]) <= epsilon, `point ${i}: ${p.toArray()} != ${b[i].toArray()}`));
};
/// same points, in any order
const assertSameSet = (a, b, epsilon = 1e-9) => {
	assert.equal(a.length, b.length);
	for(const p of a) assert.ok(b.some(q => p.distanceTo(q) < epsilon), `${p.toArray()} has no image`);
};
const motion = RigidMotion.around(new Vector3(0.3, 0.1, -0.2),
	new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 0.7), new Vector3(0.1, 0.2, 0.3));

/* ---------- Levels ---------- */

for(const mesh of ["cube", "icosahedron", "open grid"])
	for(const name of names) {
		test(`${name} on ${mesh}: without deltas, same surface as the scheme`, () => {
			const map = samples[`surface: ${mesh}`]();
			const multires = build(mesh, [name, name]);
			surfaceSchemes[name](map);
			surfaceSchemes[name](map);
			assertSameSet(positions(multires.finest.map), positions(map));
			assert.equal(multires.finest.map.nbCells(map.face), map.nbCells(map.face));
		});

		test(`${name} on ${mesh}: editing level 0 gives the subdivision of the edited mesh`, () => {
			const multires = build(mesh, [name, name]);
			multires.setValues(0, [1], [new Vector3(2, 1, 0.5)]);
			const edited = new Multires(multires.levels[0].map);
			for(let i = 0; i < 2; ++i) edited.subdivide(name, surfaceSchemes[name]);
			assertSameSet(copyOf(multires.finest), copyOf(edited.finest));
		});
	}

test("schemes can be mixed", () => {
	const multires = build("cube", names);
	assert.equal(multires.levels.length, names.length + 1);
	for(const p of positions(multires.finest.map)) assert.ok(p.toArray().every(Number.isFinite));
});

test("an edited level moves the next ones, not the previous ones", () => {
	const multires = build("cube", ["catmullClark", "catmullClark"]);
	const before = multires.levels.map(copyOf);
	multires.setValues(1, [4], [multires.levels[1].values[4].clone().add(new Vector3(0, 1, 0))]);
	assertNear(copyOf(multires.levels[0]), before[0], 0);
	assert.equal(copyOf(multires.levels[1]).filter((p, i) => p.distanceTo(before[1][i]) > 0).length, 1);
	assert.ok(copyOf(multires.levels[2]).some((p, i) => p.distanceTo(before[2][i]) > 0.1));
});

test("details are kept when a coarser level is edited", () => {
	const multires = build("cube", ["catmullClark", "loop △"]);
	const detail = new Vector3(0, 0, 0.5);
	const level = multires.finest;
	multires.setValues(2, [7], [level.values[7].clone().add(detail)]);
	multires.setValues(0, [0, 1], [new Vector3(3, 0, 0), new Vector3(0, 3, 0)]);
	assertNear([level.values[7]], [level.bases[7].clone().add(detail)]);
});

test("a partial update is the same as a full one", () => {
	for(const name of names) {
		const multires = build("icosahedron", [name, name]);
		multires.setValues(1, [3], [new Vector3(1, 1, 1)]);
		multires.setValues(0, [5], [new Vector3(0, 2, 0)]);
		const after = copyOf(multires.finest);
		for(const level of multires.levels) if(level.slots) level.slots = [];
		multires.setDeltas(0, [], []);
		assertNear(copyOf(multires.finest), after, 0);
	}
});

test("a removed level comes back with its deltas", () => {
	const multires = build("cube", ["catmullClark"]);
	multires.setValues(1, [2], [new Vector3(1, 2, 3)]);
	const before = copyOf(multires.finest);
	const level = multires.removeLevel();
	assert.throws(() => multires.removeLevel());
	multires.restoreLevel(level);
	assertNear(copyOf(multires.finest), before, 0);
});

test("the loaded map is not modified, volumes are refused", () => {
	const map = samples["surface: cube"]();
	const before = positions(map).map(p => p.clone());
	const multires = new Multires(map);
	multires.setValues(0, [0], [new Vector3(9, 9, 9)]);
	assertNear(positions(map), before, 0);
	assert.throws(() => new Multires(proceduralSamples["volume: hexahedron"]()), /only surfaces/);
});

/* ---------- Mirror ---------- */

test("a reflected motion moves the images of the points", () => {
	const p = new Vector3(0.4, -1, 2);
	for(const axis of ["x", "y", "z"]) {
		const plane = new MirrorPlane(axis, 0.35);
		assertNear([plane.reflectMotion(motion).transformPoint(plane.reflectPoint(p))], [plane.reflectPoint(motion.transformPoint(p))]);
	}
});

function edit(multires, index, selection, plane) {
	const { rest, values } = multires.levels[index];
	const { moves, unpaired } = listMoves(selection, rest, plane, plane?.findPairs(rest));
	const vertices = moves.map(m => m.vertex);
	assert.equal(new Set(vertices).size, vertices.length);
	multires.setValues(index, vertices, applyMotion(multires.poses, moves, vertices.map(v => values[v]), motion, plane));
	return unpaired;
}

for(const name of ["catmullClark", "sqrt2 □", "sqrt3 △", "doosabin"])
	test(`mirror edition keeps a ${name} surface symmetric, on all levels`, () => {
		for(const axis of ["x", "y", "z"]) {
			const multires = build("cube", [name, name]);
			const plane = new MirrorPlane(axis);
			/// one vertex, a pair or more, everything
			multires.levels.forEach((level, i) => {
				assert.equal(edit(multires, i, [0], plane), 0);
				assert.equal(edit(multires, i, [1, 2, 3, 5, 6, 7], plane), 0);
				assert.equal(edit(multires, i, [...level.vertices.keys()], plane), 0);
			});
			const points = copyOf(multires.finest);
			assertSameSet(points.map(p => plane.reflectPoint(p)), points);
		}
	});

test("pairs survive an asymmetric edition", () => {
	const multires = build("cube", ["catmullClark"]);
	edit(multires, 0, [0]);
	assert.equal(edit(multires, 1, [...multires.finest.vertices.keys()], new MirrorPlane("x")), 0);
});

test("vertices without an image are counted, and still move", () => {
	const multires = build("cube", []);
	const before = copyOf(multires.levels[0]);
	assert.equal(edit(multires, 0, [0], new MirrorPlane("x", 0.1)), 1);
	assert.equal(copyOf(multires.levels[0]).filter((p, i) => p.distanceTo(before[i]) > 0).length, 1);
});

/* ---------- History ---------- */

test("history", () => {
	const history = new History(2);
	let x = 0;
	const add = n => { x += n; history.push({ undo: () => { x -= n; }, redo: () => { x += n; } }); };
	add(1); add(10); add(100);
	assert.ok(history.undo() && history.undo());
	assert.ok(!history.undo());
	assert.equal(x, 1);
	assert.ok(history.redo());
	assert.equal(x, 11);
	add(1000);
	assert.ok(!history.redo());
});
