import { AxesHelper, GridHelper, Quaternion, Vector3 } from 'three';
import Cones from '../../src/Cones.js';
import { DualQuaternion } from '../../src/DualQuaternion.js';
import { COLORS, SlideViewer, ThickLine, formatQuaternion, readout, sample } from './common.js';

const AXIS = new Vector3(0.3, 0.2, -1).normalize(), ANGLE = 1.9;
const TRANSLATION = new Vector3(1.5, 0.8, -0.4);

/**
 * A control cone, built from a rotation then a translation.
 *
 * Options: `readout` (id of an element, shows both quaternions), and the ones of SlideViewer.
 * Events: `stage` (0: identity, 1: rotated, 2: rotated and translated).
 */
export default function rigidMotion(ctx) {
	const viewer = new SlideViewer(ctx, {position: [0.6, 1.5, 4], target: [0.65, 0.45, 0], ...ctx.options});
	const show = readout(ctx);
	const cones = new Cones(2);
	const arc = new ThickLine(COLORS.rotation, 5), path = new ThickLine(COLORS.translation, 5);
	viewer.scene.add(new GridHelper(6, 12, "#c9c7c1", "#e3e1dc"), new AxesHelper(0.5), cones.mesh, arc, path);

	let stage = 0;
	const amounts = [0, 0];

	return viewer.instance({
		update(dt) {
			amounts.forEach((value, i) => {
				const goal = stage > i ? 1 : 0;
				amounts[i] += Math.sign(goal - value) * Math.min(dt / 1.2, Math.abs(goal - value));
			});
			const [turned, moved] = amounts.map(x => x * x * (3 - 2 * x));
			const turn = t => new Quaternion().setFromAxisAngle(AXIS, t * ANGLE);
			const position = TRANSLATION.clone().multiplyScalar(moved);
			const dq = new DualQuaternion().setFromRotationTranslation(turn(turned), position);

			cones.update([new DualQuaternion, dq], 0.7, ["#c9c7c1", COLORS.start]);
			arc.visible = turned > 0;
			path.visible = moved > 0;
			arc.setPoints(sample(32, t => new Vector3(0, 0.7, 0).applyQuaternion(turn(t * turned))));
			path.setPoints([new Vector3, position]);
			show(`Qr = ${formatQuaternion(dq.real)}\nQt = ${formatQuaternion(dq.dual)}`);
		},
		events: {
			stage: value => { stage = value; },
		},
	});
}
