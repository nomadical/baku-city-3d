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
