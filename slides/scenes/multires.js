import { Sphere } from 'three';
import MapRenderer, { defaultRenderSettings } from 'cmapjs/Rendering/MapRenderer.js';
import Cones from '../../src/Cones.js';
import { SlideViewer, pingPong, readout } from './common.js';
import Example from './examples.js';

const VERTEX_COLOR = "#e0c04c", EDITED_COLOR = "#ff3030";
/** Duration of a change of amount from 0 to 1, in seconds. */
const DURATION = 0.8;

/**
 * Levels of a sculpted surface, with variable amounts of edition. It can not be edited, see `sculpt.js`.
 *
 * Options:
 * - `example` (see `examples.js`), `geometry` and `scheme` (names in the code of the app)
 * - `amounts`: {name: number}, the ones of the finished example by default
 * - `period`: {name: seconds}, amounts that go from 0 to their value and back, at the same time in all the scenes
 * - `view`: see the event
 * - `readout`: id of an element, shows `info`: "vertices", or "moved" for the number of vertices moved by the deltas
 * - the ones of SlideViewer
 *
 * Events:
 * - `amounts` ({name: number}): goes to these amounts
 * - `view` ({...}): `level` displayed as a surface (the finest one by default), `cage` (level displayed as vertices, -1 for none),
 *   `edges` and `smooth` (of the surface), `size` (of the vertices)
 */
export default function multires(ctx) {
	const { options } = ctx;
	const viewer = new SlideViewer(ctx, {position: [0.6, 0.5, 1.2], ...options});
	const show = readout(ctx);
	const example = new Example(options.example, options);
	const { levels, poses } = example.multires;
	const view = {level: levels.length - 1, cage: -1, edges: false, smooth: true, size: 0.07, ...options.view};
	const goal = {...example.defaults, ...options.amounts};

	/// the view has the finished surface, the first one and both ends of the animation: it does not change with the amounts
	const visible = view.cage < 0 ? [levels.at(-1)] : levels;
	const points = () => visible.flatMap(({ values }) => values.map(v => poses.getPosition(v).clone()));
	const start = Object.fromEntries(Object.keys(options.period ?? {}).map(key => [key, 0]));
	viewer.fit(new Sphere().setFromPoints([example.defaults, {...goal, ...start}, goal].flatMap(amounts => {
		example.setAmounts(amounts);
		return points();
	})));

	/// created when they are needed, by level
	const surfaces = [], cages = [];

	function rendererOf(list, i) {
		if(!list[i]) {
			list[i] = new MapRenderer(levels[i].map);
			if(list == cages && poses.hasRotations) {
				list[i].cones = new Cones(levels[i].vertices.length);
				list[i].group.add(list[i].cones.mesh);
			}
			viewer.scene.add(list[i].group);
		}
		return list[i];
	}

	function updatePositions() {
		surfaces[view.level].updatePositions();
		const cage = cages[view.cage];
		if(cage) {
			const { deltas, values } = levels[view.cage];
			const colors = deltas.map(delta => delta ? EDITED_COLOR : VERTEX_COLOR);
			cage.updatePositions();
			if(cage.cones) cage.cones.update(values, 5 * view.size * cage.ref, colors);
			else {
				const color = cage.edges.material.color.clone();
				colors.forEach((c, i) => cage.vertices.setColorAt(i, color.set(c)));
				cage.vertices.instanceColor.needsUpdate = true;
			}
		}
		const { values, rest } = levels[view.level];
		if(options.info == "moved") {
			const nb = values.filter((v, i) => poses.getPosition(v).distanceTo(rest[i]) > 1e-9).length;
			show(`${nb} of ${rest.length} vertices move`);
		}
		else show(`level ${view.level}: ${rest.length} vertices`);
	}

	function updateView() {
		const surface = rendererOf(surfaces, view.level);
		if(view.cage >= 0) rendererOf(cages, view.cage);
		surfaces.forEach((renderer, i) => { renderer.group.visible = i == view.level; });
		cages.forEach((renderer, i) => { renderer.group.visible = i == view.cage; });

		const settings = defaultRenderSettings();
		surface.applySettings({
			...settings,
			vertices: {...settings.vertices, show: false},
			edges: {...settings.edges, show: view.edges, width: 1},
			faces: {...settings.faces, color: "#6cb6f5", smooth: view.smooth},
		});
		cages[view.cage]?.applySettings({
			...settings,
			vertices: {show: !poses.hasRotations, color: "#ffffff", size: view.size},
			edges: {...settings.edges, width: 1.5},
			faces: {...settings.faces, show: false},
		});
		updatePositions();
	}
	updateView();

	/// the sliders follow the steps of the slide
	function syncInputs(changes) {
		for(const input of ctx.canvas.closest("section").querySelectorAll("[data-three-input=amounts]")) {
			const { threeKey: key, threeTarget: target } = input.dataset;
			if(key in changes && (!target || target == "*" || target == ctx.canvas.id)) input.value = changes[key];
		}
	}

	return viewer.instance({
		update(dt) {
			const amounts = {};
			for(const key in goal) {
				const seconds = options.period?.[key];
				if(seconds) amounts[key] = goal[key] * pingPong(performance.now() / 1000, seconds);
				else {
					/// angles are in degrees
					const scale = Math.max(1, Math.abs(goal[key]), Math.abs(example.amounts[key]));
					const difference = goal[key] - example.amounts[key], step = dt / DURATION * scale;
					amounts[key] = Math.abs(difference) <= step ? goal[key] : example.amounts[key] + Math.sign(difference) * step;
				}
			}
			try {
				if(example.setAmounts(amounts)) updatePositions();
			}
			catch(error) {
				/// opposite rotations cancel each other: the previous surface stays until the amounts change
				if(!(error instanceof RangeError)) throw error;
			}
		},
		events: {
			amounts(changes) { Object.assign(goal, changes); syncInputs(changes); },
			view(changes) { Object.assign(view, changes); updateView(); },
		},
	});
}
