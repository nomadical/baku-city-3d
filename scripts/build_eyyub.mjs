// The boulevard regular as one figure: the head-and-shoulders scan (cut at its base, glasses lenses dropped,
// simplified) on a body grown from it: the jacket lofted down from the scan's bottom edge to the hips, tapered
// arms and legs, hands and shoes. One primitive, one texture (the scan's, with colour swatches painted into
// its unused corner for the body), a _PART attribute for the walk cycle (0 still, 1/2 thighs, 3/4 upper
// arms, 5/6 shins and shoes, 7/8 forearms and hands) and a _GAIN attribute that evens out the scan's baked
// light (the back of the jacket and the shadowed side of the face lifted towards the lit side).
// Output in the pedestrian figure's units (metres / 1.13, feet at 0, facing +z).
// Needs @gltf-transform/{core,extensions,functions}, meshoptimizer, sharp and three resolvable from this file
// (run a copy from a folder where they are installed). The source is the scan's GLB as Sketchfab serves it:
//   node build_eyyub.mjs eyyub_yaqubovs_head.glb <repo>/data/models/eyyub.glb
import { NodeIO, Document } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { meshopt } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import sharp from 'sharp'
import fs from 'fs'
const [inp, out] = process.argv.slice(2)
const TARGET = +(process.env.TRIS ?? 2200), TALL = 1.92, UNIT = 1.13
await MeshoptEncoder.ready; await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const src = await io.read(inp), R = src.getRoot(), texs = R.listTextures()
const raw = async t => { const { data, info } = await sharp(t.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height } }
const T0 = await raw(texs[0]), T1 = await raw(texs[1])
const px = (T, u, v) => { const x = Math.min(T.w - 1, Math.max(0, Math.floor(u * T.w))), y = Math.min(T.h - 1, Math.max(0, Math.floor(v * T.h))), i = (y * T.w + x) * 4; return [T.data[i], T.data[i + 1], T.data[i + 2], T.data[i + 3]] }
const DY = TALL - 0.25 // the scan's crown (y 0.25) to full height

// ---- the scan: all parts in world space, base disc and glasses lenses dropped ----
const P = [], N = [], U = [], I = []
let base = 0
const GL_UV = [0.97, 0.03] // glasses frame: a black texel (the swatch corner keeps a black strip, below)
for (const node of R.listNodes()) {
	const mesh = node.getMesh(); if (!mesh) continue
	const M = node.getWorldMatrix()
	for (const prim of mesh.listPrimitives()) {
		const glasses = prim.getMaterial().getBaseColorTexture() === texs[1]
		const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0'), idx = prim.getIndices()
		const n = pos.getCount()
		for (let i = 0; i < n; i++) {
			const p = pos.getElement(i, []), q = nor.getElement(i, []), t = uv.getElement(i, [])
			P.push(M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13] + DY, M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14])
			const nx = M[0] * q[0] + M[4] * q[1] + M[8] * q[2], ny = M[1] * q[0] + M[5] * q[1] + M[9] * q[2], nz = M[2] * q[0] + M[6] * q[1] + M[10] * q[2], l = Math.hypot(nx, ny, nz) || 1
			N.push(nx / l, ny / l, nz / l); U.push(...(glasses ? GL_UV : t))
		}
		for (let f = 0; f < idx.getCount(); f += 3) {
			const A = [0, 1, 2].map(j => base + idx.getScalar(f + j)), pp = A.map(k => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]])
			const e1 = [0, 1, 2].map(j => pp[1][j] - pp[0][j]), e2 = [0, 1, 2].map(j => pp[2][j] - pp[0][j])
			const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], fl = Math.hypot(...fn) || 1
			if (pp.every(p => p[1] < DY - 0.105) && Math.abs(fn[1] / fl) > 0.9) continue // the base disc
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
// colours for the body, from the scan itself: the jacket at the shoulders, skin on the cheeks
const avg = (pred) => { const s = [0, 0, 0]; let c = 0; for (let i = 0; i < base; i++) if (pred(P[i * 3], P[i * 3 + 1] - DY, P[i * 3 + 2])) { const q = px(T0, U[i * 2], U[i * 2 + 1]); s[0] += q[0]; s[1] += q[1]; s[2] += q[2]; c++ } return s.map(x => Math.round(x / c)) }
let JACKET = avg((x, y, z) => Math.abs(x) > 0.16 && y < -0.06 && y > -0.1)
const SKIN = avg((x, y, z) => Math.abs(x) > 0.04 && Math.abs(x) < 0.06 && y > 0.09 && y < 0.11 && z > 0.08)
console.log('jacket', JACKET, 'skin', SKIN)

// simplify the scan, borders kept (the face mask meets the head shell there; the bottom edge meets the loft)
const ind = new Uint32Array(I), pos = new Float32Array(P), attrs = new Float32Array(base * 5)
for (let i = 0; i < base; i++) attrs.set([U[i * 2], U[i * 2 + 1], N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], i * 5)
const [simp] = MeshoptSimplifier.simplifyWithAttributes(ind, pos, 3, attrs, 5, [1.5, 1.5, 0.4, 0.4, 0.4], null, TARGET * 3, 0.02, ['LockBorder'])
console.log('scan', ind.length / 3, '->', simp.length / 3)

// ---- output arrays ----
const oP = [], oN = [], oU = [], oA = [], oI = []
const remap = new Map()
for (const k of simp) { if (!remap.has(k)) { remap.set(k, oP.length / 3); oP.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); oN.push(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]); oU.push(U[k * 2], U[k * 2 + 1]); oA.push(0) } oI.push(remap.get(k)) }

// the scan's bottom edge: boundary edges (positions welded, so texture seams don't count) low down
const key = i => oP.slice(i * 3, i * 3 + 3).map(v => v.toFixed(5)).join(',')
const weld = new Map(), wid = []
for (let i = 0; i < oP.length / 3; i++) { const k = key(i); if (!weld.has(k)) weld.set(k, i); wid.push(weld.get(k)) }
const edges = new Map()
for (let f = 0; f < oI.length; f += 3) for (let j = 0; j < 3; j++) {
	const a = wid[oI[f + j]], b = wid[oI[f + (j + 1) % 3]], k = a < b ? a + '_' + b : b + '_' + a
	edges.set(k, (edges.get(k) || 0) + 1)
}
const low = i => oP[i * 3 + 1] < DY - 0.08
const nbr = new Map()
for (const [k, c] of edges) { if (c !== 1) continue; const [a, b] = k.split('_').map(Number); if (!low(a) || !low(b)) continue; (nbr.get(a) || nbr.set(a, []).get(a)).push(b); (nbr.get(b) || nbr.set(b, []).get(b)).push(a) }
// the longest loop
let ring = []
const seen = new Set()
for (const s of nbr.keys()) {
	if (seen.has(s)) continue
	const L = [s]; seen.add(s); let prev = -1, cur = s
	for (;;) { const nx = (nbr.get(cur) || []).find(v => v !== prev && !seen.has(v)); if (nx === undefined) break; L.push(nx); seen.add(nx); prev = cur; cur = nx }
	if (L.length > ring.length) ring = L
}
console.log('bottom edge', ring.length, 'vertices, loops', nbr.size)
let cx = 0, cz = 0
{ // the jacket's colour where the loft meets the scan: the low-saturation texels of the bottom edge
	const s = [0, 0, 0]; let c = 0
	for (const i of ring) { if (Math.abs(oP[i * 3]) < 0.17) continue; const q = px(T0, oU[i * 2], oU[i * 2 + 1]); if (Math.max(...q.slice(0, 3)) - Math.min(...q.slice(0, 3)) < 25 && q[0] > 60) { s[0] += q[0]; s[1] += q[1]; s[2] += q[2]; c++ } }
	if (c) JACKET.splice(0, 3, ...s.map(x => Math.round(x / c)))
	console.log('jacket at the edge', JACKET, c)
}
for (const i of ring) { cx += oP[i * 3] / ring.length; cz += oP[i * 3 + 2] / ring.length }

// ---- swatches in the texture's empty corner (top right; image coords = glTF uv) ----
const TW = 512, TH = 256, SW = 56
const SW_AT = { jacket: [400, 8], trousers: [456, 8], shoes: [400, 64], skin: [456, 64] }
const swUV = n => [(SW_AT[n][0] + SW / 2) / TW, (SW_AT[n][1] + SW / 2) / TH]
const COL = { jacket: JACKET, trousers: [42, 45, 51], shoes: [20, 18, 17], skin: SKIN }

// ---- the body pieces ----
function add(geo, uvName, part) {
	// smooth normals over shared positions, whatever the texture coordinates
	const own = geo.attributes.uv
	const shape = new THREE.BufferGeometry().setAttribute('position', geo.attributes.position.clone())
	if (geo.index) shape.setIndex(geo.index)
	const welded = mergeVertices(shape.index ? shape.toNonIndexed() : shape, 1e-5); welded.computeVertexNormals()
	const nAt = new Map(); { const wp = welded.attributes.position, wn = welded.attributes.normal; for (let i = 0; i < wp.count; i++) nAt.set(wp.getX(i).toFixed(5) + ',' + wp.getY(i).toFixed(5) + ',' + wp.getZ(i).toFixed(5), [wn.getX(i), wn.getY(i), wn.getZ(i)]) }
	geo = geo.index ? geo.toNonIndexed() : geo
	const p = geo.attributes.position, b0 = oP.length / 3, uvs = uvName ? null : geo.attributes.uv, uv = uvName ? swUV(uvName) : null
	for (let i = 0; i < p.count; i++) {
		oP.push(p.getX(i), p.getY(i), p.getZ(i)); oN.push(...nAt.get(p.getX(i).toFixed(5) + ',' + p.getY(i).toFixed(5) + ',' + p.getZ(i).toFixed(5)))
		oU.push(...(uvs ? [uvs.getX(i), uvs.getY(i)] : uv)); oA.push(part)
	}
	for (let i = 0; i < p.count; i++) oI.push(b0 + i)
}
// tapered tube along y from y0 (radius r0) to y1 (r1) at (x, z), closed with domes; depth scale dz
function limb(x, z, y0, y1, r0, r1, dz = 1, seg = 10, dx = 1) {
	const pts = []
	for (let i = 0; i <= 4; i++) { const a = Math.PI / 2 * (1 - i / 4); pts.push(new THREE.Vector2(r1 * Math.cos(a), y1 + r1 * Math.sin(a) * 0.6)) }
	for (let i = 0; i <= 4; i++) { const a = -Math.PI / 2 * (i / 4); pts.push(new THREE.Vector2(r0 * Math.cos(a), y0 + r0 * Math.sin(a) * 0.6)) }
	pts.reverse()
	const g = new THREE.LatheGeometry(pts, seg)
	g.scale(dx, 1, dz).translate(x, 0, z)
	return g
}
// the jacket: rings scaled from the bottom edge towards the hips, then a cap
const LEVELS = [[DY - 0.17, 0.74, 0.9], [1.36, 0.66, 0.86], [1.16, 0.6, 0.82], [1.0, 0.66, 0.88], [0.92, 0.7, 0.9]] // in at the waist, a little flare at the hem
{
	// the scan's edge (all its vertices) zipped to a 48-point ring by arc length; the loft goes on from that
	const top = ring.map(i => [oP[i * 3], oP[i * 3 + 1], oP[i * 3 + 2]]), n0 = top.length
	const cum = [0]; for (let i = 1; i <= n0; i++) cum.push(cum[i - 1] + Math.hypot(top[i % n0][0] - top[i - 1][0], top[i % n0][2] - top[i - 1][2]))
	const Ltot = cum[n0], n = 48
	const tA = cum.slice(0, n0).map(c => c / Ltot), tB = Array.from({ length: n }, (_, k) => k / n)
	const at = t => { const d = t * Ltot; let i = cum.findIndex(c => c > d) - 1; if (i < 0) i = n0 - 1; const f = (d - cum[i]) / ((cum[i + 1] - cum[i]) || 1), a = top[i], b = top[(i + 1) % n0]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f] }
	const base48 = tB.map(at)
	const topUV = ring.map(i => [oU[i * 2], oU[i * 2 + 1]])
	const uv48 = tB.map(t => { let best = 0, bd = 9; tA.forEach((a, k) => { const d = Math.min(Math.abs(a - t), 1 - Math.abs(a - t)); if (d < bd) { bd = d; best = k } }); return topUV[best] })
	const UVS = []
	const rings = LEVELS.map(([y, sx, sz]) => base48.map(p => [cx + (p[0] - cx) * sx, y, cz + (p[2] - cz) * sz]))
	const pos = []
	const quad = (a, b, c, d, ua, ub, uc, ud) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); UVS.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud) }
	{ // zipper between top (n0) and rings[0] (n)
		let i = 0, j = 0
		while (i < n0 || j < n) {
			const ti = i < n0 ? tA[(i + 1) % n0] + (i + 1 >= n0 ? 1 : 0) : 2, tj = j < n ? (j + 1) / n : 2
			if (ti <= tj) { pos.push(...top[i % n0], ...top[(i + 1) % n0], ...rings[0][j % n]); UVS.push(...topUV[i % n0], ...topUV[(i + 1) % n0], ...uv48[j % n]); i++ }
			else { pos.push(...top[i % n0], ...rings[0][(j + 1) % n], ...rings[0][j % n]); UVS.push(...topUV[i % n0], ...uv48[(j + 1) % n], ...uv48[j % n]); j++ }
		}
	}
	const bandEnd = pos.length
	for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; quad(rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i], uv48[i], uv48[j], uv48[j], uv48[i]) }
	const last = rings[rings.length - 1], ctr = [cx, LEVELS[LEVELS.length - 1][0] - 0.02, cz]
	for (let i = 0; i < n; i++) { pos.push(...last[i], ...last[(i + 1) % n], ...ctr); UVS.push(...swUV('jacket'), ...swUV('jacket'), ...swUV('jacket')) }
	// face outwards from the body's axis (and down at the cap)
	for (let t = 0; t < pos.length; t += 9) {
		const a = pos.slice(t, t + 3), b = pos.slice(t + 3, t + 6), c = pos.slice(t + 6, t + 9)
		const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
		const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
		const m = [(a[0] + b[0] + c[0]) / 3 - cx, 0, (a[2] + b[2] + c[2]) / 3 - cz]
		const cap = t >= pos.length - n * 9
		const out = cap ? -fn[1] : fn[0] * m[0] + fn[2] * m[2]
		if (out < 0) {
			for (let k = 0; k < 3; k++) { const tmp = pos[t + 3 + k]; pos[t + 3 + k] = pos[t + 6 + k]; pos[t + 6 + k] = tmp }
			const u = t / 3 * 2; for (let k = 0; k < 2; k++) { const tmp = UVS[u + 2 + k]; UVS[u + 2 + k] = UVS[u + 4 + k]; UVS[u + 4 + k] = tmp }
		}
	}
	const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UVS, 2))
	add(g, null, 0) // its own texture coordinates
}
// knees at 0.53 m and elbows at 1.18 m (the walk cycle bends there: KNEE and ELBOW in pedestrians.mjs)
for (const [s, leg, arm] of [[-1, 1, 3], [1, 2, 4]]) {
	add(limb(0.105 * s, cz, 0.5, 1.0, 0.07, 0.088, 1.05), 'trousers', leg)
	add(limb(0.105 * s, cz, 0.1, 0.56, 0.066, 0.07, 1.05), 'trousers', leg + 4) // a little wider at the shoe
	add(limb(0.105 * s, cz + 0.05, 0.035, 0.1, 0.055, 0.05, 2.2, 8), 'shoes', leg + 4)
	add(limb(0.182 * s, cz - 0.01, 1.15, DY - 0.12, 0.046, 0.055, 1.1), 'jacket', arm)
	add(limb(0.182 * s, cz - 0.01, 0.84, 1.21, 0.04, 0.047, 1.1), 'jacket', arm + 4)
	add(limb(0.182 * s, cz, 0.72, 0.84, 0.03, 0.034, 1.45, 8, 0.65), 'skin', arm + 4) // a mitten, flat to the body
	add(limb(0.182 * s - 0.004 * s, cz + 0.04, 0.765, 0.815, 0.012, 0.013, 1, 6), 'skin', arm + 4) // thumb
}

// ---- even out the scan's baked light: a brightness gain per vertex (1 on the swatches) ----
const oG = new Float32Array(oP.length / 3).fill(1)
{
	const blur = (u, v) => { const s = [0, 0, 0]; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const q = px(T0, u + a / T0.w, v + b / T0.h); s[0] += q[0]; s[1] += q[1]; s[2] += q[2] } return s.map(x => x / 25) }
	const isSwatch = (u, v) => u * TW >= 400 && v * TH < 120
	const cls = [], L = []
	for (let i = 0; i < oG.length; i++) {
		const u = oU[i * 2], v = oU[i * 2 + 1]
		if (isSwatch(u, v)) { cls.push(0); L.push(0); continue }
		const [r, g, b] = blur(u, v), l = 0.3 * r + 0.59 * g + 0.11 * b, y = oP[i * 3 + 1]
		const grey = Math.max(r, g, b) - Math.min(r, g, b) < 30
		const jacket = grey && (y < DY - 0.25 ? l > 28 : y < DY - 0.12 && l > 60) // the back is much darker; up at the shoulders keep clear of the dark hair
		const skin = y > DY - 0.24 && r > g && g > b && r - b > 30 && l > 50
		cls.push(jacket ? 1 : skin ? 2 : 0); L.push(l)
	}
	const pct = (c, q) => { const a = L.filter((_, i) => cls[i] === c).sort((x, y) => x - y); return a[Math.floor(a.length * q)] }
	const TJ = pct(1, 0.85), TS = pct(2, 0.7)
	for (let i = 0; i < oG.length; i++) {
		if (cls[i] === 1) oG[i] = Math.min(3.0, Math.max(1, TJ / L[i]))
		else if (cls[i] === 2) oG[i] = Math.min(1.3, Math.max(1, Math.sqrt(TS / L[i])))
	}
	console.log('light: jacket to', TJ.toFixed(0), 'skin to', TS.toFixed(0), 'mean gain', (oG.reduce((a, b) => a + b, 0) / oG.length).toFixed(2))
}

// ---- to the figure's units, write ----
for (let i = 0; i < oP.length; i++) oP[i] /= UNIT
let tex = await sharp(texs[0].getImage()).resize(TW, TH).toBuffer()
const blocks = Object.entries(SW_AT).map(([n, [x, y]]) => ({ input: { create: { width: SW, height: SW, channels: 3, background: { r: COL[n][0], g: COL[n][1], b: COL[n][2] } } }, left: x, top: y }))
tex = await sharp(tex).composite(blocks).webp({ quality: 82, effort: 6 }).toBuffer()
const doc = new Document(), buf = doc.createBuffer()
const mat = doc.createMaterial('eyyub').setBaseColorTexture(doc.createTexture('eyyub').setImage(tex).setMimeType('image/webp')).setRoughnessFactor(0.8).setMetallicFactor(0)
const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf)
const prim = doc.createPrimitive().setMaterial(mat)
	.setAttribute('POSITION', acc('VEC3', new Float32Array(oP))).setAttribute('NORMAL', acc('VEC3', new Float32Array(oN)))
	.setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(oU))).setAttribute('_PART', acc('SCALAR', new Float32Array(oA))).setAttribute('_GAIN', acc('SCALAR', oG))
	.setIndices(acc('SCALAR', new Uint16Array(oI)))
doc.createScene().addChild(doc.createNode('eyyub').setMesh(doc.createMesh('eyyub').addPrimitive(prim)))
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }))
const b = await io.writeBinary(doc); fs.writeFileSync(out, b)
console.log('wrote', out, (b.length / 1024).toFixed(1), 'KB;', oI.length / 3, 'triangles,', oP.length / 3, 'vertices; texture', (tex.length / 1024).toFixed(1), 'KB')
