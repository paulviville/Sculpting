/** Largest move of the pointer in a click, in pixels. */
const CLICK_DISTANCE = 4;

/**
 * Selection with the mouse on the canvas: click, shift + click, and shift + drag for a box.
 * Other drags are left to the camera and the gizmo.
 */
export default class VertexSelector {
	/** @type {boolean} */
	enabled = false;
	#viewer;
	#callbacks;
	#box = document.createElement("div");
	/// {x, y, shift} where the button was pressed
	#start;

	/**
	 * @param {Viewer} viewer - Viewer of CMapJS.
	 * @param {Object} callbacks
	 * @param {function(): boolean} callbacks.isBusy - True if the pointer is used by something else, such as a gizmo.
	 * @param {function(PointerEvent, boolean): void} callbacks.onClick - Called with true if shift is pressed.
	 * @param {function(function(Vector3): boolean): void} callbacks.onBox - Called with a function that tells if a point is in the box.
	 */
	constructor(viewer, callbacks) {
		this.#viewer = viewer;
		this.#callbacks = callbacks;
		const canvas = viewer.renderer.domElement;
		this.#box.className = "selection-box";
		this.#box.hidden = true;
		canvas.parentElement.append(this.#box);

		/// captured: the camera controls must be disabled before they get the event
		canvas.addEventListener("pointerdown", event => this.#press(event), {capture: true});
		canvas.addEventListener("pointermove", event => this.#drag(event));
		canvas.addEventListener("pointerup", event => this.#release(event));
		canvas.addEventListener("pointercancel", () => this.#end());
	}

	#press(event) {
		if(!this.enabled || event.button != 0 || this.#callbacks.isBusy()) return;
		this.#start = { x: event.clientX, y: event.clientY, shift: event.shiftKey };
		if(event.shiftKey) {
			this.#viewer.controls.enabled = false;
			this.#viewer.renderer.domElement.setPointerCapture(event.pointerId);
		}
	}

	#isClick(event) {
		return Math.hypot(event.clientX - this.#start.x, event.clientY - this.#start.y) <= CLICK_DISTANCE;
	}

	/// box in the page
	#bounds(event) {
		const { x, y } = this.#start;
		return {
			left: Math.min(x, event.clientX), right: Math.max(x, event.clientX),
			top: Math.min(y, event.clientY), bottom: Math.max(y, event.clientY),
		};
	}

	#drag(event) {
		if(!this.#start?.shift) return;
		const { left, right, top, bottom } = this.#bounds(event);
		const canvas = this.#viewer.renderer.domElement.getBoundingClientRect();
		this.#box.hidden = this.#isClick(event);
		Object.assign(this.#box.style, {
			left: `${left - canvas.left}px`, top: `${top - canvas.top}px`,
			width: `${right - left}px`, height: `${bottom - top}px`,
		});
	}

	#release(event) {
		if(!this.#start || event.button != 0) return;
		const { shift } = this.#start;
		if(this.#isClick(event))
			this.#callbacks.onClick(event, shift);
		else if(shift) {
			const { left, right, top, bottom } = this.#bounds(event);
			const canvas = this.#viewer.renderer.domElement.getBoundingClientRect();
			const { camera } = this.#viewer;
			this.#callbacks.onBox(point => {
				const p = point.clone().project(camera);
				const x = canvas.left + (p.x + 1) / 2 * canvas.width;
				const y = canvas.top + (1 - p.y) / 2 * canvas.height;
				return Math.abs(p.z) <= 1 && x >= left && x <= right && y >= top && y <= bottom;
			});
		}
		this.#end();
	}

	#end() {
		if(this.#start?.shift) this.#viewer.controls.enabled = true;
		this.#start = undefined;
		this.#box.hidden = true;
	}
}
