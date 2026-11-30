import * as THREE from 'three';

/// Shared lifecycle of a cell renderer (vertices / edges / faces / volumes).
let RendererCellProto = {
	mesh: undefined,
	params: undefined,
	create: undefined,
	parent: undefined,

	addTo: function(parent){
		this.parent = parent ? parent : this.parent;
		if(this.parent && this.mesh) {
			this.parent.add(this.mesh);
		}
		return this;
	},

	remove: function(){
		if (this.mesh && this.mesh.parent)
			this.mesh.parent.remove(this.mesh);
		this.parent = undefined;
		return this;
	},

	delete: function(){
		if (this.mesh) {
			this.remove();
			if (this.mesh.geometry)
				this.mesh.geometry.dispose();
			if (this.mesh.material)
				this.mesh.material.dispose();
			this.mesh = undefined;
		}
		return this;
	},

	update: function(params){
		let parent = this.parent;
		this.delete();
		this.create(params || this.params);
		this.addTo(parent);
		return this;
	},

	/// Refresh the live position buffers of an existing mesh.
	/// (faces override this; other cell types rebuild via `update()`.)
	update_pos: function(){
		return this;
	}
}


/// Writes the fan triangulation (f_ids[0], f_ids[i-1], f_ids[i]) of one face
/// into shared position / normal attributes, duplicating a vertex per triangle
/// corner so shading is flat per triangle — the look of the old Face3 renderer.
function writeFan( position, f_ids, faceNormal, posAttr, normAttr, o ) {
	_a.copy( position[f_ids[0]] );
	for ( let i = 2; i < f_ids.length; ++i ) {
		_b.copy( position[f_ids[i - 1]] );
		_c.copy( position[f_ids[i]] );
		posAttr.setXYZ( o + 0, _a.x, _a.y, _a.z );
		posAttr.setXYZ( o + 1, _b.x, _b.y, _b.z );
		posAttr.setXYZ( o + 2, _c.x, _c.y, _c.z );
		if ( faceNormal ) {
			_n.copy( faceNormal );
		}
		else {
			_n.subVectors( _b, _a ).crossVectors( _c, _a ).normalize();
		}
		normAttr.setXYZ( o + 0, _n.x, _n.y, _n.z );
		normAttr.setXYZ( o + 1, _n.x, _n.y, _n.z );
		normAttr.setXYZ( o + 2, _n.x, _n.y, _n.z );
		o += 3;
	}
	return o;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();


function Renderer(cmap){
	this.cells = [];
	const position = cmap.getAttribute(cmap.vertex, "position");

	let vertex = cmap.vertex;
	this.vertices = (vertex == undefined) ? undefined :
		Object.assign(Object.create(RendererCellProto), {
			create: function(params = {}){
				this.params = params;
				
				const geometry = new THREE.SphereGeometry(1, 10, 10);	
				
				const material = params.material || new THREE.MeshLambertMaterial({color:(params.color || new THREE.Color(0xFF0000)) });

				/// to handle non-contiguous embeddings
				let maxId = -1;
				cmap.foreach(vertex, vd => {
					maxId = maxId < cmap.cell(vertex, vd) ? cmap.cell(vertex, vd) : maxId;
				}, {useEmb: cmap.isEmbedded(vertex)});

				this.mesh = new THREE.InstancedMesh(geometry, material, maxId + 1);
				this.mesh.vd = []; 
				this.mesh.instanceId = cmap.getAttribute(vertex, "instanceId")
				|| cmap.addAttribute(vertex, "instanceId");

				const size = params.size || 0.00625;
				const scale = new THREE.Vector3(size, size, size);
				
				let id = 0;
				cmap.foreach(vertex, vd => {
					let matrix = new THREE.Matrix4();
					matrix.setPosition(position[cmap.cell(vertex, vd)]);
					matrix.scale(scale);
					this.mesh.vd[id] = vd; 
					this.mesh.instanceId[cmap.cell(vertex, vd)] = id;
					if(params.perInstanceColor) 
						this.mesh.setColorAt(id, (params.color || new THREE.Color(0xFF0000)))
					this.mesh.setMatrixAt(id++, matrix);
				}, {useEmb: cmap.isEmbedded(vertex)});

				this.mesh.layers.set(params.layer || 0);
				return this;
			}, 

			resize: function(size) {
				this.params.size = size;
			},

			move: function(vd) {
				const id = this.mesh.instanceId[cmap.cell(vertex, vd)];
				let matrix = new THREE.Matrix4();
				this.mesh.getMatrixAt(id, matrix);
				matrix.setPosition(position[cmap.cell(vertex, vd)]);
				this.mesh.setMatrixAt(id, matrix);
				this.mesh.instanceMatrix.needsUpdate = true;
			},

			/// Live-update one vertex instance from the CMap position attribute.
			update_pos: function(vd) {
				if (!this.mesh)
					return this;
				const id = this.mesh.instanceId[cmap.cell(vertex, vd)];
				let matrix = new THREE.Matrix4();
				this.mesh.getMatrixAt(id, matrix);
				matrix.setPosition(position[cmap.cell(vertex, vd)]);
				this.mesh.setMatrixAt(id, matrix);
				this.mesh.instanceMatrix.needsUpdate = true;
				return this;
			},
		});

	if(!this.vertices)
		delete this.vertices;
	else
		this.cells.push(this.vertices);

	let edge = cmap.edge;
	this.edges = (edge == undefined) ? undefined :
		Object.assign(Object.create(RendererCellProto), {
			create: function(params = {}){
				this.params = params;

				const geometry = new THREE.CylinderGeometry(0.0025, 0.0025, 1, 8);
				const material = params.material || new THREE.MeshBasicMaterial({
					color: params.color || 0x000000,
				});

				this.mesh = new THREE.InstancedMesh(geometry, material, cmap.nbCells(edge));
				this.mesh.layers.set(params.layer || 0);

				if(!cmap.isEmbedded(edge))
					cmap.setEmbeddings(edge);

				this.mesh.instanceId = cmap.getAttribute(edge, "instanceId")
					|| cmap.addAttribute(edge, "instanceId");

				this.mesh.ed = [];
				let id = 0;
				const pos = new THREE.Vector3();
				const quat = new THREE.Quaternion();
				const scale = new THREE.Vector3();
				const p = [0, 0];
				cmap.foreach(edge, ed => {
					if(!cmap.phi1) {
						let i = 0;
						cmap.foreachIncident(vertex, edge, ed, vd => {
							p[i++] = position[cmap.cell(vertex, vd)];
						});
					}
					else {
						p[0] = position[cmap.cell(vertex, ed)];
						p[1] = position[cmap.cell(vertex, cmap.phi1[ed])];
					}

					let dir = new THREE.Vector3().subVectors(p[0], p[1]);
					let len = dir.length();
					let dirx = new THREE.Vector3().crossVectors(dir.normalize(), new THREE.Vector3(0.0001,0,1));
					let dirz = new THREE.Vector3().crossVectors(dirx, dir);

					const matrix = new THREE.Matrix4().fromArray([
						dirx.x, dir.x, dirz.x, 0,
						dirx.y, dir.y, dirz.y, 0,
						dirx.z, dir.z, dirz.z, 0,
						0, 0, 0, 1]).transpose();
					
					matrix.decompose(pos, quat, scale);
					scale.set(params.size || 1, len, params.size || 1);
					pos.addVectors(p[0], p[1]).divideScalar(2);
					matrix.compose(pos, quat, scale);
					this.mesh.setMatrixAt(id, matrix);
					if(params.perInstanceColor) 
						this.mesh.setColorAt(id, new THREE.Color(params.color || 0x000000));
					this.mesh.instanceId[cmap.cell(edge, ed)] = id;
					this.mesh.ed[id++] = ed;
				}, {useEmb: cmap.isEmbedded(edge)});

				return this;
			},

			resize: function(size) {
				this.params.size = size;
			}
		});

	if(!this.edges)
		delete this.edges;
	else
		this.cells.push(this.edges);

	let face = cmap.face;
	this.faces = (face == undefined) ? undefined :
		Object.assign(Object.create(RendererCellProto), {
			create: function(params = {}){
				this.params = params;
				if(cmap.nbCells(face) == 0)
					return;

				/// Count the fan triangulation (3 vertices per triangle, duplicated
				/// per corner so every triangle shades flat — the old Face3 look).
				let nbTriangles = 0;
				const fds = [];
				cmap.foreach(face, fd => {
					let n = 0;
					cmap.foreachIncident(vertex, face, fd, () => { n++; });
					nbTriangles += Math.max(0, n - 2);
					fds.push(cmap.isEmbedded(face) ? cmap.cell(face, fd) : fd);
				}, {useEmb: cmap.isEmbedded(face)});

				const posAttr = new THREE.BufferAttribute(new Float32Array(nbTriangles * 9), 3);
				const normAttr = new THREE.BufferAttribute(new Float32Array(nbTriangles * 9), 3);
				posAttr.setUsage(THREE.DynamicDrawUsage);

				const writeTriangles = () => {
					let o = 0;
					cmap.foreach(face, fd => {
						const f_ids = [];
						cmap.foreachIncident(vertex, face, fd, vd => {
							f_ids.push(cmap.cell(vertex, vd));
						});
						const faceNormal = params.normals && cmap.isEmbedded(face)
							? params.normals[cmap.cell(face, fd)]
							: undefined;
						o = writeFan(position, f_ids, faceNormal, posAttr, normAttr, o);
					}, {useEmb: cmap.isEmbedded(face)});
				};
				writeTriangles();

				const geometry = new THREE.BufferGeometry();
				geometry.setAttribute("position", posAttr);
				geometry.setAttribute("normal", normAttr);

				let material = params.material || new THREE.MeshLambertMaterial({
					color:params.color || 0xBBBBBB,
					side: params.side || THREE.FrontSide,
					transparent: params.transparent || false,
					opacity: params.opacity || 1,
				});

				this.mesh = new THREE.Mesh(geometry, material);
				this.mesh.fd = fds;
				this.mesh.layers.set(params.layer || 0);

				/// Live position update: refill the position buffer from the CMap
				/// attribute and recompute the flat normals in place.
				this.update_pos = function(){
					if (!this.mesh)
						return this;
					writeTriangles();
					posAttr.needsUpdate = true;
					normAttr.needsUpdate = true;
					return this;
				};
				return this;
			}
		});

	if(!this.faces)
		delete this.faces;
	else
		this.cells.push(this.faces);

	let volume = cmap.volume;
	this.volumes = (!volume) ? undefined :
		Object.assign(Object.create(RendererCellProto), {
			create: function(params = {}){
				this.params = params;

				const colors = params.volume_colors;
				let material;
				if(colors){
					material = new THREE.MeshLambertMaterial({
						vertexColors: true,
						side: params.side || THREE.FrontSide
					});
				}
				else {
					material = params.material || new THREE.MeshLambertMaterial({
						color:params.color || 0xBBBBBB,
						side: params.side || THREE.FrontSide,
						transparent: params.transparent || false,
						opacity: params.opacity || 1
					});
				}
				this.mesh = new THREE.Group();

				if(!cmap.isEmbedded(cmap.vertex2))
					cmap.setEmbeddings(cmap.vertex2);

				let v2_id = cmap.addAttribute(cmap.vertex2, "v2_id");
				let markerVertices = cmap.newMarker(cmap.vertex2);
				let markerFaces = cmap.newMarker();
				let id = 0;
				let center = new THREE.Vector3();
				cmap.foreach(volume, wd => {
					if(cmap.isBoundary(wd))
						return;

					center.set(0, 0, 0);
					id = 0;
					const corners = [];
					cmap.foreachIncident(cmap.vertex2, volume, wd, v2d => {
						v2_id[cmap.cell(cmap.vertex2, v2d)] = id++;
						corners.push(position[cmap.cell(vertex, v2d)].clone());
						center.add(position[cmap.cell(vertex, v2d)]);
					}, true);
					center.divideScalar(id);

					/// fan triangulation of the volume's faces (centered corners)
					const volFaces = [];
					cmap.foreachDartOf(volume, wd, fd => {
						if(markerFaces.marked(fd))
							return;

						const f_ids = [];
						cmap.foreachDartPhi1(fd, vd => {
							f_ids.push(v2_id[cmap.cell(cmap.vertex2, vd)]);
							markerFaces.mark(vd);
						});

						volFaces.push({
							f_ids,
							color: colors ? colors[cmap.cell(volume, fd)].clone() : undefined,
						});
					});

					let nbTriangles = 0;
					volFaces.forEach(f => {
						nbTriangles += Math.max(0, f.f_ids.length - 2);
					});

					const posAttr = new THREE.BufferAttribute(new Float32Array(nbTriangles * 9), 3);
					const normAttr = new THREE.BufferAttribute(new Float32Array(nbTriangles * 9), 3);
					const colAttr = colors ? new THREE.BufferAttribute(new Float32Array(nbTriangles * 9), 3) : undefined;

					const rel = corners.map(c => c.clone());
					for (let i = 0; i < rel.length; ++i)
						rel[i].sub(center);

					let o = 0;
					volFaces.forEach(f => {
						const start = o;
						o = writeFan(rel, f.f_ids, undefined, posAttr, normAttr, o);
						if (colAttr && f.color) {
							for (let k = start; k < o; ++k)
								colAttr.setXYZ(k, f.color.r, f.color.g, f.color.b);
						}
					});

					const geometry = new THREE.BufferGeometry();
					geometry.setAttribute("position", posAttr);
					geometry.setAttribute("normal", normAttr);
					if (colAttr)
						geometry.setAttribute("color", colAttr);

					let vol = new THREE.Mesh(geometry, material);
					vol.position.copy(center);
					vol.layers.set(params.layer || 0);
					this.mesh.add(vol);
				}, {useEmb: cmap.isEmbedded(volume)});
				this.mesh.layers.set(params.layer || 0);
				markerFaces.remove();
				markerVertices.remove();
				v2_id.delete();
				return this;
			},

			rescale: function(scalar){
				this.mesh.children.forEach(vol => vol.scale.set(scalar, scalar, scalar));
			}
		});

	if(!this.volumes)
		delete this.volumes;
	else
		this.cells.push(this.volumes);
}

export default Renderer;
export {RendererCellProto};
