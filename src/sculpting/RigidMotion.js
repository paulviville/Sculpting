import { Quaternion, Vector3 } from 'three';

/**
 * A rotation then a translation.
 */
export default class RigidMotion {

	/**
	 * @param {Quaternion} [rotation] - Unit quaternion.
	 * @param {Vector3} [translation]
	 */
	constructor(rotation = new Quaternion, translation = new Vector3) {
		this.rotation = rotation;
		this.translation = translation;
	}

	/**
	 * Creates a rotation around a point, followed by a translation.
	 *
	 * @param {Vector3} center - Fixed point of the rotation.
	 * @param {Quaternion} rotation - Unit quaternion.
	 * @param {Vector3} translation
	 * @return {RigidMotion}
	 */
	static around(center, rotation, translation) {
		const t = center.clone().applyQuaternion(rotation).negate().add(center).add(translation);
		return new RigidMotion(rotation.clone(), t);
	}

	/**
	 * @param {Vector3} p - Not modified.
	 * @return {Vector3} A new point.
	 */
	transformPoint(p) {
		return p.clone().applyQuaternion(this.rotation).add(this.translation);
	}
}
