// One draw for many tiles. The city's tiles (tiles.mjs, terrainLod.mjs) keep frustum culling and LOD cheap
// to reason about, but each is a draw with three.js's per-object cost: ~900 of them in the overview.
// batchTiles merges tiles that share a parent, material and shadow settings into one mesh, with each
// tile a range of its index buffer. Before each draw of it (main view and shadow pass alike) the ranges
// of tiles that are visible (their own .visible, which the LOD code keeps setting) and inside that
// camera's frustum go to the GPU in a single multiDrawElements (WEBGL_multi_draw), or one drawElements
// each where the browser lacks it. The tiles stay as objects (LOD state, keys) but no longer draw.
import * as THREE from 'three'

export const batching = { all: false } // all: every tile, visible or not (the warm-up's draw)

const _m = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _c = new THREE.Vector3()
let armed = null // the next drawElements is a batch's: its ranges replace it

function hook(renderer) {
	const gl = renderer.getContext()
	if (gl.__batchHook) return
	const draw = gl.drawElements.bind(gl), ext = gl.getExtension('WEBGL_multi_draw')
	gl.drawElements = function (mode, count, type, offset) {
		const a = armed
		if (!a) return draw(mode, count, type, offset)
		armed = null
		if (ext) ext.multiDrawElementsWEBGL(mode, a.counts, 0, type, a.offsets, 0, a.n)
		else for (let i = 0; i < a.n; i++) draw(mode, a.counts[i], type, a.offsets[i])
	}
	gl.__batchHook = true
}

function signature(m) {
	const g = m.geometry
	if (!g.index || Object.keys(g.morphAttributes).length || g.groups.length > 1 || Array.isArray(m.material) || m.isInstancedMesh || m.isSkinnedMesh) return null
	const attrs = Object.entries(g.attributes).sort(([a], [b]) => a < b ? -1 : 1)
	if (attrs.some(([, a]) => a.isInterleavedBufferAttribute || !a.array)) return null
	return [m.parent.id, m.material.uuid, m.customDepthMaterial?.uuid, m.customDistanceMaterial?.uuid, m.castShadow, m.receiveShadow, m.renderOrder,
		...attrs.map(([n, a]) => `${n}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`)].join('|')
}

// tiles: meshes (siblings sharing material etc. are merged; any that can't be stay as they are).
// Returns the batch meshes. Call after the tiles' bounding spheres are final (liftBounds).
// minPx: a tile under that many CSS pixels across in the main view is not drawn (nor in the shadow pass)
// until it grows a pixel past it, as tinyCull.mjs does for single meshes.
export function batchTiles(tiles, { minPx = 0 } = {}) {
	const groups = new Map()
	for (const m of tiles) {
		const k = m.parent && m.geometry.index && signature(m)
		if (!k) continue
		let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(m)
	}
	// grid order (row by row): neighbouring visible tiles are then neighbouring ranges, drawn as one
	const key = m => { const k = m.userData.tile; if (typeof k !== 'string') return [0, 0]; const [i, j] = k.split(',').map(Number); return [j, i] }
	const out = []
	for (const list of groups.values()) {
		if (list.length < 2) continue
		list.forEach((m, n) => { m.userData._order = n })
		list.sort((a, b) => { const [ja, ia] = key(a), [jb, ib] = key(b); return ja - jb || ia - ib || a.userData._order - b.userData._order })
		out.push(merge(list, minPx))
	}
	return out
}

function merge(list, minPx) {
	const parent = list[0].parent
	parent.updateMatrixWorld(true)
	const names = Object.keys(list[0].geometry.attributes)
	let nv = 0, ni = 0
	for (const m of list) { nv += m.geometry.attributes.position.count; ni += m.geometry.index.count }
	const geo = new THREE.BufferGeometry()
	for (const n of names) {
		const a = list[0].geometry.attributes[n]
		const arr = new a.array.constructor(nv * a.itemSize)
		let o = 0
		for (const m of list) { const s = m.geometry.attributes[n].array; arr.set(s, o); o += s.length }
		geo.setAttribute(n, new THREE.BufferAttribute(arr, a.itemSize, a.normalized))
	}
	const index = new Uint32Array(ni), tiles = []
	let v = 0, i = 0
	for (const m of list) {
		const g = m.geometry, src = g.index.array
		for (let k = 0; k < src.length; k++) index[i + k] = src[k] + v
		if (!g.boundingSphere) g.computeBoundingSphere()
		const sphere = g.boundingSphere.clone().applyMatrix4(m.matrixWorld)
		tiles.push({ mesh: m, start: i, count: src.length, sphere, tiny: false })
		v += g.attributes.position.count; i += src.length
		// the tile keeps its place and state but draws nothing: no layers, no buffers
		m.layers.disableAll()
		m.userData.inBatch = true
		const empty = new THREE.BufferGeometry()
		empty.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3))
		empty.boundingSphere = g.boundingSphere
		m.geometry = empty
		g.dispose()
	}
	geo.setIndex(new THREE.BufferAttribute(index, 1))
	for (const a of [...Object.values(geo.attributes), geo.index]) a.onUpload(function () { this.array = null })
	geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity)

	const src = list[0], b = new THREE.Mesh(geo, src.material)
	for (const k of ['castShadow', 'receiveShadow', 'renderOrder', 'customDepthMaterial', 'customDistanceMaterial']) b[k] = src[k]
	b.frustumCulled = false // per tile, below
	b.matrixAutoUpdate = false
	b.userData.noLift = true
	b.userData.batch = tiles
	parent.add(b)
	b.updateMatrixWorld(true)

	const n = tiles.length, ranges = { counts: new Int32Array(n), offsets: new Int32Array(n), n: 0 }
	function pick(renderer, camera, shadow) {
		hook(renderer)
		_frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth)
		if (minPx && !shadow) { // too small to see, judged from the main view: the shadow pass leaves it out too
			const k = camera.isPerspectiveCamera ? renderer.domElement.clientHeight / (2 * Math.tan(camera.fov * Math.PI / 360)) : 0, c = _c.setFromMatrixPosition(camera.matrixWorld)
			for (const t of tiles) {
				if (!k) { t.tiny = false; continue }
				const px = 2 * t.sphere.radius * k / Math.max(1, t.sphere.center.distanceTo(c) - t.sphere.radius)
				t.tiny = t.tiny ? px <= minPx + 1 : px < minPx
			}
		}
		let r = -1, end = -1
		for (const t of tiles) {
			if (!batching.all && (!t.mesh.visible || t.tiny || (shadow && !t.mesh.castShadow) || !_frustum.intersectsSphere(t.sphere))) continue
			if (t.start === end) ranges.counts[r] += t.count
			else { r++; ranges.counts[r] = t.count; ranges.offsets[r] = t.start * 4 }
			end = t.start + t.count
		}
		ranges.n = r + 1
		let drawn = 0; for (let k = 0; k < ranges.n; k++) drawn += ranges.counts[k]
		b.userData.drawnIndices = drawn // what this draw really covers, for the profiler (its index buffer is all the tiles)
		geo.drawRange.count = ranges.n ? Infinity : 0
		armed = ranges.n ? ranges : null
	}
	b.onBeforeRender = (renderer, scene, camera) => pick(renderer, camera, false)
	b.onBeforeShadow = (renderer, object, camera, shadowCamera) => pick(renderer, shadowCamera, true)
	b.onAfterRender = b.onAfterShadow = () => { armed = null }
	return b
}
