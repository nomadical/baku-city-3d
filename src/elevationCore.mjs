// Bridges' height profiles (see elevation.mjs), with no three.js, so a worker can work them out too.
import { key } from './streetsCore.mjs?v=1'
export const DECK = [0, 7, 12.5, 18]            // deck surface height by layer (m)
export const GRADE = 0.055, FOOT_H = 6, FOOT_RAMP = 9
export const STRAIGHT = Math.cos(35 * Math.PI / 180)
export const SIDEWALK_W = [4, 4.5, 3.5, 2.5]     // as in streets.mjs
export const STEP = 8                            // ribbon breakpoint spacing on elevated stretches

export const cumulative = P => { const c = [0]; for (let i = 1; i < P.length; i++) c.push(c[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return c }

// one network (roads, or footpaths): lines [{ p, b? }]; opts.deck(line) -> H; opts.slope: ramp grade; opts.walk: ramps on approaches
export function elevate(lines, proj, { deck, slope, walk }) {
	const info = new Map() // line -> { P, cum }
	const at = new Map(), arms = new Map()
	for (const l of lines) {
		const P = l.p.map(([lon, lat]) => proj(lon, lat))
		info.set(l, { P, cum: cumulative(P) })
		l.p.forEach((c, i) => {
			const k = key(c)
			let a = at.get(k); if (!a) at.set(k, a = []); a.push({ l, i })
			arms.set(k, (arms.get(k) || 0) + (i === 0 || i === l.p.length - 1 ? 1 : 2))
		})
	}
	const bridges = lines.filter(l => l.b)
	const out = new Map() // line -> { kind: 'deck'|'ramp', d?: per-vertex distance to ground, H, R, ramps: [] }

	// unit direction of segment i -> j on line l
	const dirOf = (l, i, j) => { const { P } = info.get(l), a = P[i], b = P[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L, L] }

	// walk outwards from node k (leaving in direction dir) along straight-on, non-bridge ways; stops at
	// junctions, other bridges, or after max metres. Returns the stretch walked as segments.
	// the non-bridge ways leaving node k straight on; none if any leaves at an angle (a junction)
	function startWays(k, d) {
		const all = new Set(), straight = new Set()
		for (const { l, i } of at.get(k) || []) {
			if (l.b) continue
			all.add(l)
			for (const j of [i - 1, i + 1]) {
				if (j < 0 || j >= l.p.length) continue
				const [dx, dz] = dirOf(l, i, j)
				if (dx * d[0] + dz * d[1] >= STRAIGHT) straight.add(l)
			}
		}
		return straight.size && straight.size === all.size ? [...straight] : []
	}
	function walkOut(k, dir, max, from, only = null) {
		let s = 0, node = k, d = dir, first = true
		const segs = []
		const seen = new Set([from])
		while (s < max) {
			if (!first && arms.get(node) >= 3) break
			const steps = []
			for (const { l, i } of at.get(node) || []) {
				if (l.b || seen.has(l) && !first || first && only && l !== only) continue
				for (const j of [i - 1, i + 1]) {
					if (j < 0 || j >= l.p.length) continue
					const [dx, dz, L] = dirOf(l, i, j)
					if (dx * d[0] + dz * d[1] < STRAIGHT) continue
					steps.push({ l, i, j, dx, dz, L })
				}
			}
			if (!steps.length) break
			const st = steps.reduce((a, b) => (a.dx * d[0] + a.dz * d[1] >= b.dx * d[0] + b.dz * d[1] ? a : b))
			const { cum } = info.get(st.l)
			segs.push({ l: st.l, u0: cum[st.i], u1: cum[st.j], s0: s, s1: s + st.L })
			seen.add(st.l)
			s += st.L; node = key(st.l.p[st.j]); d = [st.dx, st.dz]; first = false
			if ((at.get(node) || []).some(e => e.l.b)) break
		}
		return { segs, s: Math.min(s, max) }
	}

	// bridge chains: slope-limited heights. Dijkstra over bridge vertices from their ground anchors:
	// a vertex is at most its deck height, and at most `slope` × distance above its lower neighbours, so
	// a deck comes down to the ground (or onto a lower deck it joins) at the grade
	for (const l of bridges) out.set(l, { kind: 'deck', H: deck(l), v: new Float64Array(l.p.length).fill(Infinity), ramps: [] })
	const heap = [] // simple binary heap of [height, line, vertex]
	const push = e => { heap.push(e); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p } }
	const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m } } return top }
	const outerJobs = []
	for (const l of bridges) {
		const o = out.get(l)
		for (const end of [0, l.p.length - 1]) {
			const k = key(l.p[end])
			// the chain continues into another bridge way here: not an end
			if ((at.get(k) || []).some(e => e.l !== l && e.l.b)) continue
			const inner = end === 0 ? 1 : l.p.length - 2
			const [dx, dz] = dirOf(l, inner, end)
			let A = 0
			if (walk) {
				// one walk per straight-on way (a ramp may fork); all land within the shortest
				const ws = []
				for (const first of startWays(k, [dx, dz])) ws.push(walkOut(k, [dx, dz], o.H / slope, l, first))
				A = ws.length ? Math.min(...ws.map(w => w.s)) : 0
				for (const w of ws) if (w.segs.length && A > 0) outerJobs.push({ segs: w.segs, A })
			}
			push([Math.min(o.H, A * slope), l, end])
		}
	}
	while (heap.length) {
		const [val, l, i] = pop()
		const o = out.get(l)
		if (val >= o.v[i]) continue
		o.v[i] = val
		const { cum } = info.get(l)
		for (const j of [i - 1, i + 1]) if (j >= 0 && j < l.p.length) push([Math.min(o.H, val + slope * Math.abs(cum[j] - cum[i])), l, j])
		for (const e of at.get(key(l.p[i])) || []) if (e.l !== l && e.l.b) push([Math.min(out.get(e.l).H, val), e.l, e.i])
	}
	for (const job of outerJobs) {
		for (const sg of job.segs) {
			let o = out.get(sg.l)
			if (!o) out.set(sg.l, o = { kind: 'ramp', ramps: [] })
			if (o.kind === 'ramp') o.ramps.push({ ...sg, A: job.A })
		}
	}
	// height profiles
	for (const [l, o] of out) {
		const { cum } = info.get(l)
		if (o.kind === 'deck') {
			o.h = u => {
				let i = 1; while (i < cum.length - 1 && cum[i] < u) i++
				return Math.min(o.H, o.v[i - 1] + slope * (u - cum[i - 1]), o.v[i] + slope * (cum[i] - u))
			}
			o.us = []
			for (let u = 0; u < cum[cum.length - 1]; u += STEP) o.us.push(u)
		} else {
			o.h = u => {
				let h = 0
				for (const r of o.ramps) {
					const lo = Math.min(r.u0, r.u1), hi = Math.max(r.u0, r.u1)
					if (u < lo - 1e-6 || u > hi + 1e-6) continue
					const s = r.s0 + (u - r.u0) / (r.u1 - r.u0 || 1) * (r.s1 - r.s0)
					if (s < r.A) h = Math.max(h, (r.A - s) * slope)
				}
				return h
			}
			o.us = []
			for (const r of o.ramps) {
				const lo = Math.min(r.u0, r.u1), hi = Math.max(r.u0, r.u1)
				for (let u = lo; u < hi; u += STEP) o.us.push(u)
				o.us.push(hi)
			}
		}
		o.cum = cum; o.P = info.get(l).P
	}
	return out
}


// the profiles alone, as buildElevation gives them: { of(road), ofPath(path) } -> { us, h(u) } or null
export function elevationProfiles(doc, proj) {
	const prof = elevate(doc.roads.filter(r => r.p.length > 1), proj, { deck: r => DECK[r.b] || DECK[1], slope: GRADE, walk: true })
	const pprof = elevate((doc.paths || []).filter(p => p.p.length > 1), proj, { deck: () => FOOT_H, slope: FOOT_H / FOOT_RAMP, walk: false })
	return { of: r => prof.get(r) || null, ofPath: p => pprof.get(p) || null }
}
