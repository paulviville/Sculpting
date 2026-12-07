import { Quaternion, Vector3 } from 'three';
import Cones from '../../src/Cones.js';
import { DualQuaternion } from '../../src/DualQuaternion.js';
import { COLORS, SlideViewer, ThickLine, formatQuaternion, glassSphere, readout, sample } from './common.js';

const AXIS = new Vector3(1, 1, 0.6).normalize();

/**
 * A cone turned by a unit quaternion around a fixed axis. It turns by itself until an angle is given.
 *
 * Options: `readout` (id of an element, shows the quaternion), and the ones of SlideViewer.
 * Events: `angle` (degrees).
 */
export default function quaternion(ctx) {
	const viewer = new SlideViewer(ctx, {position: [1.2, 1, 3.1], ...ctx.options});
	const show = readout(ctx);
	const slider = ctx.canvas.closest("section").querySelector("[data-three-input=angle]");
	const cones = new Cones(2);
	const arc = new ThickLine(COLORS.rotation, 5);
	const axis = new ThickLine(COLORS.muted, 3).setPoints([AXIS.clone().multiplyScalar(-1.25), AXIS.clone().multiplyScalar(1.25)]);
	viewer.scene.add(glassSphere(1), cones.mesh, arc, axis);

	const turn = angle => new Quaternion().setFromAxisAngle(AXIS, angle);
	let given;

	return viewer.instance({
		update(dt, time) {
			const degrees = given ?? time * 40 % 360;
			const angle = degrees * Math.PI / 180, q = turn(angle);
			cones.update([new DualQuaternion().setFromRotation(new Quaternion), new DualQuaternion().setFromRotation(q)], 1, ["#c9c7c1", COLORS.start]);
			arc.setPoints(sample(64, t => new Vector3(0, 1, 0).applyQuaternion(turn(t * angle))));
			show(`θ = ${Math.round(degrees)}°,  q = ${formatQuaternion(q)}`);
			if(slider && given === undefined) slider.value = degrees;
		},
		events: {
			angle: value => { given = value; },
		},
	});
}
