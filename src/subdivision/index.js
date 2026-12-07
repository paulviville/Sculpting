import { butterfly } from './butterfly.js';
import { catmullClark, catmullClarkInterpolating } from './catmullClark.js';
import { chaikin, cubicBSpline, fourPoints } from './curves.js';
import { dooSabin } from './dooSabin.js';
import { loop } from './loop.js';
import { sqrt2 } from './sqrt2.js';
import { sqrt3 } from './sqrt3.js';

/**
 * Subdivision schemes of curves and surfaces. A scheme applies one step to a map, in place.
 *
 * ```js
 * const map = loadCMap2("off", cube_off);
 * surfaceSchemes["catmullClark"](map);
 * ```
 *
 * @module subdivision
 */

export { butterfly, catmullClark, catmullClarkInterpolating, chaikin, cubicBSpline, dooSabin, fourPoints, loop, sqrt2, sqrt3 };

/**
 * Schemes for curves, by name.
 *
 * @type {Object<string, function(CMap1, Attribute=, Space=): void>}
 */
export const curveSchemes = {
	"four points": fourPoints,
	"chaikin": chaikin,
	"cubic B-spline": cubicBSpline,
};

/**
 * Schemes for surfaces, by name. The first one is the default. The symbol is the kind of face a scheme is made for,
 * all of them accept any face.
 *
 * @type {Object<string, function(CMap2, Attribute=, Space=): void>}
 */
export const surfaceSchemes = {
	"butterfly △": butterfly,
	"catmullClark": catmullClark,
	"catmullClark interpolating": catmullClarkInterpolating,
	"loop △": loop,
	"sqrt2 □": sqrt2,
	"sqrt3 △": sqrt3,
	"doosabin": dooSabin,
};
