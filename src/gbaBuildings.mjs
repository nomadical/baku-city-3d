// Footprints OSM lacks, from GlobalBuildingAtlas (data/buildings_gba.json, built by scripts/build_detail.mjs):
// ~180k low-rise houses with satellite-derived heights. Too many for an ExtrudeGeometry or even a [x, z]
// array per vertex, so everything stays in flat typed arrays: the decoded, projected footprints, then
// indexed walls (4 vertices per edge) and an earcut roof, uploaded once and dropped from the CPU.
import * as THREE from 'three'
import earcut from 'https://esm.sh/earcut@2.2.4'

// [h dm, x0, y0, dx, dy, ...] (1e-6 deg from centre) -> projected footprints:
// { n, h: heights, start: first vertex of each house (n + 1 entries), xz: [x, z, x, z, ...] }
export function decodeGba(doc, proj) {
	const [cx, cy] = doc.center, q = doc.q, B = doc.buildings, n = B.length
	let nv = 0
	for (const a of B) nv += (a.length - 1) / 2
	const h = new Float32Array(n), start = new Uint32Array(n + 1), xz = new Float32Array(nv * 2)
	let v = 0
	for (let b = 0; b < n; b++) {
		const a = B[b]
		h[b] = a[0] / 10; start[b] = v
		let x = 0, y = 0
		for (let i = 1; i < a.length; i += 2) {
			x += a[i]; y += a[i + 1]
			const [px, pz] = proj(cx + x * q, cy + y * q)
			xz[v * 2] = px; xz[v * 2 + 1] = pz; v++
		}
	}
	start[n] = v
	return { n, h, start, xz }
}

// walk/fly colliders for the houses, in the shape walkColliders produces; built on demand (walk mode)
export function gbaColliders(g) {
	const out = new Array(g.n)
	for (let b = 0; b < g.n; b++) {
		const P = []
		for (let v = g.start[b]; v < g.start[b + 1]; v++) P.push([g.xz[v * 2], g.xz[v * 2 + 1]])
		out[b] = { P, holes: [], bottom: 0, top: g.h[b] }
	}
	return out
}

// wallColour/roofColour(b, r1, r2) -> THREE.Color, as for the OSM buildings (b: { h, k })
export function buildGbaGeometry(g, wallColour, roofColour) {
	const { n: N, h: H, start, xz } = g
	const nIn = start[N] // footprint vertices
	const nv = nIn * 5, ni = nIn * 6 + Math.max(0, nIn - 2 * N) * 3
	const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 3), col = new Uint8Array(nv * 3), ab = new Float32Array(nv * 3)
	const idx = new Uint32Array(ni)
	let v = 0, t = 0
	const put = (x, y, z, nx, nz, c, h, r1) => {
		pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z
		nrm[v * 3] = Math.round(nx * 127); nrm[v * 3 + 1] = nx === 0 && nz === 0 ? 127 : 0; nrm[v * 3 + 2] = Math.round(nz * 127)
		col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2]
		ab[v * 3] = 1; ab[v * 3 + 1] = h; ab[v * 3 + 2] = r1 // class 1 (residential), height, seed
		return v++
	}
	// emit triangle a, b, c facing (nx, ny, nz): swap two corners if its winding points the other way
	const tri = (a, b, c, nx, ny, nz) => {
		const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2]
		const wx = pos[c * 3] - pos[a * 3], wy = pos[c * 3 + 1] - pos[a * 3 + 1], wz = pos[c * 3 + 2] - pos[a * 3 + 2]
		const d = (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz
		idx[t++] = a; if (d >= 0) { idx[t++] = b; idx[t++] = c } else { idx[t++] = c; idx[t++] = b }
	}
	const fract = x => x - Math.floor(x)
	const c8 = (c, s = 1) => [Math.min(255, c.r * s * 255) | 0, Math.min(255, c.g * s * 255) | 0, Math.min(255, c.b * s * 255) | 0]
	const b = { h: 0, k: 1 }
	for (let bi = 0; bi < N; bi++) {
		const s0 = start[bi], n = start[bi + 1] - s0, h = H[bi]
		const X = i => xz[(s0 + i) * 2], Z = i => xz[(s0 + i) * 2 + 1]
		let A = 0 // signed area in the x/z plane: sign tells which side of each edge is outside
		for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += X(i) * Z(j) - X(j) * Z(i) }
		const sg = A > 0 ? 1 : -1
		const r1 = fract(Math.sin((bi + 7) * 12.9898) * 43758.5453), r2 = fract(Math.sin((bi + 7) * 78.2330) * 24634.6345)
		b.h = h
		const wall = wallColour(b, r1, r2), roof = c8(roofColour(b, r1, r2))
		const lo = c8(wall, 0.55), hi = c8(wall, 1) // same street-level darkening as the OSM buildings
		for (let i = 0; i < n; i++) {
			const j = (i + 1) % n, x0 = X(i), z0 = Z(i), x1 = X(j), z1 = Z(j)
			let nx = (z1 - z0) * sg, nz = -(x1 - x0) * sg
			const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L
			const s = put(x0, 0, z0, nx, nz, lo, h, r1); put(x1, 0, z1, nx, nz, lo, h, r1)
			put(x1, h, z1, nx, nz, hi, h, r1); put(x0, h, z0, nx, nz, hi, h, r1)
			tri(s, s + 1, s + 2, nx, 0, nz); tri(s, s + 2, s + 3, nx, 0, nz)
		}
		const base = v
		for (let i = 0; i < n; i++) put(X(i), h, Z(i), 0, 0, roof, h, r1)
		const tris = earcut(xz.subarray(s0 * 2, (s0 + n) * 2))
		for (let i = 0; i < tris.length; i += 3) tri(base + tris[i], base + tris[i + 1], base + tris[i + 2], 0, 1, 0)
	}
	const geo = new THREE.BufferGeometry()
	geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3))
	geo.setAttribute('normal', new THREE.BufferAttribute(nrm.subarray(0, v * 3), 3, true))
	geo.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, v * 3), 3, true))
	geo.setAttribute('aB', new THREE.BufferAttribute(ab.subarray(0, v * 3), 3))
	geo.setIndex(new THREE.BufferAttribute(idx.subarray(0, t), 1))
	geo.computeBoundingSphere()
	// ~4.5M vertices: drop the CPU copies once they are on the GPU (nothing raycasts or edits this mesh)
	for (const a of [...Object.values(geo.attributes), geo.index]) a.onUpload(function () { this.array = null })
	return geo
}
