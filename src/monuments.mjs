// Statues, busts and memorials in the parks and squares (data/monuments.json, scripts/build_monuments.mjs):
// a pedestal in its stone and a figure in bronze or stone, posed as the real monument is: standing,
// seated, on horseback, a bust, a group, or a stele / obelisk / abstract form. Figures are low-poly
// mannequins built from tapered limbs, sized from published heights; poses and facings come from photos.
// Everything goes into two merged meshes (metal, stone) standing on the ground at each monument's point.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { terrainMode } from './terrain.mjs?v=7'
import { loadGLB, solidify } from './glb.mjs?v=18'

const STONE = { grey: 0x75716c, red: 0x8c5a4c, pink: 0xb08a7c, black: 0x2c2c2f, white: 0xe6e2da, lime: 0xd6c9a8, dark: 0x55524e, sand: 0xc4ac84, pave: 0x8d887f }
const METAL = { bronze: 0x4c3a24, dark: 0x30271d, patina: 0x3d4a3c, gold: 0xb08a3a, steel: 0xa7aaae, black: 0x1f1d1b }
const Y = new THREE.Vector3(0, 1, 0)

// ---------- primitives (non-indexed, position + normal) ----------
const flat = g => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g }
// tapered round limb from a to b (radii r0 at a, r1 at b), elliptic across with sq (depth / width)
// (sx: width across, for limbs that are flat sideways: a horse's neck and head)
function limb(a, b, r0, r1, seg = 7, sq = 1, sx = 1) {
	const d = new THREE.Vector3().subVectors(b, a), L = d.length()
	const g = new THREE.CylinderGeometry(r1, r0, L, seg, 1, false)
	if (sq !== 1 || sx !== 1) g.scale(sx, 1, sq)
	g.translate(0, L / 2, 0)
	g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()))
	g.translate(a.x, a.y, a.z)
	return flat(g)
}
const ball = (p, r, sy = 1, detail = 1) => flat(new THREE.IcosahedronGeometry(r, detail).scale(1, sy, 1).translate(p.x, p.y, p.z))
const box = (w, h, d, x = 0, y = 0, z = 0) => flat(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z))
const cyl = (r0, r1, h, y = 0, seg = 16) => flat(new THREE.CylinderGeometry(r1, r0, h, seg).translate(0, y + h / 2, 0))
const v = (x, y, z) => new THREE.Vector3(x, y, z)

// ---------- figures (local: feet at y 0, facing +z, s = standing height) ----------
// arm poses: elbow and hand, as fractions of s, for the right arm (x > 0); the left mirrors x
const ARMS = {
	down: [[0.15, 0.62, 0.0], [0.155, 0.44, 0.03]],
	raised: [[0.19, 0.96, 0.05], [0.2, 1.12, 0.1]],
	wave: [[0.25, 0.86, 0.06], [0.27, 1.0, 0.1]],
	forward: [[0.15, 0.63, 0.05], [0.1, 0.67, 0.2]], // holding something at the chest (a book, a scroll)
	chest: [[0.15, 0.64, 0.07], [0.04, 0.73, 0.11]],
	out: [[0.27, 0.74, 0.08], [0.38, 0.73, 0.17]],
	hip: [[0.23, 0.64, -0.03], [0.12, 0.52, 0.02]],
	back: [[0.15, 0.62, -0.08], [0.06, 0.5, -0.1]],
	lap: [[0.16, 0.42, 0.04], [0.11, 0.33, 0.2]], // seated: hand on the knee
	chin: [[0.14, 0.46, 0.16], [0.05, 0.68, 0.12]], // seated: chin on the hand
}
function arm(parts, side, pose, s, sh, dy = 0) {
	const P = ARMS[pose] || ARMS.down
	const e = v(P[0][0] * side * s, P[0][1] * s + dy, P[0][2] * s), h = v(P[1][0] * side * s, P[1][1] * s + dy, P[1][2] * s)
	parts.push(limb(sh, e, 0.04 * s, 0.033 * s, 6), limb(e, h, 0.033 * s, 0.026 * s, 6), ball(h, 0.03 * s, 1, 0))
	if (pose === 'forward') parts.push(box(0.12 * s, 0.16 * s, 0.04 * s, h.x - 0.04 * side * s, h.y - 0.08 * s, h.z + 0.02 * s)) // the book
}
function head(parts, p, s) {
	parts.push(limb(v(p.x, p.y - 0.06 * s, p.z), v(p.x, p.y + 0.0, p.z), 0.034 * s, 0.032 * s, 6))
	parts.push(ball(v(p.x, p.y + 0.055 * s, p.z + 0.005 * s), 0.06 * s, 1.18))
}
// standing: legs, hips, a torso narrower in depth, shoulders, arms, head; coat: none | coat | robe | dress
function standing(s, o = {}) {
	const parts = [], arms = o.arms || ['down', 'down'], coat = o.coat || 'coat'
	for (const side of [-1, 1]) {
		const st = side * (o.stride || 0) * s
		const ank = v(0.075 * side * s, 0.045 * s, st), kn = v(0.078 * side * s, 0.27 * s, 0.01 * s + st * 0.5), hip = v(0.075 * side * s, 0.49 * s, 0)
		if (coat !== 'robe' && coat !== 'dress') parts.push(limb(ank, kn, 0.042 * s, 0.05 * s, 6), limb(kn, hip, 0.05 * s, 0.068 * s, 6))
		parts.push(box(0.085 * s, 0.045 * s, 0.17 * s, ank.x, 0, ank.z + 0.04 * s)) // shoe
	}
	parts.push(limb(v(0, 0.46 * s, 0), v(0, 0.81 * s, 0), 0.115 * s, 0.135 * s, 9, 0.62)) // torso
	if (coat === 'coat') parts.push(limb(v(0, 0.12 * s, -0.01 * s), v(0, 0.55 * s, 0), 0.165 * s, 0.125 * s, 9, 0.78))
	if (coat === 'robe' || coat === 'dress') parts.push(limb(v(0, 0.015 * s, 0), v(0, 0.55 * s, 0), coat === 'dress' ? 0.2 * s : 0.19 * s, 0.12 * s, 10, 0.82))
	const shL = v(-0.135 * s, 0.795 * s, 0), shR = v(0.135 * s, 0.795 * s, 0)
	parts.push(ball(shL, 0.052 * s, 1, 0), ball(shR, 0.052 * s, 1, 0))
	arm(parts, -1, arms[0], s, shL); arm(parts, 1, arms[1], s, shR)
	head(parts, v(0, 0.87 * s, 0), s)
	return parts
}
// seated on a block (seat: 'block' | 'chair' | 'none'); s = standing height of the sitter
function seated(s, o = {}) {
	const parts = [], arms = o.arms || ['lap', 'lap'], coat = o.coat || 'coat'
	for (const side of [-1, 1]) {
		const hip = v(0.075 * side * s, 0.29 * s, -0.04 * s), kn = v(0.09 * side * s, 0.3 * s, 0.2 * s), ank = v(0.09 * side * s, 0.045 * s, 0.23 * s)
		parts.push(limb(hip, kn, 0.068 * s, 0.054 * s, 6), limb(kn, ank, 0.05 * s, 0.042 * s, 6), box(0.085 * s, 0.045 * s, 0.17 * s, ank.x, 0, ank.z + 0.05 * s))
	}
	if (coat === 'robe' || coat === 'coat') parts.push(limb(v(0, 0.05 * s, 0.2 * s), v(0, 0.3 * s, 0.17 * s), 0.17 * s, 0.15 * s, 8, 0.4)) // drape over the shins
	parts.push(limb(v(0, 0.27 * s, -0.06 * s), v(0, 0.6 * s, -0.08 * s), 0.12 * s, 0.135 * s, 9, 0.64))
	const shL = v(-0.135 * s, 0.585 * s, -0.08 * s), shR = v(0.135 * s, 0.585 * s, -0.08 * s)
	parts.push(ball(shL, 0.052 * s, 1, 0), ball(shR, 0.052 * s, 1, 0))
	arm(parts, -1, arms[0], s, shL, -0.0); arm(parts, 1, arms[1], s, shR, -0.0)
	head(parts, v(0, 0.66 * s, -0.07 * s), s)
	if (o.sword) parts.push(limb(v(0.24 * s, 0.33 * s, 0.24 * s), v(-0.3 * s, 0.4 * s, 0.12 * s), 0.016 * s, 0.01 * s, 4)) // a sword across the knees
	const seat = o.seat || 'block', seatParts = []
	if (seat !== 'none') seatParts.push(box(0.4 * s, 0.27 * s, 0.34 * s, 0, 0, -0.05 * s))
	if (seat === 'chair') seatParts.push(box(0.44 * s, 0.38 * s, 0.06 * s, 0, 0.27 * s, -0.24 * s))
	return { parts, seatParts }
}
// horse (u = 1: ~1.6 m at the withers) with a rider astride; rear: rearing on the hind legs
function equestrian(u, o = {}) {
	const horse = [], rot = o.rear ? 0.55 : 0, pivot = v(0, 0, -0.62 * u)
	const R = p => { // pitch the horse up about the hind hooves when rearing
		if (!rot) return p
		const y = p.y - pivot.y, z = p.z - pivot.z
		return v(p.x, pivot.y + y * Math.cos(rot) + z * Math.sin(rot), pivot.z - y * Math.sin(rot) + z * Math.cos(rot))
	}
	// barrel, chest and rump, neck and head (flat sideways), tail
	horse.push(limb(R(v(0, 1.15 * u, -0.72 * u)), R(v(0, 1.2 * u, 0.6 * u)), 0.3 * u, 0.32 * u, 10, 1, 0.82))
	horse.push(ball(R(v(0, 1.16 * u, -0.7 * u)), 0.31 * u, 1, 1), ball(R(v(0, 1.18 * u, 0.58 * u)), 0.3 * u, 1.05, 1))
	horse.push(limb(R(v(0, 1.3 * u, 0.66 * u)), R(v(0, 1.86 * u, 0.98 * u)), 0.24 * u, 0.13 * u, 8, 1, 0.55))
	horse.push(ball(R(v(0, 1.88 * u, 0.98 * u)), 0.12 * u, 1, 0))
	horse.push(limb(R(v(0, 1.9 * u, 0.96 * u)), R(v(0, 1.52 * u, 1.3 * u)), 0.12 * u, 0.08 * u, 7, 1, 0.6))
	horse.push(limb(R(v(0.05 * u, 1.98 * u, 0.94 * u)), R(v(0.06 * u, 2.1 * u, 0.92 * u)), 0.03 * u, 0.005 * u, 4), limb(R(v(-0.05 * u, 1.98 * u, 0.94 * u)), R(v(-0.06 * u, 2.1 * u, 0.92 * u)), 0.03 * u, 0.005 * u, 4)) // ears
	horse.push(limb(R(v(0, 1.25 * u, -0.98 * u)), R(v(0, 0.55 * u, -1.12 * u)), 0.08 * u, 0.05 * u, 6)) // tail
	for (const side of [-1, 1]) {
		const x = 0.15 * side * u
		// hind legs: thigh, hock bent back, cannon to the hoof
		const hh = R(v(x, 1.0 * u, -0.66 * u)), hk = v(x, 0.48 * u, -0.86 * u + (rot ? 0.12 * u : 0)), hf = v(x, 0, -0.74 * u)
		horse.push(limb(hh, hk, 0.14 * u, 0.065 * u, 7), limb(hk, hf, 0.05 * u, 0.045 * u, 6), ball(hf, 0.06 * u, 0.6, 0))
		const fs = R(v(x, 1.0 * u, 0.55 * u))
		if (rot) { // forelegs folded in the air
			const kn = v(fs.x, fs.y - 0.38 * u, fs.z + 0.28 * u)
			horse.push(limb(fs, kn, 0.11 * u, 0.06 * u, 6), limb(kn, v(kn.x, kn.y - 0.34 * u, kn.z - 0.12 * u), 0.05 * u, 0.045 * u, 6))
		} else {
			const st = side * (o.step || 0) * u, kn = v(x, 0.48 * u, 0.6 * u + st * 0.6), hf2 = v(x, 0, 0.58 * u + st)
			horse.push(limb(fs, kn, 0.11 * u, 0.06 * u, 7), limb(kn, hf2, 0.05 * u, 0.045 * u, 6), ball(hf2, 0.06 * u, 0.6, 0))
		}
	}
	// rider astride: hips on the back, legs down the flanks, torso upright (leaning with the horse)
	const s = 1.75 * u, rider = [], seat = R(v(0, 1.47 * u, -0.05 * u))
	for (const side of [-1, 1]) {
		const hip = v(seat.x + 0.08 * side * s, seat.y, seat.z), kn = R(v(0.3 * side * u, 1.22 * u, 0.22 * u)), ank = R(v(0.27 * side * u, 0.82 * u, 0.1 * u))
		rider.push(limb(hip, kn, 0.065 * s, 0.05 * s, 6), limb(kn, ank, 0.048 * s, 0.04 * s, 6))
	}
	const lean = rot * 0.5, top = v(seat.x, seat.y + 0.33 * s * Math.cos(lean), seat.z + 0.33 * s * Math.sin(lean))
	rider.push(limb(seat, top, 0.12 * s, 0.135 * s, 9, 0.64))
	const shL = v(-0.135 * s, top.y - 0.01 * s, top.z), shR = v(0.135 * s, top.y - 0.01 * s, top.z)
	rider.push(ball(shL, 0.05 * s, 1, 0), ball(shR, 0.05 * s, 1, 0))
	const arms = o.arms || ['forward', 'raised'], dy = top.y - 0.795 * s
	for (const [i, side] of [[0, -1], [1, 1]]) {
		const P = ARMS[arms[i]] || ARMS.forward, sh = side < 0 ? shL : shR
		const e = v(P[0][0] * side * s, P[0][1] * s + dy, P[0][2] * s + top.z), h = v(P[1][0] * side * s, P[1][1] * s + dy, P[1][2] * s + top.z)
		rider.push(limb(sh, e, 0.04 * s, 0.033 * s, 6), limb(e, h, 0.033 * s, 0.026 * s, 6))
		if (arms[i] === 'raised' && o.sword) rider.push(limb(h, v(h.x, h.y + 0.75 * u, h.z + 0.15 * u), 0.018 * u, 0.008 * u, 4))
	}
	head(rider, v(top.x, top.y + 0.075 * s, top.z), s)
	return [...horse, ...rider]
}
// bust: chest and shoulders, neck, head; b = bust height
function bust(b) {
	const parts = []
	parts.push(limb(v(0, 0, 0), v(0, 0.5 * b, 0), 0.3 * b, 0.36 * b, 10, 0.55))
	parts.push(ball(v(-0.3 * b, 0.48 * b, 0), 0.12 * b, 0.8, 0), ball(v(0.3 * b, 0.48 * b, 0), 0.12 * b, 0.8, 0))
	parts.push(limb(v(0, 0.48 * b, 0), v(0, 0.66 * b, 0.02 * b), 0.11 * b, 0.1 * b, 7))
	parts.push(ball(v(0, 0.8 * b, 0.03 * b), 0.17 * b, 1.18))
	return parts
}
// stele / obelisk / column / slab / arch; w = width, h = height
function stele(m, h) {
	const w = m.w || Math.max(0.8, h * (m.shape === 'obelisk' ? 0.12 : 0.35)), d = m.d || w * (m.shape === 'slab' ? 0.25 : 1)
	switch (m.shape) {
		case 'obelisk': {
			const g = new THREE.CylinderGeometry(w * 0.32, w * 0.5, h * 0.92, 4, 1).rotateY(Math.PI / 4).translate(0, h * 0.46, 0)
			const tip = new THREE.ConeGeometry(w * 0.32, h * 0.08, 4).rotateY(Math.PI / 4).translate(0, h * 0.96, 0)
			return [flat(g), flat(tip)]
		}
		case 'column': return [cyl(w / 2, w * 0.42, h * 0.94), cyl(w * 0.6, w * 0.6, h * 0.06, h * 0.94, 4)]
		case 'arch': { // two piers and a lintel
			return [box(w * 0.22, h * 0.85, d, -w * 0.39), box(w * 0.22, h * 0.85, d, w * 0.39), box(w, h * 0.15, d, 0, h * 0.85)]
		}
		case 'disc': return [flat(new THREE.CylinderGeometry(w / 2, w / 2, d, 28).rotateX(Math.PI / 2).translate(0, w / 2, 0))]
		case 'pylon': return [box(w * 0.4, h, d * 0.4, -w * 0.3), box(w * 0.4, h, d * 0.4, w * 0.3)]
		default: return [box(w, h, d)]
	}
}
// pedestal: block (base step, shaft, cornice) | tall (tapering) | column | rock | stepped | none
function pedestal(m, h, w, d) {
	if (!h || m.ped === 'none') return []
	switch (m.ped) {
		case 'column': return [cyl(w * 0.62, w * 0.62, h * 0.12), cyl(w * 0.46, w * 0.42, h * 0.78, h * 0.12), cyl(w * 0.56, w * 0.56, h * 0.1, h * 0.9)]
		case 'rock': {
			const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position
			for (let i = 0; i < p.count; i++) {
				const j = Math.sin(i * 12.9898 + p.getX(i) * 78.233) * 43758.5453, r = 0.85 + 0.3 * (j - Math.floor(j))
				p.setXYZ(i, p.getX(i) * r * w * 0.6, Math.max(0, p.getY(i) + 1) / 2 * h, p.getZ(i) * r * d * 0.6)
			}
			g.computeVertexNormals()
			return [flat(g)]
		}
		case 'octagon': return [cyl(w * 0.75, w * 0.75, h * 0.14, 0, 8), cyl(w * 0.6, w * 0.52, h * 0.76, h * 0.14, 8), cyl(w * 0.62, w * 0.62, h * 0.1, h * 0.9, 8)]
		case 'tall': return [box(w * 1.35, h * 0.08, d * 1.35), flat(new THREE.CylinderGeometry(w * 0.5 * Math.SQRT2, w * 0.62 * Math.SQRT2, h * 0.84, 4).rotateY(Math.PI / 4).scale(1, 1, d / w).translate(0, h * 0.5, 0)), box(w * 1.08, h * 0.08, d * 1.08, 0, h * 0.92)]
		case 'fins': { // a slim shaft ringed by radial blades that splay out at the foot (Koroğlu)
			const out = [cyl(w * 0.32, w * 0.46, h, 0, 10)]
			const P = [[0.25, 0], [1.7, 0], [1.7, 0.05], [0.8, 0.5], [0.5, 0.92], [0.25, 0.92]].map(([r, y]) => [r * w, y * h]), t = w * 0.08
			const V = (k, z) => [P[k][0], P[k][1], z]
			for (let i = 0; i < 8; i++) {
				const pos = [], q = (A, B, C, D) => pos.push(...A, ...B, ...C, ...A, ...C, ...D)
				for (let k = 0; k < P.length; k++) { const n = (k + 1) % P.length; q(V(k, -t), V(n, -t), V(n, t), V(k, t)) }
				for (let k = 1; k < P.length - 1; k++) pos.push(...V(0, t), ...V(k, t), ...V(k + 1, t), ...V(0, -t), ...V(k + 1, -t), ...V(k, -t)) // faces, fanned from the inner foot
				const g = new THREE.BufferGeometry()
				g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
				g.rotateY(i * Math.PI / 4); g.computeVertexNormals(); out.push(g)
			}
			return out
		}
		case 'stepped': return [box(w * 1.8, h * 0.18, d * 1.8), box(w * 1.4, h * 0.18, d * 1.4, 0, h * 0.18), box(w, h * 0.58, d, 0, h * 0.36), box(w * 1.08, h * 0.06, d * 1.08, 0, h * 0.94)]
		default: return [box(w * 1.22, Math.min(0.4, h * 0.14), d * 1.22), box(w, h * 0.8, d, 0, Math.min(0.4, h * 0.14)), box(w * 1.08, h * 0.08, d * 1.08, 0, h * 0.92)]
	}
}

// sizes by kind when the spec gives none: figure height, pedestal height
const DEFAULTS = { standing: [3.2, 3.0], seated: [2.6, 2.2], equestrian: [5, 3.5], bust: [1.1, 2.0], group: [3, 1.6], stele: [6, 0.6], sculpture: [2, 0.4] }
const paint = (g, hex) => {
	const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3)
	for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
	g.setAttribute('color', new THREE.BufferAttribute(a, 3))
	return g
}

// one monument in local coordinates: { metal: [geometries], stone: [geometries] }
export function monumentParts(m) {
	const [fh0, ph0] = DEFAULTS[m.k] || DEFAULTS.standing
	let fh = m.fh ?? (m.th && m.ph != null ? m.th - m.ph : null), ph = m.ph ?? (m.th && m.fh ? m.th - m.fh : null)
	if (fh == null && ph == null && m.th) { fh = m.th * (fh0 / (fh0 + ph0)); ph = m.th - fh }
	fh = fh ?? fh0; ph = ph ?? ph0
	const figCol = METAL[m.metal] ?? STONE[m.metal] ?? METAL.bronze, stoneCol = STONE[m.stone] ?? STONE.grey
	const figIsMetal = m.metal == null || m.metal in METAL
	let fig = [], seatParts = [], w = m.pw, d = m.pd
	switch (m.k) {
		case 'seated': { const r = seated(fh / 0.78, m); fig = r.parts; seatParts = r.seatParts; w ??= fh * 0.62; d ??= fh * 0.7; break }
		case 'equestrian': fig = equestrian(fh / (m.rear ? 2.9 : 2.65), m); w ??= fh * 0.28; d ??= fh * (m.rear ? 0.5 : 0.95); break
		case 'bust': fig = bust(fh); w ??= fh * 0.65; d ??= w; break
		case 'group': {
			const n = m.n || 3, gap = fh * 0.3
			for (let i = 0; i < n; i++) {
				const x = (i - (n - 1) / 2) * gap, sc = i === (n - 1) / 2 ? 1 : 0.92
				fig.push(...standing(fh * sc, { arms: m.arms?.[i] || ['down', i % 2 ? 'forward' : 'chest'], coat: m.coats?.[i] || m.coat }).map(g => g.translate(x, 0, i % 2 ? -0.1 * fh : 0)))
			}
			w ??= gap * n + fh * 0.2; d ??= fh * 0.4
			break
		}
		case 'stele': fig = stele(m, fh); w ??= (m.w || Math.max(0.8, fh * 0.35)) * 1.4; d ??= (m.d || w) * 1.2; break
		case 'sculpture': fig = m.shape ? stele(m, fh) : standing(fh, m); w ??= fh * 0.35; d ??= w; break
		default: fig = standing(fh, m); w ??= Math.max(0.9, fh * 0.36); d ??= w
	}
	// a downloaded scan stands on the pedestal instead (buildMonuments loads it): keep only the pedestal
	if (m.model) { fig = []; seatParts = [] }
	// a backdrop behind the figure (an arch, a wall, a pylon), on the pedestal: { shape, w, h, d, metal }
	if (m.back) {
		const b = m.back, bg = stele({ shape: b.shape, w: b.w, d: b.d || 0.6 }, b.h).map(g => g.translate(0, 0, -(d || 1) * 0.45))
		if (b.metal && !b.color) fig.push(...bg); else seatParts.push(...bg.map(g => (g.userData.stone = 1, g.userData.col = b.color && parseInt(b.color, 16), g)))
	}
	// a dragon coiled round the feet (Bahram Gur): bronze loops on the pedestal
	if (m.dragon) for (let i = 0; i < 4; i++) {
		const r = fh * (0.16 + 0.05 * i)
		fig.push(flat(new THREE.TorusGeometry(r, fh * 0.035, 6, 14, Math.PI * (1.1 + 0.2 * i)).rotateX(Math.PI / 2).rotateZ(0.25 * (i % 2 ? 1 : -1)).rotateY(i * 1.7).translate(0, 0.05 + 0.08 * i * fh * 0.1, 0)))
	}
	const ped = pedestal(m, ph, w, d)
	// paving around the pedestal (none where the spec says the monument stands on a lawn or a rock)
	const apron = m.apron !== 0 && m.ped !== 'rock' ? box(w * 1.3 + 2 * (m.apron || 1.2), 0.14, d * 1.3 + 2 * (m.apron || 1.2), 0, -0.04) : null
	// stele and abstract forms are the stone's own colour unless the spec says metal
	const figStone = (m.k === 'stele' || (m.k === 'sculpture' && m.shape)) && !m.metal
	const lift = g => g.translate(0, ph, 0)
	const out = { metal: [], stone: [] }
	// flower beds round the pedestal of a statue or bust (red and yellow, as the city plants them)
	if (m.flowers !== 0 && ph > 0.8 && m.ped !== 'rock' && m.apron !== 0 && ['standing', 'seated', 'equestrian', 'bust', 'group'].includes(m.k)) {
		const ow = w * 0.61 + 0.15, od = d * 0.61 + 0.15, bw = 0.55
		const beds = [box(ow * 2 + bw * 2, 0.22, bw, 0, 0.06, od + bw / 2), box(ow * 2 + bw * 2, 0.22, bw, 0, 0.06, -od - bw / 2), box(bw, 0.22, od * 2, ow + bw / 2, 0.06, 0), box(bw, 0.22, od * 2, -ow - bw / 2, 0.06, 0)]
		beds.forEach((g, i) => out.stone.push(paint(g, i % 2 ? 0xc9a227 : 0xb3202a)))
	}
	for (const g of ped) out.stone.push(paint(g, stoneCol))
	if (apron) out.stone.push(paint(apron, STONE.pave))
	for (const g of fig) (figStone || !figIsMetal ? out.stone : out.metal).push(paint(lift(g), figStone ? stoneCol : figCol))
	for (const g of seatParts) (figIsMetal && !g.userData.stone ? out.metal : out.stone).push(paint(lift(g), g.userData.col ?? (figIsMetal && !g.userData.stone ? figCol : stoneCol)))
	return out
}

export function buildMonuments(doc, proj, ground) {
	const metal = [], stone = []
	const place = (list, x, z, ry, base) => list.map(g => {
		g.rotateY(ry); g.translate(x, 0, z)
		g.setAttribute('aTBase', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(base), 1))
		return g
	})
	const spots = [], models = []
	for (const m of doc.monuments || []) {
		const [x, z] = proj(...m.at), ry = Math.PI - (m.f || 0) * Math.PI / 180 // bearing -> rotation of local +z
		const parts = monumentParts(m), base = ground(x, z)
		metal.push(...place(parts.metal, x, z, ry, base)); stone.push(...place(parts.stone, x, z, ry, base))
		spots.push({ x, z, r: Math.max(1.2, (m.pw || 2) * 0.8) })
		if (m.model) models.push({ m, x, z, ry, base })
	}
	const group = new THREE.Group()
	// floodlit at night: a warm glow on bronze and stone (update(night))
	const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.48, envMapIntensity: 0.6, emissive: 0xffc98a, emissiveIntensity: 0 })
	const stoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, flatShading: true, envMapIntensity: 0.35, emissive: 0xffd9a8, emissiveIntensity: 0 })
	if (metal.length) {
		const mesh = new THREE.Mesh(mergeGeometries(metal), metalMat)
		mesh.castShadow = mesh.receiveShadow = true; group.add(mesh)
	}
	if (stone.length) {
		const mesh = new THREE.Mesh(mergeGeometries(stone), stoneMat)
		mesh.castShadow = mesh.receiveShadow = true; group.add(mesh)
	}
	terrainMode(group, 'base')
	// scanned figures (data/models/<model>.glb): scaled to the figure height, centred on the pedestal top;
	// the scan's own +z is the way the figure faces
	for (const { m, x, z, ry, base } of models) {
		const holder = new THREE.Group()
		holder.position.set(x, base + (m.ph ?? 0), z); holder.rotation.y = ry
		group.add(holder)
		loadGLB(new URL(`../data/models/${m.model}.glb?v=1`, import.meta.url)).then(obj => {
			if (!obj) return
			const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3()), k = (m.fh || 2.5) / (box.max.y - box.min.y)
			obj.position.set(-c.x, -box.min.y, -c.z)
			const fit = new THREE.Group(); fit.scale.setScalar(k); fit.add(obj); holder.add(solidify(fit))
			terrainMode(holder, 'off')
		})
	}
	const update = night => { metalMat.emissiveIntensity = 0.09 * night; stoneMat.emissiveIntensity = 0.05 * night }
	return { group, spots, update, count: (doc.monuments || []).length }
}
