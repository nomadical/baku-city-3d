// Topography: the city's ground rises from the bay to the upland (data/terrain.png, built by
// scripts/build_terrain.mjs from SRTM). Everything is still built on a flat y = 0 plane; the heights are
// added in the vertex shader by patching three.js' shared chunks, so every built-in material follows:
//  - default: each vertex is lifted by the ground under it (streets, parks, water, route lines drape)
//  - instanced meshes: the whole instance by the ground under its origin (trees, lamps, buses stay upright)
//  - TERRAIN_BASE: by a per-vertex attribute aTBase (buildings stand level on the lowest point of their footprint)
//  - TERRAIN_OFF: not at all (the sea, objects placed on the CPU with ground() already added)
// ground(x, z) on the CPU is the same bilinear lookup as the shader's, for cameras, labels and picking.
import * as THREE from 'three'

const GLSL_COMMON = `
uniform highp sampler2D uTerrain;
uniform vec4 uTerrainGrid; // x0, z0, 1 / step, on
float terrainH(vec2 p) {
	if (uTerrainGrid.w < 0.5) return 0.0;
	ivec2 sz = textureSize(uTerrain, 0);
	vec2 f = (p - uTerrainGrid.xy) * uTerrainGrid.z;
	if (f.x < 0.0 || f.y < 0.0 || f.x > float(sz.x - 1) || f.y > float(sz.y - 1)) return 0.0;
	ivec2 i = min(ivec2(floor(f)), sz - 2);
	vec2 a = f - vec2(i);
	float h00 = texelFetch(uTerrain, i, 0).r, h10 = texelFetch(uTerrain, i + ivec2(1, 0), 0).r;
	float h01 = texelFetch(uTerrain, i + ivec2(0, 1), 0).r, h11 = texelFetch(uTerrain, i + ivec2(1, 1), 0).r;
	return mix(mix(h00, h10, a.x), mix(h01, h11, a.x), a.y);
}
vec3 terrainN(vec2 p) {
	float e = 12.0;
	float hx = terrainH(p + vec2(e, 0.0)) - terrainH(p - vec2(e, 0.0));
	float hz = terrainH(p + vec2(0.0, e)) - terrainH(p - vec2(0.0, e));
	return normalize(vec3(-hx, 2.0 * e, -hz));
}
`
// vertex-only: logdepthbuf_pars_vertex is in every built-in vertex shader that projects
const GLSL_VERTEX = `
#ifdef TERRAIN_BASE
attribute float aTBase;
#endif
float terrainDy(vec3 wp) {
#if defined(TERRAIN_OFF)
	return 0.0;
#elif defined(TERRAIN_BASE)
	return aTBase;
#elif defined(USE_INSTANCING)
	return terrainH((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz);
#else
	return terrainH(wp.xz);
#endif
}
`
const PROJECT = `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelMatrix * mvPosition;
mvPosition.y += terrainDy( mvPosition.xyz );
mvPosition = viewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`
// draped surfaces facing up take the ground's normal, so slopes catch the sun
const NORMAL = `
#if !defined(TERRAIN_OFF) && !defined(TERRAIN_BASE) && !defined(USE_INSTANCING)
if (uTerrainGrid.w > 0.5) {
	vec3 tWn = (vec4(transformedNormal, 0.0) * viewMatrix).xyz;
	float tL = length(tWn);
	if (abs(tWn.y) > 0.9 * tL) transformedNormal = (viewMatrix * vec4(terrainN((modelMatrix * vec4(position, 1.0)).xz) * sign(tWn.y) * tL, 0.0)).xyz;
}
#endif`

export async function loadTerrain(url = './data/terrain') {
	let meta = null, H = null
	if (url) try {
		meta = await fetch(url + '.json').then(r => r.json())
		const blob = await fetch(url + '.png').then(r => r.blob())
		const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
		const cv = new OffscreenCanvas(bmp.width, bmp.height), cx = cv.getContext('2d', { willReadFrequently: true })
		cx.drawImage(bmp, 0, 0)
		const px = cx.getImageData(0, 0, bmp.width, bmp.height).data
		H = new Float32Array(meta.w * meta.h)
		for (let k = 0; k < H.length; k++) H[k] = (px[k * 4] * 256 + px[k * 4 + 1]) * meta.unit
	} catch (e) { console.warn('terrain: flat', e); meta = null }
	const on = !!meta
	const W = on ? meta.w : 2, Hh = on ? meta.h : 2, step = on ? meta.step : 1, x0 = on ? meta.x0 : 0, z0 = on ? meta.z0 : 0
	const data = on ? H : new Float32Array(4)
	const tex = new THREE.DataTexture(data, W, Hh, THREE.RedFormat, THREE.FloatType)
	tex.minFilter = tex.magFilter = THREE.NearestFilter
	tex.needsUpdate = true
	function ground(x, z) {
		if (!on) return 0
		const fx = (x - x0) / step, fz = (z - z0) / step
		if (!(fx >= 0 && fz >= 0 && fx <= W - 1 && fz <= Hh - 1)) return 0
		const i = Math.min(Math.floor(fx), W - 2), j = Math.min(Math.floor(fz), Hh - 2), a = fx - i, b = fz - j, k = j * W + i
		return (data[k] * (1 - a) + data[k + 1] * a) * (1 - b) + (data[k + W] * (1 - a) + data[k + W + 1] * a) * b
	}
	const uniforms = { uTerrain: { value: tex }, uTerrainGrid: { value: new THREE.Vector4(x0, z0, 1 / step, on ? 1 : 0) } }
	return { on, ground, uniforms, tex, grid: { x0, z0, step, w: W, h: Hh } }
}

// patch the shared chunks and hand the terrain uniforms to every built-in shader (call before the first render)
export function installTerrain(t) {
	const C = THREE.ShaderChunk
	C.common += GLSL_COMMON
	C.logdepthbuf_pars_vertex += GLSL_VERTEX
	C.project_vertex = PROJECT
	C.worldpos_vertex = C.worldpos_vertex.replace('worldPosition = modelMatrix * worldPosition;', 'worldPosition = modelMatrix * worldPosition;\n\tworldPosition.y += terrainDy( worldPosition.xyz );')
	C.defaultnormal_vertex += NORMAL
	for (const lib of Object.values(THREE.ShaderLib)) Object.assign(lib.uniforms, t.uniforms)
}
// a custom ShaderMaterial that includes <common> gets the lookup; give it the uniforms with this
export const terrainUniforms = t => t.uniforms

// how a material's vertices follow the ground: 'off' or 'base' (needs aTBase on the geometry); shadow
// casters get a depth material with the same mode, or their shadows would drape
export function terrainMode(obj, mode) {
	const def = mode === 'off' ? 'TERRAIN_OFF' : 'TERRAIN_BASE'
	obj.traverse(o => {
		if (!o.material) return
		for (const m of Array.isArray(o.material) ? o.material : [o.material]) { m.defines = { ...m.defines, [def]: '' }; m.needsUpdate = true }
		if (o.isMesh) {
			o.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
			o.customDepthMaterial.defines = { [def]: '' }
			o.customDistanceMaterial = new THREE.MeshDistanceMaterial()
			o.customDistanceMaterial.defines = { [def]: '' }
		}
	})
}

// lowest ground under a ring of [x, z] points (and its centre)
export function baseOf(ground, P) {
	let m = Infinity, cx = 0, cz = 0
	for (const [x, z] of P) { m = Math.min(m, ground(x, z)); cx += x / P.length; cz += z / P.length }
	return Math.min(m, ground(cx, cz))
}

// footprints in a coarse grid: for any point, the base of the footprint it stands on (within tol metres)
export class FootprintIndex {
	constructor(cell = 60) { this.cell = cell; this.map = new Map(); this.items = [] }
	add(P, base) {
		let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
		for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
		const it = { P, base, x0, x1, z0, z1 }, c = this.cell
		this.items.push(it)
		for (let i = Math.floor((x0 - 6) / c); i <= Math.floor((x1 + 6) / c); i++) for (let j = Math.floor((z0 - 6) / c); j <= Math.floor((z1 + 6) / c); j++) {
			const k = i * 100003 + j
			if (!this.map.has(k)) this.map.set(k, [])
			this.map.get(k).push(it)
		}
	}
	at(x, z, tol = 1.5) {
		const list = this.map.get(Math.floor(x / this.cell) * 100003 + Math.floor(z / this.cell))
		if (!list) return null
		let best = null, bd = tol
		for (const it of list) {
			if (x < it.x0 - tol || x > it.x1 + tol || z < it.z0 - tol || z > it.z1 + tol) continue
			const P = it.P
			let c = false, d = Infinity
			for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
				const [xi, zi] = P[i], [xj, zj] = P[j]
				if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c
				const dx = xj - xi, dz = zj - zi, t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / (dx * dx + dz * dz || 1)))
				d = Math.min(d, Math.hypot(xi + dx * t - x, zi + dz * t - z))
			}
			if (c) return it.base
			if (d < bd) { bd = d; best = it.base }
		}
		return best
	}
}

// per-vertex bases for a merged mesh of objects on building footprints (mosques, sights...): a vertex on
// a footprint takes that footprint's base, any other the ground under it; the mesh is switched to 'base'
export function baseFromFootprints(obj, ground, index, tol = 4) {
	obj.updateMatrixWorld(true)
	const v = new THREE.Vector3()
	obj.traverse(o => {
		if (!o.isMesh || o.isInstancedMesh || !o.geometry.attributes.position) return
		const pos = o.geometry.attributes.position, a = new Float32Array(pos.count)
		for (let i = 0; i < pos.count; i++) {
			v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld)
			const b = index.at(v.x, v.z, tol)
			a[i] = b === null ? ground(v.x, v.z) : b
		}
		o.geometry.setAttribute('aTBase', new THREE.BufferAttribute(a, 1))
		terrainMode(o, 'base')
	})
}
// one base for a whole object (a landmark model): lowest ground under its ring, as aTBase
export function baseConstant(obj, base) {
	obj.traverse(o => {
		if (!(o.isMesh || o.isPoints || o.isLine) || !o.geometry.attributes.position) return
		if (o.isInstancedMesh) { o.position.y += base; terrainMode(o, 'off'); return }
		o.geometry.setAttribute('aTBase', new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count).fill(base), 1))
		terrainMode(o, 'base')
	})
}

// split triangles (and line segments) of draped geometry where a straight edge would leave the curved
// ground by more than tol metres: centimetre-thin layers (roads over pavements over the ground) then
// keep their order on slopes. Attributes are interpolated linearly, as the rasteriser would.
// A per-cell curvature bound (k) skips the exact test on the flat bulk of the city.
export function drapeFine(obj, t, tol = 0.02, minLen = 2) {
	if (!t.on) return
	const k = t.curv || (t.curv = curvature(t))
	obj.updateMatrixWorld(true)
	obj.traverse(o => {
		if (o.isInstancedMesh || !(o.isMesh || o.isLineSegments) || !o.geometry.attributes.position) return
		const m = o.material && !Array.isArray(o.material) ? o.material : null
		if (m && m.defines && (m.defines.TERRAIN_OFF !== undefined || m.defines.TERRAIN_BASE !== undefined)) return
		if (o.geometry.groups.length > 1) return
		const g = tessellate(o.geometry, o.matrixWorld, t, k, tol, minLen, o.isLineSegments)
		if (g) o.geometry = g
	})
}
// max |second difference| / step^2 around each sample (a bound on the bilinear surface's curvature)
function curvature(t) {
	const { w, h, step } = t.grid, H = t.uniforms.uTerrain.value.image.data, K = new Float32Array(w * h)
	const c = new Float32Array(w * h)
	for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
		const q = j * w + i
		c[q] = Math.max(Math.abs(H[q - 1] + H[q + 1] - 2 * H[q]), Math.abs(H[q - w] + H[q + w] - 2 * H[q]), Math.abs(H[q - w - 1] + H[q + w + 1] - H[q - w + 1] - H[q + w - 1]) / 2) / (step * step)
	}
	for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
		let m = 0
		for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const jj = j + dj, ii = i + di; if (jj >= 0 && ii >= 0 && jj < h && ii < w) m = Math.max(m, c[jj * w + ii]) }
		K[j * w + i] = m * 1.5
	}
	return K
}
function tessellate(geo, mw, t, K, tol, minLen, lines) {
	const ground = t.ground, { x0, z0, step, w, h } = t.grid
	const kAt = (x, z) => { const i = Math.round((x - x0) / step), j = Math.round((z - z0) / step); return i < 0 || j < 0 || i >= w || j >= h ? 0 : K[j * w + i] }
	const names = Object.keys(geo.attributes)
	if (names.some(n => geo.attributes[n].isInterleavedBufferAttribute)) return null
	const pos = geo.attributes.position.array, n0 = geo.attributes.position.count
	const e = mw.elements
	const X = i => e[0] * pos[i * 3] + e[4] * pos[i * 3 + 1] + e[8] * pos[i * 3 + 2] + e[12]
	const Z = i => e[2] * pos[i * 3] + e[6] * pos[i * 3 + 1] + e[10] * pos[i * 3 + 2] + e[14]
	// edge length if it must be split, else 0 (positions of new vertices are read from the grown arrays)
	let P = pos
	const XP = i => e[0] * P[i * 3] + e[4] * P[i * 3 + 1] + e[8] * P[i * 3 + 2] + e[12]
	const ZP = i => e[2] * P[i * 3] + e[6] * P[i * 3 + 1] + e[10] * P[i * 3 + 2] + e[14]
	const need = (a, b) => {
		const ax = XP(a), az = ZP(a), bx = XP(b), bz = ZP(b), L2 = (bx - ax) ** 2 + (bz - az) ** 2
		if (L2 < minLen * minLen) return 0
		const mx = (ax + bx) / 2, mz = (az + bz) / 2
		if (L2 / 8 * Math.max(kAt(ax, az), kAt(mx, mz), kAt(bx, bz)) <= tol && L2 < 4 * step * step) return 0
		return Math.abs(ground(mx, mz) - (ground(ax, az) + ground(bx, bz)) / 2) > tol ? Math.sqrt(L2) : 0
	}
	// quick pass: anything to split at all?
	const src = geo.index ? geo.index.array : null, ni = src ? src.length : n0
	const I = q => src ? src[q] : q
	let any = false
	const per = lines ? 2 : 3
	for (let q = 0; q + per - 1 < ni && !any; q += per) {
		if (need(I(q), I(q + 1))) any = true
		else if (!lines && (need(I(q + 1), I(q + 2)) || need(I(q + 2), I(q)))) any = true
	}
	if (!any) return null
	// growable copies of every attribute
	let cap = Math.ceil(n0 * 1.25) + 64, count = n0
	const attrs = names.map(n => { const A = geo.attributes[n]; const arr = new A.array.constructor(cap * A.itemSize); arr.set(A.array.subarray(0, n0 * A.itemSize)); return { n, A, s: A.itemSize, arr } })
	const pa = attrs.find(a => a.n === 'position')
	P = pa.arr
	const grow = () => {
		cap = Math.ceil(cap * 1.5)
		for (const a of attrs) { const arr = new a.arr.constructor(cap * a.s); arr.set(a.arr); a.arr = arr }
		P = pa.arr
	}
	const mids = new Map()
	const mid = (a, b) => {
		const key = a < b ? a * 67108864 + b : b * 67108864 + a
		let m = mids.get(key)
		if (m !== undefined) return m
		if (count >= cap) grow()
		m = count++
		for (const at of attrs) { const s = at.s, d = at.arr; for (let c = 0; c < s; c++) d[m * s + c] = (d[a * s + c] + d[b * s + c]) / 2 }
		mids.set(key, m)
		return m
	}
	let out = new Uint32Array(Math.ceil(ni * 1.3) + 64), no = 0
	const push = (...v) => { if (no + v.length > out.length) { const o2 = new Uint32Array(out.length * 2); o2.set(out); out = o2 } for (const x of v) out[no++] = x }
	const stack = []
	for (let q = 0; q + per - 1 < ni; q += per) {
		if (lines) {
			stack.push(I(q), I(q + 1), 0)
			while (stack.length) {
				const d = stack.pop(), b = stack.pop(), a = stack.pop()
				if (d < 10 && need(a, b)) { const m = mid(a, b); stack.push(a, m, d + 1, m, b, d + 1) } else push(a, b)
			}
		} else {
			stack.push(I(q), I(q + 1), I(q + 2), 0)
			while (stack.length) {
				const d = stack.pop(), c = stack.pop(), b = stack.pop(), a = stack.pop()
				if (d >= 12) { push(a, b, c); continue }
				const la = need(a, b), lb = need(b, c), lc = need(c, a)
				if (!la && !lb && !lc) { push(a, b, c); continue }
				if (la >= lb && la >= lc) { const m = mid(a, b); stack.push(a, m, c, d + 1, m, b, c, d + 1) }
				else if (lb >= lc) { const m = mid(b, c); stack.push(a, b, m, d + 1, a, m, c, d + 1) }
				else { const m = mid(c, a); stack.push(a, b, m, d + 1, m, b, c, d + 1) }
			}
		}
	}
	const g = new THREE.BufferGeometry()
	for (const a of attrs) g.setAttribute(a.n, new THREE.BufferAttribute(a.arr.slice(0, count * a.s), a.s, a.A.normalized))
	g.setIndex(new THREE.BufferAttribute(count > 65535 ? out.slice(0, no) : Uint16Array.from(out.subarray(0, no)), 1))
	g.userData = geo.userData
	return g
}

// frustum culling uses bounds from the flat geometry: lift each bounding sphere onto the ground
export function liftBounds(scene, ground) {
	const c = new THREE.Vector3(), done = new WeakSet()
	scene.traverse(o => {
		if (!o.geometry || !(o.isMesh || o.isPoints || o.isLine) || o.userData.noLift) return
		const m = o.material && !Array.isArray(o.material) ? o.material : null
		if (m && m.defines && m.defines.TERRAIN_OFF !== undefined) return
		if (o.isInstancedMesh) { if (o.instanceMatrix.usage === THREE.DynamicDrawUsage || !o.count) return; o.computeBoundingSphere(); const s = o.boundingSphere; if (s) { c.copy(s.center).applyMatrix4(o.matrixWorld); s.center.y += ground(c.x, c.z); s.radius += 60 } return }
		const g = o.geometry
		if (done.has(g)) return
		done.add(g)
		if (!g.boundingSphere) g.computeBoundingSphere()
		const s = g.boundingSphere
		if (!s || !isFinite(s.radius)) return
		c.copy(s.center).applyMatrix4(o.matrixWorld)
		s.center.y += ground(c.x, c.z)
		s.radius += Math.min(200, s.radius * 0.5 + 20)
	})
}
