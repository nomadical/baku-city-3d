// Reuses the 3D Warehouse models of ordinary apartment blocks on the other blocks of the same standard design:
// an OSM building of the same outline (its bounding rectangle within a metre or so of the model's, then the
// model's outline, turned onto the building's long axis either way round, covering it and covered by it:
// overlap over union at least 0.8 on a 0.5 m raster) and of about the same height gets a copy of the model.
// Soviet series blocks repeat by the hundred, so one well-modelled block stands in for its twins nearby.
//   node scripts/reuse_blocks.mjs data/warehouse.json data/buildings.json data/block_reuse.json
// Reads per model its outline (warehouse.json `ring`/`rings`, lon/lat) and writes per model the copies
// [{ model, at: [lon, lat], rot (radians about +y, applied to the model's own x/z), key }] where key
// names the OSM ring the copy replaces (its first vertex), for the landmark filter.
import fs from 'node:fs'

const [whFile, bFile, outFile] = process.argv.slice(2)
const KX = 84850, KZ = 110540
const proj = ([lon, lat]) => [(lon - 49.85) * KX, -(lat - 40.375) * KZ]

// the reusable models: ordinary blocks (not the one-off towers, institutes and historic houses) and their
// heights (the import's measure); a twin's OSM height must be within a quarter of it
// (only the two five-storey khrushchyovka models: the others are one-off designs, their copies looked wrong
// on the plain towers of the same outline)
const REUSE = { house_2: 17.1, house_3: 18.2 }
const REACH = 20000 // the standard series (the five-storey khrushchyovka, the nine-storey point block) stand all over the city

function pip([x, z], R) {
	let c = false
	for (let i = 0, j = R.length - 1; i < R.length; j = i++) if ((R[i][1] > z) !== (R[j][1] > z) && x < (R[j][0] - R[i][0]) * (z - R[i][1]) / (R[j][1] - R[i][1]) + R[i][0]) c = !c
	return c
}
// overlap over union of two rings on a 0.5 m raster
function iou(A, B) {
	let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
	for (const [x, z] of A.concat(B)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
	let i = 0, u = 0
	for (let x = x0 + 0.25; x < x1; x += 0.5) for (let z = z0 + 0.25; z < z1; z += 0.5) { const a = pip([x, z], A), b = pip([x, z], B); if (a && b) i++; if (a || b) u++ }
	return u ? i / u : 0
}

function hull(P) {
	P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])
	const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = []
	for (const p of P) { while (lo.length >= 2 && cr(lo.at(-2), lo.at(-1), p) <= 0) lo.pop(); lo.push(p) }
	for (const p of P.reverse()) { while (up.length >= 2 && cr(up.at(-2), up.at(-1), p) <= 0) up.pop(); up.push(p) }
	return lo.slice(0, -1).concat(up.slice(0, -1))
}
const area = R => { let a = 0; for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length]; a += p[0] * q[1] - q[0] * p[1] } return Math.abs(a) / 2 }
// minimum-area bounding rectangle: { cx, cz, L (long side), W, ang (direction of the long side), fill }
function obb(pts, ringArea) {
	const H = hull(pts); let best = null
	for (let i = 0; i < H.length; i++) {
		const p = H[i], q = H[(i + 1) % H.length], a = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(a), s = Math.sin(a)
		let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
		for (const [x, z] of H) { const u = x * c + z * s, v = -x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v) }
		const A = (u1 - u0) * (v1 - v0)
		if (!best || A < best.A) {
			const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, long = u1 - u0 >= v1 - v0
			best = { A, cx: um * c - vm * s, cz: um * s + vm * c, L: Math.max(u1 - u0, v1 - v0), W: Math.min(u1 - u0, v1 - v0), ang: long ? a : a + Math.PI / 2 }
		}
	}
	best.fill = ringArea / best.A
	return best
}

const wh = JSON.parse(fs.readFileSync(whFile, 'utf8')).models
const B = JSON.parse(fs.readFileSync(bFile, 'utf8')).buildings
const models = []
for (const m of wh) {
	if (!(m.name in REUSE)) continue
	const at = proj(m.at), rings = (m.rings || [m.ring]).map(r => r.map(p => { const [x, z] = proj(p); return [x - at[0], z - at[1]] }))
	if (rings.length !== 1) { console.warn('skip', m.name, 'several outlines'); continue }
	const R = rings[0].slice(0, -1), o = obb(R, area(R))
	models.push({ m, at, o, R, h: REUSE[m.name] })
	console.log(m.name, 'L', o.L.toFixed(1), 'W', o.W.toFixed(1), 'fill', o.fill.toFixed(2))
}

const out = []
let n = 0
const place = (M, o, flip) => {
	// turn the model's long axis onto the building's (either way round), then move its outline's rectangle
	// centre onto the building's: at = where the model's origin goes
	const rot = -(o.ang - M.o.ang) + (flip ? Math.PI : 0), c = Math.cos(rot), s = Math.sin(rot)
	// three.js rotation about +y maps (x, z) to (x cos + z sin, -x sin + z cos)
	const T = ([x, z]) => [x * c + z * s, -x * s + z * c], [ox, oz] = T([M.o.cx, M.o.cz])
	const x = o.cx - ox, z = o.cz - oz
	return { rot, x, z, ring: M.R.map(p => { const [u, v] = T(p); return [u + x, v + z] }) }
}
for (const b of B) {
	if (b.k > 2 || b.g || b.r.length < 5 || b.r.length > 40) continue // residential or untagged, not glass
	const P = b.r.slice(0, -1).map(proj), A = area(P)
	if (A < 150) continue
	const o = obb(P, A)
	let best = null
	for (const M of models) {
		if (Math.abs(o.L - M.o.L) > Math.max(1.5, 0.03 * M.o.L) || Math.abs(o.W - M.o.W) > 1.5) continue
		if (Math.abs(b.h - M.h) > 0.25 * M.h) continue
		if (Math.hypot(o.cx - M.at[0], o.cz - M.at[1]) > REACH) continue
		if (Math.hypot(o.cx - M.at[0] - M.o.cx, o.cz - M.at[1] - M.o.cz) < 6) continue // the model's own building
		for (const flip of [false, true]) {
			const pl = place(M, o, flip), q = iou(pl.ring, P)
			// equal fits (two models of one series) alternate by the building, for variety
			const tie = best && Math.abs(q - best.q) < 0.01 && (b.r.length + Math.round(b.r[0][0] * 1e6)) % 2
			if (q >= 0.8 && (!best || q > best.q + 0.01 || tie)) best = { M, q, ...pl }
		}
	}
	if (!best) continue
	out.push({ model: best.M.m.name, at: [+(49.85 + best.x / KX).toFixed(7), +(40.375 - best.z / KZ).toFixed(7)], rot: +best.rot.toFixed(4), fit: +best.q.toFixed(2), key: `${b.r[0][0]},${b.r[0][1]}` })
	n++
}
const per = {}; for (const c of out) per[c.model] = (per[c.model] || 0) + 1
console.log('copies', n, per)
fs.writeFileSync(outFile, JSON.stringify({ source: 'copies of the 3D Warehouse block models (data/warehouse.json) on OSM buildings of the same outline', copies: out }))
