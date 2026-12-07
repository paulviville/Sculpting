import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

/**
 * Parts shared by the scenes of the slides.
 *
 * @module slides/common
 */

/** Size of the gizmos, larger than in the editor to be seen on a projector. */
export const GIZMO_SIZE = 1.4;

export const COLORS = {
	start: "#ff0000", end: "#00c853",
	result: "#4895ef", reference: "#e11584",
	rotation: "#7048e8", translation: "#2b8a3e",
	muted: "#8a8984",
};

/**
 * Stands for the `Viewer` of CMapJS on a canvas of reveal-three, which owns the renderer and the loop.
 * `SculptEditor` runs on it unchanged.
 *
 * ```js
 * export default ctx => {
 * 	const viewer = new SlideViewer(ctx, {position: [0, 1, 3]});
 * 	viewer.scene.add(mesh);
 * 	return viewer.instance({update: (dt, time) => { ... }});
 * };
 * ```
 */
export class SlideViewer {
	scene;
	camera;
	controls;
	/** Only gives the canvas that receives the mouse events, as the renderer is shared by all the slides. */
	renderer;
	#raycaster = new THREE.Raycaster;
	#zoom;

	/**
	 * @param {Object} ctx - Context given by reveal-three.
	 * @param {Object} [options]
	 * @param {Array<number>} [options.position] - Position of the camera.
	 * @param {Array<number>} [options.target] - Point it looks at.
	 * @param {number} [options.autoRotate=0] - Speed of the camera around the target, 1 is a turn per minute.
	 * @param {number} [options.zoom=1] - Magnification used by `fit`.
	 */
	constructor(ctx, {position = [0, 1.5, 3.5], target = [0, 0, 0], autoRotate = 0, zoom = 1} = {}) {
		this.scene = ctx.scene;
		this.renderer = {domElement: ctx.canvas};
		this.#zoom = zoom;
		this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
		this.camera.position.set(...position);

		this.controls = new OrbitControls(this.camera, ctx.canvas);
		this.controls.target.set(...target);
		this.controls.enableDamping = true;
		this.controls.enablePan = false;
		this.controls.autoRotate = autoRotate != 0;
		this.controls.autoRotateSpeed = autoRotate;
		this.controls.update();

		/// same lights as the viewer of CMapJS
		this.scene.add(new THREE.HemisphereLight(0xffffff, 0x666677, 1.2));
		const light = new THREE.DirectionalLight(0xffffff, 1.6);
		light.position.set(0.5, 0.5, 1);
		this.camera.add(light);
		this.scene.add(this.camera);
	}

	/** Nothing to do: the current slide is rendered continuously. */
	requestRender() {}

	/**
	 * Frames a bounding sphere, without changing the direction of the camera.
	 *
	 * @param {THREE.Sphere} sphere
	 */
	fit(sphere) {
		const distance = sphere.radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.1 / this.#zoom;
		const direction = this.camera.position.clone().sub(this.controls.target).normalize();
		this.controls.target.copy(sphere.center);
		this.camera.position.copy(sphere.center).addScaledVector(direction, distance);
		this.camera.near = distance / 100;
		this.camera.far = distance * 100;
		this.camera.updateProjectionMatrix();
		this.controls.update();
	}

	/**
	 * Returns the intersections of a mouse event with objects.
	 *
	 * @param {PointerEvent} event
	 * @param {Array<THREE.Object3D>} objects
	 * @return {Array<Object>}
	 */
	intersect(event, objects) {
		const rect = this.renderer.domElement.getBoundingClientRect();
		const pointer = new THREE.Vector2(
			(event.clientX - rect.left) / rect.width * 2 - 1,
			1 - (event.clientY - rect.top) / rect.height * 2);
		this.#raycaster.setFromCamera(pointer, this.camera);
		return this.#raycaster.intersectObjects(objects, false);
	}

	/**
	 * Creates what a scene module returns to reveal-three.
	 *
	 * @param {Object} [parts] - `update(dt, time)`, `events`, `enter`, `leave`: see `reveal-three.js`.
	 * @return {Object}
	 */
	instance({update, ...parts} = {}) {
		return {
			scene: this.scene, camera: this.camera,
			update: (dt, time) => {
				this.controls.update(dt);
				update?.(dt, time);
			},
			...parts,
		};
	}
}

/** A line with a width in pixels. */
export class ThickLine extends Line2 {

	/**
	 * @param {string} color
	 * @param {number} [width=3]
	 * @param {Object} [parameters] - Other parameters of the LineMaterial.
	 */
	constructor(color, width = 3, parameters = {}) {
		super(new LineGeometry, new LineMaterial({color, linewidth: width, ...parameters}));
		this.frustumCulled = false;
	}

	/**
	 * Replaces the points.
	 *
	 * @param {Array<THREE.Vector3>} points - At least 2 points.
	 * @return {ThickLine} this
	 */
	setPoints(points) {
		/// the number of points may change
		this.geometry.dispose();
		this.geometry = new LineGeometry().setPositions(points.flatMap(p => [p.x, p.y, p.z]));
		return this;
	}
}

/**
 * Samples a function at regular parameters.
 *
 * @param {number} n - Number of intervals.
 * @param {function(number): Object} f - Function of a parameter in [0, 1].
 * @return {Array} n + 1 values.
 */
export const sample = (n, f) => Array.from({length: n + 1}, (_, i) => f(i / n));

/**
 * Goes from 0 to 1 and back, slowing down at both ends.
 *
 * @param {number} time - In seconds.
 * @param {number} [period=8]
 * @return {number}
 */
export const pingPong = (time, period = 8) => (1 - Math.cos(2 * Math.PI * time / period)) / 2;

/**
 * Creates a transparent sphere, drawn behind the other objects.
 *
 * @param {number} radius
 * @return {THREE.Mesh}
 */
export function glassSphere(radius) {
	return new THREE.Mesh(
		new THREE.SphereGeometry(radius, 64, 32),
		new THREE.MeshLambertMaterial({color: "#dcdcdc", transparent: true, opacity: 0.4, depthWrite: false}));
}

/**
 * Writes a text in the element named by the `readout` option of a scene, if there is one.
 *
 * @param {Object} ctx - Context given by reveal-three.
 * @return {function(string): void}
 */
export function readout(ctx) {
	const element = document.getElementById(ctx.options.readout);
	let last;
	return text => {
		if(element && text != last) element.textContent = last = text;
	};
}

/**
 * Writes a quaternion as a sum.
 *
 * @param {THREE.Quaternion} q
 * @return {string}
 */
export function formatQuaternion({x, y, z, w}) {
	const term = (value, unit) => `${value < -0.005 ? "−" : "+"} ${Math.abs(value).toFixed(2)} ${unit}`;
	return `${w < -0.005 ? "−" : ""}${Math.abs(w).toFixed(2)} ${term(x, "i")} ${term(y, "j")} ${term(z, "k")}`;
}
