/**
 * Tabs of the sidebar: one panel is displayed at a time.
 */
export default class Tabs {
	#bar;
	#container;
	#tabs = new Map;
	#current;

	/**
	 * @param {HTMLElement} bar - Container of the buttons.
	 * @param {HTMLElement} container - Container of the panels.
	 */
	constructor(bar, container) {
		this.#bar = bar;
		this.#container = container;
	}

	/**
	 * Adds a tab, hidden.
	 *
	 * @param {string} name - Title of the tab.
	 * @param {function(boolean): void} onToggle - Called with true when the tab is shown, false when it is hidden.
	 * @return {HTMLElement} The panel to fill.
	 */
	add(name, onToggle) {
		const button = document.createElement("button");
		button.type = "button";
		button.role = "tab";
		button.textContent = name;
		button.ariaSelected = "false";
		button.addEventListener("click", () => this.show(name));
		this.#bar.append(button);

		const panel = document.createElement("div");
		panel.role = "tabpanel";
		panel.hidden = true;
		this.#container.append(panel);
		this.#tabs.set(name, { button, panel, onToggle });
		return panel;
	}

	/**
	 * Shows a tab in place of the current one. Does nothing if it is already shown.
	 *
	 * @param {string} name - Title of the tab.
	 */
	show(name) {
		if(name == this.#current) return;
		if(this.#current) this.#toggle(this.#current, false);
		this.#current = name;
		this.#toggle(name, true);
	}

	#toggle(name, active) {
		const { button, panel, onToggle } = this.#tabs.get(name);
		button.ariaSelected = String(active);
		panel.hidden = !active;
		onToggle(active);
	}
}
