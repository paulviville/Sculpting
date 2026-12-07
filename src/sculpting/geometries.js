import { surfaceSpaces } from '../curves/spaces.js';
import DQPoses from './DQPoses.js';
import VectorPoses from './VectorPoses.js';

/**
 * Geometries of the vertices of a {@link Multires}, by name.
 *
 * @type {Object<string, VectorPoses|DQPoses>}
 */
export const geometries = {
	"vec3": new VectorPoses,
	"DQ, shortest path": new DQPoses(surfaceSpaces["linear, shortest path"]),
	"DQ, given signs": new DQPoses(surfaceSpaces["linear, given signs (article)"]),
	"DQ, screw": new DQPoses(surfaceSpaces["screw"]),
};
