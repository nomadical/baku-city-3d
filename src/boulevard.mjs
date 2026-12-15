// Seaside Boulevard landmarks over OSM outlines, modelled from Wikimedia Commons photos and Esri aerial
// imagery (reference only):
// - Hilton Baku (2011, 25 floors): a blue glass slab on a cream stone podium, a cream crown band with
//   square windows, and the rounded glass drum in the middle of its seaward face that rises above the slab
//   to the revolving 360 Bar.
// - Park Bulvar (2010): the mall's silver shell roof, one barrel vault along the building that rounds off
//   at both ends, over a glazed ground floor; the flat central block with its skylight; the two glass
//   bubbles at the ends.
import * as THREE from 'three'
import { Mesher, material } from './stadiumMall.mjs?v=6'
import { orientedBox } from './footprint.mjs?v=1'

const open = P => (P.length > 1 && P[0][0] === P.at(-1)[0] && P[0][1] === P.at(-1)[1] ? P.slice(0, -1) : P)
const ccw = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1] } return a < 0 ? P : P.slice().reverse() }

// any simple polygon as a flat cap (the Mesher's cap is for convex ones)
function capAny(m, P, y, col, o = {}) {
	const tris = THREE.ShapeUtils.triangulateShape(P.map(([x, z]) => new THREE.Vector2(x, z)), [])
	for (const [a, b, c] of tris) m.tri([P[a][0], y, P[a][1]], [P[b][0], y, P[b][1]], [P[c][0], y, P[c][1]], col, { face: 1, ...o })
}
// polygon grown (d > 0) or shrunk along its edge normals; P counter-clockwise in (x, z) seen from above
function offset(P, d) {
	const n = P.length, out = []
	for (let i = 0; i < n; i++) {
		const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n]
		const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [c[0] - b[0], c[1] - b[1]]
		const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1
		const n1 = [e1[1] / l1, -e1[0] / l1], n2 = [e2[1] / l2, -e2[0] / l2]
		const s = [n1[0] + n2[0], n1[1] + n2[1]], sl = Math.hypot(...s) || 1, cos = Math.max(0.35, (s[0] * n1[0] + s[1] * n1[1]) / sl)
		out.push([b[0] - s[0] / sl * d / cos, b[1] - s[1] / sl * d / cos])
	}
	return out
}

// ---------- Hilton Baku ----------
const H_GLASS = 0x2a578c, H_SPAN = 0x6f93b8, H_STONE = 0xd8c9a3, H_DRUM = 0x3a73ad, H_ROOF = 0x8a8f94
export function hilton(spec, proj, uNight) {
	const P = ccw(open(spec.ring).map(([lon, lat]) => proj(lon, lat)))
	const box = orientedBox(P), m = new Mesher()
	const POD = spec.podium, SLAB = spec.h, CROWN = spec.crown, DRUM = spec.drum
	// the podium: cream stone with a window grid, a little proud of the tower
	const pod = offset(P, 1.2)
	m.wall(pod, 0, POD, H_STONE, { k: 5 }, true)
	capAny(m, pod, POD, H_ROOF)
	// the slab: blue glass in floor bands (glass, then a paler spandrel); the crown band in cream stone
	// with square windows
	const bands = (Q, y0, y1, glass, spandrel) => {
		const n = Math.round((y1 - y0) / 3.5), fh = (y1 - y0) / n
		for (let i = 0; i < n; i++) {
			const y = y0 + i * fh
			m.wall(Q, y, y + fh * 0.72, glass, { em: [0.02, 0.03, 0.05] }, true)
			m.wall(Q, y + fh * 0.72, y + fh, spandrel, {}, true)
		}
	}
	bands(P, POD, SLAB, H_GLASS, H_SPAN)
	m.wall(P, SLAB, CROWN, H_STONE, { k: 5 }, true)
	const parapet = offset(P, 0.3)
	m.wall(parapet, CROWN, CROWN + 1.2, H_STONE, {}, true)
	capAny(m, P, CROWN, H_ROOF)
	// a setback plant storey on the roof
	const top = offset(P, -5)
	m.wall(top, CROWN, CROWN + 4, H_STONE, {}, true)
	capAny(m, top, CROWN + 4, H_ROOF)
	// the drum: middle of the long face towards the sea (east), half outside it
	const s = box.vx > 0 ? 1 : -1, nx = box.vx * s, nz = box.vz * s
	const R = spec.drumR, cx = box.cx + nx * (box.hs - R * 0.35), cz = box.cz + nz * (box.hs - R * 0.35)
	const SEG = 28, ring = y => Array.from({ length: SEG }, (_, i) => { const a = i / SEG * 2 * Math.PI; return [cx + Math.cos(a) * R, y, cz + Math.sin(a) * R] })
	const ringPts = ring(0).map(p => [p[0], p[2]])
	bands(ringPts, POD, DRUM, H_DRUM, 0x7aa3c9)
	// the 360 Bar: a glass band, wider, under a flat cap
	const bar = Array.from({ length: SEG }, (_, i) => { const a = i / SEG * 2 * Math.PI; return [cx + Math.cos(a) * (R + 0.8), cz + Math.sin(a) * (R + 0.8)] })
	m.wall(bar, DRUM, DRUM + 4.5, 0x24384d, { k: 2, em: [0.25, 0.2, 0.12] }, true)
	m.wall(bar, DRUM + 4.5, DRUM + 5.5, H_STONE, {}, true)
	m.cap(bar, DRUM + 5.5, H_ROOF)
	return m.mesh(material(uNight))
}

// ---------- Park Bulvar ----------
const PB_SHELL = 0xc4c8cb, PB_GLASS = 0x2e3c46, PB_STONE = 0xb9b2a5, PB_BLOCK = 0xd7d3cb, PB_SKY = 0x26333d, PB_BUBBLE = 0x5f8aa3
export function parkBulvar(spec, proj, uNight) {
	const P = ccw(open(spec.ring).map(([lon, lat]) => proj(lon, lat)))
	const box = orientedBox(P), m = new Mesher()
	const E = spec.eave, T = spec.h
	// ground floors: glass behind a stone plinth all round
	m.wall(P, 0, 0.8, PB_STONE, {}, true)
	m.wall(P, 0.8, E, PB_GLASS, { k: 2 }, true)
	// cross-sections across the long axis: where the line meets the outline
	const across = l => {
		const ox = box.cx + box.ux * l, oz = box.cz + box.uz * l
		let w0 = Infinity, w1 = -Infinity
		for (let i = 0; i < P.length; i++) {
			const a = P[i], b = P[(i + 1) % P.length]
			const la = (a[0] - box.cx) * box.ux + (a[1] - box.cz) * box.uz, lb = (b[0] - box.cx) * box.ux + (b[1] - box.cz) * box.uz
			if ((la - l) * (lb - l) > 0 || la === lb) continue
			const t = (l - la) / (lb - la), x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t
			const w = (x - ox) * box.vx + (z - oz) * box.vz
			w0 = Math.min(w0, w); w1 = Math.max(w1, w)
		}
		return w0 < w1 ? [w0, w1] : null
	}
	const L0 = -box.hl + 0.3, L1 = box.hl - 0.3, NS = Math.ceil((L1 - L0) / 2.5), NA = 14
	let Wmax = 0
	const secs = []
	for (let i = 0; i <= NS; i++) { const l = L0 + (L1 - L0) * i / NS, w = across(l); secs.push(w && [l, ...w]); if (w) Wmax = Math.max(Wmax, w[1] - w[0]) }
	// the vault: a near-semicircular profile across, its crown lower where the building narrows (round ends)
	const pt = (l, w0, w1, t) => {
		const wid = w1 - w0, crown = E + (T - E) * Math.min(1, wid / (Wmax * 0.8)) ** 0.6
		const w = w0 + wid * t, y = E + (crown - E) * Math.sin(Math.PI * t) ** 0.55
		return [box.cx + box.ux * l + box.vx * w, y, box.cz + box.uz * l + box.vz * w]
	}
	for (let i = 0; i < NS; i++) {
		const a = secs[i], b = secs[i + 1]
		if (!a || !b) continue
		for (let j = 0; j < NA; j++) {
			const t0 = j / NA, t1 = (j + 1) / NA
			// panel seams every few sections: a slightly darker strip
			const col = i % 4 === 0 ? 0xb3b8bc : PB_SHELL
			m.quad(pt(a[0], a[1], a[2], t0), pt(a[0], a[1], a[2], t1), pt(b[0], b[1], b[2], t1), pt(b[0], b[1], b[2], t0), col, { face: 1 })
		}
	}
	// gable ends of the vault: closed down to the eave
	for (const s of [secs.find(Boolean), [...secs].reverse().find(Boolean)]) {
		const c = pt(s[0], s[1], s[2], 0.5); c[1] = E
		for (let j = 0; j < NA; j++) m.tri(c, pt(s[0], s[1], s[2], j / NA), pt(s[0], s[1], s[2], (j + 1) / NA), PB_SHELL)
	}
	// the flat block over the middle, with its dark skylight
	if (spec.block) {
		const B = ccw(open(spec.block).map(([lon, lat]) => proj(lon, lat)))
		m.wall(B, E, spec.blockH, PB_BLOCK, { k: 5 }, true)
		capAny(m, B, spec.blockH, PB_BLOCK)
		const S = offset(B, -B.reduce((a, p, i) => Math.min(a, Math.hypot(p[0] - B[(i + 1) % B.length][0], p[1] - B[(i + 1) % B.length][1])), 1e9) * 0.28)
		capAny(m, S, spec.blockH + 0.15, PB_SKY, { em: [0.12, 0.1, 0.07] })
	}
	// glass bubbles at the ends
	for (const [lon, lat, r] of spec.bubbles || []) {
		const [x, z] = proj(lon, lat), SEG = 20, RING = 8
		const p = (i, j) => { const a = i / SEG * 2 * Math.PI, b = j / RING * Math.PI / 2; return [x + Math.cos(a) * Math.cos(b) * r, E * 0.8 + Math.sin(b) * r * 0.85, z + Math.sin(a) * Math.cos(b) * r] }
		for (let i = 0; i < SEG; i++) for (let j = 0; j < RING; j++) m.quad(p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1), PB_BUBBLE, { k: 2, face: 1, em: [0.05, 0.07, 0.09] })
	}
	return m.mesh(material(uNight))
}

// ---------- Little Venice: canals round planted islands, two arched footbridges ----------
// OSM's water outline (w356483868); islands and bridges traced on Esri aerial imagery (reference only).
// The pool sits on the boulevard's paving: water a little above the ground, a stone kerb round it.
const LV_KERB = 0xd9d2c3, LV_BED = 0x6e7f4d, LV_BED_SIDE = 0xbfb6a3, LV_BRIDGE = 0xeeeae2
export function littleVenice(spec, proj, ground, uNight) {
	const P = ccw(open(spec.ring).map(([lon, lat]) => proj(lon, lat)))
	const gs = P.map(([x, z]) => ground(x, z)), base = gs.reduce((a, b) => a + b, 0) / gs.length, low = Math.min(...gs)
	const W = base + 0.35, box = orientedBox(P), m = new Mesher(), group = new THREE.Group()
	// kerb: a stone rim, 0.4 m above the water, down into the ground
	const outer = offset(P, 0.6)
	m.wall(outer, low - 0.5, W + 0.4, LV_KERB, {}, true)
	m.wall(P, W - 0.2, W + 0.4, LV_KERB, {}, true)
	for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length; m.quad([P[i][0], W + 0.4, P[i][1]], [P[j][0], W + 0.4, P[j][1]], [outer[j][0], W + 0.4, outer[j][1]], [outer[i][0], W + 0.4, outer[i][1]], LV_KERB, { face: 1 }) }
	// islands: planted beds in stone boxes, along the canals' axis
	for (const [lon, lat, w, l] of spec.beds) {
		const [x, z] = proj(lon, lat), hw = w / 2, hl = l / 2
		const Q = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([a, b]) => [x + box.ux * a + box.vx * b, z + box.uz * a + box.vz * b])
		m.wall(Q, W - 0.3, W + 0.6, LV_BED_SIDE, {}, true)
		m.cap(Q, W + 0.6, LV_BED)
	}
	// footbridges: a deck arching 1.2 m over the water, low parapets either side
	for (const [a, b] of spec.bridges) {
		const A = proj(...a), B = proj(...b), d = [B[0] - A[0], B[1] - A[1]], L = Math.hypot(...d), u = [d[0] / L, d[1] / L], n = [-u[1], u[0]]
		const N = 10, pt = (t, s, y) => [A[0] + d[0] * t + n[0] * s, W + 0.4 + 1.2 * Math.sin(Math.PI * t) + y, A[1] + d[1] * t + n[1] * s]
		for (let i = 0; i < N; i++) {
			const t0 = i / N, t1 = (i + 1) / N
			m.quad(pt(t0, -1.6, 0), pt(t1, -1.6, 0), pt(t1, 1.6, 0), pt(t0, 1.6, 0), LV_BRIDGE, { face: 1 })
			m.quad(pt(t0, -1.6, -0.35), pt(t1, -1.6, -0.35), pt(t1, 1.6, -0.35), pt(t0, 1.6, -0.35), LV_BRIDGE, { face: -1 })
			for (const s of [-1.6, 1.6]) m.quad(pt(t0, s, -0.35), pt(t1, s, -0.35), pt(t1, s, 0.9), pt(t0, s, 0.9), LV_BRIDGE)
		}
	}
	group.add(m.mesh(material(uNight)))
	// the water: turquoise (the pools are tiled), glossy
	const water = new Mesher()
	capAny(water, P, W, 0x2d8793)
	const wm = water.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1 }))
	wm.castShadow = false
	group.add(wm)
	return group
}

// ---------- the boulevard's sea balustrade ----------
// White stone along the promenade's sea wall: plinth, a panel between square posts every 3 m, a cap rail.
// The line is OSM's coastline from Deniz Mall to Port Baku, 0.8 m inland (scripts/build_landmarks.mjs).
const RAIL = 0xe7e1d4, RAIL_DARK = 0xcfc8b8
export function boulevardRail(spec, proj, ground, uNight) {
	const m = new Mesher()
	for (const line of spec.lines) {
		const P = line.map(([lon, lat]) => proj(lon, lat))
		// resample every 3 m: posts at the samples, panels between
		const S = [P[0]]
		for (let i = 1; i < P.length; i++) {
			const a = P[i - 1], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(L / 3))
			for (let j = 1; j <= k; j++) S.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k])
		}
		const G = S.map(([x, z]) => ground(x, z))
		for (let i = 0; i < S.length; i++) {
			const [x, z] = S[i], y = G[i]
			const q = [[x - 0.22, z - 0.22], [x + 0.22, z - 0.22], [x + 0.22, z + 0.22], [x - 0.22, z + 0.22]]
			m.prism(q, y - 0.3, y + 1.15, RAIL)
			if (i === 0) continue
			const [px, pz] = S[i - 1], py = G[i - 1], d = [x - px, z - pz], L = Math.hypot(...d) || 1, n = [-d[1] / L, d[0] / L]
			const side = (o, y0a, y0b, y1a, y1b, col) => m.quad([px + n[0] * o, py + y0a, pz + n[1] * o], [x + n[0] * o, y + y0b, z + n[1] * o], [x + n[0] * o, y + y1b, z + n[1] * o], [px + n[0] * o, py + y1a, pz + n[1] * o], col)
			// plinth, panel, cap rail (each a thin slab seen from both sides)
			for (const o of [-0.17, 0.17]) side(o, -0.3, -0.3, 0.25, 0.25, RAIL_DARK)
			for (const o of [-0.08, 0.08]) side(o, 0.25, 0.25, 0.95, 0.95, RAIL)
			for (const o of [-0.14, 0.14]) side(o, 0.95, 0.95, 1.08, 1.08, RAIL)
			m.quad([px - n[0] * 0.14, py + 1.08, pz - n[1] * 0.14], [x - n[0] * 0.14, y + 1.08, z - n[1] * 0.14], [x + n[0] * 0.14, y + 1.08, z + n[1] * 0.14], [px + n[0] * 0.14, py + 1.08, pz + n[1] * 0.14], RAIL, { face: 1 })
		}
	}
	return m.mesh(material(uNight))
}
