// Spatial tiles for the city's big merged meshes and instanced crowds, so the renderer can skip what is
// off screen (frustum culling works per object: one mesh spanning the city is always "visible").
import * as THREE from 'three'
import { splitTiles } from './tileSplit.mjs?v=1'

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
	const tiles = splitTiles({ attributes: attrs.map(([n, a]) => [n, { array: a.array, itemSize: a.itemSize, normalized: a.normalized }]), index: index ? index.array : null }, { size, origin })
	g.dispose()
	return adoptTiles(mesh, tiles, { free })
}

// Make `mesh` draw through tiles from splitTiles (here or in a worker): one child per tile sharing its
// material and shadow settings; the mesh itself stops drawing (empty geometry, no layers). Returns the tiles.
export function adoptTiles(mesh, split, { free = false } = {}) {
	const tiles = []
	for (const t of split) {
		const geo = new THREE.BufferGeometry()
		if (t.index) geo.setIndex(new THREE.BufferAttribute(t.index, 1))
		for (const [name, a] of t.attributes) geo.setAttribute(name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized))
		const [x, y, z, r] = t.sphere
		geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), r)
		if (free) for (const a of [...Object.values(geo.attributes), geo.index]) if (a) a.onUpload(function () { this.array = null })
		const m = new THREE.Mesh(geo, mesh.material)
		for (const k of ['castShadow', 'receiveShadow', 'renderOrder', 'customDepthMaterial', 'customDistanceMaterial', 'onBeforeRender']) m[k] = mesh[k]
		m.matrixAutoUpdate = false
		m.userData.tile = t.key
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
export function tileInstances(mesh, { size = 500, lodGeometry, lodDist = 1200, far = Infinity, shadowDist = Infinity, coarse = 4 } = {}) {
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
		list.push({ near, lod, x: (tx + 0.5) * size, z: (tz + 0.5) * size, tx, tz })
	}
	// Far off, a few hundred trees per tile make hundreds of tiny draws (a third of the overview's). Each
	// block of coarse x coarse tiles also gets one far mesh with all their trees, drawn in place of its
	// tiles' own far meshes whenever every one of them would draw its far mesh.
	const blocks = new Map()
	if (lodGeometry && coarse > 1) {
		for (const t of list) {
			const k = Math.floor(t.tx / coarse) + ',' + Math.floor(t.tz / coarse)
			let b = blocks.get(k); if (!b) blocks.set(k, b = { tiles: [] }); b.tiles.push(t)
		}
		for (const b of blocks.values()) {
			if (b.tiles.length < 2) continue
			const n = b.tiles.reduce((a, t) => a + t.near.count, 0)
			const lod = new THREE.InstancedMesh(lodGeometry, mesh.material, n)
			let j = 0
			for (const t of b.tiles) for (let i = 0; i < t.near.count; i++, j++) {
				t.near.getMatrixAt(i, m); lod.setMatrixAt(j, m)
				if (t.near.instanceColor) { t.near.getColorAt(i, c); lod.setColorAt(j, c) }
			}
			lod.computeBoundingSphere()
			lod.receiveShadow = mesh.receiveShadow
			lod.visible = false
			group.add(lod)
			b.lod = lod
		}
	}
	let useBlocks = true
	function update(cam) {
		const changed = updateLod(list, cam, lodDist, far, shadowDist)
		for (const b of blocks.values()) {
			if (!b.lod) continue
			const all = useBlocks && b.tiles.every(t => t.lod.visible)
			b.lod.visible = all
			if (all) for (const t of b.tiles) t.lod.visible = false
		}
		return changed
	}
	// after editing the tiles' instance matrices: copy them into the blocks' far meshes
	function refresh() {
		for (const b of blocks.values()) {
			if (!b.lod) continue
			let j = 0
			for (const t of b.tiles) for (let i = 0; i < t.near.count; i++, j++) { t.near.getMatrixAt(i, m); b.lod.setMatrixAt(j, m) }
			b.lod.instanceMatrix.needsUpdate = true
		}
	}
	// blocks(false): tests, each tile its own far mesh as before
	return { group, update, refresh, tiles: list, blocks: v => { useBlocks = v } }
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
