import { Quaternion, Vector3 } from 'three';
import { DualQuaternion } from '../DualQuaternion.js';

/**
 * Spaces in which the schemes of curves and surfaces are evaluated.
 * A scheme only uses weighted combinations, so the same code runs on positions, rotations and dual quaternions.
 *
 * @module curves/spaces
 */

const MAX_ITERATIONS = 200;
const EPSILON = 1e-13;
/** Length under which a sum of unit quaternions is considered to be zero. */
const CANCELLED = 1e-9;

/**
 * Base class of the spaces. Elements have a `clone` method. Arguments are never modified.
 *
 * @abstract
 */
export class Space {

	/**
	 * Combines elements with weights of sum 1. Signs are used as they are, see {@link Space#align}.
	 *
	 * @abstract
	 * @param {Array} points - The elements.
	 * @param {Array<number>} weights - One for each element, may be negative.
	 * @return {Object} A new element.
	 */
	combine(points, weights) {
		throw new Error("Space.combine is abstract");
	}

	/**
	 * Interpolates two elements, extrapolates if t is not in [0, 1].
	 *
	 * @param {Object} a - Reached at t = 0.
	 * @param {Object} b - Reached at t = 1.
	 * @param {number} t
	 * @return {Object} A new element.
	 */
	lerp(a, b, t) {
		return this.combine([a, b], [1 - t, t]);
	}

	/**
	 * Chooses the signs of consecutive elements so that each one is on the same side as the previous one.
	 * Only useful where x and -x represent the same thing.
	 *
	 * The signs are chosen once, on the input of a scheme, and not in each combination:
	 * they would otherwise change along the curve, which would jump.
	 *
	 * @param {Array} points - The elements, in order along the curve.
	 * @return {Array} The elements, or their opposites.
	 */
	align(points) {
		return points;
	}

	/**
	 * Chooses the signs of elements that are not in a sequence, such as the ones around a vertex or a face.
	 * The choice does not depend on the order of the elements, nor on their signs.
	 *
	 * @param {Array} points - The elements.
	 * @param {Array<number>} weights - One for each element: the heaviest ones matter most. May be negative.
	 * @return {Array} The elements, or their opposites.
	 */
	alignAll(points, weights) {
		return points;
	}
}

/**
 * Positions, as Vector3. Combinations are weighted sums.
 *
 * @augments Space
 */
export class VectorSpace extends Space {

	combine(points, weights) {
		const sum = new Vector3;
		points.forEach((p, i) => sum.addScaledVector(p, weights[i]));
		return sum;
	}
}

/**
 * Returns the points, with the signs making consecutive dot products positive.
 *
 * @param {Array} points - Quaternions or dual quaternions.
 * @param {function(Object): Object} opposite - Returns a new element, opposite of its argument.
 * @return {Array}
 */
function alignSigns(points, opposite) {
	const aligned = [];
	for(const p of points)
		aligned.push(aligned.length && aligned.at(-1).dot(p) < 0 ? opposite(p) : p);
	return aligned;
}

/**
 * Returns the points, with the signs that put them on the same side as their principal direction:
 * the line of R⁴ nearest to all of them, which does not depend on their signs (Markley et al. 2007).
 *
 * @param {Array} points - Quaternions or dual quaternions.
 * @param {Array<number>} weights - One for each point. Absolute values are used.
 * @param {function(Object): Object} opposite - Returns a new element, opposite of its argument.
 * @return {Array}
 */
function alignSignsToAll(points, weights, opposite) {
	const aligned = points.map(p => points[0].dot(p) < 0 ? opposite(p) : p);
	/// usual case: they all agree, and no other choice does
	if(aligned.every((p, i) => aligned.every((q, j) => j <= i || p.dot(q) >= 0)))
		return aligned;

	/// largest eigenvector of the weighted matrix of dot products, by squaring it
	const n = points.length;
	const roots = weights.map(w => Math.sqrt(Math.abs(w)));
	const dots = points.map(p => points.map(q => p.dot(q)));
	let m = dots.map((row, i) => row.map((x, j) => x * roots[i] * roots[j]));
	for(let k = 0; k < 8; ++k) {
		const trace = m.reduce((s, row, i) => s + row[i], 0);
		m = m.map(row => m.map((_, j) => row.reduce((s, x, l) => s + x * m[l][j], 0) / (trace * trace)));
	}
	let best = 0;
	for(let i = 1; i < n; ++i)
		if(m[i][i] > m[best][best]) best = i;
	return points.map((p, i) => dots[i].reduce((s, x, j) => s + x * roots[j] * m[j][best], 0) < 0 ? opposite(p) : p);
}

const oppositeQuaternion = q => new Quaternion(-q.x, -q.y, -q.z, -q.w);
const oppositeDQ = dq => dq.clone().multiplyScalar(-1);

/**
 * Rotations, as unit quaternions on the sphere S³. Combinations are spherical weighted averages (Buss, Fillmore 2001),
 * the generalization of slerp to more than two quaternions.
 * It does not use dual quaternions: it is the reference they are compared to.
 *
 * @augments Space
 */
export class SphericalSpace extends Space {

	align(points) {
		return alignSigns(points, oppositeQuaternion);
	}

	alignAll(points, weights) {
		return alignSignsToAll(points, weights, oppositeQuaternion);
	}

	combine(points, weights) {
		if(points.length == 2)
			return this.#move(points[0], points, [0, weights[1]]).point;
		let mean = new Quaternion(...this.#sum(points.map(q => q.toArray()), weights)).normalize();
		for(let i = 0; i < MAX_ITERATIONS; ++i) {
			const { point, distance } = this.#move(mean, points, weights);
			mean = point;
			if(distance < EPSILON) return mean;
		}
		throw new RangeError("SphericalSpace: the average does not converge");
	}

	#sum(arrays, weights) {
		return [0, 1, 2, 3].map(k => arrays.reduce((s, a, i) => s + weights[i] * a[k], 0));
	}

	/// follows the geodesic of S³ from q, in the direction of the weighted sum of the tangents towards the points
	#move(q, points, weights) {
		const origin = q.toArray();
		const tangents = points.map(p => {
			const cos = q.dot(p);
			const v = p.toArray().map((x, k) => x - cos * origin[k]);
			const sin = Math.hypot(...v);
			const s = sin > 0 ? Math.atan2(sin, cos) / sin : 0;
			return v.map(x => x * s);
		});
		const v = this.#sum(tangents, weights);
		const distance = Math.hypot(...v);
		const s = distance > 0 ? Math.sin(distance) / distance : 0;
		const point = new Quaternion(...origin.map((x, k) => Math.cos(distance) * x + s * v[k])).normalize();
		return { point, distance };
	}
}

/**
 * Unit dual quaternions with linear blending: weighted sum, then normalization. It is the method of the article.
 *
 * @augments Space
 */
export class LinearDQSpace extends Space {

	align(points) {
		return alignSigns(points, oppositeDQ);
	}

	alignAll(points, weights) {
		return alignSignsToAll(points, weights, oppositeDQ);
	}

	combine(points, weights) {
		const sum = new DualQuaternion().zero();
		points.forEach((dq, i) => sum.addScaledDualQuaternion(dq, weights[i]));
		/// only rounding errors are left: the result would be anywhere
		if(sum.real.length() < CANCELLED)
			throw new RangeError("opposite rotations cancel each other");
		return sum.normalize();
	}
}

/**
 * Linear blending with the signs of the controls, as in the old code: dq and -dq give different results.
 * A control turned by more than 180° pulls the surface along the long path, instead of the shortest one.
 *
 * @augments LinearDQSpace
 */
export class SignedDQSpace extends LinearDQSpace {

	align(points) {
		return points;
	}

	alignAll(points) {
		return points;
	}
}

/**
 * Unit dual quaternions with screw motions: combinations are the averages m such that Σ w log(m⁻¹ dq) = 0
 * (dual quaternion iterative blending, Kavan et al. 2008). With two elements it is the screw linear interpolation.
 *
 * @augments LinearDQSpace
 */
export class ScrewDQSpace extends LinearDQSpace {

	combine(points, weights) {
		if(points.length == 2) {
			const [a, b] = points;
			return a.clone().multiply(a.clone().conjugate().multiply(b).pow(weights[1]));
		}
		const size = 1 + Math.max(...points.map(dq => dq.dual.length()));
		const mean = super.combine(points, weights);
		for(let i = 0; i < MAX_ITERATIONS; ++i) {
			const step = new DualQuaternion().zero();
			const inverse = mean.clone().conjugate();
			points.forEach((dq, i) => step.addScaledDualQuaternion(inverse.clone().multiply(dq).log(), weights[i]));
			const done = step.real.length() < EPSILON && step.dual.length() < EPSILON * size;
			mean.multiply(step.exp()).normalize();
			if(done) return mean;
		}
		throw new RangeError("ScrewDQSpace: the average does not converge");
	}
}

export const vectorSpace = new VectorSpace;
export const sphericalSpace = new SphericalSpace;

/**
 * Ways of combining dual quaternions, by name.
 *
 * @type {Object<string, Space>}
 */
export const dqSpaces = {
	"linear (article)": new LinearDQSpace,
	"screw": new ScrewDQSpace,
};

/**
 * Ways of combining the dual quaternions of surfaces, by name.
 *
 * @type {Object<string, Space>}
 */
export const surfaceSpaces = {
	"linear, given signs (article)": new SignedDQSpace,
	"linear, shortest path": dqSpaces["linear (article)"],
	"screw": dqSpaces["screw"],
};
