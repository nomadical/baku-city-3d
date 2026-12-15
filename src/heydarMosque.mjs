// Heydar Mosque (2014, Ədalət Məmmədov), Shirvan-Absheron style, from a Wikimedia Commons photo and Esri
// aerial imagery (reference only) over OSM's outlines: a sandstone prayer hall (w387570161), its main dome
// on a drum (w387570160, 55 m outside), a second dome (w1312434909, 35 m) and a small one (w1312434907);
// four 95 m minarets round the main dome (not mapped: placed square to the hall); a tall arched portal
// over the steps on the side facing the square; crenellated parapets.
import * as THREE from 'three'
import { Mesher, material } from './stadiumMall.mjs?v=6'
import { orientedBox } from './footprint.mjs?v=1'

export const STONE = 0xdccbaa, TRIM = 0xc6b18c, DOME = 0xd7c7a4, RIB = 0xbfa982, DARK = 0x3b332a, GOLD = 0xc9a24a
export const LIT = [0.32, 0.26, 0.17] // floodlit sandstone at night

const ring = (spec, proj) => spec.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
const centre = P => P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
const radius = (P, C) => P.reduce((s, p) => s + Math.hypot(p[0] - C[0], p[1] - C[1]) / P.length, 0)

// a surface of revolution: prof = [[r, y], ...] from the bottom up; ribs > 0 alternates rib colour
export function lathe(m, C, prof, col, { seg = 32, ribs = 0, rib = col, em = LIT } = {}) {
	for (let j = 0; j + 1 < prof.length; j++) {
		const [r0, y0] = prof[j], [r1, y1] = prof[j + 1]
		for (let i = 0; i < seg; i++) {
			const a0 = i / seg * 2 * Math.PI, a1 = (i + 1) / seg * 2 * Math.PI
			const p = (r, y, a) => [C[0] + Math.cos(a) * r, y, C[1] + Math.sin(a) * r]
			const c = ribs && (Math.floor(i * ribs / seg) % 2) ? rib : col
			m.quad(p(r0, y0, a0), p(r0, y0, a1), p(r1, y1, a1), p(r1, y1, a0), c, { em })
		}
	}
}
// a ribbed dome on a drum: drum from y0 to y1 with dark window slots, dome rising `rise`, finial
export function dome(m, C, r, y0, y1, rise, { ribs = 16, seg = 48, col = DOME, rib = RIB } = {}) {
	lathe(m, C, [[r * 1.04, y0], [r * 1.04, y0 + 0.8], [r, y0 + 0.8], [r, y1], [r * 1.06, y1], [r * 1.06, y1 + 0.9], [r, y1 + 0.9]], STONE, { seg })
	// windows round the drum
	const n = Math.max(8, Math.round(2 * Math.PI * r / 3.2)), wy0 = y0 + (y1 - y0) * 0.25, wy1 = y0 + (y1 - y0) * 0.8
	for (let i = 0; i < n; i++) {
		const a = (i + 0.5) / n * 2 * Math.PI, w = Math.min(0.9, Math.PI * r / n * 0.45) / r, rr = r + 0.05
		const p = (aa, y) => [C[0] + Math.cos(aa) * rr, y, C[1] + Math.sin(aa) * rr]
		m.quad(p(a - w, wy0), p(a + w, wy0), p(a + w, wy1), p(a - w, wy1), DARK, { em: [0.35, 0.27, 0.14] })
	}
	const prof = []
	for (let k = 0; k <= 10; k++) {
		const t = k / 10, a = t * Math.PI / 2
		// a slightly pointed, raised dome: a quarter ellipse with the top pulled in
		prof.push([r * Math.cos(a) * (1 - 0.08 * t * t), y1 + 0.9 + rise * Math.sin(a)])
	}
	lathe(m, C, prof, col, { seg, ribs, rib })
	const top = y1 + 0.9 + rise
	lathe(m, C, [[r * 0.08, top - 0.3], [r * 0.06, top + r * 0.12], [r * 0.03, top + r * 0.3], [0.05, top + r * 0.34]], GOLD, { seg: 8, em: [0.3, 0.22, 0.08] })
}
// a minaret: square base to the hall's parapet, then a fluted shaft with two balconies, a lantern, a cone
export function minaret(m, C, ang, H, base) {
	const c = Math.cos(ang), s = Math.sin(ang), b = 3.1
	const sq = [[-b, -b], [b, -b], [b, b], [-b, b]].map(([u, v]) => [C[0] + u * c - v * s, C[1] + u * s + v * c])
	m.prism(sq, 0, base + 1.5, STONE, { em: LIT }, TRIM)
	const y = base + 1.5, r = 2.5, b1 = 0.47 * H, b2 = 0.72 * H
	lathe(m, C, [[r, y], [r * 0.92, b1 - 2.5]], STONE, { seg: 16, ribs: 8, rib: TRIM })
	lathe(m, C, [[r * 0.92, b1 - 2.5], [r * 1.45, b1 - 0.6], [r * 1.45, b1 + 0.6], [r * 0.82, b1 + 0.6]], TRIM, { seg: 16 })
	lathe(m, C, [[r * 0.82, b1 + 0.6], [r * 0.74, b2 - 2.2]], STONE, { seg: 16, ribs: 8, rib: TRIM })
	lathe(m, C, [[r * 0.74, b2 - 2.2], [r * 1.25, b2 - 0.5], [r * 1.25, b2 + 0.5], [r * 0.62, b2 + 0.5]], TRIM, { seg: 16 })
	lathe(m, C, [[r * 0.62, b2 + 0.5], [r * 0.58, H - 9], [r * 0.7, H - 8], [r * 0.7, H - 7.2], [r * 0.5, H - 7.2]], STONE, { seg: 16 })
	lathe(m, C, [[r * 0.5, H - 7.2], [r * 0.05, H - 1.2], [0.05, H]], DOME, { seg: 16 })
	lathe(m, C, [[0.12, H - 1.2], [0.04, H + 1.2]], GOLD, { seg: 6, em: [0.3, 0.22, 0.08] })
}

export function heydarMosque(spec, proj, uNight) {
	const m = new Mesher()
	const HALL = spec.hallH, P = ring(spec.ring, proj)
	// prayer hall: sandstone walls with a stone window grid, a cornice, crenellations
	m.wall(P, 0, HALL, STONE, { k: 5, em: LIT }, true)
	m.wall(P, HALL, HALL + 0.6, TRIM, { em: LIT }, true)
	const tris = THREE.ShapeUtils.triangulateShape(P.map(([x, z]) => new THREE.Vector2(x, z)), [])
	for (const [a, b, c] of tris) m.tri([P[a][0], HALL + 0.6, P[a][1]], [P[b][0], HALL + 0.6, P[b][1]], [P[c][0], HALL + 0.6, P[c][1]], TRIM, { face: 1 })
	const area = THREE.ShapeUtils.area(P.map(([x, z]) => new THREE.Vector2(x, z))), o = area > 0 ? 1 : -1
	for (let i = 0; i < P.length; i++) {
		const p = P[i], q = P[(i + 1) % P.length], L = Math.hypot(q[0] - p[0], q[1] - p[1])
		const ux = (q[0] - p[0]) / L, uz = (q[1] - p[1]) / L, nx = -uz * o * -1, nz = ux * o * -1
		for (let s = 1; s + 0.8 < L; s += 2.4) {
			const a = [p[0] + ux * s - nx * 0.6, p[1] + uz * s - nz * 0.6]
			const Q = [a, [a[0] + ux * 0.9, a[1] + uz * 0.9], [a[0] + ux * 0.9 + nx * 0.5, a[1] + uz * 0.9 + nz * 0.5], [a[0] + nx * 0.5, a[1] + nz * 0.5]]
			m.prism(Q, HALL + 0.6, HALL + 1.8, TRIM, { em: LIT })
		}
	}
	// domes
	const D1 = ring(spec.dome, proj), C1 = centre(D1), R1 = radius(D1, C1)
	dome(m, C1, R1, HALL, spec.drum, spec.h - spec.drum - 0.9 - R1 * 0.34)
	if (spec.dome2) {
		const D2 = ring(spec.dome2, proj), C2 = centre(D2), R2 = radius(D2, C2)
		dome(m, C2, R2, HALL, spec.drum2, spec.h2 - spec.drum2 - 0.9 - R2 * 0.34)
	}
	if (spec.dome3) {
		const D3 = ring(spec.dome3, proj), C3 = centre(D3), R3 = radius(D3, C3)
		dome(m, C3, R3, HALL, HALL + 2.5, R3 * 1.1, { ribs: 8, seg: 16 })
	}
	// four minarets, square to the hall, round the main dome
	const box = orientedBox(P), ang = Math.atan2(box.uz, box.ux), M = spec.minaretOffset
	for (const [a, b] of [[1, 1], [1, -1], [-1, -1], [-1, 1]])
		minaret(m, [C1[0] + (box.ux * a + box.vx * b) * M, C1[1] + (box.uz * a + box.vz * b) * M], ang, spec.minaret, HALL)
	// the portal: on the hall's side facing the square, a tall block with a pointed arch over the doors
	if (spec.front) {
		portal(m, C1, P, box, proj(...spec.front), spec.portal)
	}
	return m.mesh(material(uNight))
}

// the portal: on the hall's side facing F, a tall block with a pointed arch over the doors, steps in front
// (H high, 2W wide, Dp proud of the wall; the arch aw half-wide)
export function portal(m, C1, P, box, F, H, { W = 9, Dp = 4, aw = 6, steps = 6 } = {}) {
	const d = [F[0] - C1[0], F[1] - C1[1]]
	// the box axis that points most to the square
	const axes = [[box.ux, box.uz, box.hl], [-box.ux, -box.uz, box.hl], [box.vx, box.vz, box.hs], [-box.vx, -box.vz, box.hs]]
	const [nx, nz] = axes.reduce((b, a) => (a[0] * d[0] + a[1] * d[1] > b[0] * d[0] + b[1] * d[1] ? a : b))
	// the hall's outer edge along that axis, measured from the main dome
	let reach = 0
	for (const p of P) reach = Math.max(reach, (p[0] - C1[0]) * nx + (p[1] - C1[1]) * nz)
	const tx = -nz, tz = nx
	const at = (u, v) => [C1[0] + nx * u + tx * v, C1[1] + nz * u + tz * v]
	const Q = [at(reach - 1, -W), at(reach + Dp, -W), at(reach + Dp, W), at(reach - 1, W)]
	m.prism(Q, 0, H, STONE, { k: 0, em: LIT }, TRIM)
	// the arch: a dark recess outline on the front face (pointed: two arcs meeting at the top)
	const f = reach + Dp + 0.05, ay = H * 0.72, sp = H * 0.48
	const arch = []
	for (let k = 0; k <= 8; k++) { const t = k / 8; arch.push([-aw + aw * Math.sin(t * Math.PI / 2), sp + (ay - sp) * Math.sin(t * Math.PI / 2) ** 0.6]) }
	const pt = (v, y) => { const [x, z] = at(f, v); return [x, y, z] }
	m.quad(pt(-aw, 1.5), pt(aw, 1.5), pt(aw, sp), pt(-aw, sp), DARK, { em: [0.4, 0.3, 0.15] })
	for (let k = 0; k < 8; k++) {
		const [v0, y0] = arch[k], [v1, y1] = arch[k + 1]
		m.quad(pt(v0, sp), pt(v1, sp), pt(v1, y1), pt(v0, y0), DARK, { em: [0.4, 0.3, 0.15] })
		m.quad(pt(-v1, sp), pt(-v0, sp), pt(-v0, y0), pt(-v1, y1), DARK, { em: [0.4, 0.3, 0.15] })
	}
	// steps down to the square
	for (let k = 0; k < steps; k++) {
		const u0 = reach + Dp + k * 1.6, y = 1.5 - k * 0.25
		const S = [at(u0, -W * 1.3), at(u0 + 1.6, -W * 1.3), at(u0 + 1.6, W * 1.3), at(u0, W * 1.3)]
		m.prism(S, 0, y, TRIM, {}, STONE)
	}
}
