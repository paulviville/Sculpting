import { CMap3 } from 'cmapjs/CMap/CMap.js';
import { restoreSnapshot, takeSnapshot } from 'cmapjs/App/Snapshot.js';
import { geometryFromMap, mapFromGeometry } from 'cmapjs/IO/IO.js';
import { vectorSpace } from '../curves/spaces.js';
import { positionOf } from '../subdivision/utils.js';
import Masks from './Masks.js';
import VectorPoses from './VectorPoses.js';

/**
 * Copies a surface. Dart ids are kept, vertex ids are not.
 *
 * @param {CMap2} map
 * @return {CMap2}
 */
const copyMap = map => restoreSnapshot(takeSnapshot(map));

/**
 * Lists the vertices and faces of a surface, in the order that a map built from them has.
 *
 * @param {CMap2} map
 * @return {{v: Array<Array<number>>, f: Array<Array<number>>}}
 */
function orderedMesh(map) {
	if(map instanceof CMap3)
		throw new Error("only surfaces can be sculpted");
	/// the order of the given map depends on how it was made: the one of a rebuilt map does not change any more
	const { v, f } = geometryFromMap(mapFromGeometry(geometryFromMap(map)));
	return { v, f };
}

/** Length under which a translation comes from rounding. */
const EPSILON = 1e-12;

/**
 * Edition of a {@link Multires}.
 *
 * @typedef {Object} MultiresState
 * @property {VectorPoses|DQPoses} poses - Geometry of the vertices.
 * @property {Array<Array>} deltas - The deltas of each level.
 */

/**
 * A level of a {@link Multires}. The arrays have one element for each vertex, all in the same order.
 *
 * @typedef {Object} Level
 * @property {CMap2} map - The mesh of the level. Its positions are the ones of the values.
 * @property {Array<Dart>} vertices - A dart of each vertex.
 * @property {Array<Vector3>} rest - Positions without any delta, on all the levels.
 * @property {Array} bases - Values given by the subdivision of the previous level.
 * @property {Array} deltas - Edition of the level, undefined where there is none.
 * @property {Array} values - The bases with the deltas applied: what the next level subdivides.
 * @property {string} [scheme] - Name of the scheme that gives the level. Undefined for level 0.
 * @property {Masks} [masks] - Recorded subdivision of the previous level.
 * @property {Array} [slots] - Values of the masks.
 */

/**
 * Multiresolution surface: level 0 is a mesh, each other level subdivides the previous one.
 * Every level has deltas, that move its vertices and all the next levels.
 *
 * ```js
 * const multires = new Multires(map);
 * multires.subdivide("catmullClark", catmullClark);
 * multires.setValues(0, [3], [new Vector3(0, 2, 0)]);
 * multires.finest.map; // follows
 * ```
 */
export default class Multires {
	/**
	 * Level 0 without its deltas: positions, and indices of the vertices around each face. Vertices are in the order of the level.
	 * The order of the vertices on all the levels only depends on it and on the schemes.
	 *
	 * @type {{v: Array<Array<number>>, f: Array<Array<number>>}}
	 */
	mesh;
	/** @type {Array<Level>} */
	levels = [];
	/** @type {VectorPoses|DQPoses} Geometry of the vertices, see {@link Multires#setPoses}. */
	poses;

	/**
	 * @param {CMap2} map - The mesh of level 0, with positions. Copied.
	 * @param {VectorPoses|DQPoses} [poses] - Geometry of the vertices, positions by default.
	 * @param {Object} [mesh] - See {@link Multires.fromMesh}.
	 */
	constructor(map, poses = new VectorPoses, mesh = orderedMesh(map)) {
		this.mesh = mesh;
		this.poses = poses;
		const copy = mapFromGeometry(mesh);
		const position = positionOf(copy);
		const vertices = copy.cache(copy.vertex);
		const rest = vertices.map(vd => position[copy.cell(copy.vertex, vd)].clone());
		const bases = rest.map(p => poses.fromPosition(p));
		this.levels.push({ map: copy, vertices, rest, bases, deltas: bases.map(() => undefined), values: [...bases] });
	}

	/**
	 * Creates the surface of a mesh that was saved, with the same order of vertices on all the levels.
	 *
	 * @param {{v: Array<Array<number>>, f: Array<Array<number>>}} mesh - The `mesh` of another surface.
	 * @param {VectorPoses|DQPoses} poses - Geometry of the vertices.
	 * @return {Multires}
	 */
	static fromMesh(mesh, poses) {
		return new Multires(undefined, poses, mesh);
	}

	/** @type {Level} The last level. */
	get finest() {
		return this.levels.at(-1);
	}

	/**
	 * Adds a level.
	 *
	 * @param {string} name - Name of the scheme.
	 * @param {function(CMap2, Attribute, Space): void} scheme - One of `surfaceSchemes`.
	 * @return {Level} The new level, without deltas.
	 * @throws {RangeError} If the points are not defined: opposite rotations can cancel each other. Nothing changes then.
	 */
	subdivide(name, scheme) {
		const { finest, poses } = this;
		const map = copyMap(finest.map);
		const { masks, vertices } = Masks.record(scheme, map, finest.vertices);
		const slots = [];
		const { points: bases } = masks.evaluate(poses.space, finest.values, slots);
		const { points: rest } = masks.evaluate(vectorSpace, finest.rest);
		const level = { map, vertices, rest, bases, deltas: bases.map(() => undefined), values: [...bases], scheme: name, masks, slots };
		this.#updateMap(level, vertices.keys());
		this.levels.push(level);
		return level;
	}

	/**
	 * Removes the last level and its deltas. Level 0 can not be removed.
	 *
	 * @return {Level} The removed level, see {@link Multires#restoreLevel}.
	 */
	removeLevel() {
		if(this.levels.length == 1)
			throw new Error("level 0 can not be removed");
		return this.levels.pop();
	}

	/**
	 * Adds a removed level again.
	 *
	 * @param {Level} level - Result of `removeLevel`, when the last level was the same as now.
	 */
	restoreLevel(level) {
		this.levels.push(level);
		this.#propagate(this.levels.length - 1);
	}

	/**
	 * Moves vertices of a level. The next levels follow.
	 *
	 * @param {number} index - Index of the level.
	 * @param {Array<number>} vertices - Indices of the vertices in the level.
	 * @param {Array} values - The new value of each vertex.
	 */
	setValues(index, vertices, values) {
		const { bases } = this.levels[index];
		this.setDeltas(index, vertices, vertices.map((v, i) => this.poses.computeDelta(bases[v], values[i])));
	}

	/**
	 * Replaces deltas of a level. The next levels follow.
	 *
	 * @param {number} index - Index of the level.
	 * @param {Array<number>} vertices - Indices of the vertices in the level.
	 * @param {Array} deltas - The new delta of each vertex, undefined to remove it.
	 * @throws {RangeError} If the next levels are not defined: opposite rotations can cancel each other. Nothing changes then.
	 */
	setDeltas(index, vertices, deltas) {
		const level = this.levels[index];
		const before = vertices.map(v => level.deltas[v]);
		vertices.forEach((v, i) => { level.deltas[v] = deltas[i]; });
		try {
			this.#updateValues(level, vertices);
			this.#propagate(index + 1);
		}
		catch(error) {
			vertices.forEach((v, i) => { level.deltas[v] = before[i]; });
			this.#recompute();
			throw error;
		}
	}

	/** @type {MultiresState} The geometry and the deltas, to set them again later on the same levels. */
	get state() {
		return { poses: this.poses, deltas: this.levels.map(level => [...level.deltas]) };
	}

	/**
	 * Replaces the geometry and all the deltas.
	 *
	 * @param {MultiresState} state
	 * @throws {RangeError} If the levels are not defined. Nothing changes then.
	 */
	setState(state) {
		const before = this.state;
		try {
			this.#assign(state);
		}
		catch(error) {
			this.#assign(before);
			throw error;
		}
	}

	/**
	 * Changes the geometry of the vertices. The deltas are kept between two ways of combining dual quaternions.
	 * Otherwise only their translations are: the shape is the same from positions to dual quaternions,
	 * but the other way the effect of the rotations is lost.
	 *
	 * @param {VectorPoses|DQPoses} poses
	 * @throws {RangeError} If the levels are not defined. Nothing changes then.
	 */
	setPoses(poses) {
		const { poses: old, state } = this;
		if(old.hasRotations == poses.hasRotations)
			return this.setState({ poses, deltas: state.deltas });
		this.setState({ poses, deltas: this.levels.map(({ bases, deltas, values }) => deltas.map((delta, v) => {
			if(!delta) return undefined;
			const translation = old.getPosition(values[v]).clone().sub(old.getPosition(bases[v]));
			return translation.length() < EPSILON ? undefined : poses.fromPosition(translation);
		})) });
	}

	#assign({ poses, deltas }) {
		this.poses = poses;
		this.levels.forEach((level, i) => { level.deltas = [...deltas[i]]; });
		this.#recompute();
	}

	/// computes everything from the rest positions of level 0 and the deltas
	#recompute() {
		const [first, ...others] = this.levels;
		first.bases = first.rest.map(p => this.poses.fromPosition(p));
		for(const level of others) level.slots = [];
		this.#updateValues(first, [...first.vertices.keys()]);
		this.#propagate(1);
	}

	/// computes the levels again from a given one
	#propagate(index) {
		for(let i = index; i < this.levels.length; ++i) {
			const level = this.levels[i];
			const { points, changed } = level.masks.evaluate(this.poses.space, this.levels[i - 1].values, level.slots);
			level.bases = points;
			this.#updateValues(level, changed);
		}
	}

	#updateValues(level, vertices) {
		const { bases, deltas, values } = level;
		for(const v of vertices)
			values[v] = deltas[v] ? this.poses.applyDelta(bases[v], deltas[v]) : bases[v];
		this.#updateMap(level, vertices);
	}

	#updateMap({ map, vertices: darts, values }, vertices) {
		const position = positionOf(map);
		for(const v of vertices)
			position[map.cell(map.vertex, darts[v])] = this.poses.getPosition(values[v]).clone();
	}
}
