// National Flag Square: the raised platform the flagpole stands on, traced from Esri aerial imagery
// (reference only) over OSM's outline of it (w152301644), heights read off the shadows.
//
// The OSM outline is the outer terrace (with its stair bastions); the upper plaza, a rounded rectangle,
// stands a storey above it over the flag museum. The pole rises from an octagonal marble base; glass
// pavilions (the museum's entrances and lifts) sit on the east terrace, and a long ramp climbs to the plaza
// from the north-west.
import { Mesher, material } from './stadiumMall.mjs?v=6'

const STONE = 0xd9d3c5, STONE_DARK = 0xb9b2a3, PAVING = 0xcfc9bc, MARBLE = 0xf0eee8, GRANITE = 0x5a5752, GLASS = 0x6f8a96

export const FLAG_BASE = 1.2 // the octagon's height above the plaza

export function flagSquare(spec, proj, uNight) {
	const P = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	const T1 = spec.terrace, T2 = spec.plaza
	const m = new Mesher()
	const C = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	// terrace: stone walls round the outline, paving on top (fan from the centre: the outline is star-shaped)
	m.wall(P, 0, T1, STONE, {}, true)
	m.wall(P, T1, T1 + 1.1, STONE_DARK, {}, true) // balustrade
	for (let i = 0; i < P.length; i++) {
		const a = P[i], b = P[(i + 1) % P.length]
		m.tri([C[0], T1, C[1]], [a[0], T1, a[1]], [b[0], T1, b[1]], PAVING, { k: 7, face: 1, uv: [[C[0], C[1]], [a[0], a[1]], [b[0], b[1]]] })
	}
	// upper plaza: the traced quadrilateral, corners rounded
	const K = spec.plazaRing.map(([lon, lat]) => proj(lon, lat)), R = spec.corner, Q = []
	K.forEach((c, i) => {
		const p = K[(i + K.length - 1) % K.length], q = K[(i + 1) % K.length]
		const u = [p[0] - c[0], p[1] - c[1]], v = [q[0] - c[0], q[1] - c[1]], lu = Math.hypot(...u), lv = Math.hypot(...v)
		const a0 = [c[0] + u[0] / lu * R, c[1] + u[1] / lu * R], a1 = [c[0] + v[0] / lv * R, c[1] + v[1] / lv * R]
		for (let k = 0; k <= 6; k++) { const t = k / 6, w0 = (1 - t) ** 2, w1 = 2 * t * (1 - t), w2 = t * t; Q.push([a0[0] * w0 + c[0] * w1 + a1[0] * w2, a0[1] * w0 + c[1] * w1 + a1[1] * w2]) }
	})
	const box = { cx: K.reduce((s, p) => s + p[0] / 4, 0), cz: K.reduce((s, p) => s + p[1] / 4, 0) }
	const e = [K[1][0] - K[0][0], K[1][1] - K[0][1]], el = Math.hypot(...e)
	box.ux = e[0] / el; box.uz = e[1] / el; box.vx = -box.uz; box.vz = box.ux
	m.wall(Q, T1, T2, STONE, {}, true)
	m.wall(Q, T2, T2 + 1.1, STONE_DARK, {}, true)
	for (let i = 0; i < Q.length; i++) {
		const a = Q[i], b = Q[(i + 1) % Q.length]
		m.tri([box.cx, T2 + 0.02, box.cz], [a[0], T2 + 0.02, a[1]], [b[0], T2 + 0.02, b[1]], PAVING, { k: 7, face: 1, uv: [[box.cx, box.cz], [a[0], a[1]], [b[0], b[1]]] })
	}
	// the pole's octagonal base: two marble steps and a granite collar
	const [px, pz] = proj(spec.at[0], spec.at[1])
	const oct = (r, rot = 22.5) => Array.from({ length: 8 }, (_, i) => { const a = (i * 45 + rot) * Math.PI / 180; return [px + Math.cos(a) * r, pz + Math.sin(a) * r] })
	m.prism(oct(spec.octagon), T2, T2 + FLAG_BASE / 2, MARBLE)
	m.prism(oct(spec.octagon - 3), T2 + FLAG_BASE / 2, T2 + FLAG_BASE, MARBLE)
	m.prism(oct(4), T2 + FLAG_BASE, T2 + FLAG_BASE + 0.3, GRANITE)
	// glass pavilions at the terrace's edge, square to the platform
	for (const [lon, lat] of spec.pavilions) {
		const [x, z] = proj(lon, lat), h = 6.5, s = 6.5
		const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + (box.ux * i + box.vx * j) * s, z + (box.uz * i + box.vz * j) * s])
		m.wall(q, 0, T1, STONE, {}, true) // stair and lift towers at the terrace's edge: stone below, glass above
		m.wall(q, T1, T1 + h, GLASS, { k: 2 }, true)
		m.cap(q, T1 + h, 0xe4e2dc)
	}
	// the ramp: a sloping deck from the ground up to the plaza, with low parapets
	const [r0, r1] = spec.ramp.map(([lon, lat]) => proj(lon, lat))
	const d = [r1[0] - r0[0], r1[1] - r0[1]], L = Math.hypot(d[0], d[1]), n = [-d[1] / L * spec.rampW / 2, d[0] / L * spec.rampW / 2]
	const at = (p, s, y) => [p[0] + s * n[0], y, p[1] + s * n[1]]
	m.quad(at(r0, -1, 0.3), at(r1, -1, T2), at(r1, 1, T2), at(r0, 1, 0.3), PAVING, { k: 7, face: 1, uv: [[0, 0], [L, 0], [L, spec.rampW], [0, spec.rampW]] })
	for (const s of [-1, 1]) {
		m.quad(at(r0, s, 0), at(r1, s, 0), at(r1, s, T2 + 1.1), at(r0, s, 1.4), STONE)
	}
	return m.mesh(material(uNight))
}
