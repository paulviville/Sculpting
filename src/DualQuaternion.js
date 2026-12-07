import { Matrix4, Quaternion, Vector3 } from 'three';

/**
 * Adds s * p to q. three.js has no linear operations on quaternions.
 *
 * @param {Quaternion} q - Modified in place.
 * @param {Quaternion} p
 * @param {number} s
 * @return {Quaternion} q
 */
function addScaled(q, p, s) {
	return q.set(q.x + p.x * s, q.y + p.y * s, q.z + p.z * s, q.w + p.w * s);
}

/**
 * Multiplies the four components of q by s.
 *
 * @param {Quaternion} q - Modified in place.
 * @param {number} s
 * @return {Quaternion} q
 */
function scale(q, s) {
	return q.set(q.x * s, q.y * s, q.z * s, q.w * s);
}

/**
 * Dual quaternion Qr + Qt ε, with ε² = 0.
 *
 * A unit dual quaternion (|Qr| = 1 and Qr · Qt = 0) represents a rigid transformation:
 * the rotation q followed by the translation t is stored as Qr = q and Qt = ½ t q.
 * The position of a control point is therefore its translation t.
 *
 * As with the rotations of quaternions, dq and -dq represent the same transformation.
 * Linear combinations depend on this sign: see lerpShortest and blend.
 *
 * Unless stated otherwise, methods modify the dual quaternion and return it, as in three.js,
 * and arguments may be the dual quaternion itself.
 */
export class DualQuaternion {

	/**
	 * Creates the identity by default. The quaternions are copied.
	 *
	 * @param {Quaternion} [real] - Qr, identity by default.
	 * @param {Quaternion} [dual] - Qt, zero by default.
	 */
	constructor(real = new Quaternion, dual = new Quaternion(0, 0, 0, 0)) {
		this.isDualQuaternion = true;
		this.real = real.clone();
		this.dual = dual.clone();
	}

	/* ---------- Construction and conversion ---------- */

	/**
	 * Sets the transformation p -> q p q* + t.
	 *
	 * @param {Quaternion} q - Rotation, normalized if needed.
	 * @param {Vector3} t - Translation, applied after the rotation.
	 * @return {DualQuaternion} this
	 */
	setFromRotationTranslation(q, t) {
		this.real.copy(q).normalize();
		this.dual.set(t.x, t.y, t.z, 0).multiply(this.real);
		scale(this.dual, 0.5);
		return this;
	}

	/**
	 * Sets a pure rotation around the origin.
	 *
	 * @param {Quaternion} q - Rotation, normalized if needed.
	 * @return {DualQuaternion} this
	 */
	setFromRotation(q) {
		this.real.copy(q).normalize();
		this.dual.set(0, 0, 0, 0);
		return this;
	}

	/**
	 * Sets a pure translation.
	 *
	 * @param {Vector3} t
	 * @return {DualQuaternion} this
	 */
	setFromTranslation(t) {
		this.real.identity();
		this.dual.set(t.x / 2, t.y / 2, t.z / 2, 0);
		return this;
	}

	/**
	 * Sets the rotation and translation of a matrix. Its scale is dropped.
	 *
	 * @param {Matrix4} m
	 * @return {DualQuaternion} this
	 */
	setFromMatrix4(m) {
		const t = new Vector3, q = new Quaternion;
		m.decompose(t, q, new Vector3);
		return this.setFromRotationTranslation(q, t);
	}

	/**
	 * Sets the identity transformation.
	 *
	 * @return {DualQuaternion} this
	 */
	identity() {
		this.real.identity();
		this.dual.set(0, 0, 0, 0);
		return this;
	}

	/**
	 * Sets all the components to 0, to accumulate a linear combination.
	 *
	 * @return {DualQuaternion} this
	 */
	zero() {
		this.real.set(0, 0, 0, 0);
		this.dual.set(0, 0, 0, 0);
		return this;
	}

	/** @return {DualQuaternion} A copy. */
	clone() {
		return new DualQuaternion(this.real, this.dual);
	}

	/**
	 * @param {DualQuaternion} dq
	 * @return {DualQuaternion} this
	 */
	copy(dq) {
		this.real.copy(dq.real);
		this.dual.copy(dq.dual);
		return this;
	}

	/**
	 * Reads 8 numbers: real x, y, z, w then dual x, y, z, w.
	 *
	 * @param {ArrayLike<number>} array
	 * @param {number} [offset=0]
	 * @return {DualQuaternion} this
	 */
	fromArray(array, offset = 0) {
		this.real.fromArray(array, offset);
		this.dual.fromArray(array, offset + 4);
		return this;
	}

	/**
	 * Writes 8 numbers, in the order of fromArray.
	 *
	 * @param {Array<number>} [array=[]]
	 * @param {number} [offset=0]
	 * @return {Array<number>} array
	 */
	toArray(array = [], offset = 0) {
		this.real.toArray(array, offset);
		this.dual.toArray(array, offset + 4);
		return array;
	}

	/**
	 * Returns the rotation. The dual quaternion does not need to be unit.
	 *
	 * @param {Quaternion} [target]
	 * @return {Quaternion} target, unit.
	 */
	getRotation(target = new Quaternion) {
		return target.copy(this.real).normalize();
	}

	/**
	 * Returns the translation, vector part of 2 Qt Qr* / |Qr|².
	 * The dual quaternion does not need to be unit.
	 *
	 * @param {Vector3} [target]
	 * @return {Vector3} target
	 */
	getTranslation(target = new Vector3) {
		const t = this.dual.clone().multiply(this.real.clone().conjugate());
		return target.set(t.x, t.y, t.z).multiplyScalar(2 / this.real.lengthSq());
	}

	/**
	 * Returns the transformation as a matrix. The dual quaternion does not need to be unit.
	 *
	 * @param {Matrix4} [target]
	 * @return {Matrix4} target
	 */
	toMatrix4(target = new Matrix4) {
		return target.compose(this.getTranslation(), this.getRotation(), new Vector3(1, 1, 1));
	}

	/* ---------- Action on points ---------- */

	/**
	 * Transforms a point: rotation then translation. The dual quaternion does not need to be unit.
	 *
	 * @param {Vector3} p - Unchanged, unless it is also the target.
	 * @param {Vector3} [target]
	 * @return {Vector3} target
	 */
	transformPoint(p, target = new Vector3) {
		return this.transformDirection(p, target).add(this.getTranslation());
	}

	/**
	 * Transforms a direction: rotation only. The length is preserved.
	 *
	 * @param {Vector3} v - Unchanged, unless it is also the target.
	 * @param {Vector3} [target]
	 * @return {Vector3} target
	 */
	transformDirection(v, target = new Vector3) {
		return target.copy(v).applyQuaternion(this.getRotation());
	}

	/* ---------- Linear operations ---------- */

	/**
	 * @param {DualQuaternion} dq
	 * @return {DualQuaternion} this
	 */
	add(dq) {
		return this.addScaledDualQuaternion(dq, 1);
	}

	/**
	 * Adds s * dq.
	 *
	 * @param {DualQuaternion} dq
	 * @param {number} s
	 * @return {DualQuaternion} this
	 */
	addScaledDualQuaternion(dq, s) {
		addScaled(this.real, dq.real, s);
		addScaled(this.dual, dq.dual, s);
		return this;
	}

	/**
	 * @param {number} s
	 * @return {DualQuaternion} this
	 */
	multiplyScalar(s) {
		scale(this.real, s);
		scale(this.dual, s);
		return this;
	}

	/**
	 * Returns the dot product of the real parts.
	 * It is negative when the two signs give the long path between the rotations.
	 *
	 * @param {DualQuaternion} dq
	 * @return {number}
	 */
	dot(dq) {
		return this.real.dot(dq.real);
	}

	/**
	 * Compares the components exactly: dq and -dq are different.
	 *
	 * @param {DualQuaternion} dq
	 * @return {boolean}
	 */
	equals(dq) {
		return this.real.equals(dq.real) && this.dual.equals(dq.dual);
	}

	/* ---------- Product, conjugates, norm, inverse ---------- */

	/**
	 * Sets a b = Qr_a Qr_b + (Qr_a Qt_b + Qt_a Qr_b) ε: the transformation b followed by a.
	 *
	 * @param {DualQuaternion} a
	 * @param {DualQuaternion} b
	 * @return {DualQuaternion} this
	 */
	multiplyDualQuaternions(a, b) {
		const dual = a.real.clone().multiply(b.dual);
		addScaled(dual, a.dual.clone().multiply(b.real), 1);
		this.real.multiplyQuaternions(a.real, b.real);
		this.dual.copy(dual);
		return this;
	}

	/**
	 * Sets this * dq.
	 *
	 * @param {DualQuaternion} dq
	 * @return {DualQuaternion} this
	 */
	multiply(dq) {
		return this.multiplyDualQuaternions(this, dq);
	}

	/**
	 * Sets dq * this.
	 *
	 * @param {DualQuaternion} dq
	 * @return {DualQuaternion} this
	 */
	premultiply(dq) {
		return this.multiplyDualQuaternions(dq, this);
	}

	/**
	 * Quaternion conjugate Qr* + Qt* ε, the one of the article.
	 * It is the inverse of a unit dual quaternion.
	 *
	 * @return {DualQuaternion} this
	 */
	conjugate() {
		this.real.conjugate();
		this.dual.conjugate();
		return this;
	}

	/**
	 * Dual number conjugate Qr - Qt ε.
	 *
	 * @return {DualQuaternion} this
	 */
	dualConjugate() {
		scale(this.dual, -1);
		return this;
	}

	/**
	 * Both conjugates, Qr* - Qt* ε. A unit dual quaternion transforms a point p,
	 * written 1 + p ε, by dq (1 + p ε) dq.combinedConjugate().
	 *
	 * @return {DualQuaternion} this
	 */
	combinedConjugate() {
		return this.conjugate().dualConjugate();
	}

	/**
	 * Returns the norm, the dual number n such that n² = dq dq*. It is 1 + 0 ε when unit.
	 *
	 * @return {{real: number, dual: number}} |Qr| and Qr · Qt / |Qr|.
	 */
	norm() {
		const real = this.real.length();
		return { real, dual: this.real.dot(this.dual) / real };
	}

	/**
	 * Divides by the norm, a dual number: sets |Qr| = 1 and removes from Qt its component along Qr.
	 * The transformation is unchanged.
	 *
	 * @return {DualQuaternion} this
	 * @throws {RangeError} If the real part is zero.
	 */
	normalize() {
		const length = this.#realLength();
		this.multiplyScalar(1 / length);
		addScaled(this.dual, this.real, -this.real.dot(this.dual));
		return this;
	}

	/**
	 * Sets the inverse Qr⁻¹ - Qr⁻¹ Qt Qr⁻¹ ε. The dual quaternion does not need to be unit.
	 *
	 * @return {DualQuaternion} this
	 * @throws {RangeError} If the real part is zero.
	 */
	invert() {
		const length = this.#realLength();
		scale(this.real.conjugate(), 1 / (length * length));
		this.dual.premultiply(this.real).multiply(this.real);
		scale(this.dual, -1);
		return this;
	}

	/* ---------- Logarithm and exponential ---------- */

	/**
	 * Sets the logarithm of a unit dual quaternion, whose scalar parts are zero.
	 *
	 * For a screw motion of angle θ in [0, 2π] and displacement d along the axis of direction l and moment m,
	 * it is ½ (θ l + (d l + θ m) ε). For a translation t it is ½ t ε.
	 *
	 * @return {DualQuaternion} this
	 */
	log() {
		const v = new Vector3(this.real.x, this.real.y, this.real.z);
		const dv = new Vector3(this.dual.x, this.dual.y, this.dual.z);
		const w = this.real.w, dw = this.dual.w;
		const s = v.length();

		// Rotation by 2π: the axis is free, take the one of the translation.
		if(w < 0 && s < 1e-12) {
			const k = dv.length();
			const l = k > 0 ? dv.divideScalar(k) : new Vector3(1, 0, 0);
			return this.#setVectors(l.clone().multiplyScalar(Math.PI), l.multiplyScalar(-k));
		}
		// No rotation
		if(s === 0)
			return this.#setVectors(v, dv);

		// Half angle and half displacement: the dual angle h + dh ε
		const l = v.divideScalar(s);
		const ds = l.dot(dv);
		const h = Math.atan2(s, w);
		const dh = w * ds - s * dw;
		dv.addScaledVector(l, -ds).multiplyScalar(h / s).addScaledVector(l, dh);
		return this.#setVectors(l.multiplyScalar(h), dv);
	}

	/**
	 * Sets the exponential, inverse of log. The scalar parts are taken as zero.
	 *
	 * @return {DualQuaternion} this, unit.
	 */
	exp() {
		const l = new Vector3(this.real.x, this.real.y, this.real.z);
		const dv = new Vector3(this.dual.x, this.dual.y, this.dual.z);
		const h = l.length();
		if(h === 0)
			return this.#setVectors(l, dv, 1, 0);

		l.divideScalar(h);
		const dh = l.dot(dv);
		const s = Math.sin(h), c = Math.cos(h);
		dv.addScaledVector(l, -dh).multiplyScalar(s / h).addScaledVector(l, dh * c);
		return this.#setVectors(l.multiplyScalar(s), dv, c, -dh * s);
	}

	/**
	 * Raises a unit dual quaternion to the power t: the fraction t of its screw motion.
	 *
	 * @param {number} t
	 * @return {DualQuaternion} this
	 */
	pow(t) {
		return this.log().multiplyScalar(t).exp();
	}

	/* ---------- Interpolation and blending ---------- */

	/**
	 * Linear interpolation (1 - t) this + t dq, with the signs as they are. The result is not normalized.
	 *
	 * @param {DualQuaternion} dq - Reached at t = 1.
	 * @param {number} t
	 * @return {DualQuaternion} this
	 */
	lerp(dq, t) {
		return this.lerpDualQuaternions(this, dq, t);
	}

	/**
	 * Linear interpolation, with the sign of dq giving the shortest path. The result is not normalized.
	 *
	 * @param {DualQuaternion} dq - Reached at t = 1, up to its sign.
	 * @param {number} t
	 * @return {DualQuaternion} this
	 */
	lerpShortest(dq, t) {
		return this.lerpDualQuaternionsShortest(this, dq, t);
	}

	/**
	 * Sets (1 - t) a + t b. The result is not normalized.
	 *
	 * @param {DualQuaternion} a
	 * @param {DualQuaternion} b
	 * @param {number} t
	 * @return {DualQuaternion} this
	 */
	lerpDualQuaternions(a, b, t) {
		return this.#combine(a, 1 - t, b, t);
	}

	/**
	 * Sets (1 - t) a ± t b, with the sign of b giving the shortest path. The result is not normalized.
	 *
	 * @param {DualQuaternion} a
	 * @param {DualQuaternion} b
	 * @param {number} t
	 * @return {DualQuaternion} this
	 */
	lerpDualQuaternionsShortest(a, b, t) {
		return this.#combine(a, 1 - t, b, a.dot(b) < 0 ? -t : t);
	}

	/**
	 * Screw linear interpolation between unit dual quaternions, along the shortest path:
	 * this (this⁻¹ dq)^t. Rotation and displacement along the screw axis have a constant speed.
	 *
	 * @param {DualQuaternion} dq - Reached at t = 1, up to its sign.
	 * @param {number} t
	 * @return {DualQuaternion} this, unit.
	 */
	sclerp(dq, t) {
		return this.sclerpDualQuaternions(this, dq, t);
	}

	/**
	 * Sets the screw linear interpolation between two unit dual quaternions.
	 *
	 * @param {DualQuaternion} a
	 * @param {DualQuaternion} b
	 * @param {number} t
	 * @return {DualQuaternion} this, unit.
	 */
	sclerpDualQuaternions(a, b, t) {
		const motion = a.clone().conjugate().multiply(b);
		if(motion.real.w < 0)
			motion.multiplyScalar(-1);
		return this.multiplyDualQuaternions(a, motion.pow(t));
	}

	/**
	 * Sets the normalized linear combination of unit dual quaternions (dual quaternion linear blending).
	 * Each sign is chosen to be on the same side as a pivot. Weights may be negative.
	 *
	 * @param {Array<DualQuaternion>} dqs
	 * @param {Array<number>} weights - One for each dual quaternion.
	 * @param {DualQuaternion} [pivot] - By default, the one with the largest absolute weight, the first if several.
	 * @return {DualQuaternion} this, unit.
	 * @throws {RangeError} If the numbers of elements differ or if the combination has no rotation.
	 */
	blend(dqs, weights, pivot) {
		if(dqs.length === 0 || dqs.length !== weights.length)
			throw new RangeError("DualQuaternion.blend: one weight is needed for each dual quaternion");

		pivot ??= dqs[weights.reduce((best, w, i) => Math.abs(w) > Math.abs(weights[best]) ? i : best, 0)];
		const sum = new DualQuaternion().zero();
		dqs.forEach((dq, i) => sum.addScaledDualQuaternion(dq, dq.dot(pivot) < 0 ? -weights[i] : weights[i]));
		return this.copy(sum.normalize());
	}

	/* ---------- Internal ---------- */

	/**
	 * Sets wa a + wb b.
	 *
	 * @param {DualQuaternion} a
	 * @param {number} wa
	 * @param {DualQuaternion} b
	 * @param {number} wb
	 * @return {DualQuaternion} this
	 */
	#combine(a, wa, b, wb) {
		const sum = a.clone().multiplyScalar(wa).addScaledDualQuaternion(b, wb);
		return this.copy(sum);
	}

	/**
	 * Returns |Qr|, which has to be non zero to divide by the dual quaternion.
	 *
	 * @return {number}
	 * @throws {RangeError} If the real part is zero.
	 */
	#realLength() {
		const length = this.real.length();
		if(length === 0)
			throw new RangeError("DualQuaternion: the real part is zero");
		return length;
	}

	/**
	 * Sets the vector and scalar parts.
	 *
	 * @param {Vector3} v - Vector part of Qr.
	 * @param {Vector3} dv - Vector part of Qt.
	 * @param {number} [w=0] - Scalar part of Qr.
	 * @param {number} [dw=0] - Scalar part of Qt.
	 * @return {DualQuaternion} this
	 */
	#setVectors(v, dv, w = 0, dw = 0) {
		this.real.set(v.x, v.y, v.z, w);
		this.dual.set(dv.x, dv.y, dv.z, dw);
		return this;
	}

}
