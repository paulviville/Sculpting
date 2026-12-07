import { samples } from './Samples.js';

/**
 * Adds the choice of a mesh to an interface: a sample or a file.
 *
 * @param {GUI} gui - The interface.
 * @param {Array<string>} formats - Extensions of the files.
 * @param {function(CMap2, string): void} onSample - Called with a new map and its name.
 * @param {function(File): void} onFile
 * @return {GUI} The folder.
 */
export function addFileFolder(gui, formats, onSample, onFile) {
	const input = document.createElement("input");
	input.type = "file";
	input.accept = formats.map(f => `.${f}`).join(",");
	input.addEventListener("change", () => {
		if(input.files[0])
			onFile(input.files[0]);
		input.value = "";
	});

	const names = Object.keys(samples);
	const actions = {
		sample: names[0],
		load: () => onSample(samples[actions.sample](), actions.sample),
		open: () => input.click(),
	};
	const folder = gui.addFolder("File");
	folder.add(actions, "sample", names).onChange(actions.load);
	folder.add(actions, "load").name("reload sample");
	folder.add(actions, "open").name("open file… (or drop)");
	actions.load();
	return folder;
}
