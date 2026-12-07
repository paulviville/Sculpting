import { CMap2, CMap3 } from 'cmapjs/CMap/CMap.js';
import { loadMap } from 'cmapjs/IO/IO.js';
import Viewer from 'cmapjs/App/Viewer.js';
import { mapInfo } from 'cmapjs/App/CellInfo.js';
import MapRenderer, { defaultRenderSettings } from 'cmapjs/Rendering/MapRenderer.js';
import { curveSchemes, surfaceSchemes } from './subdivision/index.js';

/**
 * Returns the default view settings.
 *
 * @return {Object} New settings object: background and {@link MapRenderer} settings.
 */
export function defaultViewSettings() {
	return {background: "#c9ced6", ...defaultRenderSettings()};
}

/**
 * Application state: the displayed map, its rendering and the view settings.
 * Dispatches a "mapchange" event when another map is displayed, or when the map is subdivided.
 *
 * ```js
 * const app = new App(viewportElement, statusElement);
 * app.setMap(map, "my map");
 * ```
 *
 * @augments EventTarget
 */
export default class App extends EventTarget {
	/** @type {Viewer} */
	viewer;
	/** @type {CMap1|CMap2|CMap3|undefined} */
	map;
	/** @type {MapRenderer|undefined} */
	renderer;
	/** @type {Object} */
	settings = defaultViewSettings();
	#statusElement;
	#name = "";

	/**
	 * Constructs the application, without a map.
	 *
	 * @param {HTMLElement} viewport - Container of the canvas.
	 * @param {HTMLElement} statusElement - Element displaying messages.
	 */
	constructor(viewport, statusElement) {
		super();
		this.viewer = new Viewer(viewport);
		this.#statusElement = statusElement;
		this.applySettings();
	}

	/**
	 * Dimension of the displayed map: 1 for curves, 2 for surfaces, 3 for volumes, 0 without a map.
	 *
	 * @type {number}
	 */
	get dimension() {
		if(!this.map) return 0;
		if(this.map instanceof CMap3) return 3;
		return this.map instanceof CMap2 ? 2 : 1;
	}

	/**
	 * Displays a map in place of the current one.
	 *
	 * @param {CMap1|CMap2|CMap3} map - The map, with a "position" vertex attribute.
	 * @param {string} name - Name shown in the status.
	 */
	setMap(map, name) {
		this.#display(map);
		this.#name = name;
		this.fitView();
		this.status(name);
	}

	/**
	 * Subdivision schemes for the displayed map, by name. Empty for volumes and without a map.
	 *
	 * @type {Object<string, function(CMap1|CMap2): void>}
	 */
	get schemes() {
		return {1: curveSchemes, 2: surfaceSchemes}[this.dimension] ?? {};
	}

	/**
	 * Applies one step of a subdivision scheme to the displayed map. The view does not move.
	 *
	 * @param {string} scheme - A name in `schemes`.
	 */
	subdivide(scheme) {
		this.schemes[scheme](this.map);
		this.#display(this.map);
	}

	/**
	 * Shows or hides the map, to display something else in the viewer. Its name is shown again in the status.
	 *
	 * @param {boolean} visible
	 */
	setVisible(visible) {
		if(this.renderer)
			this.renderer.group.visible = visible;
		if(visible)
			this.status(this.#name);
		this.viewer.requestRender();
	}

	#display(map) {
		/// built first: the current map stays displayed if this fails
		const renderer = new MapRenderer(map);
		this.renderer?.dispose();
		this.map = map;
		this.renderer = renderer;
		this.viewer.scene.add(renderer.group);
		this.applySettings();
		this.dispatchEvent(new Event("mapchange"));
	}

	/**
	 * Loads and displays a mesh file.
	 *
	 * @param {File} file - A file in one of the formats of CMapJS.
	 */
	async loadFile(file) {
		try {
			this.setMap(loadMap(file.name, await file.arrayBuffer()), file.name);
		}
		catch(error) {
			console.error(error);
			this.status(`could not load ${file.name}: ${error.message}`, true);
		}
	}

	/**
	 * Applies the view settings to the scene. Call after any change of `settings`.
	 */
	applySettings() {
		const settings = this.settings;
		this.viewer.setBackground(settings.background);
		/// a curve only has vertices and edges: its phi1 cycle is not a face to fill
		this.renderer?.applySettings(this.dimension > 1 ? settings : {
			...settings,
			faces: {...settings.faces, show: false},
			darts: {...settings.darts, show: false},
		});
		this.viewer.requestRender();
	}

	/**
	 * Frames the map in the view.
	 */
	fitView() {
		if(this.renderer)
			this.viewer.fit(this.renderer.bounds);
	}

	/**
	 * Counts the cells of the map.
	 *
	 * @return {Object<string, number>} Number of cells by name, empty without a map.
	 */
	info() {
		const map = this.map;
		if(!map) return {};
		if(this.dimension > 1) return mapInfo(map);
		return {
			darts: map.nbDarts(),
			vertices: map.nbCells(map.vertex),
			edges: map.nbCells(map.edge),
		};
	}

	/**
	 * Shows a message.
	 *
	 * @param {string} message - The message.
	 * @param {boolean} [isError=false] - Displays the message as an error.
	 */
	status(message, isError = false) {
		this.#statusElement.textContent = message;
		this.#statusElement.classList.toggle("error", isError);
	}
}
