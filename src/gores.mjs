// Fork gores: where two carriageways split or merge at a shallow angle (a slip road leaving an avenue,
// a fork around a traffic island), OSM joins their centre lines at one node, and each is drawn as its
// own strip with its own pavement, so a kerbed wedge of pavement starts right at the node. On the real
// street the asphalt runs on (a painted gore) until the two are a lane or so apart; without it a 12 m
// bus taking the slip road sweeps its front over the kerb. forkGores() returns those wedges as
// polygons ([[x, z]...], projected) for the street renderer to fill with plain asphalt. Only where one
// of the two is one-way (slip roads, split carriageways): two-way streets meeting at a shallow Y keep
// their kerbed corner.
// No three.js: also used by tools in node.

const key = ([lon, lat]) => lon + ',' + lat

// roads: [{ p: [[lon, lat]...], o?, b? }], hwOf(road) = drawn half width
export function forkGores(roads, proj, hwOf, { maxDeg = 40, minDeg = 3, gap = 3, maxLen = 25, step = 2 } = {}) {
	// every arm leaving every node: the road, which way along it, its half width
	const arms = new Map()
	for (const r of roads) {
		if (r.p.length < 2 || r.b) continue // bridges: decks at their own heights
		const P = r.p.map(([lon, lat]) => proj(lon, lat)), hw = hwOf(r)
		r.p.forEach((c, i) => {
			const k = key(c)
			if (!arms.has(k)) arms.set(k, [])
			if (i > 0) arms.get(k).push({ P, i, dir: -1, hw, o: !!r.o })
			if (i < P.length - 1) arms.get(k).push({ P, i, dir: 1, hw, o: !!r.o })
		})
	}
	// points along an arm from its node, every `step` m up to `len` (stops where the road ends)
	function walk(a, len) {
		const out = []
		let j = a.i, [x, z] = a.P[j], done = 0
		out.push([x, z, 0])
		while (done < len) {
			const n = j + a.dir
			if (n < 0 || n >= a.P.length) break
			const [nx, nz] = a.P[n], l = Math.hypot(nx - x, nz - z)
			if (done + l >= len) { const f = (len - done) / (l || 1); out.push([x + (nx - x) * f, z + (nz - z) * f, len]); break }
			done += l; x = nx; z = nz; j = n
			out.push([x, z, done])
		}
		return out
	}
	// direction of an arm: towards its point ~8 m out (robust to a tiny first segment)
	function heading(a) {
		const w = walk(a, 8), [x0, z0] = w[0], [x1, z1] = w[w.length - 1], l = Math.hypot(x1 - x0, z1 - z0)
		return l > 0.5 ? [(x1 - x0) / l, (z1 - z0) / l] : null
	}
	const gores = []
	const cosMax = Math.cos(maxDeg * Math.PI / 180), cosMin = Math.cos(minDeg * Math.PI / 180)
	for (const list of arms.values()) {
		if (list.length < 3) continue // a plain road through or the end of one
		const H = list.map(heading)
		for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
			if (!H[a] || !H[b] || list[a].P === list[b].P || !list[a].o && !list[b].o) continue
			const c = H[a][0] * H[b][0] + H[a][1] * H[b][1]
			if (c < cosMax || c > cosMin) continue
			const A = list[a], B = list[b], half = Math.acos(c) / 2
			// until the centre lines are both half widths plus `gap` apart
			const len = Math.min(maxLen, (A.hw + B.hw + gap) / (2 * Math.sin(half)))
			// each arm's inner edge: offset by its half width towards the other arm
			const edge = (arm, other) => {
				const pts = walk(arm, len), side = Math.sign(-H[arm === A ? a : b][1] * H[other === A ? a : b][0] + H[arm === A ? a : b][0] * H[other === A ? a : b][1])
				const out = []
				for (let k = 1; k < pts.length; k++) {
					const [x0, z0] = pts[k - 1], [x1, z1] = pts[k], l = Math.hypot(x1 - x0, z1 - z0) || 1
					const nx = -(z1 - z0) / l * side, nz = (x1 - x0) / l * side
					const s = Math.max(1, Math.ceil(l / step))
					for (let q = 1; q <= s; q++) { const f = q / s; out.push([x0 + (x1 - x0) * f + nx * arm.hw, z0 + (z1 - z0) * f + nz * arm.hw]) }
				}
				return out
			}
			const ea = edge(A, B), eb = edge(B, A)
			if (ea.length < 2 || eb.length < 2) continue
			gores.push([A.P[A.i].slice(), ...ea, ...eb.reverse()])
		}
	}
	return gores
}

// Corner fillets: at a junction OSM's centre lines meet at a point and each street is drawn as its own
// strip, so the kerb between two streets turns a sharp corner. Real kerbs are rounded (about 6 m on
// residential streets, 9 m on secondary, 12 m on the avenues) and a bus turning the corner uses that
// asphalt. For each pair of neighbouring arms at a node meeting at 35-150 deg, the corner between their
// near edges and a kerb arc of radius R tangent to both is returned as a polygon ([[x, z]...]).
const KERB_R = [12, 12, 9, 6]
export function cornerFillets(roads, proj, hwOf, { minDeg = 35, maxDeg = 150, maxT = 18, step = 15 } = {}) {
	const arms = new Map()
	for (const r of roads) {
		if (r.p.length < 2 || r.b) continue
		const P = r.p.map(([lon, lat]) => proj(lon, lat)), hw = hwOf(r), R = r.n ? 4 : KERB_R[r.k] ?? 6
		r.p.forEach((c, i) => {
			const k = key(c)
			if (!arms.has(k)) arms.set(k, [])
			if (i > 0) arms.get(k).push({ P, i, dir: -1, hw, R })
			if (i < P.length - 1) arms.get(k).push({ P, i, dir: 1, hw, R })
		})
	}
	// heading towards the point ~8 m out, and how far the arm runs straight-ish (to its first bend over 20 deg, max 40 m)
	function measure(a) {
		const [x0, z0] = a.P[a.i]
		let j = a.i, done = 0, h = null, len = 0
		while (true) {
			const n = j + a.dir
			if (n < 0 || n >= a.P.length) break
			const [x, z] = a.P[j], [nx, nz] = a.P[n], l = Math.hypot(nx - x, nz - z)
			if (l > 0) {
				const u = [(nx - x) / l, (nz - z) / l]
				if (!h && done + l >= 8) { const ex = x + u[0] * (8 - done) - x0, ez = z + u[1] * (8 - done) - z0, el = Math.hypot(ex, ez); h = el > 0.5 ? [ex / el, ez / el] : u }
				if (h && u[0] * h[0] + u[1] * h[1] < 0.94) break
			}
			done += l; j = n; len = done
			if (done >= 40) break
		}
		if (!h && len > 2) { const [x, z] = a.P[j]; const el = Math.hypot(x - x0, z - z0); if (el > 0.5) h = [(x - x0) / el, (z - z0) / el] }
		return { h, len }
	}
	const out = []
	const cosLo = Math.cos(maxDeg * Math.PI / 180), cosHi = Math.cos(minDeg * Math.PI / 180)
	for (const list of arms.values()) {
		if (list.length < 2) continue
		if (list.length === 2 && list[0].P === list[1].P) continue // a bend in one street: its own strip turns it
		const M = list.map(measure), idx = list.map((_, i) => i).filter(i => M[i].h)
		if (idx.length < 2) continue
		idx.sort((a, b) => Math.atan2(M[a].h[1], M[a].h[0]) - Math.atan2(M[b].h[1], M[b].h[0]))
		const [nx0, nz0] = list[idx[0]].P[list[idx[0]].i]
		for (let q = 0; q < idx.length; q++) {
			if (idx.length === 2 && q === 1) break // two arms: one inner corner (picked below)
			let a = idx[q], b = idx[(q + 1) % idx.length]
			let ha = M[a].h, hb = M[b].h
			// with two arms, take the corner on the side under 180 deg
			let cross = ha[0] * hb[1] - ha[1] * hb[0]
			if (idx.length === 2 && cross < 0) { [a, b] = [b, a]; [ha, hb] = [hb, ha]; cross = -cross }
			if (cross <= 0) continue // the gap from a to b (counter-clockwise in x/z) is 180 deg or more
			const c = ha[0] * hb[0] + ha[1] * hb[1]
			if (c < cosLo || c > cosHi) continue
			const A = list[a], B = list[b], th = Math.acos(c), s = Math.sin(th)
			// the near edges: A's on its left (towards B), B's on its right (towards A)
			const nA = [-ha[1], ha[0]], nB = [hb[1], -hb[0]]
			// where they cross: N + nA hwA + ha tA = N + nB hwB + hb tB
			const tA = (B.hw + A.hw * c) / s, tB = (A.hw + B.hw * c) / s
			const P = [nx0 + nA[0] * A.hw + ha[0] * tA, nz0 + nA[1] * A.hw + ha[1] * tA]
			let R = Math.max(A.R, B.R), T = R / Math.tan(th / 2)
			// the arc must end on straight kerb, and within maxT of the corner
			const room = Math.min(M[a].len - tA, M[b].len - tB, maxT)
			if (room < 1.5) continue
			if (T > room) { T = room; R = T * Math.tan(th / 2) }
			if (R < 1) continue
			const bis = [ha[0] + hb[0], ha[1] + hb[1]], bl = Math.hypot(...bis), dC = R / Math.sin(th / 2)
			const C = [P[0] + bis[0] / bl * dC, P[1] + bis[1] / bl * dC]
			const TA = [P[0] + ha[0] * T, P[1] + ha[1] * T], TB = [P[0] + hb[0] * T, P[1] + hb[1] * T]
			// arc from TA to TB about C, the short way round
			let a0 = Math.atan2(TA[1] - C[1], TA[0] - C[0]), a1 = Math.atan2(TB[1] - C[1], TB[0] - C[0])
			let da = a1 - a0
			while (da > Math.PI) da -= 2 * Math.PI
			while (da < -Math.PI) da += 2 * Math.PI
			const n = Math.max(2, Math.ceil(Math.abs(da) * 180 / Math.PI / step))
			const poly = [P, TA]
			for (let k = 1; k < n; k++) { const t = a0 + da * k / n; poly.push([C[0] + Math.cos(t) * R, C[1] + Math.sin(t) * R]) }
			poly.push(TB)
			out.push(poly)
		}
	}
	return out
}

// all the extra asphalt at junctions: fork gores and corner fillets (minor: service lanes, half width
// MINOR_HW, corners too). Several modules ask for it with the same (filtered) roads; the result is kept
// for an array with the same roads at both ends and the same length, and the same minor array.
const MINOR_HW = 2.2
const memo = new WeakMap()
export function junctionAsphalt(roads, proj, hwOf, minor = []) {
	if (!roads.length) return []
	const m = memo.get(roads[0])
	if (m && m.n === roads.length && m.last === roads[roads.length - 1] && m.minor === minor && m.proj === proj && m.hw === String(hwOf)) return m.out
	const all = [...roads, ...minor.filter(w => w.p.length > 1).map(w => ({ p: w.p, minor: 1 }))]
	const out = [...forkGores(roads, proj, hwOf), ...cornerFillets(all, proj, r => r.minor ? MINOR_HW : hwOf(r))]
	memo.set(roads[0], { n: roads.length, last: roads[roads.length - 1], minor, proj, hw: String(hwOf), out })
	return out
}
