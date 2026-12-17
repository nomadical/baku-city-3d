// Downloaded models (glTF binary, meshopt-compressed, WebP textures; see README credits). A model that fails
// to load leaves its holder empty and the scene runs on without it.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
export const loadGLB = url => new Promise(res => loader.load(String(url), g => res(fixNormals(g.scene)), undefined, e => { console.warn('model failed', String(url), e); res(null) }))

// lit materials normalise the normal: a zero one (degenerate faces the simplifier left, or a part exported
// without normals) shades to NaN, and at night bloom smears a single NaN pixel into a black block over the
// screen. Parts without normals get computed ones; zero or broken normals point up.
function fixNormals(root) {
	root.traverse(o => {
		if (!o.isMesh || !o.geometry) return
		const g = o.geometry, N = g.attributes.normal
		if (!N) { g.computeVertexNormals(); return }
		let out = null
		for (let i = 0; i < N.count; i++) {
			const x = N.getX(i), y = N.getY(i), z = N.getZ(i), l = Math.hypot(x, y, z)
			if (Number.isFinite(l) && l > 1e-4) { if (out) out.setXYZ(i, x / l, y / l, z / l); continue }
			if (!out) { out = new THREE.BufferAttribute(new Float32Array(N.count * 3), 3); for (let j = 0; j < i; j++) out.setXYZ(j, N.getX(j), N.getY(j), N.getZ(j)) }
			out.setXYZ(i, 0, 1, 0)
		}
		if (out) g.setAttribute('normal', out)
	})
	return root
}

// by day a model's own colours are lifted a little (emissive = its texture or colour, so the lift keeps the
// hue, where the sky's reflection would bleach it): the hemisphere and ambient light alone leave a
// photo-textured model darker than the city's facades. Off at night. setModelDay(0..1) from the frame loop.
const LIFT = 0.3, lifted = new Set()
let dayNow = 1
export function setModelDay(day) {
	if (Math.abs(day - dayNow) < 0.01) return
	dayNow = day
	for (const m of lifted) m.emissiveIntensity = LIFT * day
}

// opaque, shadow-casting, sky reflection damped: Sketchfab exports often mark whole materials as blended, which sorts badly in a city
export function solidify(obj) {
	obj.traverse(o => {
		if (!o.isMesh) return
		o.castShadow = o.receiveShadow = true
		for (const m of [].concat(o.material)) {
			if (m.transparent && (m.opacity ?? 1) > 0.95) { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true }
			if (m.emissive && m.emissive.getHex() === 0 && !m.emissiveMap) {
				if (m.map) { m.emissiveMap = m.map; m.emissive.setRGB(1, 1, 1) } else m.emissive.copy(m.color)
				m.emissiveIntensity = LIFT * dayNow; lifted.add(m); m.needsUpdate = true
			}
			// the sky's reflection is bright enough to bleach a photo-textured model at a few per cent (0.06 already
			// washes the Carpet Museum's gold out under an overcast sky): a trace of it, for the glass
			m.envMapIntensity = 0.03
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

// one mesh per material: a downloaded model comes as hundreds or thousands of parts (one per SketchUp face
// group), each its own draw call, in the main view and again in the shadow map. Parts sharing a material (and
// the same attributes) are baked into the model's own space and joined; instanced, skinned, morphing and
// multi-material parts stay as they are. Run after anything that works on the parts (lit windows, the Flame
// Towers' show): those patch materials and add per-vertex attributes, which the join keeps.
export function mergeByMaterial(root) {
	root.updateMatrixWorld(true)
	const inv = root.matrixWorld.clone().invert(), groups = new Map(), kept = new Set()
	root.traverse(o => {
		if (!o.isMesh) return
		const g = o.geometry
		if (o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || Object.keys(g.morphAttributes).length || !g.attributes.position) { kept.add(g); return }
		const names = Object.keys(g.attributes).sort()
		const key = o.material.uuid + '|' + names.map(n => n + g.attributes[n].itemSize).join(',')
		let e = groups.get(key)
		if (!e) groups.set(key, e = { material: o.material, cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder, parts: [] })
		e.parts.push([o, new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)])
	})
	const used = new Set()
	for (const e of groups.values()) {
		if (e.parts.length < 2) { for (const [o] of e.parts) kept.add(o.geometry); continue }
		const geos = e.parts.map(([o, M]) => bake(o.geometry, M))
		const merged = mergeGeometries(geos, false)
		if (!merged) { for (const [o] of e.parts) kept.add(o.geometry); continue } // attributes would not join: leave them
		for (const [o] of e.parts) { used.add(o.geometry); o.parent.remove(o) }
		const m = new THREE.Mesh(merged, e.material)
		m.castShadow = e.cast; m.receiveShadow = e.receive; m.renderOrder = e.order
		root.add(m)
	}
	for (const g of used) if (!kept.has(g)) g.dispose()
	return root
}

// a part's geometry in float attributes (meshopt leaves them quantised, which a transform would overflow),
// indexed, moved by M; a mirrored M turns its triangles back round
function bake(g, M) {
	const out = new THREE.BufferGeometry()
	for (const [name, a] of Object.entries(g.attributes)) {
		const n = a.count, k = a.itemSize, f = new Float32Array(n * k)
		const get = [a.getX, a.getY, a.getZ, a.getW] // interleaved attributes have no getComponent (three r160)
		for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) f[i * k + j] = get[j].call(a, i)
		out.setAttribute(name, new THREE.BufferAttribute(f, k))
	}
	const n = g.attributes.position.count
	let idx = g.index ? Uint32Array.from(g.index.array.subarray(0, g.index.count)) : Uint32Array.from({ length: n }, (_, i) => i)
	if (g.drawRange.count !== Infinity || g.drawRange.start) idx = idx.slice(g.drawRange.start, g.drawRange.start + Math.min(g.drawRange.count, idx.length))
	if (M.determinant() < 0) for (let i = 0; i + 2 < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t }
	out.setIndex(new THREE.BufferAttribute(idx, 1))
	out.applyMatrix4(M)
	return out
}
