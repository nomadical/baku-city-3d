// Footprints OSM lacks, from GlobalBuildingAtlas (data/buildings_gba.json, built by scripts/build_detail.mjs):
// ~180k low-rise houses with satellite-derived heights. Too many for one ExtrudeGeometry each, so they are
// extruded straight into shared typed arrays: indexed walls (4 vertices per edge) and an earcut roof.
import * as THREE from 'three'
import earcut from 'https://esm.sh/earcut@2.2.4'

// decode [h dm, x0, y0, dx, dy, ...] (1e-6 deg from centre) into open lon/lat rings with heights
export function decodeGba(doc) {
	const [cx, cy] = doc.center, q = doc.q
	return doc.buildings.map(a => {
		const r = []
		let x = a[1], y = a[2]
		r.push([cx + x * q, cy + y * q])
		for (let i = 3; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; r.push([cx + x * q, cy + y * q]) }
		return { h: a[0] / 10, k: 1, r }
	})
}

// houses: [{ h, k, r }] with open rings; wallColour/roofColour(b, r1, r2) -> THREE.Color as for OSM buildings
export function buildGbaGeometry(houses, proj, wallColour, roofColour) {
	let nv = 0, ni = 0
	for (const b of houses) { const n = b.r.length; nv += n * 4 + n; ni += n * 6 + (n - 2) * 3 }
	const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 3), col = new Uint8Array(nv * 3), ab = new Float32Array(nv * 3)
	const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni)
	let v = 0, t = 0
	const put = (x, y, z, nx, nz, c, b, r1) => {
		pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z
		nrm[v * 3] = Math.round(nx * 127); nrm[v * 3 + 1] = nx === 0 && nz === 0 ? 127 : 0; nrm[v * 3 + 2] = Math.round(nz * 127)
		col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2]
		ab[v * 3] = b.k; ab[v * 3 + 1] = b.h; ab[v * 3 + 2] = r1
		return v++
	}
	const fract = x => x - Math.floor(x)
	const c8 = (c, s = 1) => [Math.min(255, c.r * s * 255) | 0, Math.min(255, c.g * s * 255) | 0, Math.min(255, c.b * s * 255) | 0]
	// emit triangle a, b, c facing (nx, ny, nz): swap two corners if its winding points the other way
	const tri = (a, b, c, nx, ny, nz) => {
		const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2]
		const wx = pos[c * 3] - pos[a * 3], wy = pos[c * 3 + 1] - pos[a * 3 + 1], wz = pos[c * 3 + 2] - pos[a * 3 + 2]
		const d = (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz
		idx[t++] = a; if (d >= 0) { idx[t++] = b; idx[t++] = c } else { idx[t++] = c; idx[t++] = b }
	}
	houses.forEach((b, bi) => {
		const P = b.r.map(([lon, lat]) => proj(lon, lat))
		let A = 0 // signed area in the x/z plane: sign tells which side of each edge is outside
		for (let i = 0, n = P.length; i < n; i++) { const [x0, z0] = P[i], [x1, z1] = P[(i + 1) % n]; A += x0 * z1 - x1 * z0 }
		const sg = A > 0 ? 1 : -1
		const r1 = fract(Math.sin((bi + 7) * 12.9898) * 43758.5453), r2 = fract(Math.sin((bi + 7) * 78.2330) * 24634.6345)
		const wall = wallColour(b, r1, r2), roof = c8(roofColour(b, r1, r2))
		const lo = c8(wall, 0.55), hi = c8(wall, 1) // same street-level darkening as the OSM buildings
		const n = P.length
		for (let i = 0; i < n; i++) {
			const [x0, z0] = P[i], [x1, z1] = P[(i + 1) % n]
			let nx = (z1 - z0) * sg, nz = -(x1 - x0) * sg
			const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L
			const s = put(x0, 0, z0, nx, nz, lo, b, r1); put(x1, 0, z1, nx, nz, lo, b, r1)
			put(x1, b.h, z1, nx, nz, hi, b, r1); put(x0, b.h, z0, nx, nz, hi, b, r1)
			tri(s, s + 1, s + 2, nx, 0, nz); tri(s, s + 2, s + 3, nx, 0, nz)
		}
		const flat = []
		for (const [x, z] of P) flat.push(x, z)
		const base = v
		for (const [x, z] of P) put(x, b.h, z, 0, 0, roof, b, r1)
		const tris = earcut(flat)
		for (let i = 0; i < tris.length; i += 3) tri(base + tris[i], base + tris[i + 1], base + tris[i + 2], 0, 1, 0)
	})
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3))
	g.setAttribute('normal', new THREE.BufferAttribute(nrm.subarray(0, v * 3), 3, true))
	g.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, v * 3), 3, true))
	g.setAttribute('aB', new THREE.BufferAttribute(ab.subarray(0, v * 3), 3))
	g.setIndex(new THREE.BufferAttribute(idx.subarray(0, t), 1))
	g.computeBoundingSphere()
	// ~4.5M vertices: drop the CPU copies once they are on the GPU (nothing raycasts or edits this mesh)
	for (const a of [...Object.values(g.attributes), g.index]) a.onUpload(function () { this.array = null })
	return g
}
