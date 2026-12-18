// The boulevard crowd, every one of them Eyyub Yaqubov from the neck up: his head scan (cut at the neck, glasses
// lenses dropped, simplified harder than the regular's) on smooth bodies in four builds: man (trousers), woman
// (a dress, tights, long hair down the back), boy and girl (the same bodies with the head a third bigger, the
// instance scale makes them small). One primitive per build, all sharing one texture: the scan's, with a white
// swatch and a skin swatch painted into its unused corner. Attributes:
//   _PART the walk cycle's pivot (as in build_eyyub.mjs: 0 still, 1/2 thighs, 3/4 upper arms, 5/6 shins and
//         shoes, 7/8 forearms and hands)
//   _SLOT the colour (pedestrians.mjs: 1 top, 2 trousers or dress, 3 shoes, 4 hair, 5 tights, 8 the texture as
//         it is: the head and the hands); the clothes sample the white swatch and take the person's colours
//   _GAIN evens out the scan's baked light on the face (1 elsewhere)
// Figure units (the box figures' metres: hips 0.88, knees 0.47, shoulders 1.39, elbows 1.044; crown at 1.70),
// feet at 0, facing +z.
// Needs @gltf-transform/{core,extensions,functions}, meshoptimizer, sharp and three resolvable from this file
// (run a copy from a folder where they are installed). The source is the scan's GLB as Sketchfab serves it:
//   node build_crowd.mjs eyyub_yaqubovs_head.glb <repo>/data/models/crowd.glb
import { NodeIO, Document } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { meshopt } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import sharp from 'sharp'
import fs from 'fs'
const [inp, out] = process.argv.slice(2)
const TARGET = +(process.env.TRIS ?? 700)
const CUT = 0.02 // the scan's neck, where its collar is cut off (scan y; chin ~0.03, crown 0.25)
const HEAD_Y = 1.45 // the cut in figure units
await MeshoptEncoder.ready; await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const src = await io.read(inp), R = src.getRoot(), texs = R.listTextures()
const raw = async t => { const { data, info } = await sharp(t.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height } }
const T0 = await raw(texs[0]), T1 = await raw(texs[1])
const px = (T, u, v) => { const x = Math.min(T.w - 1, Math.max(0, Math.floor(u * T.w))), y = Math.min(T.h - 1, Math.max(0, Math.floor(v * T.h))), i = (y * T.w + x) * 4; return [T.data[i], T.data[i + 1], T.data[i + 2], T.data[i + 3]] }

// ---- the scan, head and neck only (scan units: metres, crown at y 0.25) ----
const P = [], N = [], U = [], I = []
let base = 0
const GL_UV = [0.97, 0.03] // glasses frame: a black texel
for (const node of R.listNodes()) {
	const mesh = node.getMesh(); if (!mesh) continue
	const M = node.getWorldMatrix()
	for (const prim of mesh.listPrimitives()) {
		const glasses = prim.getMaterial().getBaseColorTexture() === texs[1]
		const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0'), idx = prim.getIndices()
		const n = pos.getCount()
		for (let i = 0; i < n; i++) {
			const p = pos.getElement(i, []), q = nor.getElement(i, []), t = uv.getElement(i, [])
			P.push(M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14])
			const nx = M[0] * q[0] + M[4] * q[1] + M[8] * q[2], ny = M[1] * q[0] + M[5] * q[1] + M[9] * q[2], nz = M[2] * q[0] + M[6] * q[1] + M[10] * q[2], l = Math.hypot(nx, ny, nz) || 1
			N.push(nx / l, ny / l, nz / l); U.push(...(glasses ? GL_UV : t))
		}
		for (let f = 0; f < idx.getCount(); f += 3) {
			const A = [0, 1, 2].map(j => base + idx.getScalar(f + j)), pp = A.map(k => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]])
			if ((pp[0][1] + pp[1][1] + pp[2][1]) / 3 < CUT) continue // the shoulders and collar
			const e1 = [0, 1, 2].map(j => pp[1][j] - pp[0][j]), e2 = [0, 1, 2].map(j => pp[2][j] - pp[0][j])
			const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
			if (glasses) {
				const t = A.map(k => uv.getElement(k - base, []))
				const [r, g, b, al] = px(T1, (t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3)
				if (al < 200 || r + g + b > 330) continue
			}
			const vn = [0, 1, 2].map(j => N[A[0] * 3 + j] + N[A[1] * 3 + j] + N[A[2] * 3 + j])
			if (fn[0] * vn[0] + fn[1] * vn[1] + fn[2] * vn[2] < 0) I.push(A[0], A[2], A[1]); else I.push(A[0], A[1], A[2])
		}
		base += n
	}
}
// the neck's centre and size just above the cut (the chin, in front, left out)
let nk = { x0: 9, x1: -9, z0: 9, z1: -9 }
for (let i = 0; i < base; i++) { const y = P[i * 3 + 1], z = P[i * 3 + 2]; if (y > CUT && y < CUT + 0.02 && z < 0.06) { nk.x0 = Math.min(nk.x0, P[i * 3]); nk.x1 = Math.max(nk.x1, P[i * 3]); nk.z0 = Math.min(nk.z0, z); nk.z1 = Math.max(nk.z1, z) } }
const NCX = (nk.x0 + nk.x1) / 2, NCZ = nk.z0 + (nk.x1 - nk.x0) / 2 // round: as deep as it is wide, from the back
console.log('neck', nk, 'centre', NCX.toFixed(3), NCZ.toFixed(3))
const SKIN = (() => { const s = [0, 0, 0]; let c = 0; for (let i = 0; i < base; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; if (Math.abs(x) > 0.04 && Math.abs(x) < 0.06 && y > 0.09 && y < 0.11 && z > 0.08) { const q = px(T0, U[i * 2], U[i * 2 + 1]); s[0] += q[0]; s[1] += q[1]; s[2] += q[2]; c++ } } return s.map(x => Math.round(x / c)) })()
console.log('skin', SKIN)

const ind = new Uint32Array(I), pos = new Float32Array(P), attrs = new Float32Array(base * 5)
for (let i = 0; i < base; i++) attrs.set([U[i * 2], U[i * 2 + 1], N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], i * 5)
const [simp] = MeshoptSimplifier.simplifyWithAttributes(ind, pos, 3, attrs, 5, [1.5, 1.5, 0.4, 0.4, 0.4], null, TARGET * 3, 0.05, [])
console.log('head', ind.length / 3, '->', simp.length / 3)
const head = { P: [], N: [], U: [], I: [] }
{
	const remap = new Map()
	for (const k of simp) { if (!remap.has(k)) { remap.set(k, head.P.length / 3); head.P.push(P[k * 3] - NCX, P[k * 3 + 1] - CUT, P[k * 3 + 2] - NCZ); head.N.push(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]); head.U.push(U[k * 2], U[k * 2 + 1]) } head.I.push(remap.get(k)) }
}
// even out the face's baked light (as build_eyyub.mjs, skin only)
const headGain = (() => {
	const n = head.P.length / 3, cls = [], L = []
	const blur = (u, v) => { const s = [0, 0, 0]; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const q = px(T0, u + a / T0.w, v + b / T0.h); s[0] += q[0]; s[1] += q[1]; s[2] += q[2] } return s.map(x => x / 25) }
	for (let i = 0; i < n; i++) { const [r, g, b] = blur(head.U[i * 2], head.U[i * 2 + 1]), l = 0.3 * r + 0.59 * g + 0.11 * b; cls.push(r > g && g > b && r - b > 30 && l > 50); L.push(l) }
	const a = L.filter((_, i) => cls[i]).sort((x, y) => x - y), TS = a[Math.floor(a.length * 0.7)]
	return L.map((l, i) => cls[i] ? Math.min(1.3, Math.max(1, Math.sqrt(TS / l))) : 1)
})()

// ---- texture: the scan's, with swatches in its empty corner (top right; image coords = glTF uv) ----
const TW = 512, TH = 256, SW = 56
const SW_AT = { white: [400, 8], skin: [456, 8] }
const swUV = n => [(SW_AT[n][0] + SW / 2) / TW, (SW_AT[n][1] + SW / 2) / TH]
const COL = { white: [255, 255, 255], skin: SKIN }

// ---- building a figure ----
function figure({ dress, hair, headScale }) {
	const oP = [], oN = [], oU = [], oA = [], oS = [], oG = [], oI = []
	function add(geo, slot, part, uvName = slot === 8 ? 'skin' : 'white') {
		// smooth normals over shared positions
		const shape = new THREE.BufferGeometry().setAttribute('position', geo.attributes.position.clone())
		if (geo.index) shape.setIndex(geo.index)
		const welded = mergeVertices(shape.index ? shape.toNonIndexed() : shape, 1e-5); welded.computeVertexNormals()
		const key = (x, y, z) => x.toFixed(5) + ',' + y.toFixed(5) + ',' + z.toFixed(5)
		const nAt = new Map(); { const wp = welded.attributes.position, wn = welded.attributes.normal; for (let i = 0; i < wp.count; i++) nAt.set(key(wp.getX(i), wp.getY(i), wp.getZ(i)), [wn.getX(i), wn.getY(i), wn.getZ(i)]) }
		const g = mergeVertices(new THREE.BufferGeometry().setAttribute('position', (geo.index ? geo.toNonIndexed() : geo).attributes.position.clone()), 1e-5)
		const p = g.attributes.position, b0 = oP.length / 3, uv = swUV(uvName)
		for (let i = 0; i < p.count; i++) { oP.push(p.getX(i), p.getY(i), p.getZ(i)); oN.push(...nAt.get(key(p.getX(i), p.getY(i), p.getZ(i)))); oU.push(...uv); oA.push(part); oS.push(slot); oG.push(1) }
		for (let i = 0; i < g.index.count; i++) oI.push(b0 + g.index.getX(i))
	}
	// tapered tube along y from y0 (radius r0) to y1 (r1) at (x, z), closed with low domes; depth dz, width dx
	function limb(x, z, y0, y1, r0, r1, dz = 1, seg = 7, dx = 1) {
		const pts = []
		for (let i = 0; i <= 2; i++) { const a = -Math.PI / 2 * (1 - i / 2); pts.push(new THREE.Vector2(Math.max(1e-4, r0 * Math.cos(a)), y0 + r0 * Math.sin(a) * 0.5)) }
		for (let i = 0; i <= 2; i++) { const a = Math.PI / 2 * (i / 2); pts.push(new THREE.Vector2(Math.max(1e-4, r1 * Math.cos(a)), y1 + r1 * Math.sin(a) * 0.5)) }
		return new THREE.LatheGeometry(pts, seg).scale(dx, 1, dz).translate(x, 0, z)
	}
	// a loft of ellipses [y, rx, rz, z] (bottom to top), closed at the bottom, open at the top unless capTop
	function loft(levels, seg = 14, capTop = false) {
		const rings = levels.map(([y, rx, rz, z = 0]) => Array.from({ length: seg }, (_, k) => { const a = k / seg * Math.PI * 2; return [Math.sin(a) * rx, y, z + Math.cos(a) * rz] }))
		const pos = [], tri = (a, b, c) => pos.push(...a, ...b, ...c)
		for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < seg; i++) { const j = (i + 1) % seg; tri(rings[r][i], rings[r][j], rings[r + 1][j]); tri(rings[r][i], rings[r + 1][j], rings[r + 1][i]) }
		const b = levels[0], cb = [0, b[0] - 0.015, b[3] || 0]
		for (let i = 0; i < seg; i++) tri(rings[0][(i + 1) % seg], rings[0][i], cb)
		if (capTop) { const t = levels[levels.length - 1], ct = [0, t[0] + 0.01, t[3] || 0], L = rings[rings.length - 1]; for (let i = 0; i < seg; i++) tri(L[i], L[(i + 1) % seg], ct) }
		const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
		// outward winding
		const p = g.attributes.position
		for (let t = 0; t < p.count; t += 3) {
			const a = new THREE.Vector3().fromBufferAttribute(p, t), b2 = new THREE.Vector3().fromBufferAttribute(p, t + 1), c = new THREE.Vector3().fromBufferAttribute(p, t + 2)
			const n = b2.clone().sub(a).cross(c.clone().sub(a)), m = a.clone().add(b2).add(c).divideScalar(3)
			const capB = t >= (rings.length - 1) * seg * 6 && t < (rings.length - 1) * seg * 6 + seg * 3, capT = capTop && t >= p.count - seg * 3
			const outward = capB ? -n.y : capT ? n.y : n.x * m.x + n.z * (m.z - (levels[0][3] || 0))
			if (outward < 0) { p.setXYZ(t + 1, c.x, c.y, c.z); p.setXYZ(t + 2, b2.x, b2.y, b2.z) }
		}
		return g
	}

	// the torso: hips (trousers) and the top up to a collar round the neck
	// a collar round the neck, the chin clear of it (the scan's width at the cut takes in the jaw: a set radius)
	const top = dress
		? [[0.98, 0.15, 0.1], [1.1, 0.145, 0.095], [1.24, 0.168, 0.112, 0.005], [1.35, 0.19, 0.1], [1.41, 0.15, 0.08], [HEAD_Y - 0.015, 0.075, 0.068], [HEAD_Y + 0.008, 0.066, 0.06]]
		: [[0.95, 0.165, 0.105], [1.1, 0.165, 0.105], [1.25, 0.185, 0.115], [1.36, 0.21, 0.11], [1.42, 0.16, 0.085], [HEAD_Y - 0.015, 0.08, 0.072], [HEAD_Y + 0.008, 0.07, 0.064]]
	add(loft(top), 1, 0)
	if (dress) add(loft([[0.4, 0.27, 0.25, 0.03], [0.7, 0.21, 0.18, 0.015], [0.9, 0.16, 0.115], [1.0, 0.152, 0.102]], 16), 2, 0) // flared from the waist, deep enough in front for a striding knee
	else add(loft([[0.8, 0.155, 0.1], [0.88, 0.17, 0.105], [0.97, 0.168, 0.107]]), 2, 0)
	// legs: thighs from the hip, shins and shoes bend at the knee
	const leg = dress ? 5 : 2
	for (const [s, L, A] of [[-1, 1, 3], [1, 2, 4]]) {
		add(limb(0.09 * s, 0, 0.48, 0.92, dress ? 0.055 : 0.07, dress ? 0.07 : 0.085, 1.05), leg, L)
		add(limb(0.09 * s, 0, 0.08, 0.52, dress ? 0.045 : 0.058, dress ? 0.058 : 0.066, 1.05), leg, L + 4)
		add(limb(0.09 * s, 0.045, 0.0, 0.085, 0.055, 0.05, 2.2, 6), 3, L + 4)
		// arms: sleeves to the wrist, then the hand (his skin)
		const ax = (dress ? 0.205 : 0.222) * s
		add(limb(ax, -0.005, 1.05, 1.38, 0.045, 0.058, 1.1), 1, A)
		add(limb(ax, -0.005, 0.81, 1.07, 0.038, 0.045, 1.1), 1, A + 4)
		add(limb(ax, 0.005, 0.71, 0.82, 0.03, 0.034, 1.4, 6, 0.7), 8, A + 4)
	}
	// the head: the scan, its neck at HEAD_Y, scaled about the neck
	const hs = headScale * 0.98, b0 = oP.length / 3
	for (let i = 0; i < head.P.length / 3; i++) {
		oP.push(head.P[i * 3] * hs, HEAD_Y + head.P[i * 3 + 1] * hs, head.P[i * 3 + 2] * hs); oN.push(head.N[i * 3], head.N[i * 3 + 1], head.N[i * 3 + 2])
		oU.push(head.U[i * 2], head.U[i * 2 + 1]); oA.push(0); oS.push(8); oG.push(headGain[i])
	}
	for (const k of head.I) oI.push(b0 + k)
	// long hair down the back, from the crown to the shoulder blades
	if (hair) {
		const crown = HEAD_Y + 0.238 * hs
		add(loft([[1.3, 0.1, 0.045, -0.075 * hs], [1.42, 0.098, 0.05, -0.07 * hs], [HEAD_Y + 0.1 * hs, 0.098 * hs, 0.08 * hs, -0.035 * hs], [HEAD_Y + 0.19 * hs, 0.092 * hs, 0.09 * hs, -0.01 * hs], [crown - 0.012, 0.06 * hs, 0.065 * hs, -0.002]], 12, true), 4, 0)
	}
	return { P: oP, N: oN, U: oU, A: oA, S: oS, G: oG, I: oI }
}

// ---- write ----
let tex = await sharp(texs[0].getImage()).resize(TW, TH).toBuffer()
const blocks = Object.entries(SW_AT).map(([n, [x, y]]) => ({ input: { create: { width: SW, height: SW, channels: 3, background: { r: COL[n][0], g: COL[n][1], b: COL[n][2] } } }, left: x, top: y }))
tex = await sharp(tex).composite(blocks).webp({ quality: 82, effort: 6 }).toBuffer()
const doc = new Document(), buf = doc.createBuffer()
const mat = doc.createMaterial('crowd').setBaseColorTexture(doc.createTexture('crowd').setImage(tex).setMimeType('image/webp')).setRoughnessFactor(0.8).setMetallicFactor(0)
const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf)
const scene = doc.createScene()
const BUILDS = { man: { dress: false, hair: false, headScale: 1.1 }, woman: { dress: true, hair: true, headScale: 1.06 }, boy: { dress: false, hair: false, headScale: 1.4 }, girl: { dress: true, hair: true, headScale: 1.38 } }
for (const [name, opts] of Object.entries(BUILDS)) {
	const f = figure(opts)
	const prim = doc.createPrimitive().setMaterial(mat)
		.setAttribute('POSITION', acc('VEC3', new Float32Array(f.P))).setAttribute('NORMAL', acc('VEC3', new Float32Array(f.N)))
		.setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(f.U))).setAttribute('_PART', acc('SCALAR', new Float32Array(f.A)))
		.setAttribute('_SLOT', acc('SCALAR', new Float32Array(f.S))).setAttribute('_GAIN', acc('SCALAR', new Float32Array(f.G)))
		.setIndices(acc('SCALAR', new Uint16Array(f.I)))
	scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)))
	console.log(name, f.I.length / 3, 'triangles,', f.P.length / 3, 'vertices')
}
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }))
const b = await io.writeBinary(doc); fs.writeFileSync(out, b)
console.log('wrote', out, (b.length / 1024).toFixed(1), 'KB; texture', (tex.length / 1024).toFixed(1), 'KB')
