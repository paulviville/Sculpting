import { proceduralSamples } from 'cmapjs/App/Samples.js';
import { loadCMap2 } from 'cmapjs/IO/IO.js';
import * as meshes from './meshes.js';

/**
 * Sample surfaces by name, from `meshes.js` and CMapJS.
 *
 * @type {Object<string, function(): CMap2>}
 */
export const samples = {
	"surface: cube": () => loadCMap2("off", meshes.cube_off),
	"surface: tetrahedron": () => loadCMap2("off", meshes.tetrahedron_off),
	"surface: octahedron": () => loadCMap2("off", meshes.octahedron_off),
	"surface: dodecahedron": () => loadCMap2("off", meshes.dodecahedron_off),
	"surface: icosahedron": () => loadCMap2("off", meshes.icosahedron_off),
	"surface: torus": proceduralSamples["surface: torus"],
	"surface: open grid": proceduralSamples["surface: open grid"],
};
