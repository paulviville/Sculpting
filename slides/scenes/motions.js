import { GridHelper, Quaternion, Vector3 } from 'three';
import Cones from '../../src/Cones.js';
import { DualQuaternion } from '../../src/DualQuaternion.js';
import { dqSpaces, sphericalSpace } from '../../src/curves/spaces.js';
import { COLORS, SlideViewer, ThickLine, pingPong, sample } from './common.js';

const INTERVALS = 28;
const X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);

const start = new DualQuaternion().setFromRotationTranslation(
	new Quaternion().setFromAxisAngle(Z, -0.5), new Vector3(1.4, 0.5, 0.2));
const end = new DualQuaternion().setFromRotationTranslation(
	new Quaternion().setFromAxisAngle(Z, 1.9).multiply(new Quaternion().setFromAxisAngle(X, 0.7)), new Vector3(-1.2, 0.7, -0.2));
const [a, b] = dqSpaces["screw"].align([start, end]);
const opposite = b.clone().multiplyScalar(-1);

/** Ways of going from a control to another, by name. */
const paths = {
	separate: {
		color: COLORS.muted,
		interpolate: t => new DualQuaternion().setFromRotationTranslation(
			sphericalSpace.lerp(a.getRotation(), b.getRotation(), t),
			a.getTranslation().lerp(b.getTranslation(), t)),
	},
	linear: {color: COLORS.result, interpolate: t => dqSpaces["linear (article)"].lerp(a, b, t)},
	screw: {color: COLORS.reference, interpolate: t => dqSpaces["screw"].lerp(a, b, t)},
	long: {color: "#f08c00", interpolate: t => dqSpaces["linear (article)"].lerp(a, opposite, t)},
};

/**
 * Interpolations between two control cones.
 *
 * Options: `show` ({name: boolean}, names of `paths`), and the ones of SlideViewer.
 * Events: `show` ({name: boolean}).
 */
export default function motions(ctx) {
	const viewer = new SlideViewer(ctx, {position: [0, 1.9, 5.4], target: [0, 0.35, 0], ...ctx.options});
	const ends = new Cones(2);
	ends.update([a, b], 0.6, [COLORS.start, COLORS.end]);
	const grid = new GridHelper(8, 16, "#c9c7c1", "#e3e1dc");
	viewer.scene.add(grid, ends.mesh);

	const shown = Object.entries(paths).map(([name, {color, interpolate}]) => {
		const samples = new Cones(INTERVALS + 1), moving = new Cones(1);
		samples.update(sample(INTERVALS, interpolate), 0.16, [color]);
		const line = new ThickLine(color, 3).setPoints(sample(96, t => interpolate(t).getTranslation()));
		viewer.scene.add(samples.mesh, moving.mesh, line);
		return {name, color, interpolate, moving, objects: [samples.mesh, moving.mesh, line]};
	});
	function show(names) {
		for(const {name, objects} of shown)
			if(name in names) objects.forEach(object => { object.visible = names[name]; });
	}
	show({separate: false, linear: true, screw: false, long: false, ...ctx.options.show});

	return viewer.instance({
		update(dt, time) {
			for(const {interpolate, moving, color} of shown)
				moving.update([interpolate(pingPong(time))], 0.5, [color]);
		},
		events: { show },
	});
}
