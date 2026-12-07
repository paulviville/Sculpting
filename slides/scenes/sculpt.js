import { Vector3 } from 'three';
import { samples } from '../../src/Samples.js';
import SculptEditor from '../../src/SculptEditor.js';
import { writeSculpt } from '../../src/sculpting/SculptFile.js';
import { surfaceSchemes } from '../../src/subdivision/index.js';
import { GIZMO_SIZE, SlideViewer, readout } from './common.js';
import Example from './examples.js';

/**
 * The editor of the "Sculpting" tab, on a slide.
 *
 * Options: `model` (see the event), `settings` (see SculptEditor), `level` (edited first, the finest one by default),
 * `selected` (points: their nearest vertices are selected), `mode` ("translate" or "rotate"),
 * `readout` (id of an element, shows the status), and the ones of SlideViewer.
 *
 * Events:
 * - `set` ({name: value}): settings
 * - `model` (string): a sample of the app, or an example of `examples.js`
 * - `level` (string): edited level, `subdivide` (string): name of a scheme, `remove`: removes the finest level
 * - `mode` ("translate" or "rotate"), `undo`, `redo`, `reset`
 *
 * The `<select data-sculpt="level">` of the slide lists the levels, and the inputs of the settings follow them.
 */
export default async function sculpt(ctx) {
	const { options } = ctx;
	const section = ctx.canvas.closest("section");
	const viewer = new SlideViewer(ctx, {position: [0.7, 0.6, 1.5], ...options});
	const show = readout(ctx);
	const editor = new SculptEditor(viewer, message => show(message.replace(/^.*?, (?=level)/, "")));
	const { settings, gizmo } = editor;
	Object.assign(settings, {color: "#6cb6f5", ...options.settings});
	gizmo.setSize(GIZMO_SIZE);
	let model = options.model;

	async function load(name) {
		model = name;
		const { geometry } = settings;
		const sample = samples[`surface: ${name}`];
		if(sample) editor.setMap(sample(), name);
		else {
			const { multires } = new Example(name, {geometry});
			await editor.loadFile(new File([writeSculpt(multires, name)], `${name}.sculpt`));
			/// the finest level of the examples is not edited
			editor.setLevel(Math.min(options.level ?? Infinity, multires.levels.length - 2));
		}
		editor.updateMirror();
		/// the edited level can be larger than the surface
		editor.fitView();
	}

	function syncInputs() {
		const list = section.querySelector("[data-sculpt=level]");
		list?.replaceChildren(...editor.multires.levels.map(({ scheme, deltas }, i) =>
			new Option(`${i}: ${scheme ?? "mesh"}${deltas.some(d => d) ? " (edited)" : ""}`, i, false, i == editor.level)));
		for(const input of section.querySelectorAll("[data-three-input=set]")) {
			const value = settings[input.dataset.threeKey];
			if(input.type == "checkbox") input.checked = value;
			else input.value = value;
		}
	}

	const setMode = mode => gizmo.setMode(mode);

	/// editor needs a surface before it is active
	editor.setMap(samples["surface: cube"](), "cube");
	editor.onStateChange = syncInputs;
	const direction = viewer.camera.position.clone();
	editor.setActive(true);
	viewer.camera.position.copy(viewer.controls.target).add(direction);

	async function reset() {
		await load(model);
		const { values } = editor.current;
		const positions = values.map(v => editor.multires.poses.getPosition(v).clone());
		editor.select((options.selected ?? []).map(target => {
			const distances = positions.map(p => p.distanceTo(new Vector3(...target)));
			return distances.indexOf(Math.min(...distances));
		}));
	}
	await reset();
	setMode(options.mode ?? "translate");

	const onKey = event => {
		const key = event.key.toLowerCase();
		const isCtrl = event.ctrlKey || event.metaKey;
		const action = isCtrl ? {z: () => editor.undo(), y: () => editor.redo()}[key]
			: {t: () => setMode("translate"), r: () => setMode("rotate")}[key];
		if(!action || event.altKey || gizmo.dragging) return;
		event.preventDefault();
		action();
	};

	return viewer.instance({
		enter: () => window.addEventListener("keydown", onKey),
		leave: () => window.removeEventListener("keydown", onKey),
		events: {
			set({ geometry, ...changes }) {
				Object.assign(settings, changes);
				if(geometry) editor.setGeometry(geometry);
				else if("mirror" in changes) editor.updateMirror();
				else editor.updateView();
			},
			model: load,
			level: value => editor.setLevel(Number(value)),
			subdivide(name) {
				const list = section.querySelector("[data-sculpt=scheme]");
				const scheme = name ?? list.value;
				if(scheme in surfaceSchemes) editor.subdivide(scheme);
			},
			remove: () => editor.removeLevel(),
			mode: setMode,
			undo: () => editor.undo(),
			redo: () => editor.redo(),
			reset,
		},
	});
}
