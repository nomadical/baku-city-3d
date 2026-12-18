// Fit the canopy-map crowns (groundLayers.decodeTrees) to the streets and buildings as drawn. A crown's
// position is the canopy's centre, not its trunk: over a street that is often mid-carriageway, and a
// crown's radius comes from canopy area, which overhangs facades. Here:
// - a trunk on a carriageway (or its kerb) moves out to the sidewalk, 1.3 m beyond the kerb, on its own
//   side; if that is further than the crown reaches, or lands on another carriageway, the tree goes
// - a trunk inside a building, or within 0.8 m of a wall, goes; otherwise the crown is trimmed to reach
//   at most 0.8 m past the nearest wall, and at most 2 m past the nearest carriageway's kerb (a full crown
//   by the kerb or in a narrow median otherwise hangs low over the lanes and the buses drive through it;
//   lanes and service roads (roadsDoc.minor) don't trim)
// Mutates t.x, t.z, t.r; returns a Uint8Array, 1 = drop.
// A surveyed trunk (the tree register: { slack }) is where it is, give or take GPS: one in a kerbside pit, at
// most slack metres into the carriageway, moves out to the sidewalk; one deeper in goes, rather than
// joining a row along the kerb that isn't there (a third of the register's trees by the central streets).
const REACH = 1.15 // a crown's reach over its radius (the model's widest point)
const CELL = 24, KERB_OFF = 1.3, WALL_CLEAR = 0.8, ROAD_OVER = 2, CROWN_REACH = 10 // the widest crown's reach (8 m x 1.15) and some

class Grid {
	constructor() { this.m = new Map() }
	add(x0, z0, x1, z1, item) {
		for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
			for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
				const k = i * 100003 + j; let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(item)
			}
	}
	at(x, z) { return this.m.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) || [] }
}
// signed side and distance of (x, z) from segment s = { a, b }: [dist, nx, nz] with n the unit vector
// from the segment towards the point
function toSeg(x, z, a, b) {
	const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz
	const t = l2 ? Math.min(Math.max(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0), 1) : 0
	const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(x - px, z - pz)
	if (d > 1e-6) return [d, (x - px) / d, (z - pz) / d]
	const l = Math.sqrt(l2) || 1
	return [0, -dz / l, dx / l] // on the centre line: pick the right-hand side
}
const inside = (x, z, P) => {
	let s = false
	for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
		const [xi, zi] = P[i], [xj, zj] = P[j]
		if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s
	}
	return s
}

// roadsDoc: data/roads.json; footprints: [{ P }] projected; hwOf: streets.hwOf (kerb half width)
export function fitTrees(t, roadsDoc, footprints, proj, hwOf, { slack = Infinity } = {}) {
	const roads = new Grid()
	const addLine = (p, hw, main) => {
		const Q = p.map(([lon, lat]) => proj(lon, lat))
		for (let i = 1; i < Q.length; i++) {
			const a = Q[i - 1], b = Q[i], pad = hw + (main ? CROWN_REACH : 1) // main roads: found by crowns reaching over them too
			roads.add(Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad, { a, b, hw, main })
		}
	}
	for (const r of roadsDoc.roads) if (r.p.length > 1 && !r.b) addLine(r.p, hwOf(r), true) // trees stand under bridges
	for (const m of roadsDoc.minor || []) if (m.p.length > 1) addLine(m.p, 2.2, false)
	const walls = new Grid()
	for (const f of footprints) {
		let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
		for (const [x, z] of f.P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
		walls.add(x0 - 8, z0 - 8, x1 + 8, z1 + 8, { P: f.P, x0, x1, z0, z1 })
	}
	// the carriageway the point stands on deepest (or null): { s, d, nx, nz }
	const onRoad = (x, z) => {
		let best = null
		for (const s of roads.at(x, z)) {
			const [d, nx, nz] = toSeg(x, z, s.a, s.b)
			if (d < s.hw + 0.5 && (!best || d - s.hw < best.d - best.s.hw)) best = { s, d, nx, nz }
		}
		return best
	}
	const inWall = (x, z) => walls.at(x, z).some(f => x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1 && inside(x, z, f.P))
	// clear of the carriageways and of every wall?
	const free = (x, z) => !onRoad(x, z) && !walls.at(x, z).some(f => x > f.x0 - WALL_CLEAR && x < f.x1 + WALL_CLEAR && z > f.z0 - WALL_CLEAR && z < f.z1 + WALL_CLEAR
		&& (inside(x, z, f.P) || f.P.some((p, e) => toSeg(x, z, p, f.P[(e + 1) % f.P.length])[0] < WALL_CLEAR)))
	// a crown of radius r (0: unknown size, left as it is) with its trunk at (x, z): trimmed to the walls and the
	// main carriageways, or -1 if the trunk is inside or against a wall
	const crown = (x, z, r) => {
		let dw = Infinity
		for (const f of walls.at(x, z)) {
			if (x < f.x0 - 8 || x > f.x1 + 8 || z < f.z0 - 8 || z > f.z1 + 8) continue
			if (inside(x, z, f.P)) { dw = -1; break }
			for (let e = 0; e < f.P.length; e++) dw = Math.min(dw, toSeg(x, z, f.P[e], f.P[(e + 1) % f.P.length])[0])
		}
		if (dw < WALL_CLEAR) return -1
		if (!r) return r
		let gap = Infinity // to the nearest main kerb
		for (const s of roads.at(x, z)) if (s.main) gap = Math.min(gap, toSeg(x, z, s.a, s.b)[0] - s.hw)
		const reach = Math.min(dw + WALL_CLEAR, Math.max(gap, 0) + ROAD_OVER)
		return r * REACH > reach ? Math.min(r, Math.max(reach / REACH, 1.2)) : r
	}
	const drop = new Uint8Array(t.n)
	let moved = 0, trimmed = 0
	for (let i = 0; i < t.n; i++) {
		let x = t.x[i], z = t.z[i]
		const reach = t.h[i] ? Math.max(t.r[i] * 1.15, 2) : 2
		const hit = onRoad(x, z)
		if (hit) {
			if (hit.s.hw - hit.d > slack) { drop[i] = 1; continue }
			const out = hit.s.hw + KERB_OFF - hit.d
			if (out > reach + 1) { drop[i] = 1; continue }
			x += hit.nx * out; z += hit.nz * out
			if (onRoad(x, z)) { drop[i] = 1; continue }
			t.x[i] = x; t.z[i] = z; moved++
		}
		const r = crown(x, z, t.h[i] ? t.r[i] : 0)
		if (r < 0) { drop[i] = 1; continue }
		if (r < t.r[i] && t.h[i]) { t.r[i] = r; trimmed++ }
	}
	return { drop, free, inWall, crown, moved, trimmed, dropped: drop.reduce((a, v) => a + v, 0) }
}

// The same wall rules for the GlobalBuildingAtlas houses, which load after the trees are drawn: tiles is
// tileInstances(...).tiles (instance matrices edited in place: dropped trees scaled to nothing, trimmed
// crowns narrowed); houses is decodeGba's flat { n, start, xz }. Returns { dropped, trimmed }.
const CROWN_R = 3.2 // buildTrees' crown model radius at scale 1
export function fitTreesToHouses(tiles, { n: N, start, xz }, crownR = CROWN_R) {
	const C = 50, cells = new Map(), key = (i, j) => (i + 32768) * 65536 + (j + 32768)
	const refs = [] // [instanced mesh, index, x, z, reach]
	for (const t of tiles) {
		const e = t.near.instanceMatrix.array
		for (let j = 0; j < t.near.count; j++) {
			const o = j * 16, s = Math.hypot(e[o], e[o + 2])
			if (s === 0) continue
			const x = e[o + 12], z = e[o + 14], k = key(Math.floor(x / C), Math.floor(z / C))
			let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(refs.length)
			refs.push([t.near, j, x, z, s * crownR])
		}
	}
	const dw = new Float32Array(refs.length).fill(Infinity), REACH = 7.5 + WALL_CLEAR
	for (let b = 0; b < N; b++) {
		let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
		for (let v = start[b]; v < start[b + 1]; v++) { const x = xz[v * 2], z = xz[v * 2 + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z }
		let P = null
		for (let ci = Math.floor((x0 - REACH) / C); ci <= Math.floor((x1 + REACH) / C); ci++)
			for (let cj = Math.floor((z0 - REACH) / C); cj <= Math.floor((z1 + REACH) / C); cj++) {
				const a = cells.get(key(ci, cj)); if (!a) continue
				for (const r of a) {
					if (dw[r] < 0) continue
					const [, , x, z, reach] = refs[r], m = reach + WALL_CLEAR
					if (x < x0 - m || x > x1 + m || z < z0 - m || z > z1 + m) continue
					if (!P) { P = []; for (let v = start[b]; v < start[b + 1]; v++) P.push([xz[v * 2], xz[v * 2 + 1]]) }
					if (inside(x, z, P)) { dw[r] = -1; continue }
					for (let e = 0; e < P.length; e++) dw[r] = Math.min(dw[r], toSeg(x, z, P[e], P[(e + 1) % P.length])[0])
				}
			}
	}
	let dropped = 0, trimmed = 0
	const touched = new Set()
	refs.forEach(([mesh, j, , , reach], r) => {
		const d = dw[r]
		if (d === Infinity || reach <= d + WALL_CLEAR) return
		const e = mesh.instanceMatrix.array, o = j * 16
		if (d < WALL_CLEAR) { e.fill(0, o, o + 16); e[o + 15] = 1; dropped++ }
		else {
			const f = Math.max(d + WALL_CLEAR, 1.2) / reach
			for (const k of [0, 1, 2, 8, 9, 10]) e[o + k] *= f
			trimmed++
		}
		touched.add(mesh)
	})
	for (const m of touched) m.instanceMatrix.needsUpdate = true
	return { dropped, trimmed }
}
