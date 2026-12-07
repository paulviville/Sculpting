/**
 * Undo and redo of actions. An action is done before it is added.
 *
 * @typedef {Object} Action
 * @property {function(): void} undo
 * @property {function(): void} redo
 */
export default class History {
	#done = [];
	#undone = [];
	#limit;

	/**
	 * @param {number} [limit=100] - Largest number of actions that can be undone.
	 */
	constructor(limit = 100) {
		this.#limit = limit;
	}

	/**
	 * @param {Action} action - The last action. The undone ones are forgotten.
	 */
	push(action) {
		this.#done.push(action);
		if(this.#done.length > this.#limit)
			this.#done.shift();
		this.#undone.length = 0;
	}

	/**
	 * @return {boolean} False if there is nothing to undo.
	 */
	undo() {
		const action = this.#done.pop();
		if(!action) return false;
		action.undo();
		this.#undone.push(action);
		return true;
	}

	/**
	 * @return {boolean} False if there is nothing to redo.
	 */
	redo() {
		const action = this.#undone.pop();
		if(!action) return false;
		action.redo();
		this.#done.push(action);
		return true;
	}

	/** Forgets all the actions. */
	clear() {
		this.#done.length = this.#undone.length = 0;
	}
}
