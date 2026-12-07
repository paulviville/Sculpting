import { vectorSpace } from '../curves/spaces.js';
import { cutEdges, positionOf, setPoints } from './utils.js';

/**
 * Subdivision schemes for closed curves (CMap1).
 * All of them cut every edge in 2, and work on several curves in the same map.
 *
 * They are applied to the positions by default. To subdivide another vertex attribute, give it with its space:
 *
 * ```js
 * fourPoints(map, map.getAttribute(map.vertex, "dq"), dqSpaces["screw"]);
 * ```
 *
 * @module subdivision/curves
 */

/**
 * Applies a mask to the vertices around each edge. The map is not modified.
 *
 * @param {CMap1} map - The curve.
 * @param {Attribute} attribute - Vertex attribute.
 * @param {Space} space - Space of the attribute.
 * @param {Array<Dart>} edges - A dart of each edge.
 * @param {number} first - First vertex of the mask: 0 for the one of the dart, -1 for the previous one.
 * @param {Array<number>} weights - The mask, for consecutive vertices.
 * @return {Array} A new element for each edge.
 */
function applyMask(map, attribute, space, edges, first, weights) {
	return edges.map(ed => {
		let d = first < 0 ? map.phi_1[ed] : ed;
		const points = weights.map(() => {
			const p = attribute[map.cell(map.vertex, d)];
			d = map.phi1[d];
			return p;
		});
		return space.combine(space.align(points), weights);
	});
}

/**
 * Four points subdivision (Dyn, Levin, Gregory), interpolating, C1 limit.
 * The new points have the mask (-1, 9, 9, -1) / 16.
 *
 * @param {CMap1} map - The curve. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function fourPoints(map, attribute = positionOf(map), space = vectorSpace) {
	const edges = map.cache(map.edge);
	cutEdges(map, attribute, edges, applyMask(map, attribute, space, edges, -1, [-1 / 16, 9 / 16, 9 / 16, -1 / 16]));
}

/**
 * Chaikin subdivision (corner cutting), approximating. The limit is the quadratic B-spline, C1.
 * Every edge is replaced by its points at 1/4 and 3/4.
 *
 * @param {CMap1} map - The curve. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function chaikin(map, attribute = positionOf(map), space = vectorSpace) {
	const edges = map.cache(map.edge);
	const first = applyMask(map, attribute, space, edges, 0, [3 / 4, 1 / 4]);
	const second = applyMask(map, attribute, space, edges, 0, [1 / 4, 3 / 4]);
	cutEdges(map, attribute, edges, second);
	setPoints(map, attribute, edges, first);
}

/**
 * Cubic B-spline subdivision (Lane, Riesenfeld), approximating, C2 limit.
 * Edges are cut at their midpoints, vertices have the mask (1, 6, 1) / 8.
 *
 * @param {CMap1} map - The curve. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function cubicBSpline(map, attribute = positionOf(map), space = vectorSpace) {
	const edges = map.cache(map.edge);
	/// in a 1-map, the dart of an edge is also the one of its first vertex
	const vertexPoints = applyMask(map, attribute, space, edges, -1, [1 / 8, 6 / 8, 1 / 8]);
	cutEdges(map, attribute, edges, applyMask(map, attribute, space, edges, 0, [1 / 2, 1 / 2]));
	setPoints(map, attribute, edges, vertexPoints);
}
