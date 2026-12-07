import { Quaternion, Vector3 } from 'three';
import { mirrorCounterparts } from 'cmapjs/Modeling/Mirror.js';
import RigidMotion from './RigidMotion.js';

/**
 * The plane x = offset, y = offset or z = offset, to edit both sides of a surface at once.
 */
export default class MirrorPlane {

	/**
	 * @param {string} axis - "x", "y" or "z".
	 * @param {number} [offset=0]
	 */
	constructor(axis, offset = 0) {
		this.axis = axis;
		this.offset = offset;
	}

	/**
	 * @param {Vector3} p - Not modified.
	 * @return {Vector3} A new point, the image of p.
	 */
	reflectPoint(p) {
		const image = p.clone();
		image[this.axis] = 2 * this.offset - p[this.axis];
		return image;
	}

	/**
	 * Computes the motion of the images of points that follow a motion.
	 *
	 * @param {RigidMotion} motion - Not modified.
	 * @return {RigidMotion} A new motion.
	 */
	reflectMotion(motion) {
		const rotation = motion.rotation.clone();
		/// the axis of a rotation is a pseudovector: only its normal component is kept
		for(const axis of ["x", "y", "z"])
			if(axis != this.axis) rotation[axis] *= -1;
		const translation = this.reflectPoint(motion.transformPoint(this.reflectPoint(new Vector3)));
		return new RigidMotion(rotation, translation);
	}

	/**
	 * Computes the part of a rotation that is its own image: the one around the normal of the plane.
	 *
	 * @param {Quaternion} rotation - Not modified.
	 * @return {Quaternion} A new unit quaternion.
	 */
	symmetricRotation(rotation) {
		const symmetric = new Quaternion(0, 0, 0, rotation.w);
		symmetric[this.axis] = rotation[this.axis];
		/// the identity if both are 0
		return symmetric.normalize();
	}

	/**
	 * Pairs the points that are images of each other.
	 *
	 * @param {Array<Vector3>} points - Not modified.
	 * @return {Map<number, number>} Index of the image of each point that has one.
	 * Points on the plane are their own images.
	 */
	findPairs(points) {
		const centered = points.map(p => {
			const q = p.clone();
			q[this.axis] -= this.offset;
			return q;
		});
		/// CMapJS pairs the vertices of a map by position, for planes through the origin: the points are given as such a map
		const map = {vertex: 0, getAttribute: () => centered, cellIds: () => centered.keys()};
		return mirrorCounterparts(map, this.axis);
	}
}

/**
 * A vertex to move.
 *
 * @typedef {Object} Move
 * @property {number} vertex - Index of the vertex.
 * @property {boolean} mirrored - True to follow the reflected motion.
 * @property {boolean} onPlane - True if the vertex is its own image: it stays at the same distance of the plane,
 * and only turns around the normal.
 */

/**
 * Lists the vertices to move with a selection, each one once.
 * If both vertices of a pair are selected, the one on the side of the first selected vertex gives the motion.
 *
 * @param {Array<number>} selection - Indices of the selected vertices.
 * @param {Array<Vector3>} rest - Positions the pairs were found with.
 * @param {MirrorPlane} [plane] - Undefined to only move the selection.
 * @param {Map<number, number>} [pairs] - Result of `plane.findPairs(rest)`.
 * @return {{moves: Array<Move>, unpaired: number}} The vertices, and the number of selected ones without an image.
 */
export function listMoves(selection, rest, plane, pairs) {
	if(!plane)
		return { moves: selection.map(vertex => ({ vertex, mirrored: false, onPlane: false })), unpaired: 0 };
	const selected = new Set(selection);
	const side = v => Math.sign(rest[v][plane.axis] - plane.offset);
	const first = selection.find(v => pairs.get(v) !== v);
	const moves = [];
	let unpaired = 0;
	for(const vertex of selection) {
		const image = pairs.get(vertex);
		if(image === undefined) ++unpaired;
		if(image !== undefined && image !== vertex) {
			if(selected.has(image) && side(vertex) != side(first)) continue;
			moves.push({ vertex: image, mirrored: true, onPlane: false });
		}
		moves.push({ vertex, mirrored: false, onPlane: image === vertex });
	}
	return { moves, unpaired };
}

/**
 * Computes the values of moved vertices.
 *
 * @param {VectorPoses|DQPoses} poses - Geometry of the vertices.
 * @param {Array<Move>} moves - Result of {@link listMoves}.
 * @param {Array} values - Value of each move before the motion. Not modified.
 * @param {RigidMotion} motion
 * @param {MirrorPlane} [plane]
 * @return {Array} A new value for each move.
 */
export function applyMotion(poses, moves, values, motion, plane) {
	const reflected = plane?.reflectMotion(motion);
	const symmetric = plane && new RigidMotion(plane.symmetricRotation(motion.rotation));
	return moves.map(({ mirrored, onPlane }, i) => {
		if(!onPlane) return poses.move(values[i], mirrored ? reflected : motion);
		const start = poses.getPosition(values[i]);
		const position = motion.transformPoint(start);
		position[plane.axis] = start[plane.axis];
		return poses.withPosition(poses.move(values[i], symmetric), position);
	});
}
