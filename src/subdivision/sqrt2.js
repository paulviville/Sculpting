import { vectorSpace } from '../curves/spaces.js';
import { combine, facePoints, insertCentroids, neighbors, positionOf, setPoints, share } from './utils.js';

/**
 * √2 subdivision, approximating, for quad meshes: the centroids of the faces are inserted
 * and the old edges removed. One quad per old edge, whatever the faces.
 * Boundary edges and vertices do not change, they keep a triangle.
 *
 * @param {CMap2} map - The surface. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function sqrt2(map, attribute = positionOf(map), space = vectorSpace) {
	const centroids = facePoints(map, attribute, space);
	const edges = map.cache(map.edge, ed => !map.isIncidentToBoundary(map.edge, ed));
	const vertices = map.cache(map.vertex, vd => !map.isIncidentToBoundary(map.vertex, vd));

	const vertexPoints = vertices.map(vd => combine(space, [
		[attribute[map.cell(map.vertex, vd)], 1 / 2],
		...share(neighbors(map, attribute, vd), 1 / 4),
		...share(map.dartsArray(map.vertex, vd).map(d => centroids[d]), 1 / 4),
	]));

	insertCentroids(map, attribute, centroids);
	/// before the merges: they delete darts of the cache
	setPoints(map, attribute, vertices, vertexPoints);
	for(const ed of edges)
		map.mergeFaces(ed);
}
