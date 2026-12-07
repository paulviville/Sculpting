import { vectorSpace } from '../curves/spaces.js';
import { boundaryVertexPoint, combine, cutCorners, cutEdges, facePoints, insertFaceVertex, mean, neighbors, positionOf, setPoints, share } from './utils.js';

/**
 * Splits all faces in quads around their centroids, by cutting their edges at given points.
 *
 * @param {CMap2} map - The surface.
 * @param {Attribute} attribute - Vertex attribute.
 * @param {Array<Dart>} edges - A dart of each edge of the map.
 * @param {Array} edgePoints - The value of the new vertex of each edge.
 * @param {Array<Dart>} faces - A dart of each face of the map.
 * @param {Array} points - The value of the new vertex of each face.
 */
function quadrangulate(map, attribute, edges, edgePoints, faces, points) {
	cutEdges(map, attribute, edges, edgePoints);
	setPoints(map, attribute, faces.map(fd => insertFaceVertex(map, cutCorners(map, fd))), points);
}

/**
 * Catmull-Clark subdivision, approximating: every face becomes quads.
 * The boundary is subdivided as a cubic B-spline curve.
 *
 * @param {CMap2} map - The surface. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function catmullClark(map, attribute = positionOf(map), space = vectorSpace) {
	const pos = d => attribute[map.cell(map.vertex, d)];
	const vertices = map.cache(map.vertex);
	const edges = map.cache(map.edge);
	const faces = map.cache(map.face);
	const centroids = facePoints(map, attribute, space);

	const edgePoints = edges.map(ed => {
		const ends = [pos(ed), pos(map.phi2[ed])];
		return mean(space, map.isIncidentToBoundary(map.edge, ed) ? ends : [...ends, centroids[ed], centroids[map.phi2[ed]]]);
	});

	/// (F + 2R + (n - 3)P) / n, the mean R of the edge midpoints being (P + mean of the neighbors) / 2
	const vertexPoints = vertices.map(vd => {
		if(map.isIncidentToBoundary(map.vertex, vd))
			return boundaryVertexPoint(map, attribute, space, vd);
		const n = map.degree(map.vertex, vd);
		const around = map.dartsArray(map.vertex, vd).map(d => centroids[d]);
		return combine(space, [[pos(vd), (n - 2) / n], ...share(neighbors(map, attribute, vd), 1 / n), ...share(around, 1 / n)]);
	});

	quadrangulate(map, attribute, edges, edgePoints, faces, faces.map(fd => centroids[fd]));
	setPoints(map, attribute, vertices, vertexPoints);
}

/**
 * Interpolating variant of the Catmull-Clark subdivision: the vertices do not move,
 * the edge and face points are offset instead. Boundary edges are cut at their midpoints.
 *
 * @param {CMap2} map - The surface. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function catmullClarkInterpolating(map, attribute = positionOf(map), space = vectorSpace) {
	const pos = d => attribute[map.cell(map.vertex, d)];
	const edges = map.cache(map.edge);
	const faces = map.cache(map.face);
	const centroids = facePoints(map, attribute, space);

	/// mean of the centroids around each vertex, by vertex id
	const around = [];
	for(const vd of map.cache(map.vertex))
		around[map.cell(map.vertex, vd)] = mean(space, map.dartsArray(map.vertex, vd).filter(d => !map.isBoundary(d)).map(d => centroids[d]));
	const aroundOf = d => around[map.cell(map.vertex, d)];

	const midpoint = ed => mean(space, [pos(ed), pos(map.phi2[ed])]);
	/// mean of the centroids on both sides of an edge
	const across = ed => map.isIncidentToBoundary(map.edge, ed) ? midpoint(ed) : mean(space, [centroids[ed], centroids[map.phi2[ed]]]);

	const edgePoints = edges.map(ed => map.isIncidentToBoundary(map.edge, ed) ? midpoint(ed) : combine(space, [
		[midpoint(ed), 1], [across(ed), 1 / 2], [aroundOf(ed), -1 / 4], [aroundOf(map.phi2[ed]), -1 / 4],
	]));

	const points = faces.map(fd => {
		const darts = map.dartsArray(map.face, fd);
		const n = darts.length;
		return combine(space, [
			[centroids[fd], 1 + 3 / n], [mean(space, darts.map(across)), -2 / n], [mean(space, darts.map(aroundOf)), -1 / n],
		]);
	});

	quadrangulate(map, attribute, edges, edgePoints, faces, points);
}
