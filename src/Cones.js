import { Color, ConeGeometry, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3 } from 'three';

/**
 * Displays dual quaternions as cones: the center of the base is at the position,
 * and the axis is the y axis of the rotation.
 *
 * ```js
 * const cones = new Cones(128);
 * scene.add(cones.mesh);
 * cones.update(dqs, 0.1, ["#ff0000"]);
 * ```
 */
export default class Cones {
	/** @type {InstancedMesh} The instance i is the dual quaternion i. */
	mesh;

	/**
	 * @param {number} capacity - Largest number of cones.
	 * @param {number} [segments=32] - Number of sides of the cones.
	 */
	constructor(capacity, segments = 32) {
		/// height 1, base at the origin
		const geometry = new ConeGeometry(0.2, 1, segments).translate(0, 0.5, 0);
		this.mesh = new InstancedMesh(geometry, new MeshLambertMaterial, capacity);
		this.mesh.count = 0;
		this.mesh.frustumCulled = false;
	}

	/**
	 * Replaces the displayed cones.
	 *
	 * @param {Array<DualQuaternion>} dqs
	 * @param {number} height - Height of the cones.
	 * @param {Array<string>} colors - Colors of the cones, repeated if there are more cones.
	 */
	update(dqs, height, colors) {
		const matrix = new Matrix4, scale = new Vector3().setScalar(height), color = new Color;
		dqs.forEach((dq, i) => {
			this.mesh.setMatrixAt(i, dq.toMatrix4(matrix).scale(scale));
			this.mesh.setColorAt(i, color.set(colors[i % colors.length]));
		});
		this.mesh.count = dqs.length;
		this.mesh.instanceMatrix.needsUpdate = true;
		/// not created until there is a cone
		if(this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
		/// used by the raycaster
		this.mesh.computeBoundingSphere();
	}

	/** Removes the cones from the scene and frees their memory. */
	dispose() {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.mesh.dispose();
	}
}
