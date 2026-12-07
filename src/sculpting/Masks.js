import { Space } from '../curves/spaces.js';

/**
 * Space that computes nothing: a combination is an object that remembers its points and weights.
 *
 * @augments Space
 */
class RecordingSpace extends Space {

	combine(points, weights) {
		return { points, weights };
	}
}

const recordingSpace = new RecordingSpace;

/**
 * Combinations made by one step of a subdivision scheme, to compute its points again
 * without changing the topology again, in any {@link Space}.
 *
 * The values are in slots: first the points of the coarse mesh, then one slot for each combination.
 * A combination only uses slots before its own.
 */
export default class Masks {
	/** @type {Array<{inputs: Array<number>, weights: Array<number>}>} */
	#combinations = [];
	/** @type {Array<number>} Slot of each point of the fine mesh. */
	#outputs;
	#nbInputs;

	/**
	 * Subdivides a map and records the combinations.
	 *
	 * @param {function(CMap2, Attribute, Space): void} scheme - One of `surfaceSchemes`.
	 * @param {CMap2} map - The surface. Modified in place, its positions are not computed.
	 * @param {Array<Dart>} vertices - A dart of each vertex: gives the order of the coarse points.
	 * @return {{masks: Masks, vertices: Array<Dart>}} The masks, and a dart of each vertex
	 * of the subdivided map: gives the order of the fine points.
	 */
	static record(scheme, map, vertices) {
		const attribute = map.addAttribute(map.vertex, "<masks>");
		const slots = new Map;
		vertices.forEach((vd, slot) => {
			const point = {};
			slots.set(point, slot);
			attribute[map.cell(map.vertex, vd)] = point;
		});
		scheme(map, attribute, recordingSpace);

		const masks = new Masks;
		masks.#nbInputs = vertices.length;
		const slotOf = point => {
			if(!slots.has(point)) {
				const inputs = point.points.map(slotOf);
				slots.set(point, vertices.length + masks.#combinations.length);
				masks.#combinations.push({ inputs, weights: point.weights });
			}
			return slots.get(point);
		};
		const fineVertices = map.cache(map.vertex);
		masks.#outputs = fineVertices.map(vd => slotOf(attribute[map.cell(map.vertex, vd)]));
		map.removeAttribute(map.vertex, attribute);
		return { masks, vertices: fineVertices };
	}

	/**
	 * Computes the fine points.
	 *
	 * @param {Space} space - Space of the points.
	 * @param {Array} points - The coarse points. Not modified.
	 * @param {Array} [slots=[]] - Values of the previous call, updated. Empty to compute everything.
	 * @return {{points: Array, changed: Array<number>}} The fine points, which may be shared with the coarse ones,
	 * and the indices of the ones that were computed. Only combinations of replaced points are computed:
	 * points are compared by reference.
	 */
	evaluate(space, points, slots = []) {
		const changed = new Uint8Array(this.#nbInputs + this.#combinations.length);
		points.forEach((p, i) => {
			if(slots[i] === p) return;
			slots[i] = p;
			changed[i] = 1;
		});
		this.#combinations.forEach(({ inputs, weights }, i) => {
			if(!inputs.some(slot => changed[slot])) return;
			const slot = this.#nbInputs + i;
			slots[slot] = space.combine(space.alignAll(inputs.map(k => slots[k]), weights), weights);
			changed[slot] = 1;
		});
		return {
			points: this.#outputs.map(slot => slots[slot]),
			changed: [...this.#outputs.keys()].filter(i => changed[this.#outputs[i]]),
		};
	}
}
