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

// Small round loops: turning circles at the end of a road or a terminal, mini roundabouts. OSM draws
// them as a few short ways closing a ring; returns each ring once as { ways: [road...], P: [[x, z]...] }
// (closed, in order), for rings of at most `maxWays` ways and `maxLen` m that are round: every point
// within `round` of the mean distance from their centre (a square block of service lanes is not).
export function smallLoops(roads, proj, { maxWays = 6, maxLen = 150, round = 0.25 } = {}) {
	const ways = roads.filter(r => r.p.length > 1 && !r.b).map(r => {
		const P = r.p.map(([lon, lat]) => proj(lon, lat))
		let len = 0
		for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])
		return { r, P, a: key(r.p[0]), b: key(r.p[r.p.length - 1]), len }
	}).filter(w => w.len < maxLen)
	const at = new Map()
	ways.forEach((w, i) => { for (const k of [w.a, w.b]) { if (!at.has(k)) at.set(k, []); at.get(k).push(i) } })
	const out = [], seen = new Set()
	ways.forEach((w, i) => {
		// paths from w's end back to its start, through other ways, shortest first is not needed: any ring
		const stack = [[i, w.b, [[i, 1]], w.len]]
		while (stack.length) {
			const [cur, node, path, len] = stack.pop()
			if (node === w.a) {
				const ids = path.map(([j]) => j).sort((x, y) => x - y).join()
				if (seen.has(ids)) continue
				seen.add(ids)
				const P = []
				for (const [j, dir] of path) { const Q = dir > 0 ? ways[j].P : ways[j].P.slice().reverse(); P.push(...(P.length ? Q.slice(1) : Q)) }
				let cx = 0, cz = 0
				for (const [x, z] of P) { cx += x; cz += z }
				cx /= P.length; cz /= P.length
				const ds = P.map(([x, z]) => Math.hypot(x - cx, z - cz)), mean = ds.reduce((a, b) => a + b, 0) / ds.length
				if (mean > 2 && ds.every(d => Math.abs(d - mean) <= round * mean)) out.push({ ways: path.map(([j]) => ways[j].r), P })
				continue
			}
			if (path.length >= maxWays) continue
			for (const j of at.get(node) || []) {
				if (path.some(([q]) => q === j)) continue
				const nl = len + ways[j].len
				if (nl > maxLen) continue
				const dir = ways[j].a === node ? 1 : -1
				stack.push([j, dir > 0 ? ways[j].b : ways[j].a, [...path, [j, dir]], nl])
			}
		}
	})
	return out
}

// Corner fillets: at a junction OSM's centre lines meet at a point and each street is drawn as its own
// strip, so the kerb between two streets turns a sharp corner. Real kerbs are rounded (about 6 m on
// residential streets, 9 m on secondary, 12 m on the avenues) and a bus turning the corner uses that
// asphalt. For each pair of neighbouring arms at a node meeting at 35-150 deg, the corner between their
// near edges and a kerb arc of radius R tangent to both is returned as a polygon ([[x, z]...]).
const KERB_R = [12, 12, 9, 6], COS_RUN_ON = Math.cos(100 * Math.PI / 180)
export function cornerFillets(roads, proj, hwOf, { minDeg = 35, maxDeg = 150, maxT = 18, step = 15, loops = smallLoops(roads, proj) } = {}) {
	// the ring of a turning circle has no corners where its pieces meet
	const loopOf = new Map()
	loops.forEach((L, i) => { for (const r of L.ways) loopOf.set(r, i) })
	const arms = new Map()
	for (const r of roads) {
		if (r.p.length < 2 || r.b) continue
		const P = r.p.map(([lon, lat]) => proj(lon, lat)), hw = hwOf(r), R = r.n ? 4 : KERB_R[r.k] ?? 6
		r.p.forEach((c, i) => {
			const k = key(c)
			if (!arms.has(k)) arms.set(k, [])
			const loop = loopOf.get(r) ?? -1
			if (i > 0) arms.get(k).push({ P, i, dir: -1, hw, R, o: !!r.o, loop })
			if (i < P.length - 1) arms.get(k).push({ P, i, dir: 1, hw, R, o: !!r.o, loop })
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
			// one one-way street running on into the next (a roundabout ring split at an entry): no corner
			if (list[a].o && list[b].o && list[a].dir !== list[b].dir && c < COS_RUN_ON) continue
			if (list[a].loop >= 0 && list[a].loop === list[b].loop) continue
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

// Swept path: a 12 m bus (2.55 m wide) on a curve of radius r sweeps further out than on a straight:
// its outer front corner reaches sqrt((r + 1.27)^2 + 6^2) - r from the path it follows. Roundabout rings
// and turning circles are drawn as narrow strips, so the bus overhangs their outer kerb; real ones are
// built wide enough. Along one-way carriageways (rings, loops, ramps) and small round loops of any kind
// (turning circles: smallLoops) with a curve under 60 m radius, the outer side is widened to what a bus
// needs plus 0.3 m, as strips of extra asphalt ([[x, z]...]). On two-way streets elsewhere the bus swings
// into the other lane; courtyard streets and service lanes are left alone. loOf(road): how far right of
// the centre line the bus drives.
const BUS_HALF_W = 1.27, BUS_HALF_L = 6, SWEEP_MARGIN = 0.3, CHUNK = 5 // samples per polygon
const reach = R => Math.hypot(R + BUS_HALF_W, BUS_HALF_L) - R // outer overhang from the bus's path
export function sweptWidening(roads, proj, hwOf, loOf = () => 0, { step = 2, arm = 6, maxR = 60, loops = smallLoops(roads, proj) } = {}) {
	const out = []
	// widen the stretch [d0, d1] of the line P (closed: a ring); bus lo right of the line (both ways if twoWay)
	function widen(P, d0, d1, closed, hw, lo, twoWay) {
		const D = [0]
		for (let j = 1; j < P.length; j++) D.push(D[j - 1] + Math.hypot(P[j][0] - P[j - 1][0], P[j][1] - P[j - 1][1]))
		const total = D[D.length - 1]
		if (d1 - d0 < step || total < 1) return
		let seg = 1
		const at = d => {
			d = closed ? ((d % total) + total) % total : Math.min(Math.max(d, 0), total)
			while (seg < P.length - 1 && D[seg] < d) seg++
			while (seg > 1 && D[seg - 1] > d) seg--
			const t = (d - D[seg - 1]) / (D[seg] - D[seg - 1] || 1), a = P[seg - 1], b = P[seg]
			return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
		}
		// samples (and arm beyond each end, for the spreading below): widening wanted on the outer side
		// (+1: left of the line's direction)
		const S = [], s0 = closed ? d0 : Math.max(0, d0 - arm), s1 = closed ? d1 : Math.min(total, d1 + arm)
		for (let d = s0; d <= s1 + 1e-6; d += step) {
			const a = at(d - arm), c = at(d), b = at(d + arm)
			const ux = c[0] - a[0], uz = c[1] - a[1], vx = b[0] - c[0], vz = b[1] - c[1]
			const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz)
			let w = 0, side = 0
			if (lu > 1 && lv > 1) {
				const cr = (ux * vz - uz * vx) / (lu * lv), dt = (ux * vx + uz * vz) / (lu * lv)
				const ang = Math.atan2(cr, dt), R = (lu + lv) / 2 / Math.max(Math.abs(ang), 1e-6)
				if (R < maxR) {
					// x/z with z south: cross > 0 turns right (clockwise seen from above), the outer side is the
					// left; the bus drives lo right of the line, so on a right turn it runs nearer the centre
					const right = cr > 0
					let need = right ? reach(R - lo) - lo : reach(R + lo) + lo
					if (twoWay) need = Math.max(need, right ? reach(R + lo) + lo : reach(R - lo) - lo)
					w = Math.max(0, need + SWEEP_MARGIN - hw)
					side = right ? 1 : -1
				}
			}
			S.push({ d, w, side })
		}
		// the body reaches half its length past the curve: each sample takes the largest widening within 6 m
		const m = S.length, W = S.map((s, k) => {
			let best = s
			for (let q = -3; q <= 3; q++) {
				const j = closed ? (k + q + m) % m : k + q
				if (j >= 0 && j < m && S[j].w > best.w) best = S[j]
			}
			return { d: s.d, w: best.w, side: best.side }
		}).filter(s => s.d >= d0 - 1e-6 && s.d <= d1 + 1e-6)
		// runs on the same side as polygons: kerb edge out, widened edge back
		let k = 0
		while (k < W.length) {
			if (W[k].w < 0.05) { k++; continue }
			const side = W[k].side, run = []
			while (k < W.length && W[k].w >= 0.05 && W[k].side === side) run.push(W[k++])
			if (run.length < 2) continue
			const edge = [], outer = []
			for (const { d, w } of run) {
				const a = at(d - 0.5), b = at(d + 0.5), c = at(d), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
				// left normal of the direction (x/z, z south): (dz, -dx)
				const nx = (b[1] - a[1]) / l * side, nz = -(b[0] - a[0]) / l * side
				edge.push([c[0] + nx * (hw - 0.05), c[1] + nz * (hw - 0.05)])
				outer.push([c[0] + nx * (hw + w), c[1] + nz * (hw + w)])
			}
			// in short pieces (sharing their end samples): a run round a whole ring as one polygon crosses
			// itself at the seam, and earcut then fills the island inside with asphalt
			for (let q = 0; q < edge.length - 1; q += CHUNK - 1) {
				const e = edge.slice(q, q + CHUNK), o = outer.slice(q, q + CHUNK)
				out.push([...e, ...o.reverse()])
			}
		}
	}
	// one-way carriageways: OSM splits rings and ramps at every entry, so each curve is read across the
	// ways before and after it (the one-way way that runs on most nearly straight)
	const oneWay = roads.filter(r => r.p.length > 1 && !r.b && r.o && !r.n && !r.minor)
	const lines = oneWay.map(r => r.p.map(([lon, lat]) => proj(lon, lat)))
	const starts = new Map(), ends = new Map()
	oneWay.forEach((r, i) => {
		const a = key(r.p[0]), b = key(r.p[r.p.length - 1])
		if (!starts.has(a)) starts.set(a, []); starts.get(a).push(i)
		if (!ends.has(b)) ends.set(b, []); ends.get(b).push(i)
	})
	const dirAt = (P, j0, j1) => { const dx = P[j1][0] - P[j0][0], dz = P[j1][1] - P[j0][1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l] }
	const straightest = (cands, i, u, pick) => {
		let best = -1, bc = 0.2 // within ~78 deg
		for (const j of cands) { if (j === i) continue; const v = pick(lines[j]), c = u[0] * v[0] + u[1] * v[1]; if (c > bc) { bc = c; best = j } }
		return best
	}
	oneWay.forEach((r, i) => {
		const own = lines[i], n0 = own.length
		const pi = straightest(ends.get(key(r.p[0])) || [], i, dirAt(own, 0, 1), L => dirAt(L, L.length - 2, L.length - 1))
		const si = straightest(starts.get(key(r.p[n0 - 1])) || [], i, dirAt(own, n0 - 2, n0 - 1), L => dirAt(L, 0, 1))
		const pre = pi < 0 ? [] : lines[pi].slice(0, -1), post = si < 0 ? [] : lines[si].slice(1)
		let d0 = 0, d1 = 0
		for (let j = 1; j <= pre.length && pre.length; j++) { const A = j < pre.length ? pre[j] : own[0]; d0 += Math.hypot(A[0] - pre[j - 1][0], A[1] - pre[j - 1][1]) }
		d1 = d0
		for (let j = 1; j < n0; j++) d1 += Math.hypot(own[j][0] - own[j - 1][0], own[j][1] - own[j - 1][1])
		widen([...pre, ...own, ...post], d0, d1, false, hwOf(r), loOf(r), false)
	})
	// small round loops not already one-way: the whole ring, either way round
	for (const L of loops) {
		if (L.ways.every(r => r.o && !r.n && !r.minor)) continue
		const r = L.ways[0]
		let total = 0
		for (let j = 1; j < L.P.length; j++) total += Math.hypot(L.P[j][0] - L.P[j - 1][0], L.P[j][1] - L.P[j - 1][1])
		// past the seam by a few metres, so the strips overlap there instead of leaving a notch
		widen(L.P, 0, total + 2 * step, true, Math.min(...L.ways.map(hwOf)), r.minor ? 0 : loOf(r), !L.ways.every(w => w.o))
	}
	return out
}

// all the extra asphalt at junctions and curves: fork gores, corner fillets and bus swept-path widening
// (minor: service lanes, half width MINOR_HW). Several modules ask for
// it with the same (filtered) roads; the result is kept for an array with the same roads at both ends and
// the same length, and the same minor array.
const MINOR_HW = 2.2
const memo = new WeakMap()
export function junctionAsphalt(roads, proj, hwOf, minor = [], loOf = () => 0) {
	if (!roads.length) return []
	const m = memo.get(roads[0]), sig = String(hwOf) + String(loOf)
	if (m && m.n === roads.length && m.last === roads[roads.length - 1] && m.minor === minor && m.proj === proj && m.sig === sig) return m.out
	const all = [...roads, ...minor.filter(w => w.p.length > 1).map(w => ({ p: w.p, minor: 1 }))]
	const hw = r => r.minor ? MINOR_HW : hwOf(r), lo = r => r.minor ? 0 : loOf(r)
	const loops = smallLoops(all, proj)
	const out = [...forkGores(roads, proj, hwOf), ...cornerFillets(all, proj, hw, { loops }), ...sweptWidening(all, proj, hw, lo, { loops })]
	memo.set(roads[0], { n: roads.length, last: roads[roads.length - 1], minor, proj, sig, out })
	return out
}
