/**
 * Geometric and topological helpers shared by the subdivision schemes.
 *
 * A scheme first computes all its new points on the unmodified mesh, then changes the topology.
 *
 * @module subdivision/utils
 */

/*************************************************************************/
/// Geometry
/*************************************************************************/

/**
 * Returns the positions of a map.
 *
 * @param {CMap1|CMap2} map - The map.
 * @return {Attribute} The "position" vertex attribute.
 */
export function positionOf(map) {
	const position = map.getAttribute(map.vertex, "position");
	if(!position)
		throw new Error("subdivision: the map has no vertex position attribute");
	return position;
}

/**
 * Combines points with weights of sum 1. Signs are chosen on all the points of the mask, see {@link Space#alignAll}.
 *
 * @param {Space} space - Space of the points.
 * @param {Array<Array>} terms - [point, weight] pairs.
 * @return {Object} A new point.
 */
export function combine(space, terms) {
	const weights = terms.map(([, w]) => w);
	return space.combine(space.alignAll(terms.map(([p]) => p), weights), weights);
}

/**
 * Shares a weight equally between points. To use in {@link combine}: the mask is then evaluated at once,
 * where a mean inside a mean would be normalized twice.
 *
 * @param {Array} points - The points.
 * @param {number} weight - Sum of the weights.
 * @return {Array<Array>} [point, weight] pairs.
 */
export function share(points, weight) {
	return points.map(p => [p, weight / points.length]);
}

/**
 * Computes the mean of points.
 *
 * @param {Space} space - Space of the points.
 * @param {Array} points - The points.
 * @return {Object} A new point.
 */
export function mean(space, points) {
	return combine(space, share(points, 1));
}

/**
 * Computes the centroids of the faces.
 *
 * @param {CMap2} map - The surface.
 * @param {Attribute} attribute - Vertex attribute.
 * @param {Space} space - Space of the attribute.
 * @return {Array} The centroid of the face of each dart, indexed by dart. Undefined for boundary darts.
 */
export function facePoints(map, attribute, space) {
	const points = [];
	for(const fd of map.cache(map.face)) {
		const darts = map.dartsArray(map.face, fd);
		const p = mean(space, darts.map(d => attribute[map.cell(map.vertex, d)]));
		for(const d of darts)
			points[d] = p;
	}
	return points;
}

/**
 * Returns the neighbors of a vertex.
 *
 * @param {CMap2} map - The surface.
 * @param {Attribute} attribute - Vertex attribute.
 * @param {Dart} vd - A dart of the vertex.
 * @return {Array} The values at the other ends of its edges.
 */
export function neighbors(map, attribute, vd) {
	return map.dartsArray(map.vertex, vd).map(d => attribute[map.cell(map.vertex, map.phi1[d])]);
}

/**
 * Computes the point of a boundary vertex with the cubic B-spline curve mask (1, 6, 1) / 8.
 *
 * @param {CMap2} map - The surface.
 * @param {Attribute} attribute - Vertex attribute.
 * @param {Space} space - Space of the attribute.
 * @param {Dart} vd - A dart of the boundary vertex.
 * @return {Object} A new point.
 */
export function boundaryVertexPoint(map, attribute, space, vd) {
	const [a, b] = map.dartsArray(map.vertex, vd)
		.filter(d => map.isIncidentToBoundary(map.edge, d))
		.map(d => attribute[map.cell(map.vertex, map.phi1[d])]);
	return combine(space, [[attribute[map.cell(map.vertex, vd)], 6 / 8], [a, 1 / 8], [b, 1 / 8]]);
}

/**
 * Sets the values of vertices.
 *
 * @param {CMap1|CMap2} map - The map.
 * @param {Attribute} attribute - Vertex attribute.
 * @param {Array<Dart>} vertices - A dart of each vertex.
 * @param {Array} points - The new value of each vertex.
 */
export function setPoints(map, attribute, vertices, points) {
	vertices.forEach((vd, i) => { attribute[map.cell(map.vertex, vd)] = points[i]; });
}

/*************************************************************************/
/// Topology
/*************************************************************************/

/**
 * Cuts edges at given points. If d is a dart of a cut edge, phi1(d) then starts at the new vertex.
 *
 * @param {CMap1|CMap2} map - The map.
 * @param {Attribute} attribute - Vertex attribute.
 * @param {Array<Dart>} edges - A dart of each edge.
 * @param {Array} points - The value of the new vertex of each edge.
 */
export function cutEdges(map, attribute, edges, points) {
	setPoints(map, attribute, edges.map(ed => map.cutEdge(ed)), points);
}

/**
 * Returns the corners of a face that start at the vertices inserted by {@link cutEdges}.
 *
 * @param {CMap2} map - The surface, with all its edges cut.
 * @param {Dart} fd - A dart of the face that existed before the cuts.
 * @return {Array<Dart>} The darts, in order around the face.
 */
export function cutCorners(map, fd) {
	return map.dartsArray(map.face, map.phi1[fd]).filter((d, i) => i % 2 == 0);
}

/**
 * Inserts a vertex in a face and joins it to corners of the face.
 *
 * @param {CMap2} map - The surface.
 * @param {Array<Dart>} corners - At least 2 darts of the face, in order.
 * @return {Dart} A dart of the new vertex.
 */
export function insertFaceVertex(map, corners) {
	let center = map.cutEdge(map.cutFace(corners[0], corners[1]));
	for(let i = 2; i < corners.length; ++i)
		center = map.cutFace(center, corners[i]);
	return center;
}

/**
 * Splits all faces in triangles around their centroids.
 *
 * @param {CMap2} map - The surface.
 * @param {Attribute} attribute - Vertex attribute.
 * @param {Array} centroids - Result of {@link facePoints}.
 */
export function insertCentroids(map, attribute, centroids) {
	for(const fd of map.cache(map.face)) {
		const vd = insertFaceVertex(map, map.dartsArray(map.face, fd));
		attribute[map.cell(map.vertex, vd)] = centroids[fd];
	}
}

/**
 * Splits all triangles in 4, by cutting their edges at given points.
 *
 * @param {CMap2} map - The triangle mesh.
 * @param {Attribute} attribute - Vertex attribute.
 * @param {Array<Dart>} edges - A dart of each edge of the map.
 * @param {Array} points - The value of the new vertex of each edge.
 */
export function splitTriangles(map, attribute, edges, points) {
	const faces = map.cache(map.face);
	cutEdges(map, attribute, edges, points);
	for(const fd of faces) {
		const [c0, c1, c2] = cutCorners(map, fd);
		const e0 = map.cutFace(c0, c1);
		map.cutFace(c1, c2);
		map.cutFace(c2, e0);
	}
}
