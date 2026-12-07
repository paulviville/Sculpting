import { vectorSpace } from '../curves/spaces.js';
import { combine, facePoints, insertCentroids, neighbors, positionOf, setPoints, share } from './utils.js';

/**
 * √3 subdivision (Kobbelt), approximating, for triangle meshes: the centroids of the faces are inserted
 * and the old edges flipped. The result only has triangles, whatever the faces.
 * Boundary edges and vertices do not change.
 *
 * @param {CMap2} map - The surface. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function sqrt3(map, attribute = positionOf(map), space = vectorSpace) {
	const centroids = facePoints(map, attribute, space);
	const edges = map.cache(map.edge, ed => !map.isIncidentToBoundary(map.edge, ed));
	const vertices = map.cache(map.vertex, vd => !map.isIncidentToBoundary(map.vertex, vd));

	const vertexPoints = vertices.map(vd => {
		const alpha = (4 - 2 * Math.cos(2 * Math.PI / map.degree(map.vertex, vd))) / 9;
		return combine(space, [[attribute[map.cell(map.vertex, vd)], 1 - alpha], ...share(neighbors(map, attribute, vd), alpha)]);
	});

	insertCentroids(map, attribute, centroids);
	/// before the flips: they move the darts of the cache to other vertices
	setPoints(map, attribute, vertices, vertexPoints);
	for(const ed of edges)
		map.flipEdge(ed);
}
