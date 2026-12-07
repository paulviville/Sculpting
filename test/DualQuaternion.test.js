import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { DualQuaternion } from '../src/DualQuaternion.js';

/* ---------- Helpers ---------- */

/** Deterministic random numbers in [-1, 1) (mulberry32), so that failures can be reproduced. */
let seed = 1;
function random() {
	seed = (seed + 0x6D2B79F5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1;
}

const randomVector = (s = 3) => new Vector3(random(), random(), random()).multiplyScalar(s);
const randomRotation = () => new Quaternion(random(), random(), random(), random()).normalize();
const randomUnit = () => new DualQuaternion().setFromRotationTranslation(randomRotation(), randomVector());
/** Any dual quaternion: neither |Qr| = 1 nor Qr · Qt = 0. */
const randomAny = () => new DualQuaternion().fromArray(Array.from({length: 8}, () => 2 * random()));

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const rotation = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle);
const rigid = (q, t) => new DualQuaternion().setFromRotationTranslation(q, t);
const negated = dq => dq.clone().multiplyScalar(-1);

function near(actual, expected, eps = 1e-10) {
	const a = Array.isArray(actual) ? actual : actual.toArray();
	const b = Array.isArray(expected) ? expected : expected.toArray();
	assert.equal(a.length, b.length);
	a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= eps, `[${a}] != [${b}]`));
}

/** Same transformation, whatever the signs. */
const sameTransform = (a, b, eps) => near(a.toMatrix4(), b.toMatrix4(), eps);

function isUnit(dq, eps = 1e-10) {
	near([dq.real.length(), dq.real.dot(dq.dual)], [1, 0], eps);
}

/** Runs a test on many random inputs. */
const repeat = (name, f) => test(name, () => { for(let i = 0; i < 200; ++i) f(); });

/* ---------- Construction and conversion ---------- */

test("default is the identity", () => {
	near(new DualQuaternion, [0, 0, 0, 1, 0, 0, 0, 0]);
	near(randomAny().identity(), new DualQuaternion);
	near(randomAny().zero(), [0, 0, 0, 0, 0, 0, 0, 0]);
});

test("known value: quarter turn around z then translation", () => {
	const dq = rigid(rotation(Z, Math.PI / 2), new Vector3(1, 2, 3));
	const s = Math.SQRT1_2;
	// ½ (i + 2j + 3k) (s + s k) = ½ s (3i + j + 3k - 3)
	near(dq, [0, 0, s, s, 1.5 * s, 0.5 * s, 1.5 * s, -1.5 * s]);
	near(dq.transformPoint(new Vector3(1, 1, 1)), [0, 3, 4]);
});

repeat("rotation and translation are recovered", () => {
	const q = randomRotation(), t = randomVector();
	const dq = rigid(q, t);
	isUnit(dq);
	near(dq.getRotation(), q);
	near(dq.getTranslation(), t);
});

repeat("rotation then translation is the product T R", () => {
	const q = randomRotation(), t = randomVector();
	const R = new DualQuaternion().setFromRotation(q), T = new DualQuaternion().setFromTranslation(t);
	near(rigid(q, t), T.multiply(R));
});

repeat("matrix conversion", () => {
	const q = randomRotation(), t = randomVector();
	const m = new Matrix4().compose(t, q, new Vector3(1, 1, 1));
	near(rigid(q, t).toMatrix4(), m);
	near(new DualQuaternion().setFromMatrix4(m).toMatrix4(), m);
});

test("arguments are copied, not shared", () => {
	const q = rotation(X, 1), d = new Quaternion(1, 2, 3, 4), t = new Vector3(1, 2, 3);
	const expected = [q.toArray(), d.toArray(), t.toArray()];
	new DualQuaternion(q, d).multiplyScalar(3);
	rigid(q, t).multiplyScalar(3);
	new DualQuaternion().setFromRotation(q).conjugate();
	const a = rigid(q, t);
	a.clone().multiplyScalar(2);
	assert.deepEqual([q.toArray(), d.toArray(), t.toArray()], expected);
	isUnit(a);
});

test("arrays and equality", () => {
	const a = randomAny();
	const array = a.toArray([], 3);
	assert.equal(array.length, 11);
	assert.ok(new DualQuaternion().fromArray(array, 3).equals(a));
	assert.ok(!negated(a).equals(a));
});

/* ---------- Action on points ---------- */

repeat("points and directions are transformed as by the matrix, at any scale", () => {
	const dq = randomUnit(), p = randomVector();
	const m = dq.toMatrix4();
	const copy = p.clone();
	for(const s of [1, -1, 2.5]) {
		const scaled = dq.clone().multiplyScalar(s);
		near(scaled.transformPoint(p), p.clone().applyMatrix4(m));
		near(scaled.transformDirection(p), p.clone().applyQuaternion(dq.real));
	}
	near(p, copy, 0);
	near(dq.transformPoint(p, p), copy.applyMatrix4(m));
});

repeat("points are transformed by the sandwich product with the combined conjugate", () => {
	const dq = randomUnit(), p = randomVector();
	const point = new DualQuaternion(new Quaternion, new Quaternion(p.x, p.y, p.z, 0));
	const result = dq.clone().multiply(point).multiply(dq.clone().combinedConjugate());
	near(result, [0, 0, 0, 1, ...dq.transformPoint(p), 0]);
});

/* ---------- Algebra ---------- */

repeat("product is the composition of transformations", () => {
	const a = randomUnit(), b = randomUnit();
	const ab = new DualQuaternion().multiplyDualQuaternions(a, b);
	isUnit(ab);
	near(ab.toMatrix4(), a.toMatrix4().multiply(b.toMatrix4()));
	near(a.clone().multiply(b), ab);
	near(b.clone().premultiply(a), ab);
});

repeat("product is associative and distributive", () => {
	const a = randomAny(), b = randomAny(), c = randomAny();
	near(a.clone().multiply(b).multiply(c), a.clone().multiply(b.clone().multiply(c)));
	near(a.clone().multiply(b.clone().add(c)), a.clone().multiply(b).add(a.clone().multiply(c)));
});

repeat("conjugates", () => {
	const a = randomAny(), b = randomAny();
	const ab = a.clone().multiply(b);
	// Anti-automorphisms, then automorphism
	for(const c of ["conjugate", "combinedConjugate"])
		near(ab.clone()[c](), b.clone()[c]().multiply(a.clone()[c]()));
	near(ab.clone().dualConjugate(), a.clone().dualConjugate().multiply(b.clone().dualConjugate()));
});

repeat("norm squared is dq dq*, and the norm is multiplicative", () => {
	const a = randomAny(), b = randomAny();
	const n = a.norm(), m = b.norm(), nm = a.clone().multiply(b).norm();
	near(a.clone().multiply(a.clone().conjugate()), [0, 0, 0, n.real ** 2, 0, 0, 0, 2 * n.real * n.dual]);
	near([nm.real, nm.dual], [n.real * m.real, n.real * m.dual + n.dual * m.real]);
});

repeat("normalization gives a unit dual quaternion with the same transformation", () => {
	const a = randomAny();
	const { real, dual } = a.norm();
	const u = a.clone().normalize();
	isUnit(u, 1e-9);
	sameTransform(u, a, 1e-9);
	near(u.clone().normalize(), u, 1e-9);
	// a = u (real + dual ε)
	near(u.multiply(new DualQuaternion(new Quaternion(0, 0, 0, real), new Quaternion(0, 0, 0, dual))), a, 1e-9);
});

repeat("inverse", () => {
	const unit = randomUnit();
	near(unit.clone().invert(), unit.clone().conjugate());
	const any = randomAny();
	near(any.clone().multiply(any.clone().invert()), new DualQuaternion, 1e-8);
	near(any.clone().invert().multiply(any), new DualQuaternion, 1e-8);
});

test("a zero real part cannot be normalized or inverted", () => {
	const dq = new DualQuaternion(new Quaternion(0, 0, 0, 0), new Quaternion(1, 2, 3, 4));
	assert.throws(() => dq.clone().normalize(), RangeError);
	assert.throws(() => dq.clone().invert(), RangeError);
});

/* ---------- Logarithm and exponential ---------- */

repeat("exp and log are inverse", () => {
	const dq = randomUnit();
	const l = dq.clone().log();
	near([l.real.w, l.dual.w], [0, 0]);
	isUnit(l.clone().exp());
	near(l.exp(), dq, 1e-8);
});

test("log of a translation, a rotation and a screw", () => {
	near(new DualQuaternion().log(), [0, 0, 0, 0, 0, 0, 0, 0]);
	near(new DualQuaternion().setFromTranslation(new Vector3(2, 4, 6)).log(), [0, 0, 0, 0, 1, 2, 3, 0]);
	near(new DualQuaternion().setFromRotation(rotation(Y, 1.2)).log(), [0, 0.6, 0, 0, 0, 0, 0, 0]);
	// Angle 1.2 around the line of direction z through c, and displacement 5: ½ (θ l + (d l + θ c × l) ε)
	const c = new Vector3(1, 2, 0);
	const screw = new DualQuaternion().setFromTranslation(c.clone().add(new Vector3(0, 0, 5)))
		.multiply(new DualQuaternion().setFromRotation(rotation(Z, 1.2)))
		.multiply(new DualQuaternion().setFromTranslation(c.clone().negate()));
	near(screw.log(), [0, 0, 0.6, 0, 0.6 * 2, -0.6, 2.5, 0]);
});

test("log and exp are stable for small angles and near a full turn", () => {
	const t = new Vector3(1, -2, 3), axis = new Vector3(1, 2, 2).normalize();
	for(const angle of [0, 1e-300, 1e-16, 1e-12, 1e-8, 1e-4, Math.PI, 2 * Math.PI - 1e-4, 2 * Math.PI - 1e-8, 2 * Math.PI]) {
		const dq = rigid(rotation(axis, angle), t);
		near(dq.clone().log().exp(), dq, 1e-7);
	}
	for(const dq of [new DualQuaternion, new DualQuaternion().setFromTranslation(t)])
		near(negated(dq).log().exp(), negated(dq));
});

repeat("powers", () => {
	const dq = randomUnit();
	near(dq.clone().pow(0), new DualQuaternion);
	near(dq.clone().pow(1), dq, 1e-8);
	near(dq.clone().pow(-1), dq.clone().invert(), 1e-8);
	const third = dq.clone().pow(1 / 3);
	near(third.clone().multiply(third).multiply(third), dq, 1e-8);
});

/* ---------- Interpolation and blending ---------- */

repeat("interpolations start at this and end at the argument", () => {
	const a = randomUnit(), b = randomUnit();
	for(const f of ["lerp", "lerpShortest", "sclerp"]) {
		near(a.clone()[f](b, 0), a, 1e-9);
		sameTransform(a.clone()[f](b, 1), b, 1e-8);
	}
	near(a.clone().lerp(b, 1), b);
});

repeat("lerp is linear", () => {
	const a = randomAny(), b = randomAny();
	near(a.clone().lerp(b, 0.25), a.clone().multiplyScalar(0.75).add(b.clone().multiplyScalar(0.25)));
});

repeat("shortest interpolations do not depend on the signs", () => {
	const a = randomUnit(), b = randomUnit();
	for(const f of ["lerpShortest", "sclerp"]) {
		const expected = a.clone()[f](b, 0.3);
		near(a.clone()[f](negated(b), 0.3), expected, 1e-8);
		sameTransform(negated(a)[f](b, 0.3), expected, 1e-8);
	}
});

repeat("pure translations: lerp and sclerp are the interpolation of points", () => {
	const p = randomVector(), q = randomVector();
	const a = new DualQuaternion().setFromTranslation(p), b = new DualQuaternion().setFromTranslation(q);
	const expected = p.clone().lerp(q, 0.3);
	near(a.clone().lerp(b, 0.3).normalize().getTranslation(), expected);
	near(a.clone().sclerp(b, 0.3).getTranslation(), expected);
});

repeat("constant rotation: lerp and sclerp are the interpolation of points", () => {
	const r = randomRotation(), p = randomVector(), q = randomVector();
	const expected = rigid(r, p.clone().lerp(q, 0.3));
	near(rigid(r, p).lerp(rigid(r, q), 0.3).normalize(), expected);
	near(rigid(r, p).sclerp(rigid(r, q), 0.3), expected, 1e-7);
});

repeat("pure rotations: sclerp is the slerp of quaternions", () => {
	const p = randomRotation(), q = randomRotation();
	const a = new DualQuaternion().setFromRotation(p), b = new DualQuaternion().setFromRotation(q);
	sameTransform(a.sclerp(b, 0.3), new DualQuaternion().setFromRotation(p.clone().slerp(q, 0.3)), 1e-8);
});

repeat("interpolations do not depend on the frame", () => {
	const a = randomUnit(), b = randomUnit(), g = randomUnit();
	for(const f of ["lerpShortest", "sclerp"]) {
		const expected = a.clone()[f](b, 0.3).premultiply(g);
		near(a.clone().premultiply(g)[f](b.clone().premultiply(g), 0.3), expected, 1e-8);
	}
});

test("sclerp has a constant speed", () => {
	const a = rigid(rotation(X, 0.2), new Vector3(1, 0, 0)), b = rigid(rotation(Y, 2), new Vector3(0, 2, 1));
	const at = t => a.clone().sclerp(b, t);
	const step = at(0).invert().multiply(at(0.25));
	for(const t of [0.25, 0.5, 0.75])
		near(at(t).invert().multiply(at(t + 0.25)), step);
});

repeat("blend: two elements are lerpShortest, signs are ignored, result is unit", () => {
	const dqs = [randomUnit(), randomUnit(), randomUnit()];
	const two = new DualQuaternion().blend(dqs.slice(0, 2), [0.7, 0.3]);
	near(two, dqs[0].clone().lerpShortest(dqs[1], 0.3).normalize(), 1e-9);

	// All on the same side, so that the combination is far from zero
	const near0 = dqs.map(dq => dqs[0].clone().lerpShortest(dq, 0.2).normalize());
	const weights = [9 / 8, -1 / 16, -1 / 16];
	const expected = new DualQuaternion().blend(near0, weights);
	isUnit(expected);
	sameTransform(new DualQuaternion().blend([near0[0], negated(near0[1]), near0[2]], weights), expected);
	sameTransform(new DualQuaternion().blend([negated(near0[0]), near0[1], near0[2]], weights), expected);
	sameTransform(new DualQuaternion().blend([near0[2], near0[1], near0[0]], [...weights].reverse()), expected);
	near(new DualQuaternion().blend(near0, weights, negated(near0[0])), negated(expected));
});

test("blend rejects missing weights", () => {
	assert.throws(() => new DualQuaternion().blend([], []), RangeError);
	assert.throws(() => new DualQuaternion().blend([randomUnit()], [0.5, 0.5]), RangeError);
});

repeat("the target can be an operand", () => {
	const a = randomUnit(), b = randomUnit();
	for(const f of ["lerpDualQuaternions", "lerpDualQuaternionsShortest", "sclerpDualQuaternions", "multiplyDualQuaternions"]) {
		const expected = new DualQuaternion()[f](a, b, 0.3);
		const c = a.clone(), d = b.clone();
		near(c[f](c, b, 0.3), expected);
		near(d[f](a, d, 0.3), expected);
	}
	const expected = new DualQuaternion().blend([a, b], [0.4, 0.6]);
	const d = b.clone();
	near(d.blend([a, d], [0.4, 0.6]), expected);
	near(a.clone().multiply(a), new DualQuaternion().multiplyDualQuaternions(a, a.clone()));
	const e = a.clone();
	near(e.add(e), a.clone().multiplyScalar(2));
	const f = a.clone();
	near(f.multiply(f), a.clone().multiply(a.clone()));
});
