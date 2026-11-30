import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DualQuaternion } from '../DualQuaternion.js';

/// ── helpers ───────────────────────────────────────────────────────────────

/// Deterministic PRNG (mulberry32) for reproducible random tests.
function mulberry32(seed) {
	return function() {
		seed |= 0; seed = seed + 0x6D2B79F5 | 0;
		let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}

const rng = mulberry32(1337);

function randomUnitQuaternion() {
	const u1 = rng(), u2 = rng(), u3 = rng();
	const s = Math.sqrt(1 - u1);
	const c = Math.sqrt(u1);
	return { x: s * Math.sin(u2 * 2 * Math.PI), y: s * Math.cos(u2 * 2 * Math.PI),
	         z: c * Math.sin(u3 * 2 * Math.PI), w: c * Math.cos(u3 * 2 * Math.PI) };
}

function randomVec(scale = 2) {
	return { x: (rng() * 2 - 1) * scale, y: (rng() * 2 - 1) * scale, z: (rng() * 2 - 1) * scale };
}

function randomTransform() {
	return DualQuaternion.setFromRotationTranslation(randomUnitQuaternion(), randomVec());
}

function v3(p) {
	return new THREE.Vector3(p.x, p.y, p.z);
}

// NOTE: three r187's Matrix4.compose() reads quaternion._x/_y/_z/_w (backing
// fields of THREE.Quaternion), so anything fed to a THREE matrix API must be
// a real THREE.Quaternion — a plain {x,y,z,w} object silently yields NaN.
function v4(q) {
	return new THREE.Quaternion(q.x, q.y, q.z, q.w);
}

function assertCloseVec(actual, expected, msg = '', eps = 1e-9) {
	assert.ok(Math.abs(actual.x - expected.x) < eps, msg + ` x: ${actual.x} != ${expected.x}`);
	assert.ok(Math.abs(actual.y - expected.y) < eps, msg + ` y: ${actual.y} != ${expected.y}`);
	assert.ok(Math.abs(actual.z - expected.z) < eps, msg + ` z: ${actual.z} != ${expected.z}`);
}

function assertCloseQuat(actual, expected, msg = '', eps = 1e-9) {
	// quaternions are equal up to sign
	const dot = actual.x*expected.x + actual.y*expected.y + actual.z*expected.z + actual.w*expected.w;
	assert.ok(Math.abs(dot) > 1 - eps, msg + ` quat dot ${dot}`);
}

/// Reference: p ↦ R p + t with THREE types.
function referenceApply(q, t, p) {
	const m = new THREE.Matrix4().makeRotationFromQuaternion(v4(q)).setPosition( t.x, t.y, t.z );
	return v3(p).applyMatrix4( m );
}

/// ── factories & accessors ─────────────────────────────────────────────────

test('identity has rotation = identity, translation = 0', () => {
	const dq = new DualQuaternion();
	assertCloseQuat(dq.getRotation(), { x: 0, y: 0, z: 0, w: 1 });
	assertCloseVec(dq.getTranslation(), { x: 0, y: 0, z: 0 });
});

test('setFromTranslation: getTranslation round-trip, transformVector = p + t', () => {
	const t = randomVec();
	const dq = DualQuaternion.setFromTranslation(t);
	assertCloseVec(dq.getTranslation(), t);
	assertCloseQuat(dq.getRotation(), { x: 0, y: 0, z: 0, w: 1 });

	const p = randomVec();
	assertCloseVec(dq.transformVector(p), { x: p.x + t.x, y: p.y + t.y, z: p.z + t.z });
});

test('setFromRotation: transformVector = R p, translation = 0', () => {
	const q = randomUnitQuaternion();
	const dq = DualQuaternion.setFromRotation(q);
	assertCloseVec(dq.getTranslation(), { x: 0, y: 0, z: 0 });

	const p = randomVec();
	const m = new THREE.Matrix4().makeRotationFromQuaternion(v4(q));
	assertCloseVec(dq.transformVector(p), v3(p).applyMatrix4(m));
});



test('setFromRotationTranslation ≡ THREE.Matrix4.makeRotationTranslation (200 random cases)', () => {
	for (let i = 0; i < 200; ++i) {
		const q = randomUnitQuaternion();
		const t = randomVec();
		const p = randomVec();
		const dq = DualQuaternion.setFromRotationTranslation(q, t);

		const got = dq.transformVector(p);
		const want = referenceApply(q, t, p);
		assertCloseVec(got, want, `case ${i}`);

		assertCloseVec(dq.getTranslation(), t, `case ${i} translation`);
		assertCloseQuat(dq.getRotation(), q, `case ${i} rotation`);
	}
});

test('transformDirection = R v (no translation)', () => {
	const q = randomUnitQuaternion();
	const dq = DualQuaternion.setFromRotationTranslation(q, randomVec());
	const v = randomVec();
	const want = v3(v).applyMatrix4( new THREE.Matrix4().makeRotationFromQuaternion(v4(q)) );
	assertCloseVec(dq.transformDirection(v), want);
});

test('decompose fills position + quaternion', () => {
	const q = randomUnitQuaternion();
	const t = randomVec();
	const dq = DualQuaternion.setFromRotationTranslation(q, t);
	const pos = { x: 0, y: 0, z: 0 };
	const rot = { x: 0, y: 0, z: 0, w: 0 };
	dq.decompose(pos, rot);
	assertCloseVec(pos, t);
	assertCloseQuat(rot, q);
});

/// ── algebra ───────────────────────────────────────────────────────────────

test('invert: T · T⁻¹ ≡ identity and T⁻¹ undoes T (50 random cases)', () => {
	const I = { x: 0, y: 0, z: 0, w: 1 };
	const Z = { x: 0, y: 0, z: 0, w: 0 };
	for (let i = 0; i < 50; ++i) {
		const T = randomTransform();
		const Ti = T.clone().invert();

		const prod = new DualQuaternion().multiplyDualQuaternions(T, Ti);
		assertCloseQuat(prod.real, I, `case ${i} T·T⁻¹ real`);
		assert.ok(Math.abs(prod.dual.x) < 1e-9 && Math.abs(prod.dual.y) < 1e-9 &&
			Math.abs(prod.dual.z) < 1e-9 && Math.abs(prod.dual.w) < 1e-9,
			`case ${i} T·T⁻¹ dual should be 0: ${JSON.stringify(prod.dual)}`);

		// functional check
		const p = randomVec();
		assertCloseVec(Ti.transformVector(T.transformVector(p)), p, `case ${i} functional`);
	}
});

test('invert of a pure translation is the opposite translation', () => {
	const t = randomVec();
	const inv = DualQuaternion.setFromTranslation(t).invert();
	assertCloseVec(inv.getTranslation(), { x: -t.x, y: -t.y, z: -t.z });
});

test('product order: (A·B) applies B first, then A', () => {
	const A = randomTransform();
	const B = randomTransform();
	const p = randomVec();

	const got = new DualQuaternion().multiplyDualQuaternions(A, B).transformVector(p);
	const want = A.transformVector(B.transformVector(p));
	assertCloseVec(got, want);
});

test('local transform from pose: L = P\'·P⁻¹ satisfies L·P = P\'', () => {
	// P = initial vertex pose (translation), P' = gizmo pose (rotation + translation)
	const P = DualQuaternion.setFromTranslation(randomVec(0.5));
	const Pp = randomTransform();

	const L = new DualQuaternion().multiplyDualQuaternions(Pp, P.clone().invert());

	const pos = L.applyTo(P);
	assertCloseVec(pos.getTranslation(), Pp.getTranslation(), 'position matches gizmo');
	assertCloseQuat(pos.real, Pp.real, 'rotation matches gizmo');
});

test('applyTo = this · position', () => {
	const T = randomTransform();
	const P = DualQuaternion.setFromTranslation(randomVec());
	const got = T.applyTo(P);
	const want = new DualQuaternion().multiplyDualQuaternions(T, P);
	assert.ok(got.equalsEpsilon(want));
});

test('normalize keeps the transform', () => {
	const T = randomTransform();
	const N = T.clone().multiplyScalar(3).normalize();
	const p = randomVec();
	assertCloseVec(N.transformVector(p), T.transformVector(p));
});

test('normalize / invert guard zero real part (no NaN)', () => {
	const z = new DualQuaternion({ x: 0, y: 0, z: 0, w: 0 }, { x: 1, y: 2, z: 3, w: 0 });
	z.normalize();
	z.invert();
	assert.ok(!Number.isNaN(z.real.w + z.dual.w), 'no NaN produced');
});

/// ── interpolation ─────────────────────────────────────────────────────────

test('slerp endpoints are exact', () => {
	const A = randomTransform();
	const B = randomTransform();
	assert.ok(DualQuaternion.slerp(A, B, 0).equalsEpsilon(A));
	assert.ok(DualQuaternion.slerp(A, B, 1).equalsEpsilon(B));
});

test('slerp of pure translations interpolates the translation linearly', () => {
	const a = randomVec();
	const b = randomVec();
	const A = DualQuaternion.setFromTranslation(a);
	const B = DualQuaternion.setFromTranslation(b);
	const M = DualQuaternion.slerp(A, B, 0.5);
	const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
	assertCloseVec(M.getTranslation(), mid);
});

test('slerp of pure rotations stays rigid and interpolates the angle', () => {
	// identity → 90° about a random (unit) axis; slerp at t = 0.5 must be exactly 45° about it.
	const axis = v3(randomVec(1)).normalize();
	const qB = new THREE.Quaternion().setFromAxisAngle(axis, Math.PI / 2);
	const A = DualQuaternion.setFromRotation({ x: 0, y: 0, z: 0, w: 1 });
	const B = DualQuaternion.setFromRotation(qB);

	const M = DualQuaternion.slerp(A, B, 0.5);
	assert.ok(Math.abs(M.lengthSq() - 1) < 1e-9, 'unit length');
	const p = v3(randomVec());
	const got = M.transformVector(p);
	const qHalf = new THREE.Quaternion().setFromAxisAngle(axis, Math.PI / 4);
	const wantHalf = p.clone().applyMatrix4( new THREE.Matrix4().makeRotationFromQuaternion(qHalf) );
	assertCloseVec(got, wantHalf, 'half angle', 1e-9);
});

test('lerpShortest is unit-preserving and equals slerp', () => {
	const A = randomTransform();
	const B = randomTransform();
	const a = A.clone().lerpShortest(B, 0.25);
	const b = DualQuaternion.slerp(A, B, 0.25);
	assert.ok(a.equalsEpsilon(b));
});

test('slerp handles antipodal quaternions (sign flip)', () => {
	const A = DualQuaternion.setFromRotation(new THREE.Quaternion(0, 0, 0, 1));
	const B = DualQuaternion.setFromRotation(new THREE.Quaternion(0, 0, 0, -1)); // same rotation
	const M = DualQuaternion.slerp(A, B, 0.5);
	assertCloseQuat(M.getRotation(), { x: 0, y: 0, z: 0, w: 1 });
});

/// ── weighted combination (butterfly use-case) ─────────────────────────────

test('combine: butterfly-style weighted sum of positions gives the weighted average', () => {
	// W0 = 1/2 (×2), W1 = 1/8 (×2), W2 = -1/16 (×4) — MeshHandler weights
	const W0 = 1 / 2, W1 = 1 / 8, W2 = -1 / 16;
	const p0a = randomVec(), p0b = randomVec();
	const p1a = randomVec(), p1b = randomVec();
	const p2 = Array.from({ length: 4 }, randomVec);

	const parts = [
		DualQuaternion.setFromTranslation(p0a), DualQuaternion.setFromTranslation(p0b),
		DualQuaternion.setFromTranslation(p1a), DualQuaternion.setFromTranslation(p1b),
		...p2.map(p => DualQuaternion.setFromTranslation(p)),
	];
	const weights = [W0, W0, W1, W1, W2, W2, W2, W2];

	const sum = DualQuaternion.combine(parts, weights);

	const want = {
		x: W0 * (p0a.x + p0b.x) + W1 * (p1a.x + p1b.x) + W2 * (p2[0].x + p2[1].x + p2[2].x + p2[3].x),
		y: W0 * (p0a.y + p0b.y) + W1 * (p1a.y + p1b.y) + W2 * (p2[0].y + p2[1].y + p2[2].y + p2[3].y),
		z: W0 * (p0a.z + p0b.z) + W1 * (p1a.z + p1b.z) + W2 * (p2[0].z + p2[1].z + p2[2].z + p2[3].z),
	};
	assertCloseVec(sum.getTranslation(), want);
	assertCloseQuat(sum.real, { x: 0, y: 0, z: 0, w: 1 });
});

test('addScaled accumulation matches combine (zero-DQ start, like MeshHandler)', () => {
	const parts = Array.from({ length: 6 }, () => DualQuaternion.setFromTranslation(randomVec()));
	const weights = parts.map(() => rng() / 3);
	const wsum = weights.reduce((a, b) => a + b, 0);

	const acc = new DualQuaternion({ x: 0, y: 0, z: 0, w: 0 }, { x: 0, y: 0, z: 0, w: 0 });
	parts.forEach((p, i) => acc.addScaledDualQuaternion(p, weights[i]));
	acc.makeScaleFree();

	const want = {
		x: parts.reduce((s, p, i) => s + p.getTranslation().x * weights[i], 0) / wsum,
		y: parts.reduce((s, p, i) => s + p.getTranslation().y * weights[i], 0) / wsum,
		z: parts.reduce((s, p, i) => s + p.getTranslation().z * weights[i], 0) / wsum,
	};
	assertCloseVec(acc.getTranslation(), want);
});

test('app flow: butterfly position + gizmo local transform == Matrix4 reference', () => {
	// Mirrors the app code paths exactly:
	//  1. MeshHandler.#computeGenerationInitialPositions — zero-start addScaled butterfly sum
	//  2. TransformTool.#computeTransform — L = P'·P⁻¹
	//  3. MeshHandler.#applyTransform — newPose = L·P
	//  4. MeshHandler.#setPositions — final world position = newPose.getTranslation()

	const W0 = 1 / 2, W1 = 1 / 8, W2 = -1 / 16; // MeshHandler weights
	const pts = [
		W0, randomVec(), W0, randomVec(),
		W1, randomVec(), W1, randomVec(),
		W2, randomVec(), W2, randomVec(), W2, randomVec(), W2, randomVec(),
	];

	// 1) butterfly accumulation (zero DQ start, no makeScaleFree — weights sum to 1)
	const P = new DualQuaternion( { x: 0, y: 0, z: 0, w: 0 }, { x: 0, y: 0, z: 0, w: 0 } );
	for ( let i = 0; i < pts.length; i += 2 )
		P.addScaled( DualQuaternion.setFromTranslation(pts[i + 1]), pts[i] );

	// 2) gizmo target pose P' (rotation + translation), local transform L = P'·P⁻¹
	const Pp = randomTransform();
	const L = new DualQuaternion().multiplyDualQuaternions( Pp, P.clone().invert() );

	// 3) apply: newPose = L·P
	const newPose = new DualQuaternion().multiplyDualQuaternions( L, P );

	// 4) final world pose must equal P' exactly
	assertCloseVec( newPose.getTranslation(), Pp.getTranslation(), 'world position' );
	assertCloseQuat( newPose.getRotation(), Pp.getRotation(), 'world rotation' );

	// 5) functional cross-check against THREE.Matrix4 (p ↦ R·p + t)
	const q = Pp.getRotation();
	const t = Pp.getTranslation();
	const m = new THREE.Matrix4().makeRotationFromQuaternion( v4(q) ).setPosition( t.x, t.y, t.z );
	const p = randomVec();
	assertCloseVec( newPose.transformVector(p), v3(p).applyMatrix4(m), 'point transform', 1e-9 );
});

/// ── matrix interop ────────────────────────────────────────────────────────

test('setFromMatrix4 round-trips a makeRotationTranslation matrix', () => {
	const q = randomUnitQuaternion();
	const t = randomVec();
	const m = new THREE.Matrix4().makeRotationFromQuaternion(v4(q)).setPosition( t.x, t.y, t.z );
	const dq = DualQuaternion.setFromMatrix4(m);

	assertCloseVec(dq.getTranslation(), t);
	assertCloseQuat(dq.getRotation(), q);

	const p = randomVec();
	assertCloseVec(dq.transformVector(p), referenceApply(q, t, p));
});

/// ── serialization ─────────────────────────────────────────────────────────

test('toArray/fromArray round-trip', () => {
	const T = randomTransform();
	const arr = T.toArray();
	assert.equal(arr.length, 8);
	const U = new DualQuaternion().fromArray(arr);
	assert.ok(U.equals(T));
});

test('toBuffer/fromBuffer round-trip with offset', () => {
	const T = randomTransform();
	const buf = new Float32Array(16);
	T.toBuffer(buf, 4);
	const U = new DualQuaternion().fromBuffer(buf, 4);
	// float32 precision
	const arr = T.toArray();
	for (let i = 0; i < 8; ++i)
		assert.ok(Math.abs(arr[i] - buf[4 + i]) < 1e-6, `component ${i}`);
	assert.ok(U.equalsEpsilon(T, 1e-5));
});

test('clone/copy/equals basics', () => {
	const T = randomTransform();
	const C = T.clone();
	assert.ok(C.equals(T));
	C.multiplyScalar(2);
	assert.ok(!C.equals(T));
	const D = new DualQuaternion().copy(T);
	assert.ok(D.equals(T));
});

test('dot is symmetric and positive for equal DQs', () => {
	const T = randomTransform();
	assert.ok(Math.abs(T.dot(T.clone()) - T.dot(T)) < 1e-12);
	assert.ok(T.dot(T) > 0);
});
