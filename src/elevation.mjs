// Bridges off the ground. OSM tags only the span (bridge=yes, with a layer); the approaches are ordinary
// ways. So: every bridge way sits at a deck height by layer, and ramps come down along the approach ways
// that continue it straight on, at a 5.5% grade, ending no later than the next junction. Where
// there is no room outside (the bridge ends at a junction), the ramp moves onto the bridge itself.
// Footbridges rise steeply at their ends (stairs and lifts) and stay level across.
//
// Gives each elevated road a height profile h(u) (u: metres along the way) with breakpoints for the
// ribbons, the structure (deck edges, parapets, piers, retaining walls along the ramps), and a lookup
// that lifts vehicles following a polyline onto the decks they drive along.
import * as THREE from 'three'
import { hwOf, key } from './streets.mjs?v=24'
import { DECK, GRADE, FOOT_H, FOOT_RAMP, SIDEWALK_W, elevate } from './elevationCore.mjs?v=1'

export function buildElevation(doc, proj) {
	const roads = doc.roads.filter(r => r.p.length > 1)
	const prof = elevate(roads, proj, { deck: r => DECK[r.b] || DECK[1], slope: GRADE, walk: true })
	const paths = (doc.paths || []).filter(p => p.p.length > 1)
	const pprof = elevate(paths, proj, { deck: () => FOOT_H, slope: FOOT_H / FOOT_RAMP, walk: false })

	// --- structure: deck edges and undersides, parapets, piers; retaining walls along the ramps
	const pos = [], nrm = []
	const tri = (a, b, c, n) => {
		// wind so the front face looks along n
		const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
		if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) [b, c] = [c, b]
		for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]) }
	}
	const quad = (a, b, c, d, n) => { tri(a, b, c, n); tri(a, c, d, n) }
	const box = (cx, cz, ux, uz, hl, hw, y0, y1) => { // hl along (ux, uz), hw across
		const vx = -uz, vz = ux
		const c = (a, b, y) => [cx + ux * a + vx * b, y, cz + uz * a + vz * b]
		for (const [a, b, n] of [[[-hl, -hw], [hl, -hw], [-vx, 0, -vz]], [[hl, hw], [-hl, hw], [vx, 0, vz]], [[hl, -hw], [hl, hw], [ux, 0, uz]], [[-hl, hw], [-hl, -hw], [-ux, 0, -uz]]])
			quad(c(a[0], a[1], y0), c(b[0], b[1], y0), c(b[0], b[1], y1), c(a[0], a[1], y1), n)
	}
	const PARA = 1.0, DEPTH = 1.2, PT = 0.3
	const grid = new Map(), CELL = 40 // elevated segments, for vehicles
	const addSeg = s => {
		for (let i = Math.floor((Math.min(s.a[0], s.b[0]) - s.hw) / CELL); i <= Math.floor((Math.max(s.a[0], s.b[0]) + s.hw) / CELL); i++)
			for (let j = Math.floor((Math.min(s.a[1], s.b[1]) - s.hw) / CELL); j <= Math.floor((Math.max(s.a[1], s.b[1]) + s.hw) / CELL); j++) {
				const k = i + ',' + j; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(s)
			}
	}
	function structure(o, edge, hw, deckable) {
		const { P, cum } = o
		const us = [...new Set([...cum, ...o.us])].sort((a, b) => a - b)
		let i = 1
		const pts = us.map(u => {
			while (i < cum.length - 1 && cum[i] < u) i++
			const a = P[i - 1], b = P[i], L = cum[i] - cum[i - 1] || 1, t = (u - cum[i - 1]) / L
			return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / L, dz: (b[1] - a[1]) / L, h: o.h(u), u }
		})
		let nextPier = 15
		for (let k = 1; k < pts.length; k++) {
			const p = pts[k - 1], q = pts[k]
			if (p.h < 0.05 && q.h < 0.05) continue
			addSeg({ a: [p.x, p.z], b: [q.x, q.z], ha: p.h, hb: q.h, hw, dx: q.dx, dz: q.dz })
			const deck = deckable && Math.min(p.h, q.h) > 2.2 // open underneath; lower: a solid ramp
			for (const side of [-1, 1]) {
				const nx = -p.dz * side, nz = p.dx * side, mx = -q.dz * side, mz = q.dx * side
				const A = [p.x + nx * edge, p.z + nz * edge], B = [q.x + mx * edge, q.z + mz * edge]
				const Ai = [p.x + nx * (edge - PT), p.z + nz * (edge - PT)], Bi = [q.x + mx * (edge - PT), q.z + mz * (edge - PT)]
				const n = [nx, 0, nz], ni = [-nx, 0, -nz]
				const yb = h => deck ? h - DEPTH : -0.3
				quad([A[0], yb(p.h), A[1]], [B[0], yb(q.h), B[1]], [B[0], q.h + PARA, B[1]], [A[0], p.h + PARA, A[1]], n)           // outer face
				quad([Ai[0], p.h + 0.2, Ai[1]], [Bi[0], q.h + 0.2, Bi[1]], [Bi[0], q.h + PARA, Bi[1]], [Ai[0], p.h + PARA, Ai[1]], ni) // parapet inside
				quad([A[0], p.h + PARA, A[1]], [B[0], q.h + PARA, B[1]], [Bi[0], q.h + PARA, Bi[1]], [Ai[0], p.h + PARA, Ai[1]], [0, 1, 0]) // parapet top
			}
			if (deck) {
				const L = [p.x + p.dz * edge, p.h - DEPTH, p.z - p.dx * edge], R = [p.x - p.dz * edge, p.h - DEPTH, p.z + p.dx * edge]
				const L2 = [q.x + q.dz * edge, q.h - DEPTH, q.z - q.dx * edge], R2 = [q.x - q.dz * edge, q.h - DEPTH, q.z + q.dx * edge]
				quad(L, R, R2, L2, [0, -1, 0]) // underside
				// piers every ~30 m: one under a narrow deck, two under a wide one
				while (nextPier < q.u) {
					if (nextPier >= p.u) {
						const t = (nextPier - p.u) / (q.u - p.u || 1), x = p.x + (q.x - p.x) * t, z = p.z + (q.z - p.z) * t, h = p.h + (q.h - p.h) * t
						const offs = edge > 8 ? [-(edge - 3), edge - 3] : [0]
						for (const of of offs) box(x - p.dz * of, z + p.dx * of, p.dx, p.dz, 0.8, Math.min(1.4, edge * 0.3), -0.3, h - DEPTH)
					}
					nextPier += 30
				}
			} else nextPier = Math.max(nextPier, q.u + 8)
		}
	}
	for (const [r, o] of prof) {
		const hw = hwOf(r), edge = hw + (r.m ? 0.6 : SIDEWALK_W[r.k])
		structure(o, edge, hw, o.kind === 'deck')
	}
	for (const [p, o] of pprof) {
		if (o.kind !== 'deck') continue
		structure(o, (p.s ? 1.6 : 1.2) + 0.5, 1.2, true)
	}
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
	const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8e8a82, roughness: 0.9, envMapIntensity: 0.3 }))
	mesh.castShadow = true; mesh.receiveShadow = true

	// --- vehicles: height along a polyline path ({ pts: [lon, lat], cum, total }), cached per path
	const VSTEP = 5
	// tracking: already on a deck, so bus paths that wander off the centreline (simplified geometry)
	// are still matched; acquiring: tight, so a lane beside a ramp's foot does not climb it
	function candidates(x, z, dx, dz, tracking) {
		const a = grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL))
		if (!a) return null
		const out = []
		for (const s of a) {
			if (Math.abs(s.dx * dx + s.dz * dz) < 0.8) continue
			const ex = s.b[0] - s.a[0], ez = s.b[1] - s.a[1], l2 = ex * ex + ez * ez || 1
			const t = Math.min(Math.max(((x - s.a[0]) * ex + (z - s.a[1]) * ez) / l2, 0), 1)
			if (Math.hypot(x - s.a[0] - ex * t, z - s.a[1] - ez * t) > s.hw + (tracking ? 2.5 : 0.3)) continue
			out.push(s.ha + (s.hb - s.ha) * t)
		}
		return out
	}
	function profile(path) {
		const P = path._xz || (path._xz = path.pts.map(([lon, lat]) => proj(lon, lat))), cum = path.cum
		const total = cum[cum.length - 1], n = Math.ceil(total / VSTEP) + 1
		const out = new Float32Array(n)
		let hPrev = 0, any = false, i = 1, lost = 0
		for (let k = 0; k < n; k++) {
			const u = Math.min(k * VSTEP, total)
			while (i < cum.length - 1 && cum[i] < u) i++
			const a = P[i - 1], b = P[i], L = cum[i] - cum[i - 1] || 1, t = (u - cum[i - 1]) / L
			const c = candidates(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / L, (b[1] - a[1]) / L, hPrev > 1)
			let h = 0
			if (c && c.length) {
				// stay on whatever level the vehicle is on: climb only from the foot of a ramp, never jump
				// onto a deck passing overhead
				const best = c.reduce((m, v) => Math.abs(v - hPrev) < Math.abs(m - hPrev) ? v : m)
				h = Math.abs(best - hPrev) < 1.2 ? best : hPrev > 1.2 ? best : 0
				lost = 0
			} else if (hPrev > 0.05 && ++lost <= 8) h = hPrev // a gap in the match (a junction on the deck): hold the level
			out[k] = h; hPrev = h
			if (h > 0.05) any = true
		}
		if (!any) return null
		// where the match is ambiguous (interchanges, simplified route geometry) a level change would be a
		// jump: limit the rate both ways, so a vehicle at worst eases through a deck edge, never teleports
		const r = 0.45
		for (let k = 1; k < n; k++) out[k] = Math.min(Math.max(out[k], out[k - 1] - r), out[k - 1] + r)
		for (let k = n - 2; k >= 0; k--) out[k] = Math.min(Math.max(out[k], out[k + 1] - r), out[k + 1] + r)
		return out
	}
	return {
		mesh,
		of: r => prof.get(r) || null,
		ofPath: p => pprof.get(p) || null,
		// height (m) of a vehicle at distance d along path
		along(path, d) {
			if (path._elev === undefined) path._elev = profile(path)
			const pr = path._elev
			if (!pr) return 0
			const f = Math.max(d, 0) / VSTEP, i = Math.floor(f)
			if (i >= pr.length - 1) return pr[pr.length - 1]
			return pr[i] + (pr[i + 1] - pr[i]) * (f - i)
		},
		count: { roads: [...prof.values()].filter(o => o.kind === 'deck').length, ramps: [...prof.values()].filter(o => o.kind === 'ramp').length, footbridges: pprof.size },
	}
}
