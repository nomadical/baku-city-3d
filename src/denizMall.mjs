// Deniz Mall (Chapman Taylor, 2020) on the Boulevard by the Baku Eye, modelled from the architect's photos
// (reference only) on the OSM outline, which is the eight-point star of its shell roofs.
//
// A dark stone podium with a glazed ground floor carries eight glass wings, one under each point of the
// star. Each wing is roofed by a white shell whose outer edge arches up to the point and down into the
// creases between the wings, the points curling up a little at the ends. The 'flame' in the middle is a
// glass dome wrapped in copper petals, rising out of the shells to ~70 m.
import { Mesher, material } from './stadiumMall.mjs?v=6'

const WHITE = 0xeeede8, WHITE_UNDER = 0xd9d8d2, STONE = 0x34373c, GLASS = 0x58737f, COPPER = 0xa8562c
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

export function denizMall(spec, proj, uNight) {
	const P = spec.ring.slice(0, -1).map(([lon, lat]) => proj(lon, lat))
	const C = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
	// distance from the centre to the outline along bearing a (x = sin a, z = -cos a: a = 0 is north)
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
	// the star's points and creases: maxima and minima of the outline's radius, smoothed over 6 degrees
	const N = 720, RS = Array.from({ length: N }, (_, i) => rayR(i / N * 2 * Math.PI))
	const sm = RS.map((_, i) => { let s = 0; for (let k = -6; k <= 6; k++) s += RS[(i + k + N) % N]; return s / 13 })
	const ext = (sign) => sm.map((v, i) => [v, i]).filter(([v, i]) => [-1, 1, -2, 2, -8, 8, -14, 14].every(k => sign * (v - sm[(i + k + N) % N]) >= 0)).map(([, i]) => i)
	// keep one index per extremum (plateaus give runs of neighbours)
	const dedupe = I => I.filter((v, k) => k === 0 || v - I[k - 1] > 10).filter((v, k, A) => !(k === A.length - 1 && A[0] + N - v <= 10))
	const tips = dedupe(ext(1)), creases = dedupe(ext(-1))
	if (tips.length !== creases.length || tips.length < 3) console.warn('deniz mall: unexpected outline', tips.length, creases.length)

	const HP = spec.podium, HV = spec.valley, HT = spec.tip, HF = spec.h
	const FR = 17 // the flame's radius where it leaves the shells
	// bearings round the building: per wing crease -> point -> crease, 18 steps each side, s = 0 at the point,
	// 1 at the creases
	const ring = []
	const ang = i => i / N * 2 * Math.PI
	creases.forEach((c0, w) => {
		const t = tips.find(t => t > c0) ?? tips[0] + N, c1 = creases[(w + 1) % creases.length] + (w + 1 === creases.length ? N : 0)
		for (let k = 0; k < 18; k++) ring.push({ a: ang(c0 + (t - c0) * k / 18), s: 1 - k / 18 })
		for (let k = 0; k < 18; k++) ring.push({ a: ang(t + (c1 - t) * k / 18), s: k / 18 })
	})
	for (const r of ring) r.R = rayR(r.a)
	const at = (a, r, y) => [C[0] + Math.sin(a) * r, y, C[1] - Math.cos(a) * r]
	// the shell's top: the outer edge arches from the creases (HV) to the point (HT); inwards it falls to the
	// crease height at the flame; the points curl up at the very end
	const r0 = FR + 2
	const roofY = (o, r) => {
		const edge = HV + (HT - HV) * Math.pow(Math.max(0, 1 - o.s * o.s), 0.6)
		const f = Math.pow(Math.max(0, (r - r0) / (o.R - r0)), 1.5)
		return HV - 2 + (edge - HV + 2) * f + 3.5 * (1 - o.s) ** 2 * smooth(0.8, 1, r / o.R)
	}
	const TH = 1.3 // shell thickness
	const m = new Mesher()
	const RAD = 14
	const n = ring.length
	for (let i = 0; i < n; i++) {
		const A = ring[i], B = ring[(i + 1) % n]
		for (let j = 0; j < RAD; j++) {
			const fa = j / RAD, fb = (j + 1) / RAD
			const ra0 = r0 + (A.R - r0) * fa, ra1 = r0 + (A.R - r0) * fb, rb0 = r0 + (B.R - r0) * fa, rb1 = r0 + (B.R - r0) * fb
			const a0 = at(A.a, ra0, roofY(A, ra0)), a1 = at(A.a, ra1, roofY(A, ra1)), b0 = at(B.a, rb0, roofY(B, rb0)), b1 = at(B.a, rb1, roofY(B, rb1))
			m.quad(a0, a1, b1, b0, WHITE, { em: [0.05, 0.05, 0.055], face: 1 })
			const dn = p => [p[0], p[1] - TH, p[2]]
			m.quad(dn(a0), dn(b0), dn(b1), dn(a1), WHITE_UNDER, { em: [0.09, 0.08, 0.07], face: -1 })
		}
		// the edge fascia
		const ea = at(A.a, A.R, roofY(A, A.R)), eb = at(B.a, B.R, roofY(B, B.R))
		m.quad(ea, eb, [eb[0], eb[1] - TH, eb[2]], [ea[0], ea[1] - TH, ea[2]], WHITE, { em: [0.12, 0.12, 0.13] })
	}

	// glass wings: walls leaning out from 80% of the shell's reach at the podium to 90% under the shell;
	// near the creases the wall is white cladding (the V piers between the wings)
	const GB = 0.8, GT = 0.9
	let u = 0
	for (let i = 0; i < n; i++) {
		const A = ring[i], B = ring[(i + 1) % n]
		const pa = at(A.a, A.R * GB, HP), pb = at(B.a, B.R * GB, HP)
		const ta = at(A.a, A.R * GT, roofY(A, A.R * GT) - TH), tb = at(B.a, B.R * GT, roofY(B, B.R * GT) - TH)
		const L = Math.hypot(pb[0] - pa[0], pb[2] - pa[2])
		const glass = (A.s + B.s) / 2 < 0.72
		m.quad(pa, pb, tb, ta, glass ? GLASS : WHITE, glass ? { k: 2, uv: [[u, HP], [u + L, HP], [u + L, tb[1]], [u, ta[1]]] } : {})
		u += L
	}

	// podium: a glazed ground floor out past the creases, a dark stone fascia and a roof sloping up to the wings
	const RP = o => Math.max(o.R * 0.92, 70)
	u = 0
	for (let i = 0; i < n; i++) {
		const A = ring[i], B = ring[(i + 1) % n]
		const g0 = at(A.a, RP(A), 0), g1 = at(B.a, RP(B), 0), L = Math.hypot(g1[0] - g0[0], g1[2] - g0[2])
		const up = (p, y) => [p[0], y, p[2]]
		m.quad(g0, g1, up(g1, 5.5), up(g0, 5.5), GLASS, { k: 2, uv: [[u, 0], [u + L, 0], [u + L, 5.5], [u, 5.5]] })
		m.quad(up(g0, 5.5), up(g1, 5.5), up(g1, 8.5), up(g0, 8.5), STONE)
		m.quad(up(g0, 8.5), up(g1, 8.5), at(B.a, B.R * GB, HP), at(A.a, A.R * GB, HP), STONE, { face: 1 })
		m.tri([C[0], HP, C[1]], at(A.a, A.R * GB, HP), at(B.a, B.R * GB, HP), STONE, { face: 1 })
		u += L
	}

	// the flame: a glass dome bulging out of the shells, wrapped in three copper petals that twist round it
	const prof = [[HV - 6, FR], [HV + 6, FR + 1], [HV + 16, FR - 0.5], [HV + 26, FR - 5], [HF - 6, 8], [HF - 2, 5.5], [HF, 4]]
	const rAt = y => { for (let k = 0; k + 1 < prof.length; k++) { const [y0, r0_] = prof[k], [y1, r1] = prof[k + 1]; if (y <= y1) return r0_ + (r1 - r0_) * (y - y0) / (y1 - y0) } return prof.at(-1)[1] }
	const SEG = 48, ROWS = 24, y0 = prof[0][0]
	for (let j = 0; j < ROWS; j++) {
		const ya = y0 + (HF - y0) * j / ROWS, yb = y0 + (HF - y0) * (j + 1) / ROWS, ra = rAt(ya), rb = rAt(yb)
		const h = (ya + yb) / 2, f = (h - y0) / (HF - y0)
		for (let i = 0; i < SEG; i++) {
			const a0 = i / SEG * 2 * Math.PI, a1 = (i + 1) / SEG * 2 * Math.PI, am = (a0 + a1) / 2
			// petal: three leaves, widest a third of the way up, twisting a quarter turn to the top
			const ph = ((am - f * 1.6) * 3 / (2 * Math.PI)) % 1, d = Math.abs(((ph + 1) % 1) - 0.5) * 2 // 0 at a leaf's middle
			const width = 0.62 * Math.sin(Math.PI * Math.min(1, f * 1.15))
			const leaf = f > 0.12 && d < width
			const q = [at(a0, ra, ya), at(a1, ra, ya), at(a1, rb, yb), at(a0, rb, yb)]
			if (leaf) m.quad(q[0], q[1], q[2], q[3], COPPER, { em: [0.22, 0.09, 0.03] })
			else m.quad(q[0], q[1], q[2], q[3], GLASS, { k: 2, uv: [[a0 * ra, ya], [a1 * ra, ya], [a1 * rb, yb], [a0 * rb, yb]] })
		}
	}
	// its crown: a short steel drum and a lid
	const top = []
	for (let i = 0; i < SEG; i++) top.push([C[0] + Math.sin(i / SEG * 2 * Math.PI) * 4, C[1] - Math.cos(i / SEG * 2 * Math.PI) * 4])
	m.wall(top, HF, HF + 2, 0x9aa0a6, {}, true)
	m.cap(top, HF + 2, 0x8a9096)
	return m.mesh(material(uNight))
}
