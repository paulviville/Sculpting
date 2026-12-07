import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { samples } from '../src/Samples.js';
import { surfaceSchemes } from '../src/subdivision/index.js';
import { geometries } from '../src/sculpting/geometries.js';
import MirrorPlane, { applyMotion, listMoves } from '../src/sculpting/MirrorPlane.js';
import Multires from '../src/sculpting/Multires.js';
import RigidMotion from '../src/sculpting/RigidMotion.js';

/* ---------- Helpers ---------- */

const schemes = Object.keys(surfaceSchemes);
const dqNames = Object.keys(geometries).filter(name => geometries[name].hasRotations);
const build = (mesh, geometry, names) => {
	const multires = new Multires(samples[`surface: ${mesh}`](), geometries[geometry]);
	for(const name of names) multires.subdivide(name, surfaceSchemes[name]);
	return multires;
};
const points = (multires, level = multires.finest) => level.values.map(v => multires.poses.getPosition(v).clone());
const largestDistance = (a, b) => {
	assert.equal(a.length, b.length);
	return a.reduce((max, p, i) => Math.max(max, p.distanceTo(b[i])), 0);
};
const turn = (x, y, z, angle) => new Quaternion().setFromAxisAngle(new Vector3(x, y, z).normalize(), angle);
const motion = RigidMotion.around(new Vector3(0.3, 0.1, -0.2), turn(1, 2, 3, 0.7), new Vector3(0.1, 0.2, 0.3));

function edit(multires, index, selection, motion, plane) {
	const { rest, values } = multires.levels[index];
	const { moves } = listMoves(selection, rest, plane, plane?.findPairs(rest));
	const vertices = moves.map(m => m.vertex);
	multires.setValues(index, vertices, applyMotion(multires.poses, moves, vertices.map(v => values[v]), motion, plane));
}
const all = level => [...level.vertices.keys()];

/* ---------- Deltas ---------- */

for(const geometry of dqNames) {
	test(`${geometry}: without rotation, same surface as vec3`, () => {
		const push = new RigidMotion(new Quaternion, new Vector3(0.3, -0.2, 0.5));
		for(const scheme of schemes) {
			const [a, b] = ["vec3", geometry].map(name => {
				const multires = build("cube", name, [scheme, scheme]);
				edit(multires, 2, [3, 8], push);
				edit(multires, 1, [2, 5], push);
				edit(multires, 0, [0], push);
				return points(multires);
			});
			assert.ok(largestDistance(a, b) < 1e-10, scheme);
		}
	});

	test(`${geometry}: details follow a motion of level 0`, () => {
		for(const scheme of schemes) {
			const multires = build("icosahedron", geometry, [scheme, scheme]);
			edit(multires, 1, [2, 5], RigidMotion.around(new Vector3(0, 1, 0), turn(1, 0, 1, 0.4), new Vector3(0.1, 0, 0)));
			edit(multires, 2, [3, 8], new RigidMotion(new Quaternion, new Vector3(0.3, -0.2, 0.5)));
			const expected = points(multires).map(p => motion.transformPoint(p));
			edit(multires, 0, all(multires.levels[0]), motion);
			assert.ok(largestDistance(points(multires), expected) < 1e-9, scheme);
		}
	});

	test(`${geometry}: mirror edition keeps positions and rotations symmetric`, () => {
		for(const axis of ["x", "y", "z"]) {
			const plane = new MirrorPlane(axis);
			const multires = build("cube", geometry, ["catmullClark", "catmullClark"]);
			multires.levels.forEach((level, i) => {
				edit(multires, i, [0], motion, plane);
				edit(multires, i, [1, 2, 3, 5, 6, 7], motion, plane);
				edit(multires, i, all(level), motion, plane);
			});
			const { poses, finest } = multires;
			for(const [v, image] of plane.findPairs(finest.rest)) {
				const reflected = plane.reflectPoint(poses.getPosition(finest.values[v]));
				assert.ok(reflected.distanceTo(poses.getPosition(finest.values[image])) < 1e-9);
				const { rotation } = plane.reflectMotion(new RigidMotion(poses.getRotation(finest.values[v])));
				assert.ok(Math.abs(rotation.dot(poses.getRotation(finest.values[image]))) > 1 - 1e-9);
			}
		}
	});
}

test("in vec3, details do not follow", () => {
	const multires = build("cube", "vec3", ["catmullClark"]);
	edit(multires, 1, [0], new RigidMotion(new Quaternion, new Vector3(0, 0, 1)));
	const expected = points(multires).map(p => motion.transformPoint(p));
	edit(multires, 0, all(multires.levels[0]), motion);
	assert.ok(largestDistance(points(multires), expected) > 0.1);
});

test("turning a vertex in place changes the next levels, not its position", () => {
	const multires = build("cube", "DQ, shortest path", ["catmullClark"]);
	const [coarse, fine] = multires.levels.map(level => points(multires, level));
	edit(multires, 0, [0], RigidMotion.around(coarse[0], turn(0, 1, 0, 1), new Vector3));
	assert.ok(largestDistance(points(multires, multires.levels[0]), coarse) < 1e-12);
	assert.ok(largestDistance(points(multires), fine) > 0.01);
});

/* ---------- Change of geometry ---------- */

test("from vec3 to dual quaternions, the shape is the same on all levels", () => {
	for(const geometry of dqNames) {
		const multires = build("cube", "vec3", ["catmullClark", "loop △"]);
		multires.levels.forEach((level, i) => edit(multires, i, [0, 3], motion));
		const before = multires.levels.map(level => points(multires, level));
		multires.setPoses(geometries[geometry]);
		multires.levels.forEach((level, i) => assert.ok(largestDistance(points(multires, level), before[i]) < 1e-10));
		multires.setPoses(geometries["vec3"]);
		multires.levels.forEach((level, i) => assert.ok(largestDistance(points(multires, level), before[i]) < 1e-10));
	}
});

test("a state can be set again after a change of geometry", () => {
	const multires = build("cube", "DQ, shortest path", ["catmullClark"]);
	edit(multires, 0, [0, 3], motion);
	edit(multires, 1, [1], motion);
	const before = points(multires);
	const { state } = multires;
	multires.setPoses(geometries["vec3"]);
	assert.ok(largestDistance(points(multires), before) > 1e-3);
	multires.setState(state);
	assert.ok(largestDistance(points(multires), before) < 1e-12);
});

/* ---------- Failures ---------- */

test("an edition that gives undefined points is refused, and nothing changes", () => {
	/// two vertices of a face with the opposite sign: their sum with the two others is zero
	const multires = build("cube", "DQ, given signs", ["catmullClark"]);
	const { map, vertices, values } = multires.levels[0];
	const [fd] = map.cache(map.face);
	const ids = map.dartsArray(map.face, fd).map(d => map.cell(map.vertex, d));
	const face = ids.map(id => vertices.findIndex(vd => map.cell(map.vertex, vd) == id));
	edit(multires, 1, [4], motion);
	const before = points(multires);
	const opposite = face.slice(0, 2).map(v => values[v].clone().multiplyScalar(-1));
	assert.throws(() => multires.setValues(0, face.slice(0, 2), opposite), RangeError);
	assert.ok(largestDistance(points(multires), before) < 1e-12);
	/// the same with a full turn, where rounding errors are left
	const half = RigidMotion.around(new Vector3(0.2, 0, 0.1), turn(0, 1, 0, Math.PI), new Vector3);
	assert.throws(() => multires.setValues(0, face.slice(0, 2), face.slice(0, 2).map(v =>
		multires.poses.move(multires.poses.move(values[v], half), half))), RangeError);
	assert.ok(largestDistance(points(multires), before) < 1e-12);

	edit(multires, 0, [0], motion);
	assert.ok(largestDistance(points(multires), before) > 1e-3);
});
