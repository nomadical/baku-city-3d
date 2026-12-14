// Baku Convention Center (Coop Himmelb(l)au, 2015), from Wikimedia Commons photos and Esri aerial imagery
// (reference only) over OSM's outline (w399442046): a dark glass hall whose facades lean outwards under
// one silver shell roof that cantilevers past them, domed gently over the middle, with an oval skylight.
import { Mesher, material } from './stadiumMall.mjs?v=6'

const SOLAR = 0x2b3a52, ROOF = 0xb9bdc0, ROOF_DARK = 0x7f878d, GLASS = 0x26333d, FASCIA = 0xcfd2d4, PLINTH = 0x8e8a83

export function conventionCenter(spec, proj, uNight) {
	const P = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	const C = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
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
	// the outline sampled by bearing, lightly smoothed: the roof edge is one continuous curve
	const N = 144, raw = Array.from({ length: N }, (_, i) => rayR(i / N * 2 * Math.PI))
	const R = raw.map((_, i) => (raw[(i + N - 2) % N] + 2 * raw[(i + N - 1) % N] + 3 * raw[i] + 2 * raw[(i + 1) % N] + raw[(i + 2) % N]) / 9)
	const at = (i, f, y) => { const a = i / N * 2 * Math.PI, r = R[i % N] * f; return [C[0] + Math.sin(a) * r, y, C[1] - Math.cos(a) * r] }
	const E = spec.edge, TOP = spec.h, OVER = 1.05, FOOT = 0.9, HEAD = 0.98
	const roofY = f => E + (TOP - E) * (1 - f * f)
	const m = new Mesher()
	// glazed facades, leaning out from the plinth to the roof's underside; a stone plinth at the foot
	for (let i = 0; i < N; i++) {
		const a0 = at(i, FOOT, 0), a1 = at(i + 1, FOOT, 0)
		const L = Math.hypot(a1[0] - a0[0], a1[2] - a0[2]), u = i * L
		const b0 = at(i, FOOT, 1.2), b1 = at(i + 1, FOOT, 1.2)
		m.quad(a0, a1, b1, b0, PLINTH)
		const t0 = at(i, HEAD, roofY(HEAD) - 1.8), t1 = at(i + 1, HEAD, roofY(HEAD) - 1.8)
		m.quad(b0, b1, t1, t0, GLASS, { k: 2, uv: [[u, 1.2], [u + L, 1.2], [u + L, t1[1]], [u, t0[1]]] })
	}
	// the roof: rings from the crown out past the facades; skylight oval and solar fields darker
	const RINGS = 12
	for (let j = 0; j < RINGS; j++) {
		const f0 = j / RINGS * OVER, f1 = (j + 1) / RINGS * OVER
		for (let i = 0; i < N; i++) {
			// solar fields: four patches in the roof's middle band, as on the photos
			const solar = f0 >= 0.5 && f1 <= 0.85 && [[8, 22], [44, 58], [80, 94], [116, 130]].some(([a, b]) => i >= a && i < b)
			const sky = f1 <= 0.42 ? ROOF_DARK : solar ? SOLAR : ROOF
			const q = [at(i, f0, roofY(f0)), at(i + 1, f0, roofY(f0)), at(i + 1, f1, roofY(f1)), at(i, f1, roofY(f1))]
			m.quad(q[0], q[1], q[2], q[3], sky, { face: 1, em: f1 <= 0.42 ? [0.12, 0.1, 0.07] : [0, 0, 0] })
			// underside, a metre and a half down: seen under the cantilever
			const dn = p => [p[0], p[1] - 1.5, p[2]]
			if (f1 > HEAD - 0.1) m.quad(dn(q[0]), dn(q[3]), dn(q[2]), dn(q[1]), FASCIA, { face: -1, em: [0.05, 0.05, 0.06] })
		}
	}
	// the roof's edge fascia
	for (let i = 0; i < N; i++) {
		const e0 = at(i, OVER, roofY(OVER)), e1 = at(i + 1, OVER, roofY(OVER))
		m.quad(e0, e1, [e1[0], e1[1] - 1.5, e1[2]], [e0[0], e0[1] - 1.5, e0[2]], FASCIA)
	}
	// the floor plate under the overhang (closes the hall between the glass and the roof's underside)
	for (let i = 0; i < N; i++) {
		const t0 = at(i, HEAD, roofY(HEAD) - 1.8), t1 = at(i + 1, HEAD, roofY(HEAD) - 1.8)
		const o0 = at(i, OVER, roofY(OVER) - 1.5), o1 = at(i + 1, OVER, roofY(OVER) - 1.5)
		m.quad(t0, t1, o1, o0, FASCIA, { face: -1 })
	}
	return m.mesh(material(uNight))
}
