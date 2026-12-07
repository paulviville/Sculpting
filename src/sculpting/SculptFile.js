import { butterfly, catmullClark, catmullClarkInterpolating, dooSabin, loop, sqrt2, sqrt3, surfaceSchemes } from '../subdivision/index.js';
import { geometries } from './geometries.js';
import Multires from './Multires.js';

/**
 * Files of sculpted surfaces: the mesh of level 0, then the subdivision and the deltas of each level.
 * The format is described in `FORMAT.md`.
 *
 * @module sculpting/SculptFile
 */

/** Extension of the files. */
export const sculptFormat = "sculpt";

const FORMAT = "multires-sculpt";
const VERSION = 1;

/// names in the files: the ones of the interface can change, these can not
const schemeIds = {
	"butterfly": butterfly,
	"catmull-clark": catmullClark,
	"catmull-clark-interpolating": catmullClarkInterpolating,
	"doo-sabin": dooSabin,
	"loop": loop,
	"sqrt2": sqrt2,
	"sqrt3": sqrt3,
};
const geometryIds = {
	"vec3": geometries["vec3"],
	"dq-shortest-path": geometries["DQ, shortest path"],
	"dq-given-signs": geometries["DQ, given signs"],
	"dq-screw": geometries["DQ, screw"],
};

const keyOf = (object, value) => Object.keys(object).find(key => object[key] === value);

/**
 * Returns the value of a name found in a file.
 *
 * @param {Object} ids - `schemeIds` or `geometryIds`.
 * @param {string} id
 * @param {string} kind - For the error.
 * @return {Object}
 */
function lookup(ids, id, kind) {
	if(!Object.hasOwn(ids, id))
		throw new Error(`unknown ${kind}: ${id}`);
	return ids[id];
}

/**
 * Writes a surface.
 *
 * @param {Multires} multires
 * @param {string} name - Name of the surface.
 * @return {string} Content of the file.
 */
export function writeSculpt(multires, name) {
	const { poses, mesh, levels } = multires;
	return JSON.stringify({
		format: FORMAT,
		version: VERSION,
		name,
		geometry: keyOf(geometryIds, poses),
		mesh: { vertices: mesh.v, faces: mesh.f },
		levels: levels.map(({ scheme, vertices, deltas }) => ({
			/// left out for level 0
			scheme: scheme && keyOf(schemeIds, surfaceSchemes[scheme]),
			nbVertices: vertices.length,
			deltas: deltas.flatMap((delta, v) => delta ? [[v, poses.deltaToArray(delta)]] : []),
		})),
	});
}

const isNumbers = (array, length) => Array.isArray(array) && array.length == length && array.every(Number.isFinite);

function checkMesh(mesh) {
	const { vertices, faces } = mesh ?? {};
	if(!Array.isArray(vertices) || !vertices.every(p => isNumbers(p, 3)))
		throw new Error("the vertices of the mesh are not valid");
	const isIndex = i => Number.isInteger(i) && i >= 0 && i < vertices.length;
	if(!Array.isArray(faces) || faces.length == 0 || !faces.every(f => Array.isArray(f) && f.length > 2 && f.every(isIndex)))
		throw new Error("the faces of the mesh are not valid");
}

/**
 * Reads a surface.
 *
 * @param {string} content - Content of a file.
 * @return {{multires: Multires, name: string}} The same levels as the written ones.
 * @throws {Error} If the content is not valid.
 */
export function readSculpt(content) {
	const data = JSON.parse(content);
	if(data?.format !== FORMAT)
		throw new Error("not a sculpted surface");
	if(data.version !== VERSION)
		throw new Error(`version ${data.version} is not supported, only version ${VERSION} is`);
	checkMesh(data.mesh);
	if(!Array.isArray(data.levels) || data.levels.length == 0)
		throw new Error("there are no levels");

	const poses = lookup(geometryIds, data.geometry, "geometry");
	const multires = Multires.fromMesh({ v: data.mesh.vertices, f: data.mesh.faces }, poses);
	data.levels.forEach(({ scheme: id, nbVertices, deltas }, i) => {
		if(i > 0) {
			const scheme = lookup(schemeIds, id, "subdivision scheme");
			multires.subdivide(keyOf(surfaceSchemes, scheme), scheme);
		}
		const n = multires.finest.vertices.length;
		/// the deltas would be on other vertices
		if(nbVertices !== n)
			throw new Error(`level ${i} has ${n} vertices instead of ${nbVertices}`);
		const isDelta = d => Array.isArray(d) && Number.isInteger(d[0]) && d[0] >= 0 && d[0] < n && isNumbers(d[1], poses.deltaSize);
		if(!Array.isArray(deltas) || !deltas.every(isDelta))
			throw new Error(`the deltas of level ${i} are not valid`);
		multires.setDeltas(i, deltas.map(([v]) => v), deltas.map(([, array]) => poses.deltaFromArray(array)));
	});
	return { multires, name: String(data.name ?? "") };
}
