import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { exportMap, loadMap } from 'cmapjs/IO/IO.js';
import { faceNormal } from 'cmapjs/Modeling/Geometry.js';
import MapRenderer, { defaultRenderSettings } from 'cmapjs/Rendering/MapRenderer.js';
import Cones from './Cones.js';
import { geometries } from './sculpting/geometries.js';
import History from './sculpting/History.js';
import MirrorPlane, { applyMotion, listMoves } from './sculpting/MirrorPlane.js';
import Multires from './sculpting/Multires.js';
import { readSculpt, sculptFormat, writeSculpt } from './sculpting/SculptFile.js';
import RigidMotion from './sculpting/RigidMotion.js';
import { surfaceSchemes } from './subdivision/index.js';
import { positionOf } from './subdivision/utils.js';
import VertexSelector from './VertexSelector.js';

/** Largest number of vertices in a level. */
const MAX_VERTICES = 100000;
/** Number of vertices above which they are displayed with fewer triangles, and without the edges that would cover the surface. */
const MANY_VERTICES = 5000;

const VERTEX_COLOR = new THREE.Color("#e0c04c");
const SELECTED_COLOR = new THREE.Color("#ff3030");
const IMAGE_COLOR = new THREE.Color("#b04ee0");

/**
 * Edition of a multiresolution surface: subdivision, choice of the edited level, selection of its vertices,
 * gizmo, mirror and history.
 *
 * ```js
 * const editor = new SculptEditor(viewer, message => console.log(message));
 * editor.setMap(map, "my mesh");
 * editor.setActive(true);
 * ```
 */
export default class SculptEditor {
	/**
	 * Call `updateView` after any change of the view, `updateMirror` after any change of the mirror.
	 * See `setGeometry` and `setAxes` for the first ones.
	 */
	settings = {
		geometry: "vec3",
		axes: "world",
		mirror: "none",
		mirrorOffset: 0,
		showPlane: true,
		showFinest: true,
		xray: false,
		surface: true,
		smooth: true,
		edges: false,
		cage: true,
		vertexSize: 0.06,
		color: "#8fb3d9",
	};
	/** @type {Multires} */
	multires;
	/** @type {number} Index of the edited level. */
	level = 0;
	/** @type {Set<number>} Indices of the selected vertices in the edited level, in the order of their selection. */
	selection = new Set;
	/** @type {TransformControls} */
	gizmo;
	/** @type {function(): void} Called when the levels, the edited level or the selection change. */
	onStateChange = () => {};

	#viewer;
	#status;
	#selector;
	#name = "";
	#active = false;
	#history = new History;
	#group = new THREE.Group;
	/// displayed surface, and vertices and edges of the edited level: the same one if it is the displayed level
	#surface;
	#cage;
	/// vertices of the edited level if they have rotations, instead of the spheres of the cage
	#cones;
	/// moved by the gizmo, at the center of the selection
	#pivot = new THREE.Object3D;
	/// current drag of the gizmo: {center, inverse of the rotation of the pivot, moves, vertices, values, deltas}
	#drag;
	/// undefined without a mirror
	#plane;
	#pairs;
	#planeMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({
		color: IMAGE_COLOR, side: THREE.DoubleSide, transparent: true, opacity: 0.15, depthWrite: false,
	}));

	/**
	 * Constructs the editor, without a surface. Nothing is displayed until it is active.
	 *
	 * @param {Viewer} viewer - Viewer of CMapJS.
	 * @param {function(string, boolean): void} status - Displays a message, which may be an error.
	 */
	constructor(viewer, status) {
		this.#viewer = viewer;
		this.#status = status;
		this.#planeMesh.renderOrder = 3;
		this.#group.add(this.#pivot, this.#planeMesh);
		this.#group.visible = false;
		viewer.scene.add(this.#group);
		this.#addGizmo();
		this.#selector = new VertexSelector(viewer, {
			isBusy: () => Boolean(this.gizmo.object && this.gizmo.axis),
			onClick: (event, shift) => this.#click(event, shift),
			onBox: contains => this.#selectBox(contains),
		});
	}

	/** @type {boolean} True if the editor is displayed. */
	get active() {
		return this.#active;
	}

	/** @type {Level} The edited level. */
	get current() {
		return this.multires.levels[this.level];
	}

	/**
	 * Shows the surface and enables the edition, or hides everything.
	 *
	 * @param {boolean} active
	 */
	setActive(active) {
		this.#active = this.#selector.enabled = active;
		this.#group.visible = active;
		if(active) {
			this.#report();
			this.fitView();
		}
		else this.select([]);
		this.#viewer.requestRender();
	}

	/*************************************************************************/
	/// Surface and levels
	/*************************************************************************/

	/**
	 * Sculpts another surface. The previous one and its history are lost.
	 *
	 * @param {CMap2} map - The mesh of level 0. Copied.
	 * @param {string} name - Name shown in the status, and of the exported files.
	 */
	setMap(map, name) {
		this.#setMultires(new Multires(map, geometries[this.settings.geometry]), name);
	}

	#setMultires(multires, name) {
		this.multires = multires;
		this.#name = name;
		this.settings.geometry = Object.keys(geometries).find(key => geometries[key] == multires.poses);
		this.#history.clear();
		this.setLevel(multires.levels.length - 1);
		this.fitView();
	}

	/**
	 * Loads a file. The current surface is kept if this fails.
	 *
	 * @param {File} file - A mesh in one of the formats of CMapJS, or the levels of a sculpted surface, see {@link SculptEditor#saveFile}.
	 */
	async loadFile(file) {
		try {
			if(file.name.toLowerCase().endsWith(`.${sculptFormat}`)) {
				const { multires } = readSculpt(await file.text());
				this.#setMultires(multires, file.name);
			}
			else this.setMap(loadMap(file.name, await file.arrayBuffer()), file.name);
		}
		catch(error) {
			console.error(error);
			this.#status(`could not load ${file.name}: ${error.message}`, true);
		}
	}

	/// name of the surface, for files
	get #fileName() {
		return this.#name.replace(/^surface: /, "").replace(/\.\w+$/, "").replace(/\s+/g, "_");
	}

	/**
	 * Returns all the levels, to load them again later.
	 *
	 * @return {{name: string, content: string}} A file with the mesh of level 0, the subdivisions and the deltas.
	 */
	saveFile() {
		const name = this.#fileName;
		return { name: `${name}.${sculptFormat}`, content: writeSculpt(this.multires, name) };
	}

	/**
	 * Returns the surface in a mesh format.
	 *
	 * @param {string} format - One of the surface formats of CMapJS.
	 * @return {{name: string, content: string}} The finest level, with all the deltas.
	 */
	exportFile(format) {
		return { name: `${this.#fileName}_sculpted.${format}`, content: exportMap(this.multires.finest.map, format) };
	}

	/**
	 * Changes the edited level. Nothing is selected then.
	 *
	 * @param {number} index
	 */
	setLevel(index) {
		this.level = index;
		this.selection.clear();
		this.#findPairs();
		this.#rebuild();
		this.#selectionChanged();
	}

	/**
	 * Subdivides the finest level. The new level is then the edited one.
	 *
	 * @param {string} scheme - A name in `surfaceSchemes`.
	 */
	subdivide(scheme) {
		const { map } = this.multires.finest;
		/// at most, one new vertex for each vertex, edge and face, or for each corner
		const nb = 2 * map.nbCells(map.edge);
		if(nb > MAX_VERTICES) {
			this.#status(`not subdivided: the new level could have ${nb} vertices, the limit is ${MAX_VERTICES}`, true);
			return;
		}
		if(!this.#attempt(() => this.multires.subdivide(scheme, surfaceSchemes[scheme]))) return;
		let level;
		this.#history.push({
			undo: () => this.#popLevel(removed => { level = removed; }),
			redo: () => this.#pushLevel(level),
		});
		this.setLevel(this.multires.levels.length - 1);
	}

	/**
	 * Changes the geometry of the vertices, see {@link Multires#setPoses}.
	 *
	 * @param {string} name - A name in `geometries`.
	 */
	setGeometry(name) {
		const before = this.multires.state;
		const oldName = Object.keys(geometries).find(key => geometries[key] == before.poses);
		const show = geometry => {
			this.settings.geometry = geometry;
			this.#rebuild();
			this.#selectionChanged();
		};
		if(!this.#attempt(() => this.multires.setPoses(geometries[name]))) {
			this.settings.geometry = oldName;
			this.onStateChange();
			return;
		}
		const after = this.multires.state;
		this.#history.push({
			undo: () => { this.multires.setState(before); show(oldName); },
			redo: () => { this.multires.setState(after); show(name); },
		});
		show(name);
	}

	/// does a change of the surface. Returns false, with a message, if the surface is not defined: nothing changes then.
	#attempt(change) {
		try {
			change();
			return true;
		}
		catch(error) {
			/// opposite rotations can cancel each other
			if(!(error instanceof RangeError)) throw error;
			this.#status(`not done, the surface would not be defined: ${error.message}`, true);
			return false;
		}
	}

	/**
	 * Removes the finest level and its deltas. Level 0 stays.
	 */
	removeLevel() {
		if(this.multires.levels.length == 1) return;
		let level;
		const remove = () => this.#popLevel(removed => { level = removed; });
		remove();
		this.#history.push({ undo: () => this.#pushLevel(level), redo: remove });
	}

	#popLevel(keep) {
		keep(this.multires.removeLevel());
		this.setLevel(Math.min(this.level, this.multires.levels.length - 1));
	}

	#pushLevel(level) {
		this.multires.restoreLevel(level);
		this.setLevel(this.multires.levels.length - 1);
	}

	/**
	 * Removes the deltas of the edited level.
	 */
	clearLevel() {
		const { deltas } = this.current;
		const vertices = [...deltas.keys()].filter(v => deltas[v]);
		if(vertices.length == 0) return;
		const before = vertices.map(v => deltas[v]);
		if(this.#attempt(() => this.#setDeltas(this.level, vertices, vertices.map(() => undefined))))
			this.#pushDeltas(vertices, before);
	}

	/** Cancels the last action: motion, subdivision, change of geometry, removal of a level or of its deltas. */
	undo() {
		if(!this.#drag) this.#history.undo();
	}

	/** Does the last cancelled action again. */
	redo() {
		if(!this.#drag) this.#history.redo();
	}

	/// adds a change of deltas of the edited level to the history
	#pushDeltas(vertices, before) {
		const { level } = this;
		const after = vertices.map(v => this.current.deltas[v]);
		const restore = deltas => {
			if(this.level != level) this.setLevel(level);
			this.#setDeltas(level, vertices, deltas);
		};
		this.#history.push({ undo: () => restore(before), redo: () => restore(after) });
	}

	#setDeltas(level, vertices, deltas) {
		this.multires.setDeltas(level, vertices, deltas);
		this.#updatePositions();
		this.#placeGizmo();
		this.#report();
		this.onStateChange();
	}

	/*************************************************************************/
	/// Selection
	/*************************************************************************/

	/**
	 * Replaces the selection.
	 *
	 * @param {Iterable<number>} vertices - Indices of vertices of the edited level.
	 */
	select(vertices) {
		this.selection = new Set(vertices);
		this.#selectionChanged();
	}

	/** Selects all the vertices of the edited level. */
	selectAll() {
		this.select(this.current.vertices.keys());
	}

	/// instances that display the vertices: the instance i is the vertex i
	get #handles() {
		return this.#cones?.mesh ?? this.#cage.vertices;
	}

	#click(event, shift) {
		const { settings } = this;
		const handles = this.#handles;
		const targets = [handles];
		if(settings.surface && !settings.xray) targets.push(this.#surface.faces);
		const [hit] = settings.cage ? this.#viewer.intersect(event, targets) : [];
		/// the renderer lists the vertices as the level does: in the order of the map
		const vertex = hit?.object == handles ? hit.instanceId : undefined;
		if(!shift) this.select(vertex === undefined ? [] : [vertex]);
		else if(vertex !== undefined) {
			if(!this.selection.delete(vertex)) this.selection.add(vertex);
			this.#selectionChanged();
		}
	}

	#selectBox(contains) {
		if(!this.settings.cage) return;
		const { map, vertices } = this.current;
		const position = positionOf(map);
		const isVisible = this.settings.xray ? () => true : this.#facingCamera();
		for(const [i, vd] of vertices.entries())
			if(contains(position[map.cell(map.vertex, vd)]) && isVisible(vd))
				this.selection.add(i);
		this.#selectionChanged();
	}

	/// returns a function that tells if the surface faces the camera at a vertex. Always true on an open surface: both sides are visible.
	#facingCamera() {
		const { map } = this.current;
		if(map.cache(map.edge).some(ed => map.isIncidentToBoundary(map.edge, ed)))
			return () => true;
		const position = positionOf(map);
		const normals = [];
		for(const fd of map.cache(map.face)) {
			const normal = faceNormal(map, position, fd);
			for(const d of map.dartsArray(map.face, fd))
				(normals[map.cell(map.vertex, d)] ??= new THREE.Vector3).add(normal);
		}
		const eye = this.#viewer.camera.position;
		return vd => {
			const id = map.cell(map.vertex, vd);
			return normals[id].dot(eye.clone().sub(position[id])) > 0;
		};
	}

	#selectionChanged() {
		this.#updateHandles();
		this.#placeGizmo();
		this.#report();
		this.onStateChange();
	}

	/*************************************************************************/
	/// Gizmo and mirror
	/*************************************************************************/

	#addGizmo() {
		const viewer = this.#viewer;
		this.gizmo = new TransformControls(viewer.camera, viewer.renderer.domElement);
		this.gizmo.setSize(0.8);
		viewer.scene.add(this.gizmo.getHelper());
		this.gizmo.addEventListener("change", () => viewer.requestRender());
		this.gizmo.addEventListener("dragging-changed", event => {
			viewer.controls.enabled = !event.value;
			if(event.value) this.#startDrag();
			else this.#endDrag();
		});
		this.gizmo.addEventListener("objectChange", () => this.#moveDrag());
	}

	#placeGizmo() {
		if(this.selection.size == 0)
			this.gizmo.detach();
		else {
			const { values } = this.current;
			const center = this.#pivot.position.set(0, 0, 0);
			for(const v of this.selection)
				center.add(this.multires.poses.getPosition(values[v]));
			center.divideScalar(this.selection.size);
			this.#pivot.quaternion.identity();
			if(this.settings.axes == "vertex") {
				const [first] = this.selection;
				this.#pivot.quaternion.copy(this.multires.poses.getRotation(values[first]));
			}
			this.gizmo.attach(this.#pivot);
		}
		this.#viewer.requestRender();
	}

	/**
	 * Changes the axes of the gizmo.
	 *
	 * @param {string} axes - "world", or "vertex" for the rotation of the first selected vertex.
	 */
	setAxes(axes) {
		this.settings.axes = axes;
		this.gizmo.setSpace(axes == "vertex" ? "local" : "world");
		this.#placeGizmo();
	}

	#listMoves() {
		return listMoves([...this.selection], this.current.rest, this.#plane, this.#pairs);
	}

	#startDrag() {
		const { moves } = this.#listMoves();
		const vertices = moves.map(move => move.vertex);
		const { values, deltas } = this.current;
		this.#drag = {
			center: this.#pivot.position.clone(), inverse: this.#pivot.quaternion.clone().invert(), moves, vertices, moved: false,
			values: vertices.map(v => values[v]), deltas: vertices.map(v => deltas[v]),
		};
	}

	#moveDrag() {
		if(!this.#drag) return;
		const { center, inverse, moves, vertices, values } = this.#drag;
		const rotation = this.#pivot.quaternion.clone().multiply(inverse);
		const motion = RigidMotion.around(center, rotation, this.#pivot.position.clone().sub(center));
		const { poses } = this.multires;
		const isDone = this.#attempt(() =>
			this.multires.setValues(this.level, vertices, applyMotion(poses, moves, values, motion, this.#plane)));
		if(!isDone) return;
		this.#drag.moved = true;
		this.#updatePositions();
		this.#report();
	}

	#endDrag() {
		if(!this.#drag) return;
		const { vertices, deltas, moved } = this.#drag;
		this.#drag = undefined;
		if(moved) this.#pushDeltas(vertices, deltas);
		this.#placeGizmo();
		this.onStateChange();
	}

	/**
	 * Applies the settings of the mirror.
	 */
	updateMirror() {
		const { mirror, mirrorOffset } = this.settings;
		this.#plane = mirror == "none" ? undefined : new MirrorPlane(mirror, mirrorOffset);
		this.#findPairs();
		this.#updatePlane();
		this.#selectionChanged();
	}

	#findPairs() {
		this.#pairs = this.#plane?.findPairs(this.current.rest);
	}

	#updatePlane() {
		const { mirror, mirrorOffset, showPlane } = this.settings;
		const mesh = this.#planeMesh;
		mesh.visible = this.#plane !== undefined && showPlane;
		if(!mesh.visible) return;
		const { center, radius } = new THREE.Sphere().setFromPoints(this.multires.levels[0].rest);
		mesh.position.copy(center);
		mesh.position[mirror] = mirrorOffset;
		mesh.rotation.set(mirror == "y" ? Math.PI / 2 : 0, mirror == "x" ? Math.PI / 2 : 0, 0);
		mesh.scale.setScalar(1.3 * radius);
	}

	/*************************************************************************/
	/// Display
	/*************************************************************************/

	/**
	 * Frames the surface in the view.
	 */
	fitView() {
		if(!this.#active) return;
		const { poses, finest } = this.multires;
		const points = [finest, this.current].flatMap(level => level.values.map(v => poses.getPosition(v)));
		this.#viewer.fit(new THREE.Sphere().setFromPoints(points));
	}

	/**
	 * Applies the settings of the view.
	 */
	updateView() {
		const displayed = this.settings.showFinest ? this.multires.finest : this.current;
		if(this.#surface.map != displayed.map) this.#rebuild();
		else this.#applyView();
	}

	#rebuild() {
		const { multires, current, settings } = this;
		this.#surface?.dispose();
		this.#cage?.dispose();
		this.#cones?.dispose();
		this.#cones = undefined;
		this.#cage = new MapRenderer(current.map);
		const displayed = settings.showFinest ? multires.finest : current;
		this.#surface = displayed == current ? this.#cage : new MapRenderer(displayed.map);
		this.#cage.vertices.geometry.dispose();
		this.#cage.vertices.geometry = new THREE.IcosahedronGeometry(1, current.vertices.length > MANY_VERTICES ? 0 : 2);
		if(multires.poses.hasRotations) {
			this.#cones = new Cones(current.vertices.length, current.vertices.length > MANY_VERTICES ? 5 : 24);
			this.#group.add(this.#cones.mesh);
		}
		this.#group.add(this.#cage.group, this.#surface.group);
		this.#updatePlane();
		this.#applyView();
	}

	#applyView() {
		const { settings } = this;
		const view = defaultRenderSettings();
		const isCage = this.#cage != this.#surface;
		view.vertices = { show: settings.cage && !this.#cones, color: VERTEX_COLOR, size: settings.vertexSize };
		view.faces = { show: settings.surface, color: settings.color, alpha: 1, smooth: settings.smooth };
		if(isCage) {
			this.#surface.applySettings({
				...view, vertices: {...view.vertices, show: false},
				edges: {...view.edges, show: settings.edges, width: 1},
			});
			view.faces = {...view.faces, show: false};
		}
		const isDense = this.current.vertices.length > MANY_VERTICES;
		view.edges.show = (settings.cage && !isDense) || (!isCage && settings.edges);
		this.#cage.applySettings(view);

		/// in front of the surface
		if(this.#cones) this.#cones.mesh.visible = settings.cage;
		for(const object of [this.#handles, this.#cage.edges]) {
			object.material.depthTest = !settings.xray;
			object.renderOrder = settings.xray ? (object == this.#cage.edges ? 1 : 2) : 0;
		}
		this.#updateHandles();
		this.#updatePlane();
		this.#viewer.requestRender();
	}

	#updatePositions() {
		this.#cage.updatePositions();
		if(this.#surface != this.#cage) this.#surface.updatePositions();
		this.#updateHandles();
		this.#viewer.requestRender();
	}

	#updateHandles() {
		const { values } = this.current;
		const colors = values.map(() => VERTEX_COLOR);
		for(const v of this.selection) {
			const image = this.#pairs?.get(v);
			if(image !== undefined && !this.selection.has(image)) colors[image] = IMAGE_COLOR;
			colors[v] = SELECTED_COLOR;
		}
		/// the base of a cone is as large as a sphere
		if(this.#cones)
			this.#cones.update(values, 5 * this.settings.vertexSize * this.#cage.ref, colors);
		else {
			const { vertices } = this.#cage;
			colors.forEach((color, i) => vertices.setColorAt(i, color));
			vertices.instanceColor.needsUpdate = true;
		}
		this.#viewer.requestRender();
	}

	#report() {
		if(!this.#active) return;
		const { levels } = this.multires;
		const parts = [this.#name, `level ${this.level} of ${levels.length - 1}`, `${this.current.vertices.length} vertices`];
		if(this.selection.size > 0) parts.push(`${this.selection.size} selected`);
		const { unpaired } = this.#listMoves();
		if(unpaired > 0) parts.push(`${unpaired} without a mirror image`);
		this.#status(parts.join(", "));
	}
}
