/// Advanced Methods in Computer Graphics, R. Mukundan, ISBN 978-1-4471-2339-2
/// Dual quaternion reference:
/// https://cs.gmu.edu/~jmlien/teaching/cs451/uploads/Main/dual-quaternion.pdf
///
/// ─────────────────────────────────────────────────────────────────────────────
/// CONVENTION (pinned — see tests/dual-quaternion.test.js)
///
/// A DualQuaternion (q, q*) represents the rigid transform
///
///     p ↦ R·p + t
///
/// (i.e. Matrix4().makeRotationFromQuaternion(q).setPosition(t.x, t.y, t.z)), with
///
///     real part  q  = unit rotation quaternion
///     dual part  q* = ½ · t̂ · q        (t̂ = (t.x, t.y, t.z, 0))
///
/// Consequences:
///   • getTranslation()        = 2 · q* · q̄  →  t
///   • getRotation()           = q
///   • transformVector(p)      = R·p + t
///   • invert()                = (q̄, −q̄·q*·q̄) / |q|²
///   • product A·B             = "apply B first, then A"
///     so the local transform L taking a pose P to a pose P' is L = P'·P⁻¹.
///
/// Quaternions are plain {x, y, z, w} objects. Anything with those fields
/// (e.g. THREE.Quaternion / THREE.Vector3 for xyz) is accepted as input.
/// This module has no dependency on three.js.
/// ─────────────────────────────────────────────────────────────────────────────

const _scratchA = { x: 0, y: 0, z: 0, w: 0 };
const _scratchB = { x: 0, y: 0, z: 0, w: 0 };
const _scratchC = { x: 0, y: 0, z: 0, w: 0 };

/// ── minimal quaternion helpers (plain {x,y,z,w}) ──────────────────────────

function quatFrom(q) {
	return { x: q.x || 0, y: q.y || 0, z: q.z || 0, w: q.w === undefined ? 0 : q.w };
}

function quatCopy(out, q) {
	out.x = q.x; out.y = q.y; out.z = q.z; out.w = q.w;
	return out;
}

function quatConjugate(q, out = q) {
	out.x = -q.x; out.y = -q.y; out.z = -q.z; out.w = q.w;
	return out;
}

function quatScale(q, s, out = q) {
	out.x = q.x * s; out.y = q.y * s; out.z = q.z * s; out.w = q.w * s;
	return out;
}

function quatMul(a, b, out = _scratchA) {
	const ax = a.x, ay = a.y, az = a.z, aw = a.w;
	const bx = b.x, by = b.y, bz = b.z, bw = b.w;
	out.x = aw * bx + ax * bw + ay * bz - az * by;
	out.y = aw * by + ay * bw + az * bx - ax * bz;
	out.z = aw * bz + az * bw + ax * by - ay * bx;
	out.w = aw * bw - ax * bx - ay * by - az * bz;
	return out;
}

function quatDot(a, b) {
	return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
}

function quatLerp(a, b, t, out = _scratchA) {
	const s = 1 - t;
	out.x = a.x * s + b.x * t;
	out.y = a.y * s + b.y * t;
	out.z = a.z * s + b.z * t;
	out.w = a.w * s + b.w * t;
	return out;
}

function quatSlerp(a, b, t, out = _scratchA) {
	let dot = quatDot(a, b);
	let bb = b;
	if (dot < 0) {
		dot = -dot;
		bb = _scratchB;
		bb.x = -b.x; bb.y = -b.y; bb.z = -b.z; bb.w = -b.w;
	}
	const sin = Math.sqrt(Math.max(0, 1 - dot * dot));
	if (sin < 1e-6) {
		quatLerp(a, bb, t, out);
	} else {
		const angle = Math.atan2(sin, dot);
		const sa = Math.sin(angle * (1 - t)) / sin;
		const sb = Math.sin(angle * t) / sin;
		out.x = a.x * sa + bb.x * sb;
		out.y = a.y * sa + bb.y * sb;
		out.z = a.z * sa + bb.z * sb;
		out.w = a.w * sa + bb.w * sb;
	}
	return out;
}

/// Rotates vector v by unit quaternion q (v' = q·v̂·q̄), three.js formula.
function quatRotate(q, v, out = _scratchA) {
	const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
	// t = 2 * cross( q.xyz, v )
	const tx = 2 * ( qy * v.z - qz * v.y );
	const ty = 2 * ( qz * v.x - qx * v.z );
	const tz = 2 * ( qx * v.y - qy * v.x );
	// v' = v + q.w * t + cross( q.xyz, t )
	out.x = v.x + qw * tx + ( qy * tz - qz * ty );
	out.y = v.y + qw * ty + ( qz * tx - qx * tz );
	out.z = v.z + qw * tz + ( qx * ty - qy * tx );
	return out;
}

/// ── DualQuaternion ─────────────────────────────────────────────────────────

class DualQuaternion {

	constructor( real = { x: 0, y: 0, z: 0, w: 1 }, dual = { x: 0, y: 0, z: 0, w: 0 } ) {

		this.isDualQuaternion = true;

		this.real = quatFrom(real);
		this.dual = quatFrom(dual);

	}

	// ── factories (all return a new DualQuaternion) ──────────────────────

	static identity() {
		return new DualQuaternion();
	}

	static setFromRotation( q ) {
		return new DualQuaternion( q, { x: 0, y: 0, z: 0, w: 0 } );
	}

	/// Transform p ↦ R·p + t (world-frame translation).
	static setFromTranslation( t ) {
		const d = quatScale(quatFrom(t), 0.5);
		d.w = 0;
		return new DualQuaternion( { x: 0, y: 0, z: 0, w: 1 }, d );
	}

	/// Transform p ↦ R·p + t (world-frame translation), i.e.
	/// THREE.Matrix4().makeRotationFromQuaternion(q).setPosition(t.x, t.y, t.z).
	static setFromRotationTranslation( q, t ) {
		const real = quatFrom(q);
		const tHat = { x: t.x, y: t.y, z: t.z, w: 0 };
		const dual = quatScale(quatMul(tHat, real, _scratchA), 0.5);
		return new DualQuaternion( real, { x: dual.x, y: dual.y, z: dual.z, w: dual.w } );
	}

	/// Alias kept for compatibility. Same transform: p ↦ R·p + t.
	static setFromTranslationRotation( q, t ) {
		return DualQuaternion.setFromRotationTranslation( q, t );
	}

	/// Extracts rotation + translation from a THREE.Matrix4-like
	/// (column-major `elements[16]`) matrix.
	static setFromMatrix4( m ) {
		const e = m.elements;
		const m11 = e[0], m12 = e[4], m13 = e[8];
		const m21 = e[1], m22 = e[5], m23 = e[9];
		const m31 = e[2], m32 = e[6], m33 = e[10];
		const trace = m11 + m22 + m33;

		let x, y, z, w;
		if ( trace > 0 ) {
			const s = 0.5 / Math.sqrt( trace + 1.0 );
			w = 0.25 / s;
			x = ( m32 - m23 ) * s;
			y = ( m13 - m31 ) * s;
			z = ( m21 - m12 ) * s;
		} else if ( m11 > m22 && m11 > m33 ) {
			const s = 2.0 * Math.sqrt( 1.0 + m11 - m22 - m33 );
			w = ( m32 - m23 ) / s;
			x = 0.25 * s;
			y = ( m12 + m21 ) / s;
			z = ( m13 + m31 ) / s;
		} else if ( m22 > m33 ) {
			const s = 2.0 * Math.sqrt( 1.0 + m22 - m11 - m33 );
			w = ( m13 - m31 ) / s;
			x = ( m12 + m21 ) / s;
			y = 0.25 * s;
			z = ( m23 + m32 ) / s;
		} else {
			const s = 2.0 * Math.sqrt( 1.0 + m33 - m11 - m22 );
			w = ( m21 - m12 ) / s;
			x = ( m13 + m31 ) / s;
			y = ( m23 + m32 ) / s;
			z = 0.25 * s;
		}

		const len = Math.sqrt( x * x + y * y + z * z + w * w );
		const real = { x: x / len, y: y / len, z: z / len, w: w / len };
		const tHat = { x: e[12], y: e[13], z: e[14], w: 0 };
		const dual = quatScale( quatMul( tHat, real, _scratchA ), 0.5 );

		return new DualQuaternion( real, { x: dual.x, y: dual.y, z: dual.z, w: dual.w } );
	}

	// ── component access ──────────────────────────────────────────────────

	/// Copy of the rotation quaternion.
	getRotation() {
		return quatFrom( this.real );
	}

	/// The transform's translation t (for p ↦ R·p + t).
	getTranslation( out = { x: 0, y: 0, z: 0 } ) {
		const t = quatMul( this.dual, quatConjugate( this.real, _scratchB ), _scratchA );
		out.x = t.x * 2;
		out.y = t.y * 2;
		out.z = t.z * 2;
		return out;
	}

	/// Fills position ({x,y,z}) and quaternion ({x,y,z,w}) from this transform.
	decompose( position, quaternion ) {
		if ( quaternion !== undefined ) quatCopy( quaternion, this.real );
		if ( position !== undefined ) {
			const t = this.getTranslation();
			position.x = t.x;
			position.y = t.y;
			position.z = t.z;
		}
		return this;
	}

	// ── algebra ───────────────────────────────────────────────────────────

	add( dq ) {
		this.real.x += dq.real.x; this.real.y += dq.real.y;
		this.real.z += dq.real.z; this.real.w += dq.real.w;
		this.dual.x += dq.dual.x; this.dual.y += dq.dual.y;
		this.dual.z += dq.dual.z; this.dual.w += dq.dual.w;
		return this;
	}

	/// this += dq · s (zero-allocation).
	addScaled( dq, s ) {
		this.real.x += dq.real.x * s; this.real.y += dq.real.y * s;
		this.real.z += dq.real.z * s; this.real.w += dq.real.w * s;
		this.dual.x += dq.dual.x * s; this.dual.y += dq.dual.y * s;
		this.dual.z += dq.dual.z * s; this.dual.w += dq.dual.w * s;
		return this;
	}

	/// Compatibility alias.
	addScaledDualQuaternion( dq, s ) {
		return this.addScaled( dq, s );
	}

	/// this = dq0 · dq1
	multiplyDualQuaternions( dq0, dq1 ) {
		quatMul( dq0.real, dq1.real, this.real );
		const dual = quatMul( dq0.dual, dq1.real, _scratchA );
		quatMul( dq0.real, dq1.dual, _scratchB );
		this.dual.x = dual.x + _scratchB.x;
		this.dual.y = dual.y + _scratchB.y;
		this.dual.z = dual.z + _scratchB.z;
		this.dual.w = dual.w + _scratchB.w;
		return this;
	}

	/// this = this · dq  (dq is applied first)
	multiply( dq ) {
		return this.multiplyDualQuaternions( this, dq );
	}

	/// this = dq · this
	premultiply( dq ) {
		return this.multiplyDualQuaternions( dq, this );
	}

	multiplyScalar( s ) {
		quatScale( this.real, s );
		quatScale( this.dual, s );
		return this;
	}

	/// Dual conjugate (q, q*) → (q̄, −q*̄)
	conjugate() {
		quatConjugate( this.real );
		quatConjugate( this.dual );
		this.dual.x *= -1; this.dual.y *= -1;
		this.dual.z *= -1; this.dual.w *= -1;
		return this;
	}

	/// Inverse: (q, q*)⁻¹ = (q̄, −q̄·q*·q̄) / |q|²
	invert() {
		const lenSq = this.real.x ** 2 + this.real.y ** 2 +
			this.real.z ** 2 + this.real.w ** 2;
		if ( lenSq === 0 ) return this;

		const qr = quatConjugate( this.real, _scratchA );      // q̄
		const dual = quatMul( qr, this.dual, _scratchB );      // q̄ · q*
		const inv = quatMul( dual, qr, _scratchC );            // q̄ · q* · q̄
		const s = -1 / lenSq;

		quatScale( qr, 1 / lenSq, this.real );
		inv.x *= s; inv.y *= s; inv.z *= s; inv.w *= s;
		quatCopy( this.dual, inv );

		return this;
	}

	/// Divides both parts by the real part's length. No-op if real is zero.
	normalize() {
		const norm = Math.sqrt(
			this.real.x ** 2 + this.real.y ** 2 +
			this.real.z ** 2 + this.real.w ** 2
		);
		if ( norm === 0 ) return this;
		const s = 1 / norm;
		quatScale( this.real, s );
		quatScale( this.dual, s );
		return this;
	}

	length() {
		return Math.sqrt( quatDot( this.real, this.real ) );
	}

	lengthSq() {
		return quatDot( this.real, this.real );
	}

	/// Full dot product over real and dual parts.
	dot( dq ) {
		return quatDot( this.real, dq.real ) + quatDot( this.dual, dq.dual );
	}

	identity() {
		this.real.x = 0; this.real.y = 0; this.real.z = 0; this.real.w = 1;
		this.dual.x = 0; this.dual.y = 0; this.dual.z = 0; this.dual.w = 0;
		return this;
	}

	copy( dq ) {
		quatCopy( this.real, dq.real );
		quatCopy( this.dual, dq.dual );
		return this;
	}

	clone() {
		return new DualQuaternion( this.real, this.dual );
	}

	equals( dq ) {
		return (
			this.real.x === dq.real.x && this.real.y === dq.real.y &&
			this.real.z === dq.real.z && this.real.w === dq.real.w &&
			this.dual.x === dq.dual.x && this.dual.y === dq.dual.y &&
			this.dual.z === dq.dual.z && this.dual.w === dq.dual.w
		);
	}

	equalsEpsilon( dq, epsilon = 1e-6 ) {
		const dr = Math.abs(this.real.x - dq.real.x) + Math.abs(this.real.y - dq.real.y) +
			Math.abs(this.real.z - dq.real.z) + Math.abs(this.real.w - dq.real.w);
		const dd = Math.abs(this.dual.x - dq.dual.x) + Math.abs(this.dual.y - dq.dual.y) +
			Math.abs(this.dual.z - dq.dual.z) + Math.abs(this.dual.w - dq.dual.w);
		return ( dr + dd ) < epsilon;
	}

	/// out = this · position
	/// Convenience for "apply this transform to a position encoded as a
	/// DualQuaternion" (e.g. the result of setFromTranslation).
	applyTo( position, out = null ) {
		if ( out === null ) out = new DualQuaternion(
			{ x: 0, y: 0, z: 0, w: 0 }, { x: 0, y: 0, z: 0, w: 0 }
		);
		return out.multiplyDualQuaternions( this, position );
	}

	// ── interpolation ─────────────────────────────────────────────────────

	/// Plain component-wise blend (NOT unit-preserving).
	/// Use slerp / lerpShortest for blending transforms.
	lerp( dq, t ) {
		quatLerp( this.real, dq.real, t, this.real );
		quatLerp( this.dual, dq.dual, t, this.dual );
		return this;
	}

	/// Shortest-arc, unit-preserving blend (slerp the real part,
	/// nlerp the dual part, renormalize).
	lerpShortest( dq, t ) {
		return DualQuaternion.slerp( this, dq, t, this );
	}

	/// Unit-preserving blend of two dual quaternions.
	static slerp( dq0, dq1, t, out = null ) {
		if ( out === null ) out = new DualQuaternion();
		// Exact endpoints (also avoids the ±q antipodal ambiguity at t = 1).
		if ( t <= 0 ) return out.copy( dq0 );
		if ( t >= 1 ) return out.copy( dq1 );
		quatSlerp( dq0.real, dq1.real, t, out.real );
		quatLerp( dq0.dual, dq1.dual, t, out.dual );
		out.normalize();
		return out;
	}

	/// Compatibility alias — now slerp-based (unit-preserving).
	lerpDualQuaternions( dq0, dq1, t ) {
		return DualQuaternion.slerp( dq0, dq1, t, this );
	}

	lerpDualQuaternionsShortest( dq0, dq1, t ) {
		return DualQuaternion.slerp( dq0, dq1, t, this );
	}

	// ── point transformation ──────────────────────────────────────────────

	/// Transforms point p: R·p + t.
	transformVector( p, out = { x: 0, y: 0, z: 0 } ) {
		quatRotate( this.real, p, out );
		const t = quatMul( this.dual, quatConjugate( this.real, _scratchB ), _scratchA );
		out.x += t.x * 2;
		out.y += t.y * 2;
		out.z += t.z * 2;
		return out;
	}

	/// Rotates direction v (no translation): R·v.
	transformDirection( v, out = { x: 0, y: 0, z: 0 } ) {
		quatRotate( this.real, v, out );
		return out;
	}

	/// Compatibility alias for transformVector.
	transform( p, out ) {
		return this.transformVector( p, out );
	}

	// ── weighted combination ──────────────────────────────────────────────

	/// Divides out the real part's scale (real.w) so a weighted sum of
	/// unit dual quaternions becomes unit again. Assumes real.w > 0.
	makeScaleFree( out = this ) {
		const w = this.real.w;
		if ( Math.abs( w ) < 1e-12 ) return out;
		const s = 1 / w;
		out.real.x = this.real.x * s;
		out.real.y = this.real.y * s;
		out.real.z = this.real.z * s;
		out.real.w = 1;
		out.dual.x = this.dual.x * s;
		out.dual.y = this.dual.y * s;
		out.dual.z = this.dual.z * s;
		out.dual.w = this.dual.w * s;
		return out;
	}

	/// out = Σ weights[i] · parts[i], made scale-free.
	static combine( parts, weights, out = null ) {
		if ( out === null )
			out = new DualQuaternion( { x: 0, y: 0, z: 0, w: 0 }, { x: 0, y: 0, z: 0, w: 0 } );
		else
			out.set( { x: 0, y: 0, z: 0, w: 0 }, { x: 0, y: 0, z: 0, w: 0 } );
		for ( let i = 0; i < parts.length; ++i )
			out.addScaled( parts[i], weights[i] );
		return out.makeScaleFree();
	}

	// ── bulk storage ──────────────────────────────────────────────────────

	fromArray( array, offset = 0 ) {
		this.real.x = array[offset];     this.real.y = array[offset + 1];
		this.real.z = array[offset + 2]; this.real.w = array[offset + 3];
		this.dual.x = array[offset + 4]; this.dual.y = array[offset + 5];
		this.dual.z = array[offset + 6]; this.dual.w = array[offset + 7];
		return this;
	}

	toArray( array = [], offset = 0 ) {
		array[offset] = this.real.x;     array[offset + 1] = this.real.y;
		array[offset + 2] = this.real.z; array[offset + 3] = this.real.w;
		array[offset + 4] = this.dual.x; array[offset + 5] = this.dual.y;
		array[offset + 6] = this.dual.z; array[offset + 7] = this.dual.w;
		return array;
	}

	fromBuffer( buffer, offset = 0 ) {
		this.real.x = buffer[offset];     this.real.y = buffer[offset + 1];
		this.real.z = buffer[offset + 2]; this.real.w = buffer[offset + 3];
		this.dual.x = buffer[offset + 4]; this.dual.y = buffer[offset + 5];
		this.dual.z = buffer[offset + 6]; this.dual.w = buffer[offset + 7];
		return this;
	}

	toBuffer( buffer, offset = 0 ) {
		buffer[offset] = this.real.x;     buffer[offset + 1] = this.real.y;
		buffer[offset + 2] = this.real.z; buffer[offset + 3] = this.real.w;
		buffer[offset + 4] = this.dual.x; buffer[offset + 5] = this.dual.y;
		buffer[offset + 6] = this.dual.z; buffer[offset + 7] = this.dual.w;
		return buffer;
	}

}

export { DualQuaternion };
export default DualQuaternion;
