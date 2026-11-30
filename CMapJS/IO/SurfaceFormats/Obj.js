/// Minimal ASCII OBJ reader/writer.
/// Produces / consumes the same `{v, f}` geometry contract as Off.js so it
/// plugs straight into the CMap2 IO layer:
///   v : [ [x, y, z], ... ]          (positions)
///   f : [ [i0, i1, i2], ... ]       (faces as 0-based vertex-index triangles)
/// Polygons in an OBJ file are fan-triangulated on load, matching the
/// triangle-only contract the CMap surface layer expects.

export function loadObj(obj_str) {
	const vertices = [];
	const faces = [];

	for ( const raw of obj_str.split(/\r?\n/) ) {
		const line = raw.trim();
		if ( !line || line.startsWith('#') ) continue;
		const parts = line.split(/\s+/);
		const tag = parts[0];

		if ( tag === 'v' ) {
			// z is optional in OBJ; default to 0
			vertices.push([
				parseFloat(parts[1]),
				parseFloat(parts[2]),
				parts[3] !== undefined ? parseFloat(parts[3]) : 0
			]);
		}
		else if ( tag === 'f' ) {
			// face entries may be v, v/vt, v//vn or v/vt/vn — take the index (1-based)
			const idx = parts.slice(1).map(tok => parseInt(tok.split('/')[0], 10) - 1);
			if ( idx.length < 3 ) continue;
			for ( let i = 1; i < idx.length - 1; i++ )
				faces.push([ idx[0], idx[i], idx[i + 1] ]);
		}
	}

	return { v: vertices, f: faces };
}

export function exportObj(geometry) {
	let str = '# OBJ mesh exported by Sculpting\n';
	geometry.v.forEach(v => {
		str += `v ${v[0]} ${v[1]} ${v[2]}\n`;
	});
	geometry.f.forEach(f => {
		str += 'f';
		f.forEach(i => { str += ` ${i + 1}`; });   // OBJ indices are 1-based
		str += '\n';
	});
	return str;
}
