// Building shells written straight into flat arrays (faster than ExtrudeGeometry + merge): walls,
// flat roofs behind a parapet, or hipped / gabled tin roofs on near-rectangular low-rise footprints.
// Attributes match the building material: colour (with street-level darkening), normal, and
// aB = (class, height, seed); class -1 marks inner parapet faces, which get no windows.
import * as THREE from 'three'
import earcut from 'https://esm.sh/earcut@2.2.4'

const signedArea = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1] } return a / 2 }

function hull(P) {
	const pts = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1])
	const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
	const lo = [], hi = []
	for (const p of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p) }
	for (const p of pts.reverse()) { while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p) }
	return lo.slice(0, -1).concat(hi.slice(0, -1))
}

// minimum-area bounding rectangle (rotating calipers over the hull edges): centre, long axis, half sizes
export function orientedBox(P) {
	const H = hull(P)
	let best = null
	for (let i = 0; i < H.length; i++) {
		const p = H[i], q = H[(i + 1) % H.length]
		let ax = q[0] - p[0], az = q[1] - p[1]; const l = Math.hypot(ax, az); if (l < 1e-6) continue; ax /= l; az /= l
		let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity
		for (const [x, z] of H) { const a = x * ax + z * az, b = -x * az + z * ax; minA = Math.min(minA, a); maxA = Math.max(maxA, a); minB = Math.min(minB, b); maxB = Math.max(maxB, b) }
		const area = (maxA - minA) * (maxB - minB)
		if (!best || area < best.area) best = { area, ax, az, minA, maxA, minB, maxB }
	}
	if (!best) return null
	let { ax, az, minA, maxA, minB, maxB } = best
	const ca = (minA + maxA) / 2, cb = (minB + maxB) / 2
	let hl = (maxA - minA) / 2, hs = (maxB - minB) / 2
	let ux = ax, uz = az, vx = -az, vz = ax // u: first axis, v: perpendicular
	if (hs > hl) { [hl, hs] = [hs, hl]; [ux, uz, vx, vz] = [vx, vz, -ux, -uz] }
	const cx = ca * ax - cb * az, cz = ca * az + cb * ax
	return { cx, cz, ux, uz, vx, vz, hl, hs, area: best.area }
}

export class BuildingWriter {
	// base: ground height the next shells stand on (aTBase, added in the vertex shader; see terrain.mjs)
	constructor() { this.pos = []; this.nrm = []; this.col = []; this.ab = []; this.tb = []; this.base = 0 }
	// one triangle; flipped if needed so its front face looks along n
	tri(a, b, c, n, ca, cb, cc, ab) {
		const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
		const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx
		if (fx * n[0] + fy * n[1] + fz * n[2] < 0) { [b, c] = [c, b]; [cb, cc] = [cc, cb] }
		for (const [p, cl] of [[a, ca], [b, cb], [c, cc]]) { this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); this.col.push(cl.r, cl.g, cl.b); this.ab.push(ab[0], ab[1], ab[2]); this.tb.push(this.base) }
	}
	quad(a, b, c, d, n, ca, cb, cc, cd, ab) { this.tri(a, b, c, n, ca, cb, cc, ab); this.tri(a, c, d, n, ca, cc, cd, ab) }
	// facade colour darkened towards the street (fake AO), as the old extruder did
	static shade(wall, y, h) { const t = Math.min(Math.max(y / Math.max(h, 1), 0), 1), ao = 0.55 + 0.45 * Math.sqrt(t); return new THREE.Color(wall.r * ao, wall.g * ao, wall.b * ao) }

	walls(ring, outward, y0, y1, wall, h, ab, inner = false) {
		const c0 = BuildingWriter.shade(wall, y0, h), c1 = BuildingWriter.shade(wall, y1, h)
		for (let i = 0; i < ring.length; i++) {
			const p = ring[i], q = ring[(i + 1) % ring.length]
			let nx = q[1] - p[1], nz = -(q[0] - p[0]); const l = Math.hypot(nx, nz); if (l < 1e-6) continue
			nx = nx / l * outward; nz = nz / l * outward
			const n = inner ? [-nx, 0, -nz] : [nx, 0, nz]
			this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], n, c0, c0, c1, c1, ab)
		}
	}
	cap(P, holes, y, colour, ab, up = true) {
		const flat = [], hi = []
		for (const p of P) flat.push(p[0], p[1])
		for (const h of holes) { hi.push(flat.length / 2); for (const p of h) flat.push(p[0], p[1]) }
		const t = earcut(flat, hi.length ? hi : null), n = [0, up ? 1 : -1, 0]
		const v = i => [flat[i * 2], y, flat[i * 2 + 1]]
		for (let i = 0; i < t.length; i += 3) this.tri(v(t[i]), v(t[i + 1]), v(t[i + 2]), n, colour, colour, colour, ab)
	}

	// b: { h, mh, k }; P, holes: projected [x, z] rings (open); roof: { kind: 'flat'|'hip'|'gable', box, rise, colour }
	// tiers: optional [{ ring, y }] from setbackTiers: each lower tier ends in a terrace at y (behind a
	// railing-high parapet), and the next, inset tier rises from it; the top tier carries the roof
	building(P, holes, h, mh, k, seed, wall, roof, tiers = null) {
		const ab = [k, h, seed], abIn = [-1, h, seed]
		let base = mh
		if (tiers) {
			const pc = new THREE.Color(wall.r * 0.72, wall.g * 0.72, wall.b * 0.72)
			const terrace = new THREE.Color(roof.colour.r * 1.6 + 0.04, roof.colour.g * 1.6 + 0.04, roof.colour.b * 1.6 + 0.04)
			for (const t of tiers) {
				const o = signedArea(P) > 0 ? 1 : -1, top = t.y + 1.1
				this.walls(P, o, base, top, wall, h, ab)
				for (const H of holes) this.walls(H, signedArea(H) > 0 ? -1 : 1, base, top, wall, h, ab)
				this.cap(P, [...holes, t.ring], t.y, terrace, ab)
				this.walls(P, o, t.y, top, pc, 0, abIn, true)
				P = t.ring; holes = []; base = t.y
			}
		}
		const sa = signedArea(P), outward = sa > 0 ? 1 : -1
		const parapet = roof.kind === 'flat' && h - base >= 5 ? (h >= 40 ? 1.2 : 0.8) : 0
		this.walls(P, outward, base, h, wall, h, ab)
		for (const H of holes) this.walls(H, signedArea(H) > 0 ? -1 : 1, base, h, wall, h, ab)
		if (mh > 0 && !tiers) this.cap(P, holes, mh, BuildingWriter.shade(wall, 0, h), ab, false)
		if (roof.kind === 'flat') {
			this.cap(P, holes, h - parapet, roof.colour, ab)
			if (parapet) {
				const pc = new THREE.Color(wall.r * 0.72, wall.g * 0.72, wall.b * 0.72)
				this.walls(P, outward, h - parapet, h, pc, 0, abIn, true)
				for (const H of holes) this.walls(H, signedArea(H) > 0 ? -1 : 1, h - parapet, h, pc, 0, abIn, true)
			}
			return
		}
		// pitched roof over the (slightly enlarged) bounding rectangle: eaves at h, ridge at h + rise
		const { cx, cz, ux, uz, vx, vz, hl, hs } = roof.box, ov = 0.4
		const L = hl + (roof.kind === 'hip' ? ov : 0), S = hs + ov, yr = h + roof.rise
		const at = (a, b, y) => [cx + ux * a + vx * b, y, cz + uz * a + vz * b]
		const c0 = at(-L, -S, h), c1 = at(L, -S, h), c2 = at(L, S, h), c3 = at(-L, S, h)
		const rl = roof.kind === 'hip' ? Math.max(L - S, 0) : L
		const r0 = at(-rl, 0, yr), r1 = at(rl, 0, yr)
		const rc = roof.colour, eave = new THREE.Color(rc.r * 0.8, rc.g * 0.8, rc.b * 0.8)
		const face = (a, b, c) => { const ux_ = b[0] - a[0], uy = b[1] - a[1], uz_ = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2]; let n = [uy * wz - uz_ * wy, uz_ * wx - ux_ * wz, ux_ * wy - uy * wx]; const l = Math.hypot(...n) || 1; n = n.map(x => x / l); return n[1] < 0 ? n.map(x => -x) : n }
		const slopeA = face(c0, c1, r1), slopeB = face(c2, c3, r0)
		this.quad(c0, c1, r1, r0, slopeA, eave, eave, rc, rc, ab)
		this.quad(c2, c3, r0, r1, slopeB, eave, eave, rc, rc, ab)
		if (roof.kind === 'hip') {
			this.tri(c1, c2, r1, face(c1, c2, r1), eave, eave, rc, ab)
			this.tri(c3, c0, r0, face(c3, c0, r0), eave, eave, rc, ab)
		} else {
			// gable ends: wall-coloured triangles
			const gw = BuildingWriter.shade(wall, h, h), nU = [ux, 0, uz]
			this.tri(c1, c2, r1, nU, gw, gw, gw, ab)
			this.tri(c3, c0, r0, [-ux, 0, -uz], gw, gw, gw, ab)
		}
		// eave soffit, so the overhang is not see-through from below
		const sc = BuildingWriter.shade(wall, h * 0.6, h)
		this.quad(c0, c1, c2, c3, [0, -1, 0], sc, sc, sc, sc, ab)
	}

	// one terrace band of a balcony tower (Port Baku Residences): a glazed core (facade class 7) set back
	// behind a stone slab on every floor with a glass balustrade (class -2) along the slab's edge; P is
	// the balcony outline (convex, open ring), y0..y1 on the FH grid. The band's roof is the terrace above.
	terraceBand(P, y0, y1, stone, rail, terrace, H, seed, depth = 1.8) {
		const o = signedArea(P) > 0 ? 1 : -1
		const core = insetRing(P, depth), ab = [7, H, seed], abIn = [-1, H, seed], abG = [-2, H, seed]
		this.walls(core, o, y0, y1, stone, H, ab)
		const under = new THREE.Color(stone.r * 0.8, stone.g * 0.8, stone.b * 0.8)
		for (let y = y0 + FH; y < y1 + 0.01; y += FH) {
			const top = Math.min(y, y1), last = top >= y1 - 0.01
			this.cap(P, last ? [] : [core], top, last ? terrace : stone, abIn)
			this.cap(P, [core], top - 0.45, under, abIn, false)
			this.walls(P, o, top - 0.45, top, stone, 0, abIn)
			this.walls(P, o, top, top + 1.1, rail, 0, abG)
			this.walls(P, o, top, top + 1.1, rail, 0, abG, true)
		}
	}

	geometry() {
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
		g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3))
		g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
		g.setAttribute('aB', new THREE.Float32BufferAttribute(this.ab, 3))
		g.setAttribute('aTBase', new THREE.Float32BufferAttribute(this.tb, 1))
		return g
	}
}

// should this footprint get a pitched tin roof? Old one-storey houses mostly do; low-rise blocks in the
// pre-Soviet centre often; elsewhere seldom. Needs a near-rectangular footprint without courtyards.
export function pitchedRoof(P, holes, h, mh, k, r, distCentre) {
	if (holes.length || mh || h > 22 || k === 3 || k === 4) return null
	const p = h < 8 ? 0.8 : distCentre < 2500 ? 0.45 : 0.15
	if (r > p) return null
	const box = orientedBox(P)
	if (!box || box.hs < 2.5 || box.hl > 70) return null
	if (Math.abs(signedArea(P)) / box.area < 0.86) return null
	return { kind: r < p * 0.55 ? 'hip' : 'gable', box, rise: Math.min(box.hs * 0.55, 4.5) }
}

// a convex ring moved inwards by d on every side (mitred corners)
export function insetRing(P, d) {
	const o = signedArea(P) > 0 ? 1 : -1, n = P.length
	const L = P.map((p, i) => {
		const q = P[(i + 1) % n]; let dx = q[0] - p[0], dz = q[1] - p[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l
		const nx = dz * o, nz = -dx * o // outward normal, as in walls()
		return { p: [p[0] - nx * d, p[1] - nz * d], t: [dx, dz] }
	})
	return P.map((_, i) => {
		const a = L[(i + n - 1) % n], b = L[i], den = a.t[0] * b.t[1] - a.t[1] * b.t[0]
		if (Math.abs(den) < 1e-6) return b.p
		const s = ((b.p[0] - a.p[0]) * b.t[1] - (b.p[1] - a.p[1]) * b.t[0]) / den
		return [a.p[0] + a.t[0] * s, a.p[1] + a.t[1] * s]
	})
}

export function inside([x, z], P) {
	let s = false
	for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
		const [xi, zi] = P[i], [xj, zj] = P[j]
		if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s
	}
	return s
}

const FH = 3.6, WW = 4.2 // floor height and window bay: the facade shader's grid, so geometry lines up with it

// setbacks on tall flat-roofed towers: one inset tier (two above 90 m), the footprint shrunk along its
// own long and short axes so every side steps in by about the same distance. Needs a footprint without
// courtyards whose inset copy stays inside it (L- and U-shapes usually fail and stay straight).
export function setbackTiers(P, holes, h, mh, r) {
	if (h < 40 || holes.length || mh || r > 0.55) return null
	const box = orientedBox(P)
	if (!box || box.hs < 9) return null
	const { cx, cz, ux, uz, vx, vz, hl, hs } = box
	const fracs = h >= 90 ? [0.66, 0.83] : [r < 0.2 ? 0.72 : 0.8]
	const step = 2.4 + r * 3 // metres per setback
	const tiers = []
	let prevY = 0
	for (let t = 0; t < fracs.length; t++) {
		const d = step * (t + 1)
		const sa = 1 - d / hl, sb = 1 - d / hs
		if (sb < 0.45) break
		const ring = P.map(([x, z]) => {
			const a = (x - cx) * ux + (z - cz) * uz, b = (x - cx) * vx + (z - cz) * vz
			return [cx + ux * a * sa + vx * b * sb, cz + uz * a * sa + vz * b * sb]
		})
		if (!ring.every(p => inside(p, P)) || P.some(p => inside(p, ring))) break
		const y = Math.round(h * fracs[t] / FH) * FH
		if (y <= prevY + 2 * FH || h - y < 2 * FH) break
		tiers.push({ ring, y }); prevY = y
	}
	return tiers.length ? tiers : null
}

// balcony slots on mid-rise housing: whole columns of the facade grid on long enough walls, every
// floor from the first up. Pushes [x, z, nx, nz, y, glazed, building-tint] per balcony to out.
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v) }
export function balconySlots(P, h, seed, out) {
	const outward = signedArea(P) > 0 ? 1 : -1
	const glazedShare = hash(seed, 3) < 0.35 ? 0.85 : 0.25 // some blocks have glazed almost every balcony
	const colShare = 0.35 + 0.35 * hash(seed, 5)
	const tint = hash(seed, 7)
	const floors = Math.floor((h - 1.5) / FH) - 1
	if (floors < 1) return
	for (let i = 0; i < P.length; i++) {
		const p = P[i], q = P[(i + 1) % P.length]
		const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz)
		if (L < 7) continue
		const nx = dz / L * outward, nz = -dx / L * outward
		const tx = -nz, tz = nx // the shader's along-wall axis
		const up = p[0] * tx + p[1] * tz, uq = q[0] * tx + q[1] * tz
		// at an inner (concave) corner the neighbouring wall's balconies would collide: keep clear by more
		const concave = j => { const a = P[(j + P.length - 1) % P.length], b = P[j], c = P[(j + 1) % P.length]; return ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) * outward < 0 }
		const mp = concave(i) ? 1.7 : 0.5, mq = concave((i + 1) % P.length) ? 1.7 : 0.5
		const u0 = up < uq ? up + mp : uq + mq, u1 = up < uq ? uq - mq : up - mp
		for (let c = Math.ceil(u0 / WW - 0.12); (c + 0.93) * WW <= u1; c++) {
			if (hash(seed * 13 + i, c) > colShare) continue
			const uc = (c + 0.525) * WW, f = (uc - up) / (uq - up)
			const x = p[0] + dx * f, z = p[1] + dz * f
			for (let fl = 1; fl <= floors; fl++) out.push(x, z, nx, nz, fl * FH, hash(c * 7 + fl, seed) < glazedShare ? 1 : 0, tint)
		}
	}
}
