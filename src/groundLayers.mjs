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

function ringArea(P) { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1] } return Math.abs(a) / 2 }
function inside(pt, P) {
	let ins = false
	for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
		const [xi, zi] = P[i], [xj, zj] = P[j]
		if ((zi > pt[1]) !== (zj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - zi) / (zj - zi) + xi) ins = !ins
	}
	return ins
}

// parks as flat green polygons; returns the projected rings too so trees can be scattered inside them
export function buildGreen(doc, proj) {
	const geos = [], rings = []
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
		rings.push({ P, k: p.k, area: ringArea(P) })
	}
	const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, envMapIntensity: 0.3 })
	const mesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(geos, false), mat)
	mesh.position.y = 0.1
	mesh.receiveShadow = true
	return { mesh, material: mat, rings }
}

// low-poly instanced trees: mapped OSM trees plus a scatter inside parks (forest denser, cemeteries sparser)
export function buildTrees(doc, rings, proj, maxTrees = 70000) {
	const pts = doc.trees.map(([lon, lat]) => proj(lon, lat))
	let seed = 7
	const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
	const perM2 = [1 / 140, 1 / 70, 1 / 260]
	for (const { P, k, area } of rings) {
		let n = Math.min(Math.round(area * perM2[k]), 4000)
		if (!n) continue
		let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
		for (const [x, z] of P) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z) }
		for (let tries = 0; n > 0 && tries < n * 4; tries++) {
			const p = [minX + rnd() * (maxX - minX), minZ + rnd() * (maxZ - minZ)]
			if (inside(p, P)) { pts.push(p); n-- }
		}
		if (pts.length >= maxTrees) break
	}
	const count = Math.min(pts.length, maxTrees)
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
	for (let i = 0; i < count; i++) {
		const k = 0.65 + rnd() * 0.7
		q.setFromAxisAngle(up, rnd() * Math.PI * 2)
		m.compose(v.set(pts[i][0], 0, pts[i][1]), q, s.set(k, k * (0.85 + rnd() * 0.3), k))
		mesh.setMatrixAt(i, m)
		mesh.setColorAt(i, c.setHSL(0.22 + rnd() * 0.1, 0.45 + rnd() * 0.2, 0.11 + rnd() * 0.07))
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
