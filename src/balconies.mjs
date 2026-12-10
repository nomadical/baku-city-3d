// Balconies as real geometry: a concrete slab with a painted metal parapet (open), or the glazed
// enclosures most Baku blocks have grown since the 1990s. Instanced per 300 m tile; tiles further than
// MAX_DIST from the camera are hidden, the rest are frustum-culled by three.
import * as THREE from 'three'
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js'

const W = 3.4, D = 1.25, TILE = 300, MAX_DIST = 950, SHADOW_DIST = 350 // only nearby tiles cast shadows: the far ones cost a lot for nothing visible

// box in balcony space: x along the wall, y up from the floor level, z out of the wall
function box(x0, x1, y0, y1, z0, z1, rgb) {
	const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
	g.deleteAttribute('uv')
	const n = g.attributes.position.count, c = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) c.set(rgb, i * 3)
	g.setAttribute('color', new THREE.BufferAttribute(c, 3))
	return g
}
const SLAB = [0.62, 0.6, 0.56], PANEL = [1, 1, 1], FRAME = [0.85, 0.85, 0.82], GLASS = [1, 1, 1]
const t = 0.06, x0 = -W / 2, x1 = W / 2

function openGeometry() {
	const parts = [
		box(x0, x1, -0.18, 0, 0, D, SLAB),
		box(x0, x1, 0, 1.0, D - t, D, PANEL),           // front parapet
		box(x0, x0 + t, 0, 1.0, 0, D - t, PANEL),       // sides
		box(x1 - t, x1, 0, 1.0, 0, D - t, PANEL),
		box(x0, x1, 1.0, 1.06, D - 0.09, D + 0.02, FRAME), // handrail
	]
	return BufferGeometryUtils.mergeGeometries(parts, false)
}
// glazed: solid lower panel, a glass band with frames, its own canopy; group 0 frame/panel, group 1 glass
function glazedGeometry() {
	const solid = [
		box(x0, x1, -0.18, 0, 0, D, SLAB),
		box(x0, x1, 0, 0.95, D - t, D, PANEL),
		box(x0, x0 + t, 0, 0.95, 0, D - t, PANEL),
		box(x1 - t, x1, 0, 0.95, 0, D - t, PANEL),
		box(x0 - 0.03, x1 + 0.03, 2.62, 2.74, 0, D + 0.06, SLAB), // canopy
	]
	for (const fx of [x0, -W / 6, W / 6, x1 - 0.07]) solid.push(box(fx, fx + 0.07, 0.95, 2.62, D - 0.07, D, FRAME)) // mullions
	solid.push(box(x0, x1, 0.95, 1.01, D - 0.08, D, FRAME), box(x0, x1, 2.56, 2.62, D - 0.08, D, FRAME)) // sill and head
	const glass = [
		box(x0 + 0.02, x1 - 0.02, 1.01, 2.56, D - 0.04, D - 0.02, GLASS),
		box(x0 + 0.01, x0 + 0.03, 1.01, 2.56, 0, D - 0.04, GLASS),
		box(x1 - 0.03, x1 - 0.01, 1.01, 2.56, 0, D - 0.04, GLASS),
	]
	return BufferGeometryUtils.mergeGeometries([BufferGeometryUtils.mergeGeometries(solid, false), BufferGeometryUtils.mergeGeometries(glass, false)], true)
}

// tints for the parapets: off-white, grey, beige, a few painted blue or green, dark brown
const TINTS = [[0.82, 0.8, 0.76], [0.62, 0.62, 0.6], [0.74, 0.66, 0.54], [0.5, 0.6, 0.66], [0.52, 0.6, 0.5], [0.38, 0.3, 0.24]]

// slots: flat array from balconySlots, 7 numbers per balcony
export function buildBalconies(slots, uNight) {
	const group = new THREE.Group()
	const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05, envMapIntensity: 0.35 })
	const glassMat = new THREE.MeshStandardMaterial({ color: 0x1d2630, roughness: 0.12, metalness: 0.5, envMapIntensity: 0.9, emissive: 0xffbd6b, emissiveIntensity: 0 })
	const geos = [openGeometry(), glazedGeometry()], mats = [mat, [mat, glassMat]]
	const tiles = new Map()
	for (let i = 0; i < slots.length; i += 7) {
		const key = Math.floor(slots[i] / TILE) + ',' + Math.floor(slots[i + 1] / TILE)
		let tl = tiles.get(key)
		if (!tl) tiles.set(key, tl = [[], []])
		tl[slots[i + 5]].push(i)
	}
	const m = new THREE.Matrix4(), col = new THREE.Color(), list = []
	for (const [key, kinds] of tiles) {
		const [tx, tz] = key.split(',').map(Number)
		const centre = new THREE.Vector3((tx + 0.5) * TILE, 0, (tz + 0.5) * TILE)
		const meshes = []
		kinds.forEach((idx, kind) => {
			if (!idx.length) return
			const mesh = new THREE.InstancedMesh(geos[kind], mats[kind], idx.length)
			idx.forEach((i, j) => {
				const x = slots[i], z = slots[i + 1], nx = slots[i + 2], nz = slots[i + 3], y = slots[i + 4]
				// columns: x' = (nz, 0, -nx) (so the basis stays right-handed), y' = up, z' = wall normal
				m.set(nz, 0, nx, x, 0, 1, 0, y, -nx, 0, nz, z, 0, 0, 0, 1)
				mesh.setMatrixAt(j, m)
				const tc = TINTS[Math.floor(slots[i + 6] * TINTS.length)]
				const v = 0.92 + 0.16 * ((j * 0.618) % 1) // a little variation balcony to balcony
				mesh.setColorAt(j, col.setRGB(tc[0] * v, tc[1] * v, tc[2] * v))
			})
			mesh.castShadow = false; mesh.receiveShadow = true
			mesh.computeBoundingSphere()
			group.add(mesh); meshes.push(mesh)
		})
		list.push({ centre, meshes })
	}
	const count = slots.length / 7
	return {
		group, count, tiles: list.length,
		update(cam) {
			// a hint of light behind the glazing at night, under the lit windows' level
			glassMat.emissiveIntensity = uNight.value * 0.18
			const reach = MAX_DIST + Math.max(cam.y, 0) * 0.5
			let changed = false // did a tile start or stop casting shadows (the cached shadow map is stale)?
			for (const tl of list) {
				const dx = tl.centre.x - cam.x, dz = tl.centre.z - cam.z
				const d2 = dx * dx + dz * dz, vis = d2 < reach * reach, shade = d2 < SHADOW_DIST * SHADOW_DIST
				for (const ms of tl.meshes) { if (ms.castShadow !== shade) changed = true; ms.visible = vis; ms.castShadow = shade }
			}
			return changed
		},
	}
}
