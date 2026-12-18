// Downloaded models (glTF binary, meshopt-compressed, WebP textures; see README credits). A model that fails
// to load leaves its holder empty and the scene runs on without it.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
export const loadGLB = url => new Promise(res => loader.load(String(url), g => res(fixNormals(g.scene)), undefined, e => { console.warn('model failed', String(url), e); res(null) }))

// lit materials normalise the normal: a zero one (degenerate faces the simplifier left, or a part exported
// without normals) shades to NaN, and at night bloom smears a single NaN pixel into a black block over the
// screen. Parts without normals get computed ones; zero or broken normals point up.
function fixNormals(root) {
	root.traverse(o => {
		if (!o.isMesh || !o.geometry) return
		const g = o.geometry, N = g.attributes.normal
		if (!N) { g.computeVertexNormals(); return }
		let out = null
		for (let i = 0; i < N.count; i++) {
			const x = N.getX(i), y = N.getY(i), z = N.getZ(i), l = Math.hypot(x, y, z)
			if (Number.isFinite(l) && l > 1e-4) { if (out) out.setXYZ(i, x / l, y / l, z / l); continue }
			if (!out) { out = new THREE.BufferAttribute(new Float32Array(N.count * 3), 3); for (let j = 0; j < i; j++) out.setXYZ(j, N.getX(j), N.getY(j), N.getZ(j)) }
			out.setXYZ(i, 0, 1, 0)
		}
		if (out) g.setAttribute('normal', out)
	})
	return root
}

// by day a model's own colours are lifted a little (emissive = its texture or colour, so the lift keeps the
// hue, where the sky's reflection would bleach it): the hemisphere and ambient light alone leave a
// photo-textured model darker than the city's facades. Off at night. setModelDay(0..1) from the frame loop.
const LIFT = 0.3, lifted = new Set()
let dayNow = 1
export function setModelDay(day) {
	if (Math.abs(day - dayNow) < 0.01) return
	dayNow = day
	for (const m of lifted) m.emissiveIntensity = LIFT * day
}

// transparent and double-sided materials drawn in one pass: otherwise three.js draws such a material twice a
// frame, back faces then front, flipping its side and so marking it changed (a program lookup each time).
// Glass, water and trails are thin enough that the faces' order within one mesh doesn't show.
export function singlePass(obj) {
	obj.traverse(o => {
		if (o.material) for (const m of [].concat(o.material)) if (m.transparent && m.side === THREE.DoubleSide) m.forceSinglePass = true
	})
	return obj
}

// opaque, shadow-casting, sky reflection damped: Sketchfab exports often mark whole materials as blended, which sorts badly in a city
export function solidify(obj) {
	obj.traverse(o => {
		if (!o.isMesh) return
		o.castShadow = o.receiveShadow = true
		for (const m of [].concat(o.material)) {
			if (m.transparent && (m.opacity ?? 1) > 0.95) { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true }
			if (m.emissive && m.emissive.getHex() === 0 && !m.emissiveMap) {
				if (m.map) { m.emissiveMap = m.map; m.emissive.setRGB(1, 1, 1) } else m.emissive.copy(m.color)
				m.emissiveIntensity = LIFT * dayNow; lifted.add(m); m.needsUpdate = true
			}
			// the sky's reflection is bright enough to bleach a photo-textured model at a few per cent (0.06 already
			// washes the Carpet Museum's gold out under an overcast sky): a trace of it, for the glass
			m.envMapIntensity = 0.03
		}
	})
	return obj
}

// a restyled model (scripts/restyle_warehouse.mjs: flat colours, no photos) lit as the city's own buildings are
// (index.html buildingMat): no daytime lift, which on a flat colour only washes the shaded sides out, the same
// faint emissive, roughness and share of the sky. Glass (the model's `glass` list) is set afterwards.
// With uNight its windows light up at night: the restyle marks a window's pixels with alpha 0.8 (WIN_A), read
// back here from the shaded colour's alpha (texture or texture array alike), each window cell (2.6 x 3.2 m of
// world space) on or off, in the city's lamp colours (index.html buildingMat).
export function cityLike(obj, uNight = null) {
	obj.traverse(o => {
		if (!o.isMesh) return
		for (const m of [].concat(o.material)) {
			if (m.userData.city) continue
			lifted.delete(m)
			if (m.emissive) { m.emissive.setHex(0x0b1018); m.emissiveMap = null; m.emissiveIntensity = 0.3 }
			Object.assign(m, { roughness: 0.86, metalness: 0.05, envMapIntensity: 0.35 })
			m.userData.city = true
			if (uNight) nightWindows(m, uNight) // plain colours too (alpha 1: no windows), so they join the textured parts in one texture array
			m.needsUpdate = true
		}
	})
	return obj
}
function nightWindows(m, uNight) {
	const prev = m.onBeforeCompile
	m.onBeforeCompile = (sh, r) => {
		prev?.call(m, sh, r)
		sh.uniforms.uCwNight = uNight
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vCwP;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCwP = (modelMatrix * vec4(transformed, 1.0)).xyz;')
		sh.fragmentShader = sh.fragmentShader
			.replace('#include <common>', '#include <common>\nuniform float uCwNight; varying vec3 vCwP; float cwWin;\nfloat cwHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }')
			// the texture's alpha, from the shaded colour (the map or a texture array multiplied it in)
			.replace('#include <map_fragment>', '#include <map_fragment>\n{ float a = diffuseColor.a / max(opacity, 1e-3); cwWin = smoothstep(0.97, 0.86, a) * step(0.7, a); }')
			.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
			{
				float rr = cwHash(floor(vCwP / vec3(2.6, 3.2, 2.6)));
				vec3 lampC = fract(rr * 13.7) < 0.12 ? vec3(0.75, 0.85, 1.0) : vec3(1.0, 0.74, 0.42);
				totalEmissiveRadiance += cwWin * step(0.45, rr) * lampC * uCwNight * (0.7 + 1.1 * rr);
			}`)
	}
	const prevKey = m.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey ? '' : m.customProgramCacheKey()
	m.customProgramCacheKey = () => prevKey + '|citywin'
}

// world placement of a model: its own point `pivot` ([x, z], model units) goes to (x, z); its own direction
// `front` ([x, z]) turns to the compass bearing `bearing`; uniform `scale`. Base at y = 0 of the holder.
export function placeModel(holder, model, { pivot = [0, 0], front = [0, 1], bearing = 0, scale = 1 }) {
	const box = new THREE.Box3().setFromObject(model)
	model.position.set(-pivot[0], -box.min.y, -pivot[1])
	const turn = new THREE.Group()
	const b = bearing * Math.PI / 180
	turn.rotation.y = Math.atan2(Math.sin(b), -Math.cos(b)) - Math.atan2(front[0], front[1])
	turn.scale.setScalar(scale)
	turn.add(model)
	holder.add(turn)
	return turn
}

// one mesh per material: a downloaded model comes as hundreds or thousands of parts (one per SketchUp face
// group), each its own draw call, in the main view and again in the shadow map. Parts sharing a material (and
// the same attributes) are baked into the model's own space and joined; instanced, skinned, morphing and
// multi-material parts stay as they are. Run after anything that works on the parts (lit windows, the Flame
// Towers' show): those patch materials and add per-vertex attributes, which the join keeps.
export function mergeByMaterial(root) {
	root.updateMatrixWorld(true)
	const inv = root.matrixWorld.clone().invert(), groups = new Map(), kept = new Set()
	root.traverse(o => {
		if (!o.isMesh) return
		const g = o.geometry
		if (o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || Object.keys(g.morphAttributes).length || !g.attributes.position) { kept.add(g); return }
		const names = Object.keys(g.attributes).sort()
		const key = o.material.uuid + '|' + names.map(n => n + g.attributes[n].itemSize).join(',')
		let e = groups.get(key)
		if (!e) groups.set(key, e = { material: o.material, cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder, parts: [] })
		e.parts.push([o, new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)])
	})
	const used = new Set()
	for (const e of groups.values()) {
		if (e.parts.length < 2) { for (const [o] of e.parts) kept.add(o.geometry); continue }
		const geos = e.parts.map(([o, M]) => bake(o.geometry, M))
		const merged = mergeGeometries(geos, false)
		if (!merged) { for (const [o] of e.parts) kept.add(o.geometry); continue } // attributes would not join: leave them
		for (const [o] of e.parts) { used.add(o.geometry); o.parent.remove(o) }
		const m = new THREE.Mesh(merged, e.material)
		m.castShadow = e.cast; m.receiveShadow = e.receive; m.renderOrder = e.order
		root.add(m)
	}
	for (const g of used) if (!kept.has(g)) g.dispose()
	return root
}

// a part's geometry in float attributes (meshopt leaves them quantised, which a transform would overflow),
// indexed, moved by M; a mirrored M turns its triangles back round
function bake(g, M) {
	const out = new THREE.BufferGeometry()
	for (const [name, a] of Object.entries(g.attributes)) {
		const n = a.count, k = a.itemSize, f = new Float32Array(n * k)
		const get = [a.getX, a.getY, a.getZ, a.getW] // interleaved attributes have no getComponent (three r160)
		for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) f[i * k + j] = get[j].call(a, i)
		out.setAttribute(name, new THREE.BufferAttribute(f, k))
	}
	const n = g.attributes.position.count
	let idx = g.index ? Uint32Array.from(g.index.array.subarray(0, g.index.count)) : Uint32Array.from({ length: n }, (_, i) => i)
	if (g.drawRange.count !== Infinity || g.drawRange.start) idx = idx.slice(g.drawRange.start, g.drawRange.start + Math.min(g.drawRange.count, idx.length))
	if (M.determinant() < 0) for (let i = 0; i + 2 < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t }
	out.setIndex(new THREE.BufferAttribute(idx, 1))
	out.applyMatrix4(M)
	return out
}

// one material per size of texture: after mergeByMaterial a model still draws once per material, and nearly
// every SketchUp material has a texture of its own (2,256 of the models' 2,585 meshes). Its textures go into
// texture arrays, one per size (64, 128, 256, 512 px; each scaled down to the size at or below its own, 512 at most), a layer each; its
// parts are joined per array, each vertex carrying its layer, its texture coordinates (with the texture's own
// offset and repeat baked in) and its material's colour. Plain colours join the 64 px array on a white
// layer. Materials the shader would not reproduce (other maps, vertex colours, transmission, clamped textures
// read outside their edge) stay as they are. The readback of the textures is spread over frames; the model
// shows as merged by material meanwhile. Resolves when the model has switched over.
const SIZES = [64, 128, 256, 512]
let renderer = null, pending = 0
export const setModelRenderer = r => { renderer = r } // to upload each array as soon as it is built
export const atlasPending = () => pending // models still being switched over
const OTHER_MAPS = ['normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'lightMap', 'alphaMap', 'displacementMap', 'clearcoatMap', 'transmissionMap', 'sheenColorMap', 'specularIntensityMap', 'specularColorMap', 'iridescenceMap', 'thicknessMap', 'anisotropyMap']
const KEEP_ATTRS = new Set(['position', 'normal', 'uv', 'uv1', 'uv2', 'tangent'])
let pixCanvas = null
function pixels(img, S) {
	if (!pixCanvas) { pixCanvas = new OffscreenCanvas(S, S); pixCanvas.ctx = pixCanvas.getContext('2d', { willReadFrequently: true }) }
	if (pixCanvas.width !== S) { pixCanvas.width = pixCanvas.height = S }
	const g = pixCanvas.ctx
	g.clearRect(0, 0, S, S); g.drawImage(img, 0, 0, S, S)
	return g.getImageData(0, 0, S, S).data
}
const imgOf = t => t && t.image && (t.image.width || t.image.videoWidth) ? t.image : null
function atlasable(o) {
	const m = o.material, g = o.geometry
	if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(m) || !m.isMeshStandardMaterial || m.vertexColors) return false
	if (Object.keys(g.morphAttributes).length || !g.attributes.position || !g.attributes.normal) return false
	if (Object.keys(g.attributes).some(n => !KEEP_ATTRS.has(n))) return false // a patch's own attributes
	if (OTHER_MAPS.some(k => m[k])) return false
	if (m.transmission > 0 || m.clearcoat > 0 || m.sheen > 0 || m.iridescence > 0) return false
	if (m.emissiveMap && m.emissiveMap !== m.map) return false
	if (!m.map) return true
	if (!imgOf(m.map) || m.map.channel !== 0 || !g.attributes.uv) return false
	if (m.map.wrapS !== THREE.RepeatWrapping || m.map.wrapT !== THREE.RepeatWrapping) {
		const uv = g.attributes.uv
		for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); if (u < -0.01 || u > 1.01 || v < -0.01 || v > 1.01) return false }
	}
	return true
}
const frame = () => new Promise(r => requestAnimationFrame(() => r()))

export async function atlasModel(root, opts) {
	pending++
	try { return await atlas(root, opts) } finally { pending-- }
}
async function atlas(root, { budget = 6 } = {}) {
	root.updateMatrixWorld(true)
	const inv = root.matrixWorld.clone().invert(), parts = []
	root.traverse(o => { if (atlasable(o)) parts.push(o) })
	if (parts.length < 2) return root
	// groups: everything the shader keeps per material, but the texture and the colour
	const groups = new Map()
	for (const o of parts) {
		const m = o.material, img = imgOf(m.map)
		const S = img ? SIZES.findLast(s => s <= Math.max(img.width, img.height)) ?? 64 : 64
		const key = [m.type, S, m.side, m.transparent, m.opacity.toFixed(2), m.alphaTest, m.depthWrite, m.metalness.toFixed(2), m.roughness.toFixed(2), m.envMapIntensity.toFixed(2),
			m.emissive.getHex() === 0 ? 0 : 1, lifted.has(m), m.polygonOffset, m.flatShading, m.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey ? '' : m.customProgramCacheKey(), o.castShadow, o.receiveShadow, o.renderOrder].join('|')
		let e = groups.get(key)
		if (!e) groups.set(key, e = { S, rep: m, rep3d: o, parts: [], layers: new Map() })
		e.parts.push(o)
		const t = img ? m.map : null
		if (!e.layers.has(t)) e.layers.set(t, e.layers.size)
	}
	const used = new Set(), oldMats = new Set()
	for (const e of groups.values()) {
		if (e.parts.length < 2) continue
		// the layers, read back a few at a time between frames
		const { S } = e, L = e.layers.size, data = new Uint8Array(S * S * 4 * L)
		let t0 = performance.now()
		for (const [t, i] of e.layers) {
			if (t) data.set(pixels(imgOf(t), S), i * S * S * 4)
			else data.fill(255, i * S * S * 4, (i + 1) * S * S * 4)
			if (performance.now() - t0 > budget) { await frame(); t0 = performance.now() }
		}
		const tex = new THREE.DataArrayTexture(data, S, S, L)
		Object.assign(tex, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
			magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4 })
		tex.needsUpdate = true
		tex.onUpdate = () => { tex.image.data = null } // uploaded: the GPU has it
		if (renderer) { renderer.initTexture(tex); await frame() } // now, not when first in view, so the pixels can go
		// the joined geometry: position, normal, colour (the material's), aAtlas (u, v, layer)
		const geos = [], uvm = new THREE.Matrix3()
		for (const o of e.parts) {
			const m = o.material, g = bake(o.geometry, new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)), n = g.attributes.position.count
			const out = new THREE.BufferGeometry()
			out.setAttribute('position', g.attributes.position); out.setAttribute('normal', g.attributes.normal); out.setIndex(g.index)
			const col = new Float32Array(n * 3), at = new Float32Array(n * 3), layer = e.layers.get(m.map && imgOf(m.map) ? m.map : null)
			const uv = g.attributes.uv
			if (m.map) { m.map.updateMatrix(); uvm.copy(m.map.matrix) }
			for (let i = 0; i < n; i++) {
				col[i * 3] = m.color.r; col[i * 3 + 1] = m.color.g; col[i * 3 + 2] = m.color.b
				if (m.map) { const u = uv.getX(i), v = uv.getY(i), E = uvm.elements; at[i * 3] = E[0] * u + E[3] * v + E[6]; at[i * 3 + 1] = E[1] * u + E[4] * v + E[7] } else { at[i * 3] = at[i * 3 + 1] = 0.5 }
				at[i * 3 + 2] = layer
			}
			out.setAttribute('color', new THREE.BufferAttribute(col, 3)); out.setAttribute('aAtlas', new THREE.BufferAttribute(at, 3))
			geos.push(out)
			g.dispose()
		}
		const merged = mergeGeometries(geos, false)
		if (!merged) { tex.dispose(); continue }
		// the material: the group's first one, its texture swapped for the array, its patches kept
		const r = e.rep, mat = r.clone()
		mat.map = null; mat.emissiveMap = null; mat.vertexColors = true; mat.color.setRGB(1, 1, 1)
		const lift = r.emissive.getHex() !== 0 && !r.userData.city // emissive per part (its texture and colour); a city-like model keeps its plain one
		if (lift) mat.emissive.setRGB(1, 1, 1)
		mat.defines = { ...r.defines }
		const prev = r.onBeforeCompile, prevKey = r.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey ? '' : r.customProgramCacheKey()
		mat.onBeforeCompile = (sh, rr) => {
			prev?.call(mat, sh, rr)
			sh.uniforms.uAtlas = { value: tex }
			sh.vertexShader = sh.vertexShader
				.replace('#include <common>', '#include <common>\nattribute vec3 aAtlas;\nvarying vec3 vAtlas;')
				.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAtlas = aAtlas;')
			sh.fragmentShader = sh.fragmentShader
				.replace('#include <common>', '#include <common>\nuniform highp sampler2DArray uAtlas;\nvarying vec3 vAtlas;\nvec4 atlasTexel;')
				.replace('#include <map_fragment>', 'atlasTexel = texture(uAtlas, vec3(vAtlas.xy, floor(vAtlas.z + 0.5)));\ndiffuseColor *= atlasTexel;')
				.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (lift ? 'totalEmissiveRadiance *= atlasTexel.rgb * vColor.rgb;' : ''))
		}
		mat.customProgramCacheKey = () => prevKey + '|atlas' + (lift ? '' : '0')
		if (lifted.has(r)) lifted.add(mat)
		const mesh = new THREE.Mesh(merged, mat)
		mesh.castShadow = e.rep3d.castShadow; mesh.receiveShadow = e.rep3d.receiveShadow; mesh.renderOrder = e.rep3d.renderOrder
		for (const o of e.parts) { used.add(o); oldMats.add(o.material) }
		root.add(mesh)
	}
	// the parts and their textures go
	for (const o of used) { o.parent.remove(o); o.geometry.dispose() }
	const still = new Set() // materials and textures parts left as they were still use
	root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) { still.add(m); for (const k of ['map', 'emissiveMap', ...OTHER_MAPS]) if (m[k]) still.add(m[k]) } })
	for (const m of oldMats) {
		if (still.has(m)) continue
		lifted.delete(m)
		for (const t of new Set([m.map, m.emissiveMap])) if (t && !still.has(t)) { t.dispose(); if (t.image?.close) t.image.close() }
		m.dispose()
	}
	return root
}
