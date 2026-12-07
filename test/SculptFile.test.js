import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { samples } from '../src/Samples.js';
import { surfaceSchemes } from '../src/subdivision/index.js';
import { geometries } from '../src/sculpting/geometries.js';
import Multires from '../src/sculpting/Multires.js';
import RigidMotion from '../src/sculpting/RigidMotion.js';
import { readSculpt, writeSculpt } from '../src/sculpting/SculptFile.js';

/* ---------- Helpers ---------- */

const motion = new RigidMotion(new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 0.5), new Vector3(0.1, 0.2, 0.3));

/// moves some vertices of each level, the finest first
function sculpt(mesh, geometry, schemes) {
	const multires = new Multires(samples[mesh](), geometries[geometry]);
	for(const name of schemes) multires.subdivide(name, surfaceSchemes[name]);
	for(let i = schemes.length; i >= 0; --i) {
		const { values } = multires.levels[i];
		const vertices = [1, 3, values.length - 1];
		multires.setValues(i, vertices, vertices.map(v => multires.poses.move(values[v], motion)));
	}
	return multires;
}
/// -0 is written as 0
const numbers = multires => multires.levels.map(level => level.values.map(value => value.toArray().map(x => x + 0)));
const faces = multires => multires.levels.map(({ map, vertices }) => {
	const index = new Map(vertices.map((vd, i) => [map.cell(map.vertex, vd), i]));
	return map.cache(map.face).map(fd => map.dartsArray(map.face, fd).map(d => index.get(map.cell(map.vertex, d))));
});

/* ---------- Reading what was written ---------- */

for(const mesh of Object.keys(samples))
	for(const name of Object.keys(surfaceSchemes))
		test(`${mesh}, ${name}: exactly the same levels`, () => {
			for(const geometry of ["vec3", "DQ, shortest path"]) {
				const multires = sculpt(mesh, geometry, [name, name]);
				const content = writeSculpt(multires, "test");
				const result = readSculpt(content);
				assert.equal(result.name, "test");
				assert.equal(result.multires.poses, geometries[geometry]);
				assert.deepEqual(result.multires.levels.map(level => level.scheme), [undefined, name, name]);
				assert.deepEqual(faces(result.multires), faces(multires));
				assert.deepEqual(numbers(result.multires), numbers(multires));
				assert.equal(writeSculpt(result.multires, "test"), content);
			}
		});

test("all geometries, mixed schemes", () => {
	for(const geometry of Object.keys(geometries)) {
		const multires = sculpt("surface: cube", geometry, ["doosabin", "butterfly △", "sqrt2 □", "catmullClark interpolating"]);
		assert.deepEqual(numbers(readSculpt(writeSculpt(multires, "")).multires), numbers(multires));
	}
});

test("the surface can be edited and subdivided after it is read, as before", () => {
	const multires = sculpt("surface: cube", "DQ, screw", ["butterfly △"]);
	const copy = readSculpt(writeSculpt(multires, "")).multires;
	for(const m of [multires, copy]) {
		m.subdivide("loop △", surfaceSchemes["loop △"]);
		m.setValues(0, [2], [m.poses.move(m.levels[0].values[2], motion)]);
	}
	assert.deepEqual(numbers(copy), numbers(multires));
});

test("only the coarsest mesh, the schemes and the deltas are written", () => {
	const data = JSON.parse(writeSculpt(sculpt("surface: cube", "vec3", ["catmullClark", "butterfly △"]), "cube"));
	assert.deepEqual(Object.keys(data), ["format", "version", "name", "geometry", "mesh", "levels"]);
	assert.equal(data.mesh.vertices.length, 8);
	assert.equal(data.mesh.faces.length, 6);
	assert.deepEqual(data.levels.map(level => level.scheme), [undefined, "catmull-clark", "butterfly"]);
	assert.deepEqual(data.levels.map(level => level.deltas.length), [3, 3, 3]);
});

test("the vertices of level 0 are in the order of the mesh", () => {
	for(const mesh of Object.keys(samples)) {
		const { mesh: { v }, levels: [level] } = new Multires(samples[mesh]());
		assert.deepEqual(level.rest.map(p => p.toArray()), v);
	}
});

test("every scheme and geometry of the interface can be written", () => {
	for(const name of Object.keys(surfaceSchemes))
		for(const geometry of Object.keys(geometries)) {
			const data = JSON.parse(writeSculpt(sculpt("surface: octahedron", geometry, [name]), ""));
			assert.ok(data.geometry && data.levels[1].scheme);
		}
});

/* ---------- Files that are not valid ---------- */

test("files that are not valid are refused", () => {
	const content = writeSculpt(sculpt("surface: cube", "vec3", ["butterfly △"]), "");
	const refuse = (change, message) => {
		const data = JSON.parse(content);
		change(data);
		assert.throws(() => readSculpt(JSON.stringify(data)), message);
	};
	assert.throws(() => readSculpt("OFF"), SyntaxError);
	assert.throws(() => readSculpt("null"), /not a sculpted surface/);
	refuse(d => { d.format = "x"; }, /not a sculpted surface/);
	refuse(d => { d.version = 2; }, /version 2/);
	refuse(d => { d.geometry = "toString"; }, /unknown geometry/);
	refuse(d => { d.geometry = "dq-screw"; }, /deltas of level 0/);
	refuse(d => { d.levels[1].scheme = "x"; }, /unknown subdivision scheme/);
	refuse(d => { d.levels[1].scheme = "doo-sabin"; }, /level 1 has/);
	refuse(d => { d.levels[1].deltas[0][0] = 1000; }, /deltas of level 1/);
	refuse(d => { d.levels[1].deltas[0][1][0] = null; }, /deltas of level 1/);
	refuse(d => { d.levels = []; }, /no levels/);
	refuse(d => { d.mesh.faces[0][0] = 8; }, /faces/);
	refuse(d => { d.mesh.vertices[0] = [0, 0]; }, /vertices/);
	refuse(d => { delete d.mesh; }, /vertices/);
});
