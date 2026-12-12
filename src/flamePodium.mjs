// The Flame Towers' podium (HOK, 2012), from OSM's two podium outlines and Esri aerial imagery.
// The site falls about 12 m from Mehdi Huseyn Street on the west to the avenue on the east. The plaza
// the towers stand on is level with the upper street; towards the avenue and the round plaza to the
// south it steps down in terraces (3 m, one storey each), glazed shopfronts on the outer edge, planters
// at the foot of each step, as the imagery shows. The two pools, the glass skylight and the atrium roof
// between the towers are traced from the imagery.
import * as THREE from 'three'
import earcut from 'https://esm.sh/earcut@2.2.4'
import { baseOf } from './terrain.mjs?v=5'
import { Mesher, material } from './stadiumMall.mjs?v=6'

const STEP = 3, CELL = 1.5
const open = R => (R.length > 1 && R[0][0] === R.at(-1)[0] && R[0][1] === R.at(-1)[1] ? R.slice(0, -1) : R)
const inside = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c }
const segD = (x, z, a, b) => {
	const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)))
	return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)
}

function rings(spec, proj) {
	return [spec.ring, spec.north].filter(Boolean).map(r => open(r).map(([lon, lat]) => proj(lon, lat)))
}

// the plaza level (absolute): the upper street along the outline's high side
export function podiumTop(spec, proj, ground) {
	const g = []
	for (const P of rings(spec, proj)) for (let i = 0; i < P.length; i++) {
		const a = P[i], b = P[(i + 1) % P.length], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)
		for (let k = 0; k < n; k++) g.push(ground(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n))
	}
	g.sort((a, b) => a - b)
	return g[Math.floor(g.length * 0.9)]
}

export function flamePodium(spec, proj, uNight, ground) {
	const R = rings(spec, proj), m = new Mesher()
	const B = baseOf(ground, R[0]), TOP = podiumTop(spec, proj, ground)
	const sdf = (x, z) => {
		let d = Infinity
		for (const P of R) for (let i = 0; i < P.length; i++) d = Math.min(d, segD(x, z, P[i], P[(i + 1) % P.length]))
		return R.some(P => inside(P, x, z)) ? d : -d
	}
	// wanted plaza height: level with the top street, but never more than a storey over the ground near
	// the edge, rising 0.45 m per metre inwards; a steep fall outside the outline keeps every terrace's
	// edge on it there
	const field = (x, z, sd) => Math.min(TOP, ground(x, z) + 1 + 0.45 * sd, TOP + 40 * sd)
	let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
	for (const P of R) for (const [x, z] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
	x0 -= 3; z0 -= 3
	const nx = Math.ceil((x1 + 3 - x0) / CELL) + 1, nz = Math.ceil((z1 + 3 - z0) / CELL) + 1
	const F = new Float32Array(nx * nz), Gd = new Float32Array(nx * nz)
	let gmin = Infinity
	for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
		const x = x0 + i * CELL, z = z0 + j * CELL, sd = sdf(x, z), g = ground(x, z)
		F[j * nx + i] = field(x, z, sd); Gd[j * nx + i] = g
		if (sd > 0) gmin = Math.min(gmin, g)
	}
	const levels = [TOP]
	while (levels.at(-1) - STEP > gmin - 1) levels.push(levels.at(-1) - STEP)
	const STONE = 0xb3a68d, PAVE = 0xa89a80, WALL = 0xb8a888, GLASS = 0x51626f, GREEN = 0x56743c
	const y = v => v - B
	// marching squares per level: the part of each cell at or above the level gets a cap (skipped where the
	// next level up covers the whole cell), each contour segment a wall down to the next level and a
	// planter along its foot
	for (let k = 0; k < levels.length; k++) {
		const t = levels[k] - (k ? 0 : 0.02), up = k ? levels[k - 1] - 1e-3 : Infinity
		const bottom = k + 1 < levels.length ? levels[k + 1] : gmin - 2
		const col = k % 2 ? PAVE : STONE
		for (let j = 0; j + 1 < nz; j++) for (let i = 0; i + 1 < nx; i++) {
			const id = [j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i]
			const v = id.map(n => F[n])
			if (v.every(a => a < t)) continue
			if (v.every(a => a >= up)) continue // under the terrace above
			const c = [[x0 + i * CELL, z0 + j * CELL], [x0 + (i + 1) * CELL, z0 + j * CELL], [x0 + (i + 1) * CELL, z0 + (j + 1) * CELL], [x0 + i * CELL, z0 + (j + 1) * CELL]]
			// polygon of the cell where field >= t (walk the corners, cutting edges at the crossing)
			const poly = [], cuts = []
			for (let e = 0; e < 4; e++) {
				const a = v[e], b = v[(e + 1) % 4], pa = c[e], pb = c[(e + 1) % 4]
				if (a >= t) poly.push(pa)
				if ((a >= t) !== (b >= t)) {
					const s = (t - a) / (b - a), p = [pa[0] + (pb[0] - pa[0]) * s, pa[1] + (pb[1] - pa[1]) * s]
					poly.push(p); cuts.push(p)
				}
			}
			const Y = y(levels[k])
			for (let q = 1; q + 1 < poly.length; q++) m.tri([poly[0][0], Y, poly[0][1]], [poly[q][0], Y, poly[q][1]], [poly[q + 1][0], Y, poly[q + 1][1]], col, { face: 1, k: 7, uv: [poly[0], poly[q], poly[q + 1]] })
			// contour segments (2 cuts, or 4 at a saddle: pair them in order)
			for (let s = 0; s + 1 < cuts.length; s += 2) {
				const a = cuts[s], b = cuts[s + 1], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
				const outer = sdf(mid[0], mid[1]) < 1.2
				const yb = bottom
				const L = Math.hypot(b[0] - a[0], b[1] - a[1])
				m.quad([a[0], y(yb), a[1]], [b[0], y(yb), b[1]], [b[0], y(levels[k]), b[1]], [a[0], y(levels[k]), a[1]], outer && levels[k] - yb > 2.5 ? GLASS : WALL,
					outer ? { k: 2, em: [0.08, 0.06, 0.04], uv: [[0, yb], [L, yb], [L, levels[k]], [0, levels[k]]] } : {})
				// parapet on the edge, planter at the foot of inner steps (on the lower side: down the gradient)
				if (!outer && k + 1 < levels.length) {
					let gx = 0, gz = 0
					{ const fx = (x, z) => field(x, z, sdf(x, z)); gx = fx(mid[0] + 0.5, mid[1]) - fx(mid[0] - 0.5, mid[1]); gz = fx(mid[0], mid[1] + 0.5) - fx(mid[0], mid[1] - 0.5) }
					const gl = Math.hypot(gx, gz) || 1, o = [-gx / gl * 1.3, -gz / gl * 1.3]
					const A = [a[0] + o[0], a[1] + o[1]], Bb = [b[0] + o[0], b[1] + o[1]], yl = levels[k + 1]
					m.quad([a[0], y(yl + 0.9), a[1]], [b[0], y(yl + 0.9), b[1]], [Bb[0], y(yl + 0.9), Bb[1]], [A[0], y(yl + 0.9), A[1]], GREEN, { face: 1 })
					m.quad([A[0], y(yl), A[1]], [Bb[0], y(yl), Bb[1]], [Bb[0], y(yl + 0.9), Bb[1]], [A[0], y(yl + 0.9), A[1]], WALL)
				}
				if (!outer) m.quad([a[0], y(levels[k]), a[1]], [b[0], y(levels[k]), b[1]], [b[0], y(levels[k] + 1.1), b[1]], [a[0], y(levels[k] + 1.1), a[1]], 0x9fb4bd, { k: 2 }) // glass balustrade
			}
		}
	}
	// pools (lit at night) and the glass roofs, on the level of the terrace under them
	const levelAt = (x, z) => { const f = field(x, z, sdf(x, z)); return levels.find(L => f >= L - 0.05) ?? levels.at(-1) }
	const flat = (ring, yy, col, o) => {
		const P = open(ring).map(([lon, lat]) => proj(lon, lat)), t = earcut(P.flat())
		for (let q = 0; q < t.length; q += 3) m.tri([P[t[q]][0], yy, P[t[q]][1]], [P[t[q + 1]][0], yy, P[t[q + 1]][1]], [P[t[q + 2]][0], yy, P[t[q + 2]][1]], col, { face: 1, ...o })
		return P
	}
	for (const r of spec.pools || []) {
		const P = open(r).map(([lon, lat]) => proj(lon, lat)), c = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
		const L = levelAt(c[0], c[1])
		flat(r, y(L) + 0.04, 0x3aaed0, { em: [0.05, 0.3, 0.42] })
		m.wall(P, y(L), y(L) + 0.35, 0xe6dfd0, {}, true)
	}
	for (const r of spec.glass || []) {
		const P = open(r).map(([lon, lat]) => proj(lon, lat)), c = P.reduce((a, p) => [a[0] + p[0] / P.length, a[1] + p[1] / P.length], [0, 0])
		const L = levelAt(c[0], c[1])
		m.wall(P, y(L), y(L) + 1.4, 0x8fb0c0, { k: 2, em: [0.25, 0.2, 0.12] }, true)
		flat(r, y(L) + 1.4, 0x7f9fb1, { k: 2, em: [0.3, 0.24, 0.14] })
	}
	const mesh = m.mesh(material(uNight))
	mesh.name = 'flamePodium'
	return mesh
}
