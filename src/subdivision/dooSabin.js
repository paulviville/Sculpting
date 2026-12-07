import { vectorSpace } from '../curves/spaces.js';
import { combine, facePoints, positionOf, setPoints } from './utils.js';

/**
 * Doo-Sabin subdivision, approximating: every face shrinks, a quad replaces every edge
 * and a face replaces every vertex. Boundary edges and vertices are not replaced: an open surface shrinks.
 *
 * Every corner of a face becomes a new vertex: vertex attributes other than the subdivided one are not kept,
 * and the cells of other embedded cell types get new ids.
 *
 * @param {CMap2} map - The surface. Modified in place.
 * @param {Attribute} [attribute] - Vertex attribute to subdivide, "position" by default.
 * @param {Space} [space=vectorSpace] - Space of the attribute.
 */
export function dooSabin(map, attribute = positionOf(map), space = vectorSpace) {
	const { phi1, phi_1, phi2 } = map;
	const pos = d => attribute[map.cell(map.vertex, d)];
	const centroids = facePoints(map, attribute, space);

	/// mean of the corner, the midpoints of its 2 edges and the centroid
	const corners = map.cache(map.face).flatMap(fd => map.dartsArray(map.face, fd));
	const points = corners.map(d => combine(space, [
		[pos(d), 1 / 2], [pos(phi1[d]), 1 / 8], [pos(phi_1[d]), 1 / 8], [centroids[d], 1 / 4],
	]));

	const edges = map.cache(map.edge, ed => !map.isIncidentToBoundary(map.edge, ed));
	const isInner = edges.map(ed => [ed, phi2[ed]].map(d => !map.isIncidentToBoundary(map.vertex, d)));

	/// open the boundary
	for(const bd of map.cache(map.face, d => map.isBoundary(d), {includeBoundary: true})) {
		map.foreachDartPhi1(bd, d => { map.unsewPhi2(d); });
		map.deleteFace1(bd);
	}

	/// a quad on every edge, its 2 other sides are around the ends of the edge
	const holes = [];
	edges.forEach((ed, i) => {
		const e2 = phi2[ed];
		map.unsewPhi2(ed);
		const fd = map.addFace1(4);
		map.sewPhi2(ed, fd);
		map.sewPhi2(e2, phi1[phi1[fd]]);
		if(isInner[i][0]) holes.push(phi1[fd]);
		if(isInner[i][1]) holes.push(phi_1[fd]);
	});

	/// a face on every inner vertex, the other holes are the new boundary
	for(const d of holes)
		map.closeHole(d, false, false);
	map.close(true, false);

	for(const d of corners)
		map.embedNewCell(map.vertex, d);
	setPoints(map, attribute, corners, points);
	for(const emb of [map.edge, map.face, map.volume])
		if(map.isEmbedded(emb))
			map.setEmbeddings(emb);
}
