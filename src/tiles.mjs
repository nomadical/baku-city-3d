// Spatial tiles for the city's big merged meshes and instanced crowds, so the renderer can skip what is
// off screen (frustum culling works per object: one mesh spanning the city is always "visible").
import * as THREE from 'three'

// Split a merged mesh into square tiles of `size` metres by triangle centroid. The mesh keeps its identity
// (code holding it can still hide it, swap uniforms, set defines): it stops drawing itself (no layers, an
// empty geometry) and draws through one child per tile, sharing its material and shadow settings.
// Call after castShadow / customDepthMaterial are set and before the first render. Returns the tiles.
// opts.free: drop each tile's CPU arrays once uploaded (nothing raycasts or edits the mesh afterwards).
// opts.origin: [x, z] of the tile grid's corner; each tile's userData.tile is its "i,j" key.
export function tileMesh(mesh, { size = 2000, free = false, origin = [0, 0] } = {}) {
	const g = mesh.geometry, pos = g.attributes.position, index = g.index
	if (!pos || Array.isArray(mesh.material) || g.groups.length > 1 || Object.keys(g.morphAttributes).length) return []
	const attrs = Object.entries(g.attributes)
	if (attrs.some(([, a]) => a.isInterleavedBufferAttribute) || !pos.array) return []
	const nTri = Math.floor((index ? index.count : pos.count) / 3)
	if (nTri < 50000) return []
	const P = pos.array, I = index ? index.array : null
	const vert = c => (I ? I[c] : c)
	// tile of each triangle, by centroid; counting sort of the triangles by tile
	const keyOf = new Map(), tileOf = new Int32Array(nTri), counts = [], names = []
	for (let t = 0; t < nTri; t++) {
		const a = vert(t * 3) * 3, b = vert(t * 3 + 1) * 3, c = vert(t * 3 + 2) * 3
		const x = (P[a] + P[b] + P[c]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3
		const tx = Math.floor((x - origin[0]) / size), tz = Math.floor((z - origin[1]) / size), k = tx * 65536 + tz
		let id = keyOf.get(k)
		if (id === undefined) { id = counts.length; keyOf.set(k, id); counts.push(0); names.push(tx + ',' + tz) }
		tileOf[t] = id; counts[id]++
	}
	const start = new Int32Array(counts.length + 1)
	for (let i = 0; i < counts.length; i++) start[i + 1] = start[i] + counts[i]
	const fill = start.slice(0, -1), order = new Int32Array(nTri)
	for (let t = 0; t < nTri; t++) order[fill[tileOf[t]]++] = t

	const stamp = new Int32Array(pos.count).fill(-1), remap = new Int32Array(pos.count), used = new Int32Array(pos.count)
	const tiles = []
	for (let id = 0; id < counts.length; id++) {
		const geo = new THREE.BufferGeometry()
		let nv = 0
		if (I) {
			const idx = new Uint32Array(counts[id] * 3)
			for (let j = start[id], o = 0; j < start[id + 1]; j++) for (let c = 0; c < 3; c++) {
				const v = I[order[j] * 3 + c]
				if (stamp[v] !== id) { stamp[v] = id; remap[v] = nv; used[nv++] = v }
				idx[o++] = remap[v]
			}
			geo.setIndex(new THREE.BufferAttribute(nv > 65535 ? idx : new Uint16Array(idx), 1))
		} else {
			for (let j = start[id]; j < start[id + 1]; j++) for (let c = 0; c < 3; c++) used[nv++] = order[j] * 3 + c
		}
		for (const [name, a] of attrs) {
			const n = a.itemSize, src = a.array, dst = new src.constructor(nv * n)
			for (let i = 0; i < nv; i++) { const s = used[i] * n; for (let k = 0; k < n; k++) dst[i * n + k] = src[s + k] }
			geo.setAttribute(name, new THREE.BufferAttribute(dst, n, a.normalized))
		}
		geo.computeBoundingSphere()
		if (free) for (const a of [...Object.values(geo.attributes), geo.index]) if (a) a.onUpload(function () { this.array = null })
		const m = new THREE.Mesh(geo, mesh.material)
		for (const k of ['castShadow', 'receiveShadow', 'renderOrder', 'customDepthMaterial', 'customDistanceMaterial', 'onBeforeRender']) m[k] = mesh[k]
		m.matrixAutoUpdate = false
		m.userData.tile = names[id]
		// drawn (so uploaded) in the first frame wherever it is: no upload hitch when it first comes into view
		m.frustumCulled = false
		m.onAfterRender = () => { m.frustumCulled = true; m.onAfterRender = () => {} }
		mesh.add(m)
		tiles.push(m)
	}
	const empty = new THREE.BufferGeometry()
	empty.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3))
	empty.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0)
	mesh.geometry = empty
	mesh.layers.disableAll() // its own (empty) draw is skipped by every camera; the children still render
	g.dispose()
	return tiles
}

// Swap two tilings of the same thing (tileMesh results on one grid of `size` from `origin`) by distance:
// `far` tiles beyond `dist` (+ half the camera height) from the camera, `near` ones within.
// update(cameraPosition) returns true when a tile casting shadows switched (the shadow map is stale).
// force(true | false | null): tests, pin every tile far / near / back to distance.
export function distanceLod(near, far, { size, origin = [0, 0], dist }) {
	const tiles = new Map()
	const slot = k => { let t = tiles.get(k); if (!t) { const [i, j] = k.split(',').map(Number); tiles.set(k, t = { near: [], far: [], x0: origin[0] + i * size, z0: origin[1] + j * size, isFar: null }) } return t }
	for (const m of near) slot(m.userData.tile).near.push(m)
	for (const m of far) slot(m.userData.tile).far.push(m)
	let force = null
	return {
		force(v) { force = v; for (const t of tiles.values()) t.isFar = null },
		update(cam) {
			const at = dist + Math.max(cam.y, 0) * 0.5
			let changed = false
			for (const t of tiles.values()) {
				const dx = Math.max(t.x0 - cam.x, 0, cam.x - t.x0 - size), dz = Math.max(t.z0 - cam.z, 0, cam.z - t.z0 - size)
				const isFar = force ?? dx * dx + dz * dz > at * at
				if (isFar === t.isFar) continue
				t.isFar = isFar
				for (const m of t.near) m.visible = !isFar
				for (const m of t.far) m.visible = isFar
				changed ||= [...t.near, ...t.far].some(m => m.castShadow)
			}
			return changed
		},
	}
}

// Instanced crowds (trees) in square tiles with a cheaper far geometry: near tiles draw `mesh`'s
// geometry, tiles beyond `lodDist` (+ half the camera height) draw `lodGeometry`, beyond `far` nothing.
// Tiles within `shadowDist` cast shadows. update(cameraPosition) returns true when the set of
// shadow casters changed (a cached shadow map is then stale).
export function tileInstances(mesh, { size = 500, lodGeometry, lodDist = 1200, far = Infinity, shadowDist = Infinity } = {}) {
	const group = new THREE.Group(), buckets = new Map(), m = new THREE.Matrix4()
	for (let i = 0; i < mesh.count; i++) {
		mesh.getMatrixAt(i, m)
		const k = Math.floor(m.elements[12] / size) + ',' + Math.floor(m.elements[14] / size)
		let b = buckets.get(k); if (!b) buckets.set(k, b = []); b.push(i)
	}
	const list = [], c = new THREE.Color()
	for (const [k, idx] of buckets) {
		const [tx, tz] = k.split(',').map(Number)
		const near = new THREE.InstancedMesh(mesh.geometry, mesh.material, idx.length)
		idx.forEach((i, j) => {
			mesh.getMatrixAt(i, m); near.setMatrixAt(j, m)
			if (mesh.instanceColor) { mesh.getColorAt(i, c); near.setColorAt(j, c) }
		})
		near.castShadow = mesh.castShadow; near.receiveShadow = mesh.receiveShadow
		near.computeBoundingSphere()
		const lod = lodGeometry ? lodOf(near, lodGeometry) : null
		group.add(near); if (lod) group.add(lod)
		list.push({ near, lod, x: (tx + 0.5) * size, z: (tz + 0.5) * size })
	}
	return { group, update: cam => updateLod(list, cam, lodDist, far, shadowDist), tiles: list }
}

// a far version of an instanced tile: same instances (shared GPU buffers), cheaper geometry, no shadows
export function lodOf(near, lodGeometry) {
	const lod = new THREE.InstancedMesh(lodGeometry, near.material, near.count)
	lod.instanceMatrix = near.instanceMatrix
	lod.instanceColor = near.instanceColor
	lod.computeBoundingSphere()
	lod.receiveShadow = near.receiveShadow
	lod.visible = false
	return lod
}

export function updateLod(list, cam, lodDist, far, shadowDist) {
	const lodAt = lodDist + Math.max(cam.y, 0) * 0.5, farAt = far + Math.max(cam.y, 0)
	let changed = false
	for (const t of list) {
		const d2 = (t.x - cam.x) ** 2 + (t.z - cam.z) ** 2
		const vis = d2 < farAt * farAt, useLod = !!t.lod && d2 > lodAt * lodAt
		t.near.visible = vis && !useLod
		if (t.lod) t.lod.visible = vis && useLod
		// a hidden tile casts nothing either: what casts is near tiles within shadowDist
		const cast = t.near.visible && d2 < shadowDist * shadowDist
		if (t.cast !== cast) { t.cast = cast; changed = true }
		t.near.castShadow = cast
	}
	return changed
}
