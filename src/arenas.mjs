// National Gymnastics Arena (2014), from Wikimedia Commons photos over OSM's outline (w337131956): an oval
// wrapped in white bands that wave up and down round it, dark glass between them, under a low pale dome.
import { Mesher, material } from './stadiumMall.mjs?v=6'

const BAND = 0xeceae4, GLASS = 0x2c3742, ROOF = 0xc9ccce
export function gymnasticsArena(spec, proj, uNight) {
	const P = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	const C = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	// the outline sampled by bearing (furthest crossing), smoothed: one continuous oval
	const rayR = a => {
		const d = [Math.sin(a), -Math.cos(a)]
		let best = 0
		for (let i = 0; i < P.length; i++) {
			const p = P[i], q = P[(i + 1) % P.length], e = [q[0] - p[0], q[1] - p[1]], w = [p[0] - C[0], p[1] - C[1]]
			const den = d[0] * e[1] - d[1] * e[0]
			if (Math.abs(den) < 1e-9) continue
			const t = (w[0] * e[1] - w[1] * e[0]) / den, s = (w[0] * d[1] - w[1] * d[0]) / den
			if (s >= 0 && s <= 1 && t > best) best = t
		}
		return best
	}
	const N = 160, raw = Array.from({ length: N }, (_, i) => rayR(i / N * 2 * Math.PI))
	const R = raw.map((_, i) => { let s = 0; for (let k = -3; k <= 3; k++) s += raw[(i + k + N) % N]; return s / 7 })
	const at = (i, y, f = 1) => { const a = i / N * 2 * Math.PI; return [C[0] + Math.sin(a) * R[i % N] * f, y, C[1] - Math.cos(a) * R[i % N] * f] }
	const H = spec.h, m = new Mesher()
	// glass all round, then white bands in front: each band's height waves with the angle, phase-shifted
	for (let i = 0; i < N; i++) m.quad(at(i, 0, 0.985), at(i + 1, 0, 0.985), at(i + 1, H, 0.985), at(i, H, 0.985), GLASS, { em: [0.1, 0.09, 0.07] })
	const NB = 5
	for (let b = 0; b < NB; b++) {
		const y = i => H * (b + 0.5) / NB + 2.2 * Math.sin(i / N * 2 * Math.PI * 3 + b * 1.3)
		for (let i = 0; i < N; i++) {
			const y0 = y(i), y1 = y(i + 1)
			m.quad(at(i, y0 - 1.1), at(i + 1, y1 - 1.1), at(i + 1, y1 + 1.1), at(i, y0 + 1.1), BAND, { em: [0.15, 0.15, 0.14] })
		}
	}
	// a white band capping the wall, then a low dome
	for (let i = 0; i < N; i++) m.quad(at(i, H - 1.5, 1.01), at(i + 1, H - 1.5, 1.01), at(i + 1, H + 0.6, 1.01), at(i, H + 0.6, 1.01), BAND)
	const RINGS = 10
	for (let j = 0; j < RINGS; j++) {
		const f0 = 1.01 * (1 - j / RINGS), f1 = 1.01 * (1 - (j + 1) / RINGS), y0 = H + 0.6 + spec.rise * (1 - f0 * f0), y1 = H + 0.6 + spec.rise * (1 - f1 * f1)
		for (let i = 0; i < N; i++) m.quad(at(i, y0, f0), at(i + 1, y0, f0), at(i + 1, y1, f1), at(i, y1, f1), ROOF, { face: 1 })
	}
	return m.mesh(material(uNight))
}
