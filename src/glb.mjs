// Downloaded models (glTF binary, meshopt-compressed, WebP textures; see README credits). A model that fails
// to load leaves its holder empty and the scene runs on without it.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
export const loadGLB = url => new Promise(res => loader.load(String(url), g => res(g.scene), undefined, e => { console.warn('model failed', String(url), e); res(null) }))

// opaque, shadow-casting, sky reflection damped: Sketchfab exports often mark whole materials as blended, which sorts badly in a city
export function solidify(obj) {
	obj.traverse(o => {
		if (!o.isMesh) return
		o.castShadow = o.receiveShadow = true
		for (const m of [].concat(o.material)) {
			if (m.transparent && (m.opacity ?? 1) > 0.95) { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true }
			m.envMapIntensity = 0.35 // as the city's own facades: the bright day sky at full strength washes a model out white
		}
	})
	return obj
}

// world placement of a model: its own point `pivot` ([x, z], model units) goes to (x, z); its own direction
// `front` ([x, z]) turns to the compass bearing `bearing`; uniform `scale`. Base at y = 0 of the holder.
export function placeModel(holder, model, { pivot = [0, 0], front = [0, 1], bearing = 0, scale = 1 }) {
	const box = new THREE.Box3().setFromObject(model)
	model.position.set(-pivot[0], -box.min.y, -pivot[1])
	const turn = new THREE.Group()
	const b = bearing * Math.PI / 180
	turn.rotation.y = Math.atan2(Math.sin(b), -Math.cos(b)) - Math.atan2(front[0], front[1])
	turn.scale.setScalar(scale)
	turn.add(model)
	holder.add(turn)
	return turn
}
