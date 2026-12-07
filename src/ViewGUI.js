import GUI from 'lil-gui';
import { formats } from 'cmapjs/IO/IO.js';
import { defaultViewSettings } from './App.js';
import { addFileFolder } from './fileFolder.js';

/**
 * Interface of the viewer: choice of the map, cell counts, subdivision and view parameters.
 * Folders of cells that the displayed map does not have are hidden.
 */
export default class ViewGUI {
	/** @type {GUI} */
	gui;
	#app;
	#mapFolder;
	#viewFolder;
	#subdivisionFolder;
	#subdivision = {scheme: "", apply: () => this.#app.subdivide(this.#subdivision.scheme)};
	#cellFolders = {};

	/**
	 * Constructs the interface and displays the first sample.
	 *
	 * @param {App} app - The application.
	 * @param {HTMLElement} container - Container of the interface.
	 */
	constructor(app, container) {
		this.#app = app;
		this.gui = new GUI({container, title: "Sculpting"});
		addFileFolder(this.gui, formats, (map, name) => app.setMap(map, name), file => app.loadFile(file));
		this.#mapFolder = this.gui.addFolder("Map");
		this.#subdivisionFolder = this.gui.addFolder("Subdivision");
		this.#addViewControls();
		app.addEventListener("mapchange", () => this.#updateMap());
		this.#updateMap();
	}

	#addViewControls() {
		const settings = this.#app.settings;
		const view = this.#viewFolder = this.gui.addFolder("View");
		view.onChange(() => this.#app.applySettings());
		view.addColor(settings, "background");
		view.add({fit: () => this.#app.fitView()}, "fit").name("fit view");
		view.add({reset: () => this.#resetSettings()}, "reset").name("reset settings");

		const vertices = view.addFolder("Vertices");
		vertices.add(settings.vertices, "show");
		vertices.addColor(settings.vertices, "color");
		vertices.add(settings.vertices, "size", 0.005, 0.5, 0.005);

		const edges = view.addFolder("Edges");
		edges.add(settings.edges, "show");
		edges.addColor(settings.edges, "color");
		edges.add(settings.edges, "width", 0.5, 8, 0.5);

		const faces = this.#cellFolders.faces = view.addFolder("Faces");
		faces.add(settings.faces, "show");
		faces.addColor(settings.faces, "color");
		faces.add(settings.faces, "alpha", 0, 1, 0.01);
		faces.add(settings.faces, "smooth");

		const volumes = this.#cellFolders.volumes = view.addFolder("Volumes");
		volumes.add(settings.volumes, "show");
		volumes.addColor(settings.volumes, "color");
		volumes.add(settings.volumes, "alpha", 0, 1, 0.01);
		volumes.add(settings.volumes, "explode", 0.1, 1, 0.01);

		const darts = this.#cellFolders.darts = view.addFolder("Darts");
		darts.add(settings.darts, "show");
		darts.addColor(settings.darts, "color");
		darts.add(settings.darts, "halfHead").name("half head");
		darts.add(settings.darts, "width", 0.005, 0.2, 0.005);
		darts.add(settings.darts, "headWidth", 0.01, 0.5, 0.01).name("head width");
		darts.add(settings.darts, "headLength", 0.01, 0.6, 0.01).name("head length");
		darts.add(settings.darts, "offset", 0, 0.3, 0.005).name("edge offset");
		darts.add(settings.darts, "start", 0, 0.5, 0.01);
		darts.add(settings.darts, "end", 0.5, 1, 0.01);
		darts.add(settings.darts, "shading", 0, 1, 0.01);
		darts.add(settings.darts, "alpha", 0, 1, 0.01);
		darts.close();
	}

	/// the controllers are bound to the settings objects: their values are replaced, not the objects
	#resetSettings() {
		const settings = this.#app.settings;
		for(const [key, value] of Object.entries(defaultViewSettings())) {
			if(typeof value == "object") Object.assign(settings[key], value);
			else settings[key] = value;
		}
		this.#viewFolder.controllersRecursive().forEach(c => c.updateDisplay());
		this.#app.applySettings();
	}

	#updateMap() {
		for(const controller of [...this.#mapFolder.controllers])
			controller.destroy();
		const info = this.#app.info();
		for(const key of Object.keys(info))
			this.#mapFolder.add(info, key).disable();

		this.#updateSchemes();

		const dimension = this.#app.dimension;
		this.#cellFolders.faces.show(dimension == 2);
		this.#cellFolders.volumes.show(dimension == 3);
		this.#cellFolders.darts.show(dimension > 1);
	}

	/// curves and surfaces have different schemes: the choice is kept while it is available
	#updateSchemes() {
		const names = Object.keys(this.#app.schemes);
		const folder = this.#subdivisionFolder;
		folder.show(names.length > 0);
		if(names.length == 0 || names.includes(this.#subdivision.scheme))
			return;
		for(const controller of [...folder.controllers])
			controller.destroy();
		this.#subdivision.scheme = names[0];
		folder.add(this.#subdivision, "scheme", names);
		folder.add(this.#subdivision, "apply");
	}
}
