import { TransformControls } from './CMapJS/Libs/TransformControls.js';
import * as THREE from './CMapJS/Libs/three.module.js';
import { DualQuaternion } from './DualQuaternion.js';

const geometry = new THREE.SphereGeometry(1, 10, 10);	
const material = new THREE.MeshLambertMaterial({color: new THREE.Color(0xFF0000)});


export default class TransformTool {
    #meshHandler;
    #generationId;
    #vertices;
    #positions0; 
    #transforms;
    #transformControl;
    #renderer;
    #scene;

    #size = 0.05;

    #dummy;
    #renderFunc;
    #orbitControls;
    #meshViewer;

    #targetVertex = 0;

    constructor ( meshHandler, generationId ) {
        this.#meshHandler = meshHandler;
        this.#generationId = generationId;

        this.#vertices = meshHandler.getVertices( this.#generationId );

        this.#update();

        this.#createRenderer();

        console.log(this.#transforms, this.#positions0)
    }

    #createRenderer ( ) {
        this.#renderer = new THREE.InstancedMesh(geometry, material, this.#vertices.length);
        this.#updateRenderer();
    }

    #update ( ) {
        this.#positions0 = this.#meshHandler.getInitialPositions( this.#generationId );
        this.#transforms = this.#meshHandler.getTransforms( this.#generationId );
    }

    #updateRenderer ( ) {
        const scale = new THREE.Vector3(this.#size, this.#size, this.#size);
        const matrix = new THREE.Matrix4();
        const tempVector = new THREE.Vector3();
        
        matrix.scale(scale);

        this.#vertices.forEach((vid, id) => {
            const dq = this.#positions0[id].clone();
            const trans = this.#transforms[id]?.clone();
            if(trans) {
                // new world pose = L · P (local transform on the left)
                dq.multiplyDualQuaternions(trans, dq);
            }
            const t = dq.getTranslation();
            matrix.setPosition(t.x, t.y, t.z);
            this.#renderer.setMatrixAt(id, matrix);
        });
        this.#renderer.instanceMatrix.needsUpdate = true;
    }

    #updateMatrix ( id ) {
        const scale = new THREE.Vector3(this.#size, this.#size, this.#size);
        const matrix = new THREE.Matrix4();
        const dq = this.#positions0[id].clone();
        const trans = this.#transforms[id]?.clone();
        if(trans) {
            // new world pose = L · P (local transform on the left)
            dq.multiplyDualQuaternions(trans, dq);
        }
        matrix.scale(scale);
        const t = dq.getTranslation();
        matrix.setPosition(t.x, t.y, t.z);
        this.#renderer.setMatrixAt(id, matrix);
        this.#renderer.instanceMatrix.needsUpdate = true;
    }

    #setTarget ( id ) {
        this.#targetVertex = id;
        const dq = this.#positions0[this.#targetVertex].clone();
        this.#transforms[this.#targetVertex] ??= new DualQuaternion();
        const trans = this.#transforms[this.#targetVertex];
        if (trans) {
            // new world pose = L · P (local transform on the left)
            dq.multiplyDualQuaternions(trans, dq);
        }

        const t = dq.getTranslation();
        const r = dq.getRotation();
        this.#dummy.position.set(t.x, t.y, t.z);
        this.#dummy.quaternion.set(r.x, r.y, r.z, r.w);
    }

    addTo ( scene ) {
        this.#scene = scene;
    }

    initializeTransformControl ( camera, dom, renderFunc, orbitControls, meshViewer ) {
        this.#dummy = new THREE.Group();
        this.#transformControl = new TransformControls(camera, dom);
        this.#transformControl.attach(this.#dummy)
        this.#renderFunc = renderFunc;
        this.#orbitControls = orbitControls;
        this.#meshViewer = meshViewer;

    }

    #computeTransform( id ) {
        const dq0 = this.#positions0[id].clone();
        const translation = this.#dummy.position.clone();
        const rotation = new THREE.Quaternion().setFromEuler(this.#dummy.rotation);
        const dq1 = DualQuaternion.setFromRotationTranslation(rotation, translation);

        // Local transform taking the vertex pose P to the gizmo pose P':
        //   L = P' · P⁻¹    (so that L · P = P'; see DualQuaternion.js header)
        dq0.invert();
        const dqt = new DualQuaternion();
        dqt.multiplyDualQuaternions(dq1, dq0);
        this.#transforms[id].copy(dqt);
    }

    #onChange() {
        this.#renderFunc();
        if(this.#transformControl.dragging) {
            
            this.#computeTransform(this.#targetVertex);
            this.#updateMatrix(this.#targetVertex);

            this.#meshHandler.setTransform(
                this.#vertices[this.#targetVertex],
                this.#generationId,
                this.#transforms[this.#targetVertex]
            );
            this.#meshHandler.updatePositions(this.#generationId);
            this.#meshViewer.updateFacesPos()
        }
    }

    show ( ) {

        this.#update();
        this.#updateRenderer();
        this.#setTarget(this.#targetVertex);

        

        this.#scene.add(this.#renderer);
        this.#scene.add(this.#dummy)
        this.#scene.add(this.#transformControl);

        const controls = this.#orbitControls
        this.#transformControl.addEventListener('change', this.#onChange.bind(this));
        this.#transformControl.addEventListener('dragging-changed', function(event) {
            controls.enabled = !event.value;
        });
        this.#transformControl.enabled = true;
    }

    hide ( ) {
        this.#scene.remove(this.#renderer);
        this.#scene.remove(this.#dummy)
        this.#scene.remove(this.#transformControl);

        this.#transformControl.enabled = false;

    }

    raycast ( raycaster ) { 
        const hit = raycaster.intersectObject(this.#renderer)[0];
        if(hit) {
            this.#setTarget(hit.instanceId);
        }
    }

    resize ( size ) {
        this.#size = size;
        this.#updateRenderer();
    }

    setMode ( mode ) {
        this.#transformControl.setMode(mode)
    }

    setSpace ( mode ) {
        this.#transformControl.setSpace(mode)
    }
}