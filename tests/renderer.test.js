/// Renderer + MeshHandler smoke tests on three r187 (BufferGeometry path).
/// Runs headless in Node — no WebGL context required.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadCMap2 } from '../CMapJS/IO/SurfaceFormats/CMap2IO.js';
import Renderer from '../CMapJS/Rendering/Renderer.js';
import MeshHandler from '../MeshHandler.js';
import { tetrahedron_off } from '../meshes.js';

function assertFinitePos(attr, label) {
	for ( let i = 0; i < attr.count; ++i )
		assert.ok(
			Number.isFinite(attr.getX(i)) &&
			Number.isFinite(attr.getY(i)) &&
			Number.isFinite(attr.getZ(i)),
			`${label} position ${i} is finite`
		);
}

function assertUnitNormals(attr, label) {
	for ( let i = 0; i < attr.count; ++i ) {
		const len = Math.hypot(attr.getX(i), attr.getY(i), attr.getZ(i));
		assert.ok( Math.abs(len - 1) < 1e-5, `${label} normal ${i} is unit (len ${len})` );
	}
}

test('Renderer builds BufferGeometry cells for a tetrahedron', () => {
	const cmap = loadCMap2('off', tetrahedron_off);
	const renderer = new Renderer(cmap);

	assert.ok(renderer.vertices, 'vertex renderer exists');
	assert.ok(renderer.edges, 'edge renderer exists');
	assert.ok(renderer.faces, 'face renderer exists');
	assert.equal(renderer.volumes && renderer.volumes.mesh, undefined, 'no volumes mesh for a CMap2');

	renderer.vertices.create({ size: 0.01, color: 0xFF0000 });
	renderer.edges.create({ size: 1, color: 0x000000 });
	renderer.faces.create({ color: 0x66AABB, side: THREE.DoubleSide });

	const facesMesh = renderer.faces.mesh;
	assert.ok(facesMesh.isMesh, 'faces is a Mesh');
	assert.ok(facesMesh.geometry.isBufferGeometry, 'face geometry is a BufferGeometry');

	const pos = facesMesh.geometry.getAttribute('position');
	const norm = facesMesh.geometry.getAttribute('normal');
	assert.equal(pos.count, 12, '4 triangle faces × 3 duplicated corners');
	assert.equal(norm.count, 12);
	assertFinitePos(pos, 'tetra');
	assertUnitNormals(norm, 'tetra');

	// instance meshes
	assert.ok(renderer.vertices.mesh.isInstancedMesh);
	assert.equal(renderer.vertices.mesh.count, 4);
	assert.ok(renderer.edges.mesh.isInstancedMesh);
	assert.equal(renderer.edges.mesh.count, 6);

	// lifecycle: delete() on a never-added cell renderer must not throw
	renderer.faces.delete();
	assert.equal(renderer.faces.mesh, undefined);
});

test('subdivision + full face rebuild (app flow: subdivide → updateMeshes)', () => {
	const cmap = loadCMap2('off', tetrahedron_off);
	const handler = new MeshHandler(cmap);
	handler.updatePositions();

	handler.subdivide();

	// app rebuilds the viewer after a topology change
	const renderer = new Renderer(cmap);
	renderer.faces.create({ color: 0x66AABB, side: THREE.DoubleSide });
	const pos = renderer.faces.mesh.geometry.getAttribute('position');

	// butterfly: 4 triangle faces → 16 triangle faces × 3 corners
	assert.equal(pos.count, 48, 'subdivided tetrahedron has 16 triangle faces');
	assertFinitePos(pos, 'subdivided');
	assertUnitNormals(renderer.faces.mesh.geometry.getAttribute('normal'), 'subdivided');
});

test('update_pos refreshes the face buffer from the CMap attribute (no topology change)', () => {
	const cmap = loadCMap2('off', tetrahedron_off);
	const handler = new MeshHandler(cmap);
	handler.updatePositions();

	const renderer = new Renderer(cmap);
	renderer.faces.create({ color: 0x66AABB, side: THREE.DoubleSide });
	const geometry = renderer.faces.mesh.geometry;

	// move one vertex in the CMap position attribute (what MeshHandler does)
	const position = cmap.getAttribute(cmap.vertex, 'position');
	const v0 = position[0].clone();
	position[0].add(new THREE.Vector3(0.25, 0, 0));

	renderer.faces.update_pos();

	const pos = geometry.getAttribute('position');
	let moved = false;
	for ( let i = 0; i < pos.count; ++i ) {
		const dx = pos.getX(i) - v0.x;
		if ( Math.abs(dx - 0.25) < 1e-6 ) moved = true;
	}
	assert.ok(moved, 'buffer reflects the moved vertex');
	assertUnitNormals(geometry.getAttribute('normal'), 'after update_pos');
});
