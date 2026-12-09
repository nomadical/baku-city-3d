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
	constructor() { this.pos = []; this.nrm = []; this.col = []; this.ab = [] }
	// one triangle; flipped if needed so its front face looks along n
	tri(a, b, c, n, ca, cb, cc, ab) {
		const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
		const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx
		if (fx * n[0] + fy * n[1] + fz * n[2] < 0) { [b, c] = [c, b]; [cb, cc] = [cc, cb] }
		for (const [p, cl] of [[a, ca], [b, cb], [c, cc]]) { this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); this.col.push(cl.r, cl.g, cl.b); this.ab.push(ab[0], ab[1], ab[2]) }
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
	building(P, holes, h, mh, k, seed, wall, roof) {
		const ab = [k, h, seed], abIn = [-1, h, seed]
		const sa = signedArea(P), outward = sa > 0 ? 1 : -1
		const parapet = roof.kind === 'flat' && h - mh >= 5 ? (h >= 40 ? 1.2 : 0.8) : 0
		this.walls(P, outward, mh, h, wall, h, ab)
		for (const H of holes) this.walls(H, signedArea(H) > 0 ? -1 : 1, mh, h, wall, h, ab)
		if (mh > 0) this.cap(P, holes, mh, BuildingWriter.shade(wall, 0, h), ab, false)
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

	geometry() {
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
		g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3))
		g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
		g.setAttribute('aB', new THREE.Float32BufferAttribute(this.ab, 3))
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
