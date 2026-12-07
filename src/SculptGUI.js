import GUI from 'lil-gui';
import { surfaceFormats } from 'cmapjs/IO/IO.js';
import { addFileFolder } from './fileFolder.js';
import { geometries } from './sculpting/geometries.js';
import { sculptFormat } from './sculpting/SculptFile.js';
import { surfaceSchemes } from './subdivision/index.js';

/**
 * Saves a text file from the page.
 *
 * @param {{name: string, content: string}} file
 */
function download({ name, content }) {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(new Blob([content], {type: "text/plain"}));
	link.download = name;
	link.click();
	URL.revokeObjectURL(link.href);
}

/**
 * Interface of the sculpting: mesh, levels, selection, gizmo, mirror and view.
 */
export default class SculptGUI {
	/** @type {GUI} */
	gui;
	#editor;
	#levelController;
	#geometryController;
	#axesController;
	#modeController;
	#state = {level: 0};

	/**
	 * Constructs the interface and loads the first sample.
	 *
	 * @param {SculptEditor} editor
	 * @param {HTMLElement} container - Container of the interface.
	 */
	constructor(editor, container) {
		this.#editor = editor;
		this.gui = new GUI({container, title: "Sculpting"});
		const file = addFileFolder(this.gui, [sculptFormat, ...surfaceFormats], (map, name) => editor.setMap(map, name), file => editor.loadFile(file));
		file.add({save: () => download(editor.saveFile())}, "save").name("save levels (Ctrl+S)");
		const output = {format: "off", save: () => download(editor.exportFile(output.format))};
		file.add(output, "format", surfaceFormats).name("export format");
		file.add(output, "save").name("export finest level");

		this.#geometryController = this.gui.add(editor.settings, "geometry", Object.keys(geometries))
			.name("vertices").onChange(name => editor.setGeometry(name));
		this.#addLevels();
		this.#addEdition();
		this.#addMirror();
		this.#addView();
		this.#addKeys();
		editor.onStateChange = () => this.#update();
		this.#update();
	}

	#addLevels() {
		const editor = this.#editor;
		const folder = this.gui.addFolder("Levels");
		const actions = {
			scheme: Object.keys(surfaceSchemes)[0],
			subdivide: () => editor.subdivide(actions.scheme),
			remove: () => editor.removeLevel(),
			clear: () => editor.clearLevel(),
		};
		this.#levelController = folder.add(this.#state, "level", {0: 0}).name("edited level").onChange(level => editor.setLevel(level));
		folder.add(editor.settings, "showFinest").name("show finest level").onChange(() => editor.updateView());
		folder.add(actions, "scheme", Object.keys(surfaceSchemes));
		folder.add(actions, "subdivide").name("subdivide finest level");
		folder.add(actions, "remove").name("remove finest level");
		folder.add(actions, "clear").name("clear edits of this level");
	}

	#addEdition() {
		const editor = this.#editor;
		const { gizmo } = editor;
		const folder = this.gui.addFolder("Edition");
		const mode = {mode: gizmo.mode};
		this.#modeController = folder.add(mode, "mode", {"translate (T)": "translate", "rotate (R)": "rotate"})
			.name("gizmo").onChange(value => gizmo.setMode(value));
		this.#axesController = folder.add(editor.settings, "axes", {"world": "world", "first selected vertex": "vertex"})
			.name("gizmo axes").onChange(axes => editor.setAxes(axes));
		folder.add(editor, "selectAll").name("select all (A)");
		folder.add({clear: () => editor.select([])}, "clear").name("clear selection (Esc)");
		folder.add(editor, "undo").name("undo (Ctrl+Z)");
		folder.add(editor, "redo").name("redo (Ctrl+Y)");
	}

	#addMirror() {
		const { settings } = this.#editor;
		const folder = this.gui.addFolder("Mirror");
		folder.onChange(() => this.#editor.updateMirror());
		folder.add(settings, "mirror", ["none", "x", "y", "z"]).name("plane");
		folder.add(settings, "mirrorOffset").step(0.01).name("offset");
		folder.add(settings, "showPlane").name("show plane");
	}

	#addView() {
		const editor = this.#editor;
		const { settings } = editor;
		const folder = this.gui.addFolder("View");
		folder.onChange(() => editor.updateView());
		folder.add({fit: () => editor.fitView()}, "fit").name("fit view");
		folder.add(settings, "surface");
		folder.add(settings, "smooth");
		folder.add(settings, "edges").name("surface edges");
		folder.addColor(settings, "color");
		folder.add(settings, "cage").name("edited vertices");
		folder.add(settings, "vertexSize", 0.01, 0.3, 0.01).name("vertex size");
		folder.add(settings, "xray").name("see / select through");
	}

	#addKeys() {
		const editor = this.#editor;
		window.addEventListener("keydown", event => {
			if(!editor.active || event.altKey || event.target.matches?.("input:not([type=checkbox]), select, textarea")) return;
			const key = event.key.toLowerCase();
			const action = event.ctrlKey || event.metaKey ? {
				z: () => event.shiftKey ? editor.redo() : editor.undo(),
				y: () => editor.redo(),
				s: () => download(editor.saveFile()),
			}[key] : {
				t: () => this.#modeController.setValue("translate"),
				r: () => this.#modeController.setValue("rotate"),
				a: () => editor.selectAll(),
				escape: () => editor.select([]),
			}[key];
			if(!action) return;
			event.preventDefault();
			if(!editor.gizmo.dragging) action();
		});
	}

	#update() {
		const { multires, level } = this.#editor;
		const options = Object.fromEntries(multires.levels.map(({ scheme, deltas }, i) =>
			[`${i}: ${scheme ?? "mesh"}${deltas.some(d => d) ? " (edited)" : ""}`, i]));
		this.#geometryController.updateDisplay();
		/// vertices have no axes in vec3
		this.#axesController.show(multires.poses.hasRotations);
		this.#state.level = level;
		this.#levelController.options(options).updateDisplay();
	}
}
