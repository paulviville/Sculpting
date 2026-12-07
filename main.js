import App from './src/App.js';
import SculptEditor from './src/SculptEditor.js';
import SculptGUI from './src/SculptGUI.js';
import { sculptFormat } from './src/sculpting/SculptFile.js';
import Tabs from './src/Tabs.js';
import ViewGUI from './src/ViewGUI.js';

const sidebar = document.getElementById("sidebar");
const tabs = new Tabs(document.getElementById("tabs"), sidebar);

const app = new App(document.getElementById("viewport"), document.getElementById("status"));
const gui = new ViewGUI(app, tabs.add("Viewer", active => {
	app.setVisible(active);
	if(active) app.fitView();
}));

const sculptEditor = new SculptEditor(app.viewer, (message, isError) => app.status(message, isError));
const sculptGUI = new SculptGUI(sculptEditor, tabs.add("Sculpting", active => sculptEditor.setActive(active)));

/// a dropped file is opened in the current tab. The viewer does not read levels.
window.addEventListener("dragover", event => event.preventDefault());
window.addEventListener("drop", event => {
	event.preventDefault();
	const file = event.dataTransfer.files[0];
	if(file?.name.toLowerCase().endsWith(`.${sculptFormat}`)) tabs.show("Sculpting");
	if(file) (sculptEditor.active ? sculptEditor : app).loadFile(file);
});

app.setVisible(false);
/// direction of the first view
app.viewer.camera.position.set(1, 0.8, 1.8);
tabs.show("Sculpting");

/// for debugging from the console
Object.assign(window, { app, gui, sculptEditor, sculptGUI, tabs });
