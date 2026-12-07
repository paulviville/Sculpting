import { vectorSpace } from '../curves/spaces.js';
import { triangulateFaces } from 'cmapjs/Modeling/LoopCut.js';
import { combine, positionOf, splitTriangles } from './utils.js';

/**
 * Butterfly subdivision (8 points), interpolating, for triangle meshes: every triangle becomes 4 triangles.
 * Other faces are triangulated first. The boundary is subdivided with the four points scheme.
 *
 * This is the original scheme, only smooth around vertices of degree 6.
 * On a regular tetrahedron, the first step gives the midpoints of the edges.
 *
 * @param {CMap2} map - The surface. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function butterfly(map, attribute = positionOf(map), space = vectorSpace) {
	triangulateFaces(map, map.cache(map.face));
	const { phi1, phi_1, phi2 } = map;
	const pos = d => attribute[map.cell(map.vertex, d)];

	/// the vertex facing d in the next triangle, its reflection in the parallelogram if d is on the boundary
	const wing = d => {
		if(map.isBoundary(phi2[d]))
			return combine(space, [[pos(d), 1], [pos(phi1[d]), 1], [pos(phi_1[d]), -1]]);
		return pos(phi_1[phi2[d]]);
	};

	const edges = map.cache(map.edge);
	const points = edges.map(ed => {
		const e2 = phi2[ed];
		if(map.isIncidentToBoundary(map.edge, ed)) {
			const bd = map.isBoundary(ed) ? ed : e2;
			return combine(space, [
				[pos(bd), 9 / 16], [pos(phi1[bd]), 9 / 16],
				[pos(phi_1[bd]), -1 / 16], [pos(phi1[phi1[bd]]), -1 / 16],
			]);
		}
		return combine(space, [
			[pos(ed), 1 / 2], [pos(e2), 1 / 2],
			[pos(phi_1[ed]), 1 / 8], [pos(phi_1[e2]), 1 / 8],
			...[phi1[ed], phi_1[ed], phi1[e2], phi_1[e2]].map(d => [wing(d), -1 / 16]),
		]);
	});

	splitTriangles(map, attribute, edges, points);
}
