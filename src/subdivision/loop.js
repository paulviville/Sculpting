import { vectorSpace } from '../curves/spaces.js';
import { triangulateFaces } from 'cmapjs/Modeling/LoopCut.js';
import { boundaryVertexPoint, combine, mean, neighbors, positionOf, setPoints, share, splitTriangles } from './utils.js';

/**
 * Loop subdivision, approximating, for triangle meshes: every triangle becomes 4 triangles.
 * Other faces are triangulated first. The boundary is subdivided as a cubic B-spline curve.
 *
 * @param {CMap2} map - The surface. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function loop(map, attribute = positionOf(map), space = vectorSpace) {
	triangulateFaces(map, map.cache(map.face));
	const pos = d => attribute[map.cell(map.vertex, d)];
	const vertices = map.cache(map.vertex);
	const edges = map.cache(map.edge);

	const edgePoints = edges.map(ed => {
		const e2 = map.phi2[ed];
		if(map.isIncidentToBoundary(map.edge, ed))
			return mean(space, [pos(ed), pos(e2)]);
		return combine(space, [[pos(ed), 3 / 8], [pos(e2), 3 / 8], [pos(map.phi_1[ed]), 1 / 8], [pos(map.phi_1[e2]), 1 / 8]]);
	});

	/// weights of Warren
	const vertexPoints = vertices.map(vd => {
		if(map.isIncidentToBoundary(map.vertex, vd))
			return boundaryVertexPoint(map, attribute, space, vd);
		const w = map.degree(map.vertex, vd) == 3 ? 9 / 16 : 3 / 8;
		return combine(space, [[pos(vd), 1 - w], ...share(neighbors(map, attribute, vd), w)]);
	});

	splitTriangles(map, attribute, edges, edgePoints);
	setPoints(map, attribute, vertices, vertexPoints);
}
