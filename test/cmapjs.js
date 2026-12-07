import { registerHooks } from 'node:module';

/// resolves "cmapjs/" to the submodule in node, as the import map of index.html does in the page
const root = new URL("../libs/CMapJS/", import.meta.url);
registerHooks({
	resolve: (specifier, context, next) =>
		next(specifier.startsWith("cmapjs/") ? new URL(specifier.slice(7), root).href : specifier, context),
});
