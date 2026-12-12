// Ground detail from OSM: asphalt road surfaces, parks/green areas, and instanced trees.
import * as THREE from 'three'
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js'
import earcut from 'https://esm.sh/earcut@2.2.4'

// Make every triangle of a flat XZ index list wind counter-clockwise seen from above, so its front face
// points up. Back faces of a DoubleSide material get flipped normals (pointing down): no sunlight, no shadows.
function faceUp(pos, idx) {
	for (let t = 0; t < idx.length; t += 3) {
		const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3
		const cy = (pos[c] - pos[a]) * (pos[b + 2] - pos[a + 2]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2])
		if (cy < 0) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp }
	}
	return idx
}

// road width (m) by rank: motorway/trunk, primary, secondary/tertiary, residential
const ROAD_WIDTH = [22, 16, 11, 7]

// one merged ribbon mesh for every road; per-vertex shade so arterials read slightly lighter
export function buildRoadSurfaces(doc, proj) {
	const pos = [], col = [], idx = []
	for (const r of doc.roads) {
		const P = r.p.map(([lon, lat]) => proj(lon, lat))
		if (P.length < 2) continue
		const w = ROAD_WIDTH[r.k] / 2, shade = 1 + (3 - r.k) * 0.06
		const base = pos.length / 3
		for (let i = 0; i < P.length; i++) {
			const a = P[Math.max(i - 1, 0)], b = P[Math.min(i + 1, P.length - 1)]
			let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l
			pos.push(P[i][0] - dz * w, 0, P[i][1] + dx * w, P[i][0] + dz * w, 0, P[i][1] - dx * w)
			col.push(shade, shade, shade, shade, shade, shade)
			if (i) { const k = base + i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1) }
		}
	}
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
	g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3))
	g.setIndex(faceUp(pos, idx))
	const mat = new THREE.MeshStandardMaterial({ color: 0x2b2d31, vertexColors: true, roughness: 0.95, envMapIntensity: 0.3 })
	const mesh = new THREE.Mesh(g, mat)
	mesh.position.y = 0.2
	mesh.receiveShadow = true
	return { mesh, material: mat }
}

const GREEN = [new THREE.Color().setHSL(0.25, 0.48, 0.14), new THREE.Color().setHSL(0.29, 0.5, 0.10), new THREE.Color().setHSL(0.2, 0.25, 0.16)]

// parks as flat green polygons
export function buildGreen(doc, proj) {
	const geos = []
	for (const p of doc.parks) {
		if (p.k === 3) continue // paved between mapped lawns: drawn as paving (streets), the lawns on top
		const P = p.r.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
		if (P.length < 3) continue
		const tris = earcut(P.flat())
		if (!tris.length) continue
		const pos = new Float32Array(P.length * 3), nor = new Float32Array(P.length * 3), col = new Float32Array(P.length * 3)
		const c = GREEN[p.k] || GREEN[0]
		P.forEach(([x, z], i) => { pos[i * 3] = x; pos[i * 3 + 2] = z; nor[i * 3 + 1] = 1; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b })
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
		g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
		g.setAttribute('color', new THREE.BufferAttribute(col, 3))
		g.setIndex(faceUp(pos, tris))
		geos.push(g)
	}
	const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, envMapIntensity: 0.3 })
	const mesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(geos, false), mat)
	mesh.position.y = 0.1
	mesh.receiveShadow = true
	return { mesh, material: mat }
}

// data/trees.bin (scripts/build_trees.mjs): crowns from the Meta / WRI canopy height map plus OSM's mapped
// trees -> { n, x, z, h, r } in scene metres (h = 0: an OSM tree of unknown size)
export function decodeTrees(buf) {
	const dv = new DataView(buf)
	if (dv.getUint32(0, true) !== 0x31455254) throw new Error('trees.bin: bad magic')
	const n = dv.getUint32(4, true), x0 = dv.getFloat32(8, true), z0 = dv.getFloat32(12, true)
	const xz = new Uint16Array(buf, 16, n * 2), hb = new Uint8Array(buf, 16 + n * 4, n), rb = new Uint8Array(buf, 16 + n * 5, n)
	const x = new Float32Array(n), z = new Float32Array(n), h = new Float32Array(n), r = new Float32Array(n)
	for (let i = 0; i < n; i++) { x[i] = x0 + xz[i * 2] / 2; z[i] = z0 + xz[i * 2 + 1] / 2; h[i] = hb[i] / 4; r[i] = rb[i] / 10 }
	return { n, x, z, h, r }
}

// a "does a real tree stand here" test over decodeTrees' crowns: within the crown (+ slack), or within
// `near` m of an OSM tree
export function canopyTest(t, { slack = 1.5, near = 3 } = {}) {
	const C = 16, cells = new Map(), key = (i, j) => (i + 32768) * 65536 + (j + 32768)
	for (let i = 0; i < t.n; i++) { const k = key(Math.floor(t.x[i] / C), Math.floor(t.z[i] / C)); let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(i) }
	return (x, z, hit) => {
		const ci = Math.floor(x / C), cj = Math.floor(z / C)
		for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
			const a = cells.get(key(i, j)); if (!a) continue
			for (const k of a) if (Math.hypot(t.x[k] - x, t.z[k] - z) < (t.h[k] ? t.r[k] + slack : near)) { if (!hit || hit(k)) return true }
		}
		return false
	}
}

// real trees, one instance each: crown width from the canopy the tree covers, height from the canopy
// height map; `keep(i)` filters (phones, trees a street-row tree already stands for)
export function buildTrees(t, keep = () => true) {
	let seed = 7
	const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
	const pts = []
	for (let i = 0; i < t.n; i++) if (keep(i)) pts.push(i)
	const count = pts.length
	const canopy = new THREE.IcosahedronGeometry(1, 0)
	canopy.scale(3.2, 3.8, 3.2); canopy.translate(0, 6, 0)
	const trunk = new THREE.CylinderGeometry(0.25, 0.35, 3, 5)
	trunk.translate(0, 1.5, 0)
	// trunk vertices darker via a colour attribute so one material serves both
	const tint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2] } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g }
	const geo = BufferGeometryUtils.mergeGeometries([tint(canopy, [1, 1, 1]), tint(trunk.toNonIndexed(), [0.45, 0.3, 0.2])], false)
	geo.computeVertexNormals()
	const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, flatShading: true, envMapIntensity: 0.3 })
	const mesh = new THREE.InstancedMesh(geo, mat, count)
	const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0)
	for (let j = 0; j < count; j++) {
		const i = pts[j]
		// the model: crown radius 3.2 m, 9.8 m tall; OSM trees of unknown size get a random one
		let kx, ky
		// canopy area overstates a crown in groves and hedges: its radius is capped by the height (a 6 m
		// tree reaches 3.9 m), and the crown stays at least half as tall as it is wide
		if (t.h[i]) {
			const h = Math.min(Math.max(t.h[i], 3), 28)
			kx = Math.min(Math.max(t.r[i] * 1.15, 1.4), 0.45 * h + 1.2, 7.5) / 3.2
			ky = Math.max(h / 9.8, kx * 3.2 * 0.55 / 3.8)
		}
		else { kx = 0.65 + rnd() * 0.7; ky = kx * (0.85 + rnd() * 0.3) }
		q.setFromAxisAngle(up, rnd() * Math.PI * 2)
		m.compose(v.set(t.x[i], 0, t.z[i]), q, s.set(kx, ky, kx))
		mesh.setMatrixAt(j, m)
		mesh.setColorAt(j, c.setHSL(0.22 + rnd() * 0.1, 0.45 + rnd() * 0.2, 0.11 + rnd() * 0.07))
	}
	mesh.castShadow = true
	mesh.receiveShadow = true
	return { mesh, count }
}

// the trees' far geometry: canopy as an octahedron (8 faces, no trunk), for trees a few pixels tall
export function treeLodGeometry() {
	const g = new THREE.OctahedronGeometry(1, 0)
	g.scale(3.2, 3.8, 3.2); g.translate(0, 6, 0)
	g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3))
	return g
}
