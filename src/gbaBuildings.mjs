// Footprints OSM lacks, from GlobalBuildingAtlas (data/buildings_gba.json, built by scripts/build_detail.mjs):
// ~180k low-rise houses with satellite-derived heights. Too many for an ExtrudeGeometry or even a [x, z]
// array per vertex, so everything stays in flat typed arrays: the decoded, projected footprints, then
// indexed walls (4 vertices per edge) and an earcut roof, uploaded once and dropped from the CPU.
import * as THREE from 'three'
import earcut from 'https://esm.sh/earcut@2.2.4'
import { orientedBox } from './buildingGeo.mjs?v=6'

// [h dm, x0, y0, dx, dy, ...] (1e-6 deg from centre) -> projected footprints:
// { n, h: heights, start: first vertex of each house (n + 1 entries), xz: [x, z, x, z, ...],
//   base: ground height each house stands on (the lowest under its footprint; ground(x, z) from terrain.mjs) }
export function decodeGba(doc, proj, ground = () => 0) {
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
	const base = new Float32Array(n)
	for (let b = 0; b < n; b++) {
		let m = Infinity, cx = 0, cz = 0
		const k = start[b + 1] - start[b]
		for (let i = start[b]; i < start[b + 1]; i++) { m = Math.min(m, ground(xz[i * 2], xz[i * 2 + 1])); cx += xz[i * 2] / k; cz += xz[i * 2 + 1] / k }
		base[b] = Math.min(m, ground(cx, cz))
	}
	return { n, h, start, xz, base }
}

// walk/fly colliders for the houses, in the shape walkColliders produces; built on demand (walk mode)
export function gbaColliders(g) {
	const out = new Array(g.n)
	for (let b = 0; b < g.n; b++) {
		const P = []
		for (let v = g.start[b]; v < g.start[b + 1]; v++) P.push([g.xz[v * 2], g.xz[v * 2 + 1]])
		out[b] = { P, holes: [], bottom: g.base[b], top: g.base[b] + g.h[b] }
	}
	return out
}

// wallColour/roofColour(b, r1, r2) -> THREE.Color, as for the OSM buildings (b: { h, k });
// tinColour(r1, r2) for pitched roofs, which near-rectangular houses get when `pitched` is on.
// far: the version for several kilometres off, drawn with gbaFarMaterial: only each roof outline at its
// height (a pitched one flat at mid-slope, in its tin), with what the shader needs to stand in for the
// walls: aW (their mean colour), aC (each corner's outward direction), aS (the house's size, sqrt area)
export function buildGbaGeometry(g, wallColour, roofColour, tinColour = null, { far = false } = {}) {
	const { n: N, h: H, start, xz } = g
	const nIn = start[N] // footprint vertices
	const nv = far ? nIn : nIn * 5 + (tinColour ? N * 14 : 0), ni = (far ? 0 : nIn * 6) + Math.max(0, nIn - 2 * N) * 3 + (tinColour && !far ? N * 18 : 0)
	const aw = far ? new Uint8Array(nv * 3) : null, ac = far ? new Int8Array(nv * 2) : null, as = far ? new Float32Array(nv) : null
	const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 3), col = new Uint8Array(nv * 3), ab = new Float32Array(nv * 3), tb = new Float32Array(nv)
	let curBase = 0
	const idx = new Uint32Array(ni)
	let v = 0, t = 0
	const put = (x, y, z, nx, nz, c, h, r1, ny = nx === 0 && nz === 0 ? 1 : 0) => {
		pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z
		nrm[v * 3] = Math.round(nx * 127); nrm[v * 3 + 1] = Math.round(ny * 127); nrm[v * 3 + 2] = Math.round(nz * 127)
		col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2]
		ab[v * 3] = 1; ab[v * 3 + 1] = h; ab[v * 3 + 2] = r1 // class 1 (residential), height, seed
		tb[v] = curBase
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
	// hipped or gabled roof over the footprint's bounding rectangle (no overhang: GBA outlines are roof edges)
	const roofOver = ({ box, rise, eave, hip }, tin, gableC, h, r1) => {
		const { cx, cz, ux, uz, vx, vz, hl, hs } = box
		const at = (a, b, y) => [cx + ux * a + vx * b, y, cz + uz * a + vz * b]
		const c = [at(-hl, -hs, eave), at(hl, -hs, eave), at(hl, hs, eave), at(-hl, hs, eave)]
		const rl = hip ? Math.max(hl - hs, 0) : hl
		const r0 = at(-rl, 0, eave + rise), r1p = at(rl, 0, eave + rise)
		const face = (pts, colour, flatN) => {
			const [a, b, d] = pts
			let nx, ny, nz
			if (flatN) [nx, ny, nz] = flatN
			else {
				const ux_ = b[0] - a[0], uy = b[1] - a[1], uz_ = b[2] - a[2], wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2]
				nx = uy * wz - uz_ * wy; ny = uz_ * wx - ux_ * wz; nz = ux_ * wy - uy * wx
				const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l
				if (ny < 0) { nx = -nx; ny = -ny; nz = -nz }
			}
			const s = v
			for (const p of pts) put(p[0], p[1], p[2], nx, nz, colour, h, r1, ny)
			tri(s, s + 1, s + 2, nx, ny, nz)
			if (pts.length === 4) tri(s, s + 2, s + 3, nx, ny, nz)
		}
		face([c[0], c[1], r1p, r0], tin)
		face([c[2], c[3], r0, r1p], tin)
		if (hip) { face([c[1], c[2], r1p], tin); face([c[3], c[0], r0], tin) }
		else { face([c[1], c[2], r1p], gableC, [ux, 0, uz]); face([c[3], c[0], r0], gableC, [-ux, 0, -uz]) }
	}
	const c8 = (c, s = 1) => [Math.min(255, c.r * s * 255) | 0, Math.min(255, c.g * s * 255) | 0, Math.min(255, c.b * s * 255) | 0]
	const b = { h: 0, k: 1 }
	for (let bi = 0; bi < N; bi++) {
		const s0 = start[bi], n = start[bi + 1] - s0, h = H[bi]
		curBase = g.base ? g.base[bi] : 0
		const X = i => xz[(s0 + i) * 2], Z = i => xz[(s0 + i) * 2 + 1]
		let A = 0 // signed area in the x/z plane: sign tells which side of each edge is outside
		for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += X(i) * Z(j) - X(j) * Z(i) }
		const sg = A > 0 ? 1 : -1
		const r1 = fract(Math.sin((bi + 7) * 12.9898) * 43758.5453), r2 = fract(Math.sin((bi + 7) * 78.2330) * 24634.6345)
		b.h = h
		const wall = wallColour(b, r1, r2), roof = c8(roofColour(b, r1, r2))
		const lo = c8(wall, 0.55), hi = c8(wall, 1) // same street-level darkening as the OSM buildings
		// pitched tin roof on most near-rectangular one-storey houses: eaves drop so the ridge keeps the
		// measured (satellite) height
		let pitch = null
		const r3 = fract(Math.sin((bi + 7) * 39.3468) * 11057.2117)
		if (tinColour && r3 < (h < 8 ? 0.7 : 0.25) && h < 20) {
			const P = []; for (let i = 0; i < n; i++) P.push([X(i), Z(i)])
			const box = orientedBox(P)
			if (box && box.hs > 2 && box.hl < 40 && Math.abs(A) / 2 / box.area > 0.86) {
				const rise = Math.min(box.hs * 0.55, 3, h * 0.35)
				pitch = { box, rise, eave: h - rise, hip: r3 < 0.4 }
			}
		}
		const hw = pitch ? pitch.eave : h
		if (far) {
			const base = v, y = pitch ? h - pitch.rise / 2 : h, c = pitch ? c8(tinColour(r1, r2)) : roof
			const wm = c8(wall, 0.62), size = Math.sqrt(Math.abs(A) / 2) // walls: street-level darkening and the side in shade
			for (let i = 0; i < n; i++) {
				const p = (i + n - 1) % n, q = (i + 1) % n
				let nx = (Z(q) - Z(p)) * sg, nz = -(X(q) - X(p)) * sg; const l = Math.hypot(nx, nz) || 1
				const k = put(X(i), y, Z(i), 0, 0, c, h, r1)
				aw.set(wm, k * 3); ac[k * 2] = Math.round(nx / l * 127); ac[k * 2 + 1] = Math.round(nz / l * 127); as[k] = size
			}
			const tris = earcut(xz.subarray(s0 * 2, (s0 + n) * 2))
			for (let i = 0; i < tris.length; i += 3) tri(base + tris[i], base + tris[i + 1], base + tris[i + 2], 0, 1, 0)
			continue
		}
		for (let i = 0; i < n; i++) {
			const j = (i + 1) % n, x0 = X(i), z0 = Z(i), x1 = X(j), z1 = Z(j)
			let nx = (z1 - z0) * sg, nz = -(x1 - x0) * sg
			const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L
			const s = put(x0, 0, z0, nx, nz, lo, h, r1); put(x1, 0, z1, nx, nz, lo, h, r1)
			put(x1, hw, z1, nx, nz, hi, h, r1); put(x0, hw, z0, nx, nz, hi, h, r1)
			tri(s, s + 1, s + 2, nx, 0, nz); tri(s, s + 2, s + 3, nx, 0, nz)
		}
		if (pitch) { roofOver(pitch, c8(tinColour(r1, r2)), hi, h, r1); continue }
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
	geo.setAttribute('aTBase', new THREE.BufferAttribute(tb.subarray(0, v), 1))
	if (far) {
		geo.setAttribute('aW', new THREE.BufferAttribute(aw.subarray(0, v * 3), 3, true))
		geo.setAttribute('aC', new THREE.BufferAttribute(ac.subarray(0, v * 2), 2, true))
		geo.setAttribute('aS', new THREE.BufferAttribute(as.subarray(0, v), 1))
	}
	geo.setIndex(new THREE.BufferAttribute(idx.subarray(0, t), 1))
	geo.computeBoundingSphere()
	// ~4.5M vertices: drop the CPU copies once they are on the GPU (nothing raycasts or edits this mesh)
	for (const a of [...Object.values(geo.attributes), geo.index]) a.onUpload(function () { this.array = null })
	return geo
}

// The far houses' material: each roof stands in for the whole house. Its corners on the camera's side
// drop to the ground, so the roof covers the house's silhouette (top and the walls facing the viewer),
// coloured roof-to-wall by how much of that silhouette the walls take at this viewing angle; at night
// a scatter of lit windows in the walls' share, at the density the near houses show.
export function gbaFarMaterial(params, uNight) {
	const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, ...params })
	mat.onBeforeCompile = sh => {
		sh.uniforms.uNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', `#include <common>
attribute vec3 aB; attribute vec3 aW; attribute vec2 aC; attribute float aS;
varying vec3 vW; varying float vK; varying vec3 vWPos; varying float vSeed;`)
			.replace('#include <begin_vertex>', `#include <begin_vertex>
{
	vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
	vec3 toCam = cameraPosition - wp;
	if (dot(aC, toCam.xz) > 0.0) transformed.y = 0.0; // the near side: down to the ground
	vec3 vd = normalize(toCam);
	float sinE = max(vd.y, 0.02), cosE = sqrt(1.0 - sinE * sinE);
	float walls = 1.27 * aS * aB.y * cosE, roof = aS * aS * sinE; // screen share of two walls vs the roof
	vK = 0.8 * walls / (walls + roof);
	vW = aW; vSeed = aB.z;
	vWPos = wp;
}`)
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', `#include <common>
uniform float uNight; varying vec3 vW; varying float vK; varying vec3 vWPos; varying float vSeed;`)
			.replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vW, vK);`)
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
	vec2 cell = floor(vWPos.xz / 3.4 + vWPos.y / 2.8);
	float rr = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
	float awake = step(0.22, fract(vSeed * 7.31 + 0.13));
	float lit = step(1.0 - 0.07 * vK, fract(rr * 91.7)) * awake;
	vec3 lampC = fract(rr * 13.7) < 0.12 ? vec3(0.75, 0.85, 1.0) : vec3(1.0, 0.74, 0.42);
	totalEmissiveRadiance += lit * lampC * uNight * (0.7 + 1.1 * rr);
}`)
	}
	return mat
}
