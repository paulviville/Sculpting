import { Quaternion, Vector3 } from 'three';
import { vectorSpace } from '../curves/spaces.js';

/**
 * Geometry of the vertices of a {@link Multires}, as positions (Vector3). A delta is a translation.
 * Arguments are never modified.
 */
export default class VectorPoses {
	/** @type {boolean} True if the values have a rotation. */
	hasRotations = false;
	/** @type {number} Number of numbers in a delta. */
	deltaSize = 3;
	/** @type {Space} Space the subdivisions are evaluated in. */
	space = vectorSpace;

	/**
	 * @param {Vector3} position
	 * @return {Vector3} A new value at this position.
	 */
	fromPosition(position) {
		return position.clone();
	}

	/**
	 * @param {Vector3} value
	 * @return {Vector3} Its position, not a copy.
	 */
	getPosition(value) {
		return value;
	}

	/**
	 * @param {Vector3} value
	 * @return {Quaternion} The identity.
	 */
	getRotation(value) {
		return new Quaternion;
	}

	/**
	 * @param {Vector3} value
	 * @param {Vector3} position
	 * @return {Vector3} A new value, moved to the position.
	 */
	withPosition(value, position) {
		return position.clone();
	}

	/**
	 * @param {Vector3} base - Value given by the subdivision.
	 * @param {Vector3} delta
	 * @return {Vector3} A new value.
	 */
	applyDelta(base, delta) {
		return base.clone().add(delta);
	}

	/**
	 * Inverse of `applyDelta`.
	 *
	 * @param {Vector3} base - Value given by the subdivision.
	 * @param {Vector3} value - Value to reach.
	 * @return {Vector3} A new delta.
	 */
	computeDelta(base, value) {
		return value.clone().sub(base);
	}

	/**
	 * @param {Vector3} value
	 * @param {RigidMotion} motion
	 * @return {Vector3} A new value.
	 */
	move(value, motion) {
		return motion.transformPoint(value);
	}

	/**
	 * @param {Vector3} delta
	 * @return {Array<number>} To write in a file.
	 */
	deltaToArray(delta) {
		return delta.toArray();
	}

	/**
	 * @param {Array<number>} array - Result of `deltaToArray`.
	 * @return {Vector3} A new delta.
	 */
	deltaFromArray(array) {
		return new Vector3().fromArray(array);
	}
}
