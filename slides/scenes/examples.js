import { Quaternion, Vector3 } from 'three';
import { loadCMap2, mapFromGeometry } from 'cmapjs/IO/IO.js';
import { faceNormal } from 'cmapjs/Modeling/Geometry.js';
import { DualQuaternion } from '../../src/DualQuaternion.js';
import { cube_off, icosahedron_off } from '../../src/meshes.js';
import { geometries } from '../../src/sculpting/geometries.js';
import Multires from '../../src/sculpting/Multires.js';
import RigidMotion from '../../src/sculpting/RigidMotion.js';
import { surfaceSchemes } from '../../src/subdivision/index.js';
import { positionOf } from '../../src/subdivision/utils.js';

/**
 * Sculpted surfaces of the slides, without display.
 *
 * Each edition has an amount, from 0 (none) to 1, so the levels can be mixed. Deltas are the ones made on the surface
 * at rest: the same displacement in vec3 and in DQ, where it is then in the frame of the vertex.
 *
 * @module slides/examples
 */

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const turn = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle);
const radians = degrees => degrees * Math.PI / 180;

/**
 * Edition of a vertex.
 *
 * @typedef {Object} Edit
 * @property {number} v - Index of the vertex in its level.
 * @property {function(Object): {translation: Vector3, rotation: (Quaternion|undefined)}} pose - Displacement for given amounts.
 */

/**
 * Points of a level at rest.
 *
 * @typedef {Object} Rest
 * @property {Array<Vector3>} points
 * @property {Array<Vector3>} normals - Of unit length.
 */

/// index of the nearest point
function nearest(points, ...target) {
	const goal = new Vector3(...target);
	const distances = points.map(p => p.distanceTo(goal));
	return distances.indexOf(Math.min(...distances));
}

/// edits all the points with a rigid motion, function of the point and of the amounts
const deform = motionAt => ({ points }) => points.map((p, v) => ({
	v, pose: amounts => {
		const motion = motionAt(p, amounts);
		return { translation: motion.transformPoint(p).sub(p), rotation: motion.rotation };
	},
}));

/// moves points along their normals: [{v, height}], `key` is the name of the amount
const alongNormals = (key, { normals }, heights) => heights.map(({ v, height }) => ({
	v, pose: amounts => ({ translation: normals[v].clone().multiplyScalar(height * amounts[key]) }),
}));

/// moves the points next to targets: [[target], [displacement]]
const pulls = (key, { points }, list) => list.map(([target, displacement]) => ({
	v: nearest(points, ...target),
	pose: amounts => ({ translation: new Vector3(...displacement).multiplyScalar(amounts[key]) }),
}));

/// moves the points around a direction along their normals, less and less towards an angle (degrees)
const brush = (key, rest, direction, angle, height) => {
	const axis = new Vector3(...direction);
	return alongNormals(key, rest, rest.points.flatMap((p, v) => {
		const t = axis.angleTo(p) / radians(angle);
		return t < 1 ? [{ v, height: height * Math.cos(t * Math.PI / 2) ** 0.5 }] : [];
	}));
};

/// adds the images of displacements by the plane x = 0
const mirrored = list => list.flatMap(([[x, y, z], [dx, dy, dz]]) => [[[x, y, z], [dx, dy, dz]], [[-x, y, z], [-dx, dy, dz]]]);

/*****************************************************************************/
/// Meshes
/*****************************************************************************/

const TAIL_LENGTH = 2.4;

/// square tube along y, thinner at the top
function tailMesh(rings = 6) {
	const v = [], f = [];
	for(let i = 0; i <= rings; ++i) {
		const r = 0.42 * (1 - 0.72 * i / rings), y = TAIL_LENGTH * i / rings;
		v.push([r, y, r], [r, y, -r], [-r, y, -r], [-r, y, r]);
		if(i == 0) continue;
		for(let j = 0; j < 4; ++j) {
			const a = 4 * (i - 1) + j, b = 4 * (i - 1) + (j + 1) % 4;
			f.push([a, b, b + 4, a + 4]);
		}
	}
	const top = 4 * rings;
	f.push([3, 2, 1, 0], [top, top + 1, top + 2, top + 3]);
	return mapFromGeometry({ v, f });
}

/// flat star in the plane y = 0, each arm is a strip of quads
function starMesh(arms = 5, segments = 4) {
	const v = [], f = [], height = 0.16;
	const add = (x, z, h) => v.push([x, h, z], [x, -h, z]) - 2;
	const inner = Array.from({length: arms}, (_, k) => {
		const a = 2 * Math.PI * (k - 0.5) / arms;
		return add(0.42 * Math.cos(a), 0.42 * Math.sin(a), height);
	});
	f.push([...inner].reverse(), inner.map(i => i + 1));
	for(let k = 0; k < arms; ++k) {
		const a = 2 * Math.PI * k / arms, [c, s] = [Math.cos(a), Math.sin(a)];
		let [p, q] = [inner[k], inner[(k + 1) % arms]];
		for(let j = 1; j <= segments; ++j) {
			const r = 0.36 + 0.28 * j, w = 0.23 * (1 - 0.7 * j / segments), h = height * (1 - 0.5 * j / segments);
			const p2 = add(r * c + w * s, r * s - w * c, h), q2 = add(r * c - w * s, r * s + w * c, h);
			f.push([p, q, q2, p2], [p + 1, p2 + 1, q2 + 1, q + 1], [p, p2, p2 + 1, p + 1], [q2, q, q + 1, q2 + 1]);
			[p, q] = [p2, q2];
		}
		f.push([p, q, q + 1, p + 1]);
	}
	return mapFromGeometry({ v, f });
}

/// ring around y, with square sections
function ringMesh(n = 12) {
	const v = [], f = [], r = 0.36;
	for(let i = 0; i < n; ++i) {
		const a = 2 * Math.PI * i / n;
		for(const [x, y] of [[r, r], [r, -r], [-r, -r], [-r, r]])
			v.push([(1 + x) * Math.cos(a), y, (1 + x) * Math.sin(a)]);
		for(let j = 0; j < 4; ++j) {
			const k = (j + 1) % 4, next = (i + 1) % n;
			f.push([4 * i + j, 4 * next + j, 4 * next + k, 4 * i + k]);
		}
	}
	return mapFromGeometry({ v, f });
}

/*****************************************************************************/
/// Examples
/*****************************************************************************/

/// a point at the height y follows an arc, tangent to the y axis at the origin, and a twist around it
function bendMotion(p, { bend, twist }) {
	const t = p.y / TAIL_LENGTH, angle = radians(200) * bend;
	const rotation = turn(Z, -angle * t).multiply(turn(Y, radians(200) * twist * t));
	const r = angle == 0 ? 0 : TAIL_LENGTH / angle;
	const axis = angle == 0 ? new Vector3(0, p.y, 0) : new Vector3(r * (1 - Math.cos(angle * t)), r * Math.sin(angle * t), 0);
	return new RigidMotion(rotation, axis.sub(new Vector3(0, p.y, 0).applyQuaternion(rotation)));
}

/// the arms rise, more and more towards their ends
function curlMotion(p, { curl }) {
	const r = Math.hypot(p.x, p.z), start = 0.45;
	if(r <= start) return new RigidMotion;
	/// direction of the arm of the point, so that both sides of an arm follow the same motion
	const arm = Math.round(Math.atan2(p.z, p.x) / (2 * Math.PI / 5)) * 2 * Math.PI / 5;
	const radial = new Vector3(Math.cos(arm), 0, Math.sin(arm));
	const along = p.dot(radial) - start, curvature = radians(120) * curl;
	if(along <= 0 || curvature == 0) return new RigidMotion;
	const rotation = turn(new Vector3().crossVectors(radial, Y), curvature * along);
	const on = d => radial.clone().multiplyScalar(d);
	const arc = on(start + Math.sin(curvature * along) / curvature).addScaledVector(Y, (1 - Math.cos(curvature * along)) / curvature);
	return new RigidMotion(rotation, arc.sub(on(start + along).applyQuaternion(rotation)));
}

/// one vertex of an icosahedron is moved (`pull`), or turned (`turn`, in degrees)
const single = {
	mesh: () => loadCMap2("off", icosahedron_off),
	amounts: {pull: 0, turn: 0},
	levels: [
		{ keys: ["pull", "turn"], edit: ({ points }) => [{
			v: nearest(points, 0, 0, 0.5),
			pose: ({ pull, turn: angle }) => ({
				translation: new Vector3(0, 0, 0.6 * pull),
				/// the angle may be above 180°: the sign of the quaternion is kept
				rotation: turn(X, radians(angle)),
			}),
		}] },
		...Array(3).fill({ scheme: "loop △" }),
	],
};

/**
 * Descriptions by name: `mesh`, default `amounts`, and for each level its `scheme`,
 * the `keys` of its amounts and `edit(rest)`, which lists its edits.
 */
const examples = {
	/// smooth shape on level 0, spikes on level 2
	tail: {
		mesh: tailMesh,
		amounts: {bend: 1, twist: 0, spikes: 1},
		levels: [
			{ keys: ["bend", "twist"], edit: deform(bendMotion) },
			{ scheme: "catmullClark" },
			{ scheme: "catmullClark", keys: ["spikes"], edit: rest => {
				const heights = [];
				const { points } = rest;
				for(let i = 0; i < 10; ++i) {
					const y = 0.25 + 0.2 * i;
					for(const side of [1, -1]) {
						const v = nearest(points, 0.6 * side, y, 0);
						if(!heights.some(h => h.v == v)) heights.push({ v, height: 0.62 - 0.035 * i });
					}
				}
				return alongNormals("spikes", rest, heights);
			} },
			{ scheme: "catmullClark" },
		],
	},

	/// a feature of the face on each level
	head: {
		mesh: () => loadCMap2("off", cube_off),
		amounts: {shape: 1, muzzle: 1, ears: 1, details: 1},
		levels: [
			{ keys: ["shape"], edit: rest => pulls("shape", rest, mirrored([
				[[0.5, -0.5, 0.5], [-0.12, 0, 0]], [[0.5, -0.5, -0.5], [-0.12, 0.08, 0]],
				[[0.5, 0.5, 0.5], [0.08, -0.06, 0]], [[0.5, 0.5, -0.5], [0.08, 0, 0]],
			])) },
			{ scheme: "catmullClark", keys: ["muzzle"], edit: rest => pulls("muzzle", rest, [[[0, 0, 0.5], [0, -0.2, 0.42]]]) },
			{ scheme: "catmullClark", keys: ["ears"], edit: rest => [
				...pulls("ears", rest, mirrored([[[0.25, 0.36, 0], [0.2, 0.62, 0]]])),
				...[1, -1].flatMap(side => brush("ears", rest, [0.42 * side, 0.4, 0.8], 14, -0.2)),
			] },
			{ scheme: "catmullClark", keys: ["details"], edit: rest => [
				...[1, -1].flatMap(side => brush("details", rest, [0.42 * side, 0.4, 0.8], 13, 0.2)),
				...brush("details", rest, [0, 0.08, 1], 12, 0.12),
				...rest.points.flatMap((p, v) => p.z > 0 && Math.abs(p.x) < 0.19 && Math.abs(p.y + 0.14) < 0.03 ? alongNormals("details", rest, [{ v, height: -0.1 }]) : []),
			] },
			{ scheme: "catmullClark" },
		],
	},

	/// arms curled on level 0, bumps on level 2
	starfish: {
		mesh: starMesh,
		amounts: {curl: 1, bumps: 1},
		levels: [
			{ keys: ["curl"], edit: deform(curlMotion) },
			{ scheme: "catmullClark" },
			{ scheme: "catmullClark", keys: ["bumps"], edit: rest => {
				const heights = new Map([[nearest(rest.points, 0, 0.2, 0), 0.2]]);
				for(let k = 0; k < 5; ++k)
					for(let j = 0; j < 7; ++j) {
						const a = 2 * Math.PI * k / 5, r = 0.3 + 0.155 * j;
						heights.set(nearest(rest.points, r * Math.cos(a), 0.15, r * Math.sin(a)), 0.17 - 0.012 * j);
					}
				return alongNormals("bumps", rest, [...heights].map(([v, height]) => ({ v, height })));
			} },
			{ scheme: "catmullClark" },
		],
	},

	/// sections turned on level 0, studs on level 2
	ring: {
		mesh: ringMesh,
		amounts: {twist: 1, studs: 1},
		levels: [
			{ keys: ["twist"], edit: deform((p, { twist }) => {
				const a = Math.atan2(p.z, p.x), center = new Vector3(Math.cos(a), 0, Math.sin(a));
				const tangent = new Vector3(-Math.sin(a), 0, Math.cos(a));
				return RigidMotion.around(center, turn(tangent, radians(75) * Math.sin(2 * a) * twist), new Vector3(0, 0.28 * Math.cos(2 * a) * twist, 0));
			}) },
			{ scheme: "catmullClark" },
			{ scheme: "catmullClark", keys: ["studs"], edit: rest => {
				const heights = new Map;
				for(let i = 0; i < 24; ++i) {
					const a = 2 * Math.PI * i / 24;
					heights.set(nearest(rest.points, Math.cos(a), 0.4, Math.sin(a)), 0.3);
				}
				return alongNormals("studs", rest, [...heights].map(([v, height]) => ({ v, height })));
			} },
			{ scheme: "catmullClark" },
		],
	},

	/// the same displacement on the same corner, on each level
	brush: {
		mesh: () => loadCMap2("off", cube_off),
		amounts: {level0: 0, level1: 0, level2: 0, level3: 0},
		levels: [0, 1, 2, 3, 4].map(i => ({
			scheme: i ? "catmullClark" : undefined, keys: [`level${i}`],
			edit: rest => i == 4 ? [] : pulls(`level${i}`, rest, [[[0.5, 0.5, 0.5], [0.25, 0.25, 0.25]]]),
		})),
	},

	single,

	cube: {
		mesh: () => loadCMap2("off", cube_off),
		amounts: {},
		levels: [{}, ...Array(4).fill({ scheme: "catmullClark" })],
	},
};

/// unit normals of a level without deltas
function normalsOf({ map, vertices }) {
	const position = positionOf(map), normals = [];
	for(const fd of map.cache(map.face)) {
		const normal = faceNormal(map, position, fd);
		for(const d of map.dartsArray(map.face, fd))
			(normals[map.cell(map.vertex, d)] ??= new Vector3).add(normal);
	}
	return vertices.map(vd => normals[map.cell(map.vertex, vd)].normalize());
}

/**
 * A sculpted surface with variable amounts of edition.
 */
export default class Example {
	/** @type {Multires} */
	multires;
	/** @type {Object<string, number>} Current amounts, see {@link Example#setAmounts}. */
	amounts;
	/** @type {Object<string, number>} Amounts of the finished surface. */
	defaults;
	#levels;

	/**
	 * Constructs the levels, with the default amounts.
	 *
	 * @param {string} name - A name in `examples`.
	 * @param {Object} [options]
	 * @param {string} [options.geometry="vec3"] - A name in `geometries`.
	 * @param {string} [options.scheme] - A name in `surfaceSchemes`, replaces the ones of the example.
	 */
	constructor(name, { geometry = "vec3", scheme } = {}) {
		const { mesh, amounts, levels } = examples[name];
		this.multires = new Multires(mesh(), geometries[geometry]);
		this.defaults = amounts;
		this.#levels = levels.map(({ keys = [], edit, scheme: own }, i) => {
			if(i > 0) this.multires.subdivide(scheme ?? own, surfaceSchemes[scheme ?? own]);
			const level = this.multires.finest;
			return { keys, edits: edit?.({ points: level.rest, normals: normalsOf(level) }) ?? [] };
		});
		this.amounts = Object.fromEntries(Object.keys(amounts).map(key => [key, 0]));
		this.setAmounts(amounts);
	}

	/**
	 * Changes amounts of edition.
	 *
	 * @param {Object<string, number>} amounts - The ones to change.
	 * @return {boolean} True if the surface changed.
	 */
	setAmounts(amounts) {
		const changed = Object.keys(amounts).filter(key => this.amounts[key] !== amounts[key]);
		if(changed.length == 0) return false;
		Object.assign(this.amounts, amounts);
		const { poses } = this.multires;
		this.#levels.forEach(({ keys, edits }, i) => {
			if(edits.length == 0 || !keys.some(key => changed.includes(key))) return;
			this.multires.setDeltas(i, edits.map(({ v }) => v), edits.map(({ pose }) => {
				const { translation, rotation = new Quaternion } = pose(this.amounts);
				if(!poses.hasRotations) return translation.lengthSq() < 1e-16 ? undefined : translation;
				const isNone = translation.lengthSq() < 1e-16 && rotation.w > 1 - 1e-12;
				return isNone ? undefined : new DualQuaternion().setFromRotationTranslation(rotation, translation);
			}));
		});
		return true;
	}
}
