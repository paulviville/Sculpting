import { DualQuaternion } from '../DualQuaternion.js';

/**
 * Geometry of the vertices of a {@link Multires}, as unit dual quaternions: a position and a rotation.
 * Arguments are never modified.
 *
 * A delta is a rigid transformation in the frame of the vertex, `value = base * delta`:
 * details turn with the coarser levels. Without any rotation, the surface is the one of {@link VectorPoses}.
 */
export default class DQPoses {
	/** @type {boolean} True if the values have a rotation. */
	hasRotations = true;
	/** @type {number} Number of numbers in a delta. */
	deltaSize = 8;
	/** @type {Space} Space the subdivisions are evaluated in. */
	space;

	/**
	 * @param {Space} space - One of `surfaceSpaces`.
	 */
	constructor(space) {
		this.space = space;
	}

	/**
	 * @param {Vector3} position
	 * @return {DualQuaternion} A new value at this position, without rotation.
	 */
	fromPosition(position) {
		return new DualQuaternion().setFromTranslation(position);
	}

	/**
	 * @param {DualQuaternion} value
	 * @return {Vector3} Its position.
	 */
	getPosition(value) {
		return value.getTranslation();
	}

	/**
	 * @param {DualQuaternion} value
	 * @return {Quaternion} Its rotation.
	 */
	getRotation(value) {
		return value.getRotation();
	}

	/**
	 * @param {DualQuaternion} value
	 * @param {Vector3} position
	 * @return {DualQuaternion} A new value, moved to the position with the same rotation.
	 */
	withPosition(value, position) {
		return new DualQuaternion().setFromRotationTranslation(value.real, position);
	}

	/**
	 * @param {DualQuaternion} base - Value given by the subdivision.
	 * @param {DualQuaternion} delta
	 * @return {DualQuaternion} A new value.
	 */
	applyDelta(base, delta) {
		return base.clone().multiply(delta).normalize();
	}

	/**
	 * Inverse of `applyDelta`.
	 *
	 * @param {DualQuaternion} base - Value given by the subdivision.
	 * @param {DualQuaternion} value - Value to reach.
	 * @return {DualQuaternion} A new delta.
	 */
	computeDelta(base, value) {
		return base.clone().conjugate().multiply(value).normalize();
	}

	/**
	 * @param {DualQuaternion} value
	 * @param {RigidMotion} motion
	 * @return {DualQuaternion} A new value. Its rotation follows the motion.
	 */
	move(value, motion) {
		return new DualQuaternion().setFromRotationTranslation(motion.rotation, motion.translation).multiply(value).normalize();
	}

	/**
	 * @param {DualQuaternion} delta
	 * @return {Array<number>} To write in a file.
	 */
	deltaToArray(delta) {
		return delta.toArray();
	}

	/**
	 * @param {Array<number>} array - Result of `deltaToArray`.
	 * @return {DualQuaternion} A new delta.
	 */
	deltaFromArray(array) {
		return new DualQuaternion().fromArray(array);
	}
}
