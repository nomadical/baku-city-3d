// Topography: the city's ground rises from the bay to the upland (data/terrain.png, built by
// scripts/build_terrain.mjs from SRTM). Everything is still built on a flat y = 0 plane; the heights are
// added in the vertex shader by patching three.js' shared chunks, so every built-in material follows:
//  - default: each vertex is lifted by the ground under it (streets, parks, water, route lines drape)
//  - instanced meshes: the whole instance by the ground under its origin (trees, lamps, buses stay upright)
//  - TERRAIN_BASE: by a per-vertex attribute aTBase (buildings stand level on the lowest point of their footprint)
//  - TERRAIN_OFF: not at all (the sea, objects placed on the CPU with ground() already added)
// ground(x, z) on the CPU is the same bilinear lookup as the shader's, for cameras, labels and picking.
import * as THREE from 'three'
import { makeGround } from './groundSample.mjs?v=1'
import { curvature, tessellateArrays } from './drapeCore.mjs?v=1'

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
// vertex-only: logdepthbuf_pars_vertex is in every built-in vertex shader that projects; shaders without it
// (three's own PMREM ones in r187) skip the lift
const GLSL_VERTEX = `
#define TERRAIN_DY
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
#ifdef TERRAIN_DY
mvPosition.y += terrainDy( mvPosition.xyz );
#endif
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
		const blob = await fetch(url + '.png?v=2').then(r => r.blob())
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
	const grid = { x0, z0, step, w: W, h: Hh }
	const ground = makeGround(grid, data, on)
	const uniforms = { uTerrain: { value: tex }, uTerrainGrid: { value: new THREE.Vector4(x0, z0, 1 / step, on ? 1 : 0) } }
	return { on, ground, uniforms, tex, grid, data }
}

// patch the shared chunks and hand the terrain uniforms to every built-in shader (call before the first render)
export function installTerrain(t) {
	const C = THREE.ShaderChunk
	C.common += GLSL_COMMON
	C.logdepthbuf_pars_vertex += GLSL_VERTEX
	C.project_vertex = PROJECT
	C.worldpos_vertex = C.worldpos_vertex.replace('worldPosition = modelMatrix * worldPosition;', 'worldPosition = modelMatrix * worldPosition;\n#ifdef TERRAIN_DY\n\tworldPosition.y += terrainDy( worldPosition.xyz );\n#endif')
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
function tessellate(geo, mw, t, K, tol, minLen, lines) {
	const names = Object.keys(geo.attributes)
	if (names.some(n => geo.attributes[n].isInterleavedBufferAttribute)) return null
	const plain = { attributes: Object.fromEntries(names.map(n => { const A = geo.attributes[n]; return [n, { array: A.array.subarray(0, A.count * A.itemSize), itemSize: A.itemSize, normalized: A.normalized }] })), index: geo.index ? geo.index.array : null }
	const r = tessellateArrays(plain, mw.elements, t.ground, t.grid, K, tol, minLen, lines)
	if (!r) return null
	const g = new THREE.BufferGeometry()
	for (const n of names) { const A = r.attributes[n]; g.setAttribute(n, new THREE.BufferAttribute(A.array, A.itemSize, A.normalized)) }
	g.setIndex(new THREE.BufferAttribute(r.index, 1))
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
